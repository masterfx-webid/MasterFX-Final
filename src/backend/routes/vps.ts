import { isNodeRuntime, jsonResponse } from '../utils';
import { SshClient } from '../vendor/undershell.js';
import { connectAndBridgeCfWebSocket, runCfWsClientSession } from '../vps/cfWebSocketBridge';
import type { Env, ExecutionContext } from '../types';
import { EXPECTED_VPS_WORKER_BUILD_VERSION, type VpsHostNetworkInfo, type VpsSyncPayload, type VpsSystemTelemetry } from '../../types';

const DEFAULT_AGENT_PORT = 3847;
const INSTALL_DIR = '/opt/masterfx-autotrade';
const SERVICE_NAME = 'masterfx-autotrade';

const SAFE_USERNAME_RE = /^[a-z_][a-z0-9_-]{0,31}$/;
const SAFE_HOSTNAME_RE = /^[a-zA-Z0-9.-]{3,120}$/;

type CloudflareConnectFn = (
  address: { hostname: string; port: number } | string,
  options?: { secureTransport?: 'off' | 'on' | 'starttls'; allowHalfOpen?: boolean }
) => {
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  readonly closed: Promise<void>;
  readonly opened: Promise<unknown>;
  close(): Promise<void>;
};

let registeredCfConnect: CloudflareConnectFn | null = null;

export interface CloudVpsOrchestratorLike {
  buildPublicStatus(userId?: string): any;
  applySyncPayload(userId: string | undefined, payload: Partial<VpsSyncPayload>): any;
  broadcastToUser?(userId: string, msg: any): void;
  storage: {
    getUserState(userId?: string): any;
    updateUserState(
      userId: string,
      updater: (cur: any) => any,
      options?: { markUserConfigured?: boolean }
    ): any;
    acquireExecutionLock(params: any): any;
    releaseExecutionLock(
      accountId: string,
      platform: 'mt4' | 'mt5',
      scope: string,
      ownerId: string
    ): boolean;
    addLog(level: 'info' | 'warn' | 'error', message: string, userId?: string): void;
    clearUserRecordsAndLogs(userId?: string): void;
    getUserSignals(userId?: string): any[];
    getNotificationPreferences(userId?: string): any;
    saveNotificationPreferences(userId: string, patch: any): any;
    getUserPushSubscriptions(userId: string, activeOnly?: boolean): any[];
    toPublicSubscription(sub: any): any;
    deletePushSubscription(userId: string, endpointOrId: string): boolean;
    getNotifications(userId: string, options?: { category?: string; limit?: number }): any[];
    getUnreadNotificationCount(userId: string): number;
    markNotificationsRead(userId: string, ids?: string[], all?: boolean): number;
    clearNotifications(userId: string, category?: string): number;
    getDeliveryLogs(userId: string, limit?: number): any[];
  };
  autoTrade: {
    ensureMtSessionConnected(
      rawUserId: string,
      options?: { bypassBackoff?: boolean; forceVerify?: boolean }
    ): Promise<boolean>;
    runUnifiedReconciliation(rawUserId: string, options?: { persist?: boolean }): any;
    getRuntime(rawUserId?: string): any;
  };
  signals: {
    getLastScanAtMs(): number | null;
  };
  notifications: {
    getPublicVapidKey(): string;
    isPushConfigured(): boolean;
    registerPushSubscription(params: any): any;
    sendTestNotification(
      userId: string,
      category?: any,
      options?: { delaySec?: number; strictPushOnly?: boolean }
    ): Promise<any>;
    handleCommunityEvent(evt: any): void;
    markReadAndBroadcast(userId: string, ids?: string[], all?: boolean): number;
    getEngineStats(userId?: string): any;
    getDiagnostics(userId?: string, backendMode?: 'cloud-vps' | 'remote-vps' | 'default-vps'): any;
  };
}

let registeredCloudOrchestrator: CloudVpsOrchestratorLike | null = null;

export function setCloudVpsOrchestrator(orchestrator: CloudVpsOrchestratorLike) {
  registeredCloudOrchestrator = orchestrator;
}

export function getCloudVpsOrchestrator(): CloudVpsOrchestratorLike | null {
  return registeredCloudOrchestrator;
}

export function setCloudflareSocketConnector(connector: CloudflareConnectFn) {
  registeredCfConnect = connector;
}

async function getCloudflareSocketConnector(): Promise<CloudflareConnectFn> {
  if (registeredCfConnect) {
    return registeredCfConnect;
  }
  const spec = ['cloudflare', 'sockets'].join(':');
  const mod = (await import(/* @vite-ignore */ spec)) as { connect?: CloudflareConnectFn };
  if (typeof mod?.connect !== 'function') {
    throw new Error('Runtime Cloudflare Workers tidak menyediakan cloudflare:sockets.');
  }
  registeredCfConnect = mod.connect;
  return mod.connect;
}

async function loadNodeOnlyPackage<T = any>(nameParts: string[]): Promise<T> {
  if (!isNodeRuntime()) {
    throw new Error('Node.js runtime required');
  }
  const spec = nameParts.join('');
  return await import(/* @vite-ignore */ spec);
}

function generateAgentToken(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;
  if (ip === '::1' || ip === '::') return true;
  if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
      return isPrivateOrBlockedIpv4(mapped);
    }
  }
  return false;
}

function isPrivateOrBlockedHostLiteral(rawHost: string): boolean {
  const host = (rawHost || '').trim().toLowerCase();
  if (!host || !SAFE_HOSTNAME_RE.test(host)) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return isPrivateOrBlockedIpv4(host);
  }
  return false;
}

async function resolveDnsViaDoh(host: string): Promise<Array<{ family: 4 | 6; address: string }>> {
  const queries: Array<{ type: 'A' | 'AAAA'; family: 4 | 6 }> = [
    { type: 'A', family: 4 },
    { type: 'AAAA', family: 6 },
  ];
  const results = await Promise.all(
    queries.map(async ({ type, family }) => {
      try {
        const res = await fetch(
          `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
          {
            headers: { Accept: 'application/dns-json' },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (!res.ok) return [] as Array<{ family: 4 | 6; address: string }>;
        const json = (await res.json()) as { Answer?: Array<{ type?: number; data?: string }> };
        const expectedCode = type === 'A' ? 1 : 28;
        return (json.Answer || [])
          .filter((ans) => ans.type === expectedCode && typeof ans.data === 'string' && ans.data.trim())
          .map((ans) => ({ family, address: ans.data!.trim() }));
      } catch {
        return [] as Array<{ family: 4 | 6; address: string }>;
      }
    })
  );
  return results.flat();
}

export async function validatePublicTargetHost(rawHost: string): Promise<{ ok: boolean; host: string; error?: string }> {
  const host = (rawHost || '').trim();
  if (isPrivateOrBlockedHostLiteral(host)) {
    return {
      ok: false,
      host,
      error: 'IP Publik atau hostname VPS tidak valid (alamat lokal/privat tidak diizinkan).',
    };
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    try {
      let resolved: Array<{ family: number; address: string }> = [];
      if (isNodeRuntime()) {
        const dns = await import(/* @vite-ignore */ 'node:dns/promises');
        resolved = await dns.lookup(host, { all: true });
      } else {
        resolved = await resolveDnsViaDoh(host);
      }

      if (!resolved || resolved.length === 0) {
        return { ok: false, host, error: 'Hostname VPS tidak dapat di-resolve.' };
      }
      for (const entry of resolved) {
        if (entry.family === 4 && isPrivateOrBlockedIpv4(entry.address)) {
          return {
            ok: false,
            host,
            error: 'Hostname VPS mengarah ke alamat IP lokal/privat yang tidak diizinkan.',
          };
        }
        if (entry.family === 6 && isPrivateOrBlockedIpv6(entry.address)) {
          return {
            ok: false,
            host,
            error: 'Hostname VPS mengarah ke alamat IPv6 privat yang tidak diizinkan.',
          };
        }
      }
    } catch {
      return { ok: false, host, error: 'Gagal memverifikasi DNS hostname VPS.' };
    }
  }
  return { ok: true, host };
}

const hostInfoCache = new Map<string, { value: VpsHostNetworkInfo; expiresAtMs: number }>();
const inflightHostInfo = new Map<string, Promise<VpsHostNetworkInfo | null>>();
const HOST_INFO_TTL_MS = 60 * 60_000;
const HOST_INFO_RETRY_TTL_MS = 20_000;

async function resolveReverseDnsPtr(ip: string): Promise<string | null> {
  if (!ip) return null;
  try {
    if (isNodeRuntime()) {
      const dns = await import(/* @vite-ignore */ 'node:dns/promises');
      const names = await Promise.race([
        dns.reverse(ip).catch(() => [] as string[]),
        new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 1500)),
      ]);
      return Array.isArray(names) && names[0] ? String(names[0]).trim() : null;
    }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      const ptrName = `${ip.split('.').reverse().join('.')}.in-addr.arpa`;
      const res = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(ptrName)}&type=PTR`,
        {
          headers: { Accept: 'application/dns-json' },
          signal: AbortSignal.timeout(1800),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as { Answer?: Array<{ type?: number; data?: string }> };
        const ans = (json.Answer || []).find((a) => a.type === 12 && typeof a.data === 'string' && a.data.trim());
        if (ans?.data) {
          return ans.data.trim().replace(/\.$/, '');
        }
      }
    }
  } catch {
    // ignore PTR failures
  }
  return null;
}

export async function resolveVpsHostNetworkInfo(rawHost: string): Promise<VpsHostNetworkInfo | null> {
  const host = (rawHost || '').trim();
  if (!host) return null;

  const cacheKey = host.toLowerCase();
  const cached = hostInfoCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return { ...cached.value };
  }

  const inflight = inflightHostInfo.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const run = (async (): Promise<VpsHostNetworkInfo | null> => {
    let resolvedIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? host : '';
    const hostname = resolvedIp ? undefined : host;

    if (!resolvedIp) {
      try {
        if (isNodeRuntime()) {
          const dns = await import(/* @vite-ignore */ 'node:dns/promises');
          const records = await dns.lookup(host, { all: true });
          const v4 = records.find((r) => r.family === 4 && !isPrivateOrBlockedIpv4(r.address));
          const v6 = records.find((r) => r.family === 6 && !isPrivateOrBlockedIpv6(r.address));
          resolvedIp = v4?.address || v6?.address || '';
        } else {
          const records = await resolveDnsViaDoh(host);
          const v4 = records.find((r) => r.family === 4 && !isPrivateOrBlockedIpv4(r.address));
          const v6 = records.find((r) => r.family === 6 && !isPrivateOrBlockedIpv6(r.address));
          resolvedIp = v4?.address || v6?.address || '';
        }
      } catch {
        resolvedIp = '';
      }
    }

    const targetIp = resolvedIp || host;
    const info: VpsHostNetworkInfo = {
      ip: targetIp,
      ...(hostname ? { hostname } : {}),
      fetchedAtMs: Date.now(),
    };

    const [ptrResult, ipWhoResult] = await Promise.allSettled([
      /^\d{1,3}(\.\d{1,3}){3}$/.test(targetIp) || targetIp.includes(':')
        ? resolveReverseDnsPtr(targetIp)
        : Promise.resolve(null),
      fetch(
        `https://ipwho.is/${encodeURIComponent(targetIp)}?fields=success,ip,country,country_code,region,city,timezone.id,connection.asn,connection.org,connection.isp,connection.domain`,
        { signal: AbortSignal.timeout(2500) }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    if (ptrResult.status === 'fulfilled' && ptrResult.value) {
      info.reverseDns = ptrResult.value;
    }

    if (ipWhoResult.status === 'fulfilled' && ipWhoResult.value && ipWhoResult.value.success !== false) {
      const g = ipWhoResult.value as Record<string, any>;
      if (typeof g.ip === 'string' && g.ip) info.ip = g.ip;
      if (typeof g.country === 'string' && g.country) info.country = g.country;
      if (typeof g.country_code === 'string' && g.country_code) info.countryCode = g.country_code;
      if (typeof g.region === 'string' && g.region) info.region = g.region;
      if (typeof g.city === 'string' && g.city) info.city = g.city;
      if (typeof g.timezone?.id === 'string' && g.timezone.id) info.timezone = g.timezone.id;
      const asnNum = Number(g.connection?.asn);
      if (Number.isFinite(asnNum) && asnNum > 0) info.asn = `AS${asnNum}`;
      const isp = typeof g.connection?.isp === 'string' ? g.connection.isp.trim() : '';
      const org = typeof g.connection?.org === 'string' ? g.connection.org.trim() : '';
      if (isp) info.isp = isp;
      if (org) info.org = org;
    }

    // Fallback 1: ip-api.com when primary lookup fails or is rate-limited
    if (!info.isp && !info.org && !info.country) {
      try {
        const res = await fetch(
          `http://ip-api.com/json/${encodeURIComponent(targetIp)}?fields=status,country,countryCode,regionName,city,timezone,isp,org,as,reverse,query`,
          { signal: AbortSignal.timeout(2500) }
        );
        const g = res.ok ? ((await res.json().catch(() => null)) as Record<string, any> | null) : null;
        if (g && g.status === 'success') {
          if (typeof g.query === 'string' && g.query) info.ip = g.query;
          if (typeof g.country === 'string' && g.country) info.country = g.country;
          if (typeof g.countryCode === 'string' && g.countryCode) info.countryCode = g.countryCode;
          if (typeof g.regionName === 'string' && g.regionName) info.region = g.regionName;
          if (typeof g.city === 'string' && g.city) info.city = g.city;
          if (typeof g.timezone === 'string' && g.timezone) info.timezone = g.timezone;
          if (typeof g.isp === 'string' && g.isp.trim()) info.isp = g.isp.trim();
          if (typeof g.org === 'string' && g.org.trim()) info.org = g.org.trim();
          if (typeof g.as === 'string') {
            const asMatch = /^(AS\d+)/i.exec(g.as.trim());
            if (asMatch) info.asn = asMatch[1].toUpperCase();
          }
          if (!info.reverseDns && typeof g.reverse === 'string' && g.reverse.trim()) {
            info.reverseDns = g.reverse.trim();
          }
        }
      } catch {
        // try next fallback
      }
    }

    // Fallback 2: ipinfo.io
    if (!info.isp && !info.org && !info.country) {
      try {
        const res = await fetch(`https://ipinfo.io/${encodeURIComponent(targetIp)}/json`, {
          signal: AbortSignal.timeout(2500),
        });
        const g = res.ok ? ((await res.json().catch(() => null)) as Record<string, any> | null) : null;
        if (g && !g.bogon && !g.error) {
          if (typeof g.country === 'string' && g.country) info.countryCode = g.country;
          if (typeof g.region === 'string' && g.region) info.region = g.region;
          if (typeof g.city === 'string' && g.city) info.city = g.city;
          if (typeof g.timezone === 'string' && g.timezone) info.timezone = g.timezone;
          if (typeof g.org === 'string' && g.org.trim()) {
            const m = /^(AS\d+)\s+(.+)$/i.exec(g.org.trim());
            if (m) {
              info.asn = m[1].toUpperCase();
              info.org = m[2].trim();
              info.isp = m[2].trim();
            } else {
              info.org = g.org.trim();
            }
          }
          if (!info.reverseDns && typeof g.hostname === 'string' && g.hostname.trim()) {
            info.reverseDns = g.hostname.trim();
          }
        }
      } catch {
        // ignore
      }
    }

    const hasGeoData = Boolean(info.isp || info.org || info.country || info.countryCode);
    if (hostInfoCache.size >= 200) {
      const oldest = hostInfoCache.keys().next().value;
      if (oldest) hostInfoCache.delete(oldest);
    }
    hostInfoCache.set(cacheKey, {
      value: info,
      expiresAtMs: Date.now() + (hasGeoData ? HOST_INFO_TTL_MS : HOST_INFO_RETRY_TTL_MS),
    });
    return { ...info };
  })();

  inflightHostInfo.set(cacheKey, run);
  try {
    return await run;
  } finally {
    inflightHostInfo.delete(cacheKey);
  }
}

const REMOTE_TELEM_TTL_MS = 20_000;
const REMOTE_TELEM_FAIL_TTL_MS = 15_000;
const remoteTelemetryCache = new Map<
  string,
  { telemetry: VpsSystemTelemetry | null; expiresAtMs: number; staleAtMs: number }
>();
const inflightTelemetryProbes = new Map<string, Promise<VpsSystemTelemetry | null>>();

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

const REMOTE_TELEMETRY_PROBE_JS = `
const fs=require("fs"),os=require("os"),path=require("path");
const rd=p=>{try{return fs.readFileSync(p,"utf8").trim()}catch{return""}};
const samp=()=>{let i=0,t=0;for(const c of os.cpus()||[]){const x=c.times;i+=x.idle;t+=x.user+x.nice+x.sys+x.idle+x.irq}return{i,t}};
const c1=samp();
setTimeout(()=>{
const c2=samp(),td=c2.t-c1.t,id=Math.max(0,c2.i-c1.i),cpus=os.cpus()||[],cores=Math.max(1,cpus.length),loads=os.loadavg();
const cpuU=td>0?Math.max(0,Math.min(100,Math.round(((td-id)/td)*1000)/10)):Math.max(0,Math.min(100,Math.round(((loads[0]||0)/cores)*1000)/10));
const mem=rd("/proc/meminfo"),kb=k=>{const m=new RegExp("^"+k+":\\\\s+(\\\\d+)\\\\s+kB","m").exec(mem);return m?Number(m[1])*1024:null};
const ramT=kb("MemTotal")||os.totalmem(),ramF=Math.min(ramT,Math.max(0,kb("MemAvailable")??kb("MemFree")??os.freemem()));
let dT=null,dF=null,dU=null,dP=null;
const dir=fs.existsSync("/opt/masterfx-autotrade")?"/opt/masterfx-autotrade":"/";
try{if(typeof fs.statfsSync==="function"){const s=fs.statfsSync(dir),bs=Number(s.bsize)||4096;if(s.blocks>0){dT=s.blocks*bs;dF=Math.min(dT,Math.max(0,(s.bavail??s.bfree)*bs));dU=Math.max(0,dT-(s.bfree??s.bavail)*bs);dP=Math.round((dF/dT)*1000)/10}}}catch{}
let dbSz=0,wFirst=null;
for(const f of["masterfx-vps.sqlite","masterfx-vps.sqlite-wal","state.json"]){try{const s=fs.statSync(path.join(dir,f));dbSz+=s.size;for(const ts of[s.birthtimeMs,s.ctimeMs,s.mtimeMs]){if(ts>1514764800000&&ts<=Date.now()&&(wFirst===null||ts<wFirst))wFirst=Math.round(ts)}}catch{}}
let osInst=null;
for(const p of["/var/log/installer","/etc/machine-id","/etc/ssh/ssh_host_ed25519_key","/"]){try{const s=fs.statSync(p);for(const ts of[s.birthtimeMs,s.ctimeMs,s.mtimeMs]){if(ts>1514764800000&&ts<=Date.now()&&(osInst===null||ts<osInst))osInst=Math.round(ts)}}catch{}}
let osN=os.type()+" "+os.release();const pm=/^PRETTY_NAME="?([^"\\n]+)"?/m.exec(rd("/etc/os-release"));if(pm&&pm[1])osN=pm[1].trim();
const vp=[rd("/sys/class/dmi/id/sys_vendor"),rd("/sys/class/dmi/id/product_name")].filter(x=>x&&!/^to be filled|^default string|^none$/i.test(x));
let rss=process.memoryUsage().rss;
try{for(const pid of fs.readdirSync("/proc")){if(!/^\\d+$/.test(pid))continue;try{if(fs.readFileSync("/proc/"+pid+"/cmdline","utf8").includes("vps-worker")){const pg=Number(rd("/proc/"+pid+"/statm").split(/\\s+/)[1]);if(pg>0){rss=pg*4096;break}}}catch{}}}catch{}
const out={hostname:os.hostname(),osName:osN,platform:os.platform(),arch:os.arch(),kernel:os.release(),nodeVersion:process.version,virtualization:vp.join(" · ").slice(0,64)||null,osUptimeSec:Math.max(0,Math.floor(os.uptime())),osInstalledAtMs:osInst,workerFirstStartedAtMs:wFirst,cpuCores:cores,cpuModel:cpus[0]?.model?cpus[0].model.replace(/\\s+/g," ").trim():null,cpuUsagePct:cpuU,cpuRemainingPct:Math.max(0,Math.round((100-cpuU)*10)/10),loadAvg1m:Math.round((loads[0]||0)*100)/100,loadAvg5m:Math.round((loads[1]||0)*100)/100,loadAvg15m:Math.round((loads[2]||0)*100)/100,ramTotalBytes:ramT,ramUsedBytes:Math.max(0,ramT-ramF),ramFreeBytes:ramF,ramFreePct:ramT>0?Math.round((ramF/ramT)*1000)/10:0,swapTotalBytes:kb("SwapTotal")??undefined,swapFreeBytes:kb("SwapFree")??undefined,processRssBytes:rss,diskTotalBytes:dT,diskUsedBytes:dU,diskFreeBytes:dF,diskFreePct:dP,dbFileSizeBytes:dbSz,collectedAtMs:Date.now()};
const p1=["__MFX_B64",":"].join(""),p2=[":","END__"].join("");
console.log(p1+Buffer.from(JSON.stringify(out)).toString("base64")+p2);
},150);
`.trim();

const REMOTE_TELEMETRY_PROBE_B64 = encodeUtf8Base64(REMOTE_TELEMETRY_PROBE_JS);

function extractTelemetryFromTerminalOutput(rawOutput: string): VpsSystemTelemetry | null {
  const clean = rawOutput.replace(
    /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g,
    ''
  );
  const match = /__MFX_B64:([A-Za-z0-9+/=\r\n\s]+):END__/.exec(clean);
  if (!match?.[1]) return null;
  try {
    const cleanB64 = match[1].replace(/\s+/g, '');
    const jsonStr = decodeBase64Utf8(cleanB64);
    const parsed = JSON.parse(jsonStr) as VpsSystemTelemetry;
    if (
      parsed &&
      typeof parsed.ramTotalBytes === 'number' &&
      typeof parsed.ramFreeBytes === 'number' &&
      typeof parsed.cpuCores === 'number'
    ) {
      return parsed;
    }
  } catch {
    // ignore malformed output
  }
  return null;
}

async function probeRemoteVpsTelemetry(params: {
  host: string;
  port: number;
  agentToken: string;
}): Promise<VpsSystemTelemetry | null> {
  const cacheKey = `${params.host.toLowerCase()}:${params.port}`;
  const now = Date.now();
  const cached = remoteTelemetryCache.get(cacheKey);
  if (cached && cached.expiresAtMs > now) {
    return cached.telemetry ? { ...cached.telemetry } : null;
  }

  const inflight = inflightTelemetryProbes.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const run = (async (): Promise<VpsSystemTelemetry | null> => {
    let result: VpsSystemTelemetry | null = null;
    try {
      const ticketRes = await vpsAgentHttpRequest({
        host: params.host,
        port: params.port,
        path: '/api/vps/terminal/ticket',
        method: 'POST',
        agentToken: params.agentToken,
        body: JSON.stringify({ userId: 'mfx_telemetry', username: 'root' }),
        timeoutMs: 4000,
      });
      if (!ticketRes.ok) {
        const failTs = Date.now();
        if (cached?.telemetry && cached.staleAtMs > failTs) {
          remoteTelemetryCache.set(cacheKey, {
            telemetry: cached.telemetry,
            expiresAtMs: failTs + REMOTE_TELEM_FAIL_TTL_MS,
            staleAtMs: cached.staleAtMs,
          });
          return { ...cached.telemetry };
        }
        remoteTelemetryCache.set(cacheKey, {
          telemetry: null,
          expiresAtMs: failTs + REMOTE_TELEM_FAIL_TTL_MS,
          staleAtMs: failTs + REMOTE_TELEM_FAIL_TTL_MS,
        });
        return null;
      }
      const ticketJson = JSON.parse(ticketRes.text) as { ok?: boolean; ticket?: string };
      if (!ticketJson?.ok || !ticketJson.ticket) {
        return cached?.telemetry && cached.staleAtMs > Date.now() ? { ...cached.telemetry } : null;
      }

      const terminalId = `probe_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const openPayload = JSON.stringify({
        type: 'terminal:open',
        userId: 'mfx_telemetry',
        terminalId,
        ticket: ticketJson.ticket,
        cols: 240,
        rows: 24,
      });
      const inputCmd =
        `PATH="$PATH:/usr/local/bin:/usr/bin"; stty -echo 2>/dev/null; NB=$(command -v node || ls -1 /root/.nvm/versions/node/*/bin/node 2>/dev/null | tail -n1); "\${NB:-node}" -e "eval(Buffer.from('${REMOTE_TELEMETRY_PROBE_B64}','base64').toString())"; exit\n`;
      const inputPayload = JSON.stringify({
        type: 'terminal:input',
        userId: 'mfx_telemetry',
        terminalId,
        data: inputCmd,
      });
      const closePayload = JSON.stringify({
        type: 'terminal:close',
        userId: 'mfx_telemetry',
        terminalId,
      });

      let outputBuf = '';
      let sentCmd = false;

      if (isNodeRuntime()) {
        const wsMod = await loadNodeOnlyPackage(['w', 's']);
        const WsCtor = wsMod.WebSocket || wsMod.default;
        result = await new Promise<VpsSystemTelemetry | null>((resolve) => {
          let settled = false;
          const finish = (val: VpsSystemTelemetry | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
              if (ws.readyState === 1) {
                ws.send(closePayload);
              }
              ws.close();
            } catch {}
            resolve(val);
          };

          const ws = new WsCtor(`ws://${params.host}:${params.port}/ws?userId=mfx_telemetry`, {
            headers: { Authorization: `Bearer ${params.agentToken}` },
            handshakeTimeout: 4000,
          });
          const timer = setTimeout(() => finish(null), 6000);

          ws.on('open', () => {
            ws.send(openPayload);
          });
          ws.on('message', (raw: any) => {
            try {
              const msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
              if (msg?.terminalId !== terminalId) return;
              if (msg.type === 'terminal:ready' && !sentCmd) {
                sentCmd = true;
                setTimeout(() => {
                  if (!settled && ws.readyState === 1) ws.send(inputPayload);
                }, 80);
              } else if (msg.type === 'terminal:data' && typeof msg.data === 'string') {
                outputBuf += msg.data;
                const parsed = extractTelemetryFromTerminalOutput(outputBuf);
                if (parsed) finish(parsed);
              } else if (msg.type === 'terminal:error' || msg.type === 'terminal:exit') {
                finish(extractTelemetryFromTerminalOutput(outputBuf));
              }
            } catch {
              // ignore non-json frames
            }
          });
          ws.on('error', () => finish(null));
          ws.on('close', () => finish(extractTelemetryFromTerminalOutput(outputBuf)));
        });
      } else {
        await runCfWsClientSession({
          host: params.host,
          port: params.port,
          pathWithQuery: '/ws?userId=mfx_telemetry',
          agentToken: params.agentToken,
          timeoutMs: 6000,
          openSocket: (h, p, t) => openCloudflareByteSocket(h, p, t),
          onOpen: (sendText) => {
            sendText(openPayload);
          },
          onMessage: (text, sendText, finish) => {
            try {
              const msg = JSON.parse(text);
              if (msg?.terminalId !== terminalId) return;
              if (msg.type === 'terminal:ready' && !sentCmd) {
                sentCmd = true;
                setTimeout(() => {
                  sendText(inputPayload);
                }, 80);
              } else if (msg.type === 'terminal:data' && typeof msg.data === 'string') {
                outputBuf += msg.data;
                const parsed = extractTelemetryFromTerminalOutput(outputBuf);
                if (parsed) {
                  result = parsed;
                  sendText(closePayload);
                  finish();
                }
              } else if (msg.type === 'terminal:error' || msg.type === 'terminal:exit') {
                result = extractTelemetryFromTerminalOutput(outputBuf);
                finish();
              }
            } catch {
              // ignore
            }
          },
        });
      }
    } catch {
      result = null;
    }

    if (remoteTelemetryCache.size >= 150) {
      const oldest = remoteTelemetryCache.keys().next().value;
      if (oldest) remoteTelemetryCache.delete(oldest);
    }
    const ts = Date.now();
    if (result) {
      remoteTelemetryCache.set(cacheKey, {
        telemetry: result,
        expiresAtMs: ts + REMOTE_TELEM_TTL_MS,
        staleAtMs: ts + 180_000,
      });
    } else if (!cached?.telemetry || cached.staleAtMs <= ts) {
      remoteTelemetryCache.set(cacheKey, {
        telemetry: null,
        expiresAtMs: ts + REMOTE_TELEM_FAIL_TTL_MS,
        staleAtMs: ts + REMOTE_TELEM_FAIL_TTL_MS,
      });
    }
    return result ? { ...result } : cached?.staleAtMs && cached.staleAtMs > ts && cached.telemetry ? { ...cached.telemetry } : null;
  })();

  inflightTelemetryProbes.set(cacheKey, run);
  try {
    return await run;
  } finally {
    inflightTelemetryProbes.delete(cacheKey);
  }
}

function attachLatencyAndHostInfo(
  statusObj: any,
  hostInfo: VpsHostNetworkInfo | null,
  latencyMs: number | null,
  fallbackTelemetry?: VpsSystemTelemetry | null
): any {
  if (!statusObj || typeof statusObj !== 'object') return statusObj;
  const mergedHostInfo: VpsHostNetworkInfo | null = hostInfo
    ? {
        ...hostInfo,
        ...(latencyMs !== null ? { latencyMs } : {}),
      }
    : latencyMs !== null
      ? { ip: '', latencyMs, fetchedAtMs: Date.now() }
      : null;
  const effectiveTelemetry = statusObj.systemTelemetry ?? fallbackTelemetry ?? undefined;
  const effectiveWorkerFirstStarted =
    statusObj.workerFirstStartedAtMs ?? effectiveTelemetry?.workerFirstStartedAtMs ?? undefined;
  return {
    ...statusObj,
    ...(latencyMs !== null ? { latencyMs } : {}),
    ...(mergedHostInfo ? { hostInfo: mergedHostInfo } : {}),
    ...(effectiveTelemetry ? { systemTelemetry: effectiveTelemetry } : {}),
    ...(effectiveWorkerFirstStarted ? { workerFirstStartedAtMs: effectiveWorkerFirstStarted } : {}),
  };
}

const WORKER_NODE_BUILTINS = new Set([
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console',
  'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain',
  'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net',
  'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring',
  'readline', 'repl', 'sqlite', 'stream', 'string_decoder', 'sys', 'timers',
  'tls', 'trace_events', 'tty', 'url', 'util', 'v8', 'vm', 'wasi',
  'worker_threads', 'zlib',
]);
const WORKER_OPTIONAL_MODULES = new Set(['bufferutil', 'utf-8-validate', 'supports-color']);

function validateVpsWorkerBundleBytes(bytes: Uint8Array, expectedVersion: number): string[] {
  const errors: string[] = [];
  if (!bytes || bytes.byteLength < 10_000) {
    errors.push(`Ukuran bundle vps-worker.cjs terlalu kecil (${bytes?.byteLength || 0} bytes).`);
    return errors;
  }
  const code = new TextDecoder().decode(bytes);
  if (code.trimStart().startsWith('<')) {
    errors.push('Bundle vps-worker.cjs berisi HTML, bukan JavaScript CommonJS.');
    return errors;
  }
  if (expectedVersion > 0 && !code.includes(`MASTERFX_VPS_WORKER_BUILD_VERSION=${expectedVersion}`)) {
    errors.push(`Versi bundle tidak cocok (perlu v${expectedVersion}).`);
  }
  if (/\brequireFunc\s*\(/.test(code)) {
    errors.push('Masih ada pemanggilan dynamic requireFunc(...) yang belum dibundel (mis. ws/SignalR).');
  }
  const reqRe = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  const missingExternals = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = reqRe.exec(code)) !== null) {
    const modName = m[1];
    const clean = modName.startsWith('node:') ? modName.slice(5) : modName;
    const base = clean.split('/')[0];
    if (WORKER_NODE_BUILTINS.has(clean) || WORKER_NODE_BUILTINS.has(base)) continue;
    if (WORKER_OPTIONAL_MODULES.has(modName)) continue;
    missingExternals.add(modName);
  }
  if (missingExternals.size > 0) {
    errors.push(`External module belum terbundel: ${Array.from(missingExternals).sort().join(', ')}`);
  }
  if (!code.includes('WebSocketServer')) {
    errors.push('Modul "ws" (WebSocketServer) tidak terdeteksi di dalam bundle worker.');
  }
  return errors;
}

async function ensureVpsWorkerBundle(req: Request, env?: Env): Promise<Uint8Array> {
  if (!isNodeRuntime()) {
    const assetUrl = new URL('/vps-worker.cjs', req.url).toString();
    let res: Response | null = null;
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      res = await env.ASSETS.fetch(new Request(assetUrl, { method: 'GET' })).catch(() => null);
    }
    if (!res || !res.ok) {
      res = await fetch(assetUrl, { method: 'GET', signal: AbortSignal.timeout(10_000) }).catch(() => null);
    }
    if (!res || !res.ok) {
      throw new Error(
        'Bundle worker VPS (/vps-worker.cjs) tidak ditemukan di aset deploy Cloudflare Workers. Pastikan proses build selesai sebelum deploy.'
      );
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const bundleErrors = validateVpsWorkerBundleBytes(bytes, EXPECTED_VPS_WORKER_BUILD_VERSION);
    if (bundleErrors.length > 0) {
      throw new Error(`Bundle worker VPS (/vps-worker.cjs) tidak valid: ${bundleErrors.join(' | ')}`);
    }
    return bytes;
  }

  const fs = await import(/* @vite-ignore */ 'node:fs/promises');
  const path = await import(/* @vite-ignore */ 'node:path');
  const distPath = path.join(process.cwd(), 'dist', 'vps-worker.cjs');
  const entryPath = path.join(process.cwd(), 'src', 'backend', 'vpsWorkerEntry.ts');
  const watchDirs = [
    path.join(process.cwd(), 'src', 'backend', 'vps'),
    path.join(process.cwd(), 'src', 'backend', 'services'),
    path.join(process.cwd(), 'src', 'utils'),
  ];
  const sharedSourcePaths = [
    path.join(process.cwd(), 'src', 'backend', 'routes', 'journal.ts'),
    path.join(process.cwd(), 'src', 'services', 'autoSignalEngine.ts'),
    path.join(process.cwd(), 'src', 'services', 'unifiedTradeReconciliation.ts'),
    path.join(process.cwd(), 'src', 'services', 'basketTakeProfit.ts'),
    path.join(process.cwd(), 'src', 'services', 'botOrderMatcher.ts'),
    path.join(process.cwd(), 'src', 'services', 'smcMtfEngine.ts'),
    path.join(process.cwd(), 'src', 'services', 'patternEngine.ts'),
    path.join(process.cwd(), 'src', 'constants', 'symbols.ts'),
    path.join(process.cwd(), 'src', 'types.ts'),
  ];

  let shouldRebuild = false;
  try {
    const [distStat, entryStat, ...sharedStats] = await Promise.all([
      fs.stat(distPath).catch(() => null),
      fs.stat(entryPath).catch(() => null),
      ...sharedSourcePaths.map((p) => fs.stat(p).catch(() => null)),
    ]);
    if (
      !distStat ||
      (entryStat && entryStat.mtimeMs > distStat.mtimeMs) ||
      sharedStats.some((st) => st && st.mtimeMs > distStat.mtimeMs)
    ) {
      shouldRebuild = true;
    } else if (distStat) {
      for (const dir of watchDirs) {
        const files = await fs.readdir(dir).catch(() => [] as string[]);
        for (const f of files) {
          if (!f.endsWith('.ts')) continue;
          const st = await fs.stat(path.join(dir, f)).catch(() => null);
          if (st && st.mtimeMs > distStat.mtimeMs) {
            shouldRebuild = true;
            break;
          }
        }
        if (shouldRebuild) break;
      }
    }
    if (!shouldRebuild && distStat) {
      const existingBytes = new Uint8Array(await fs.readFile(distPath));
      const existingErrors = validateVpsWorkerBundleBytes(existingBytes, EXPECTED_VPS_WORKER_BUILD_VERSION);
      if (existingErrors.length === 0) {
        return existingBytes;
      }
      shouldRebuild = true;
    }
  } catch {
    shouldRebuild = true;
  }

  // Rebuild self-contained worker bundle with esbuild + SignalR dynamic-require patch
  const esbuild = await loadNodeOnlyPackage(['es', 'build']);
  await fs.mkdir(path.dirname(distPath), { recursive: true });
  const bannerJs = [
    `/* MASTERFX_VPS_WORKER_BUILD_VERSION=${EXPECTED_VPS_WORKER_BUILD_VERSION} */`,
    'if (typeof process !== "undefined" && process.env) {',
    '  if (!process.env.WS_NO_BUFFER_UTIL) process.env.WS_NO_BUFFER_UTIL = "1";',
    '  if (!process.env.WS_NO_UTF_8_VALIDATE) process.env.WS_NO_UTF_8_VALIDATE = "1";',
    '}',
  ].join('\n');

  const signalrSelfContainedPlugin = {
    name: 'masterfx-signalr-self-contained',
    setup(build: any) {
      build.onLoad(
        { filter: /[\\/]@microsoft[\\/]signalr[\\/]dist[\\/](?:cjs|esm)[\\/]HttpConnection\.js$/ },
        async (args: any) => {
          let contents = await fs.readFile(args.path, 'utf8');
          contents = contents
            .replace(
              /const\s+requireFunc\s*=\s*typeof\s+__webpack_require__\s*===\s*"function"\s*\?\s*__non_webpack_require__\s*:\s*require\s*;\s*/g,
              ''
            )
            .replace(/requireFunc\("ws"\)/g, 'require("ws")')
            .replace(/requireFunc\("eventsource"\)/g, 'undefined');
          return { contents, loader: 'js' };
        }
      );
      build.onLoad(
        { filter: /[\\/]@microsoft[\\/]signalr[\\/]dist[\\/](?:cjs|esm)[\\/]FetchHttpClient\.js$/ },
        async (args: any) => {
          let contents = await fs.readFile(args.path, 'utf8');
          contents = contents
            .replace(
              /if\s*\(\s*typeof\s+fetch\s*===\s*"undefined"\s*\|\|\s*Utils_1\.Platform\.isNode\s*\)\s*\{[\s\S]*?this\._fetchType\s*=\s*requireFunc\("fetch-cookie"\)\(this\._fetchType,\s*this\._jar\);\s*\}/g,
              'if (typeof fetch === "undefined") { throw new Error("Global fetch() is required in Node.js >= 20 runtime"); }'
            )
            .replace(
              /if\s*\(\s*typeof\s+AbortController\s*===\s*"undefined"\s*\)\s*\{[\s\S]*?this\._abortControllerType\s*=\s*requireFunc\("abort-controller"\);\s*\}/g,
              'if (typeof AbortController === "undefined") { throw new Error("Global AbortController is required in Node.js >= 20 runtime"); }'
            )
            .replace(/requireFunc\("tough-cookie"\)/g, '({ CookieJar: class {} })')
            .replace(/requireFunc\("node-fetch"\)/g, 'globalThis.fetch')
            .replace(/requireFunc\("fetch-cookie"\)/g, '((f) => f)')
            .replace(/requireFunc\("abort-controller"\)/g, 'globalThis.AbortController');
          return { contents, loader: 'js' };
        }
      );
    },
  };

  await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: distPath,
    banner: { js: bannerJs },
    plugins: [signalrSelfContainedPlugin],
    logLevel: 'silent',
  });

  const builtBytes = new Uint8Array(await fs.readFile(distPath));
  const checkErrors = validateVpsWorkerBundleBytes(builtBytes, EXPECTED_VPS_WORKER_BUILD_VERSION);
  if (checkErrors.length > 0) {
    throw new Error(`Verifikasi build vps-worker.cjs gagal: ${checkErrors.join(' | ')}`);
  }
  return builtBytes;
}

interface VpsSshSession {
  exec(cmd: string, timeoutMs?: number): Promise<{ code: number; stdout: string; stderr: string }>;
  writeFile(remotePath: string, data: Uint8Array | string, mode?: number): Promise<void>;
  readFile(remotePath: string): Promise<string | null>;
  close(): Promise<void>;
}

function mapSshConnectError(hostname: string, port: number, err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/authentication|auth/i.test(msg)) {
    return new Error('Username atau Password SSH VPS ditolak. Periksa kembali kredensial SSH Anda.');
  }
  if (/ECONNREFUSED|connection refused/i.test(msg)) {
    return new Error(
      `Koneksi SSH ke ${hostname}:${port} ditolak oleh VPS. Pastikan Port SSH benar dan layanan SSH aktif.`
    );
  }
  if (/HTTP-based service|proxy request failed/i.test(msg)) {
    return new Error(
      `IP VPS (${hostname}:${port}) tidak dapat dijangkau dari Cloudflare Workers. Pastikan IP publik aktif, bukan IP lokal/Cloudflare proxy, dan firewall VPS membuka port SSH ${port}.`
    );
  }
  if (/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|no answer within|timed out|timeout/i.test(msg)) {
    return new Error(
      `Koneksi SSH ke ${hostname}:${port} melebihi batas waktu. Periksa IP Publik, Port SSH, dan firewall VPS.`
    );
  }
  return new Error(`Gagal terhubung via SSH: ${msg}`);
}

async function openCloudflareByteSocket(
  hostname: string,
  port: number,
  timeoutMs = 16_000
): Promise<{
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close: () => Promise<void>;
}> {
  const connect = await getCloudflareSocketConnector();
  const socket = connect({ hostname, port }, { allowHalfOpen: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      socket.opened,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          void socket.close().catch(() => {});
          reject(new Error(`no answer within ${timeoutMs} ms`));
        }, timeoutMs);
      }),
    ]);
    return {
      readable: socket.readable,
      writable: socket.writable,
      close: () => socket.close().catch(() => {}),
    };
  } catch (err) {
    await socket.close().catch(() => {});
    throw err;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function connectSshNode(params: {
  host: string;
  port: number;
  username: string;
  password: string;
}): Promise<VpsSshSession> {
  const conn = await new Promise<any>(async (resolve, reject) => {
    try {
      const ssh2Mod = await loadNodeOnlyPackage(['ssh', '2']);
      const Client = ssh2Mod.Client;
      const client = new Client();
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            client.end();
          } catch {
            // ignore
          }
          reject(new Error('Koneksi SSH ke VPS melebihi batas waktu. Periksa IP Publik dan Port SSH.'));
        }
      }, 18_000);

      client.on('ready', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(client);
        }
      });

      client.on('error', (err: any) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(mapSshConnectError(params.host, params.port, err));
        }
      });

      client.connect({
        host: params.host,
        port: params.port,
        username: params.username,
        password: params.password,
        readyTimeout: 16_000,
      });
    } catch (err) {
      reject(mapSshConnectError(params.host, params.port, err));
    }
  });

  let cachedSftp: any = null;
  const getSftp = (): Promise<any> => {
    if (cachedSftp) return Promise.resolve(cachedSftp);
    return new Promise((resolve, reject) => {
      conn.sftp((err: any, sftp: any) => {
        if (err) reject(err);
        else {
          cachedSftp = sftp;
          resolve(sftp);
        }
      });
    });
  };

  return {
    exec(cmd: string, timeoutMs = 120_000) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new Error(`Timeout menjalankan perintah di VPS (${Math.round(timeoutMs / 1000)}s)`));
          }
        }, timeoutMs);

        conn.exec(cmd, (err: any, stream: any) => {
          if (err) {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              reject(err);
            }
            return;
          }
          let stdout = '';
          let stderr = '';
          stream.on('data', (d: Uint8Array) => {
            if (stdout.length < 32_000) stdout += Buffer.from(d).toString('utf8');
          });
          stream.stderr.on('data', (d: Uint8Array) => {
            if (stderr.length < 32_000) stderr += Buffer.from(d).toString('utf8');
          });
          stream.on('close', (code: number) => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              resolve({ code: typeof code === 'number' ? code : 0, stdout, stderr });
            }
          });
        });
      });
    },
    async writeFile(remotePath: string, data: Uint8Array | string, mode = 0o600) {
      const sftp = await getSftp();
      const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const done = (err?: Error) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve();
        };
        const stream = sftp.createWriteStream(remotePath, { mode });
        stream.on('error', (err: Error) => done(err));
        stream.on('close', () => done());
        stream.end(payload);
      });
    },
    async readFile(remotePath: string) {
      const sftp = await getSftp();
      return await new Promise<string | null>((resolve) => {
        sftp.readFile(remotePath, (err: any, buf: Buffer) => {
          if (err || !buf) resolve(null);
          else resolve(buf.toString('utf8'));
        });
      });
    },
    async close() {
      try {
        conn.end();
      } catch {
        // ignore
      }
    },
  };
}

async function connectSshCloudflare(params: {
  host: string;
  port: number;
  username: string;
  password: string;
}): Promise<VpsSshSession> {
  let socket;
  try {
    socket = await openCloudflareByteSocket(params.host, params.port, 16_000);
  } catch (err) {
    throw mapSshConnectError(params.host, params.port, err);
  }

  let client;
  try {
    client = await SshClient.connect({
      socket,
      username: params.username,
      auth: [
        { kind: 'password', password: params.password },
        {
          kind: 'keyboardInteractive',
          respond: ({ prompts }) => prompts.map(() => params.password),
        },
      ],
      verifyHostKey: async () => true,
      timeoutMs: 25_000,
    });
  } catch (err) {
    throw mapSshConnectError(params.host, params.port, err);
  }

  let sftpSession: Awaited<ReturnType<typeof client.sftp>> | null = null;
  const getSftp = async () => {
    if (!sftpSession) {
      sftpSession = await client.sftp();
    }
    return sftpSession;
  };

  return {
    async exec(cmd: string, timeoutMs = 120_000) {
      const res = await client.exec(cmd, {
        maxOutputBytes: 64_000,
        signal: AbortSignal.timeout(timeoutMs),
      });
      return {
        code: typeof res.exitStatus === 'number' ? res.exitStatus : 0,
        stdout: res.stdout || '',
        stderr: res.stderr || '',
      };
    },
    async writeFile(remotePath: string, data: Uint8Array | string, mode = 0o600) {
      const sftp = await getSftp();
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      await sftp.put(remotePath, bytes, { permissions: mode });
    },
    async readFile(remotePath: string) {
      const sftp = await getSftp();
      try {
        const bytes = await sftp.get(remotePath, 8 * 1024 * 1024);
        return new TextDecoder().decode(bytes);
      } catch {
        return null;
      }
    },
    async close() {
      if (sftpSession) {
        await sftpSession.end().catch(() => {});
        sftpSession = null;
      }
      await client.close().catch(() => {});
    },
  };
}

function connectSsh(params: {
  host: string;
  port: number;
  username: string;
  password: string;
}): Promise<VpsSshSession> {
  if (isNodeRuntime()) {
    return connectSshNode(params);
  }
  return connectSshCloudflare(params);
}

function tryDecodeChunkedHttpBody(rawBytes: Uint8Array): { complete: boolean; body: Uint8Array } {
  const out: Uint8Array[] = [];
  let pos = 0;
  while (pos < rawBytes.length) {
    let lineEnd = -1;
    for (let i = pos; i + 1 < rawBytes.length; i++) {
      if (rawBytes[i] === 13 && rawBytes[i + 1] === 10) {
        lineEnd = i;
        break;
      }
    }
    if (lineEnd === -1) {
      return { complete: false, body: concatUint8Arrays(out) };
    }
    const sizeLine = new TextDecoder().decode(rawBytes.subarray(pos, lineEnd)).split(';')[0].trim();
    const chunkSize = parseInt(sizeLine, 16);
    if (!Number.isFinite(chunkSize) || chunkSize < 0) {
      return { complete: false, body: concatUint8Arrays(out) };
    }
    if (chunkSize === 0) {
      const restStart = lineEnd + 2;
      if (restStart + 1 < rawBytes.length && rawBytes[restStart] === 13 && rawBytes[restStart + 1] === 10) {
        return { complete: true, body: concatUint8Arrays(out) };
      }
      for (let i = restStart; i + 3 < rawBytes.length; i++) {
        if (rawBytes[i] === 13 && rawBytes[i + 1] === 10 && rawBytes[i + 2] === 13 && rawBytes[i + 3] === 10) {
          return { complete: true, body: concatUint8Arrays(out) };
        }
      }
      return { complete: false, body: concatUint8Arrays(out) };
    }
    const dataStart = lineEnd + 2;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd + 2 > rawBytes.length) {
      return { complete: false, body: concatUint8Arrays(out) };
    }
    out.push(rawBytes.subarray(dataStart, dataEnd));
    pos = dataEnd + 2;
  }
  return { complete: false, body: concatUint8Arrays(out) };
}

function findHttpHeaderEnd(raw: Uint8Array): { index: number; sepLen: number } | null {
  for (let i = 0; i + 3 < raw.length; i++) {
    if (raw[i] === 13 && raw[i + 1] === 10 && raw[i + 2] === 13 && raw[i + 3] === 10) {
      return { index: i, sepLen: 4 };
    }
  }
  return null;
}

async function cloudflareHttpRequest(params: {
  host: string;
  port: number;
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  agentToken: string;
  body?: string;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number; text: string }> {
  const socket = await openCloudflareByteSocket(params.host, params.port, Math.min(params.timeoutMs, 8000));
  const deadlineAt = Date.now() + params.timeoutMs;
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();

  try {
    const bodyBytes = params.body !== undefined ? new TextEncoder().encode(params.body) : null;
    const headers = [
      `${params.method} ${params.path} HTTP/1.1`,
      `Host: ${params.host}:${params.port}`,
      `Authorization: Bearer ${params.agentToken}`,
      'Accept: application/json',
      'Connection: close',
    ];
    if (bodyBytes) {
      headers.push('Content-Type: application/json');
      headers.push(`Content-Length: ${bodyBytes.byteLength}`);
    }
    const reqHead = new TextEncoder().encode(`${headers.join('\r\n')}\r\n\r\n`);
    await writer.write(bodyBytes ? concatUint8Arrays([reqHead, bodyBytes]) : reqHead);
    // Do NOT call writer.close() here: on allowHalfOpen=false Cloudflare sockets, closing writable closes readable immediately.
    writer.releaseLock();

    const chunks: Uint8Array[] = [];
    let raw: Uint8Array = new Uint8Array(0);
    let parsedMeta: {
      headerEnd: number;
      sepLen: number;
      status: number;
      isChunked: boolean;
      contentLength: number | null;
    } | null = null;
    let finalBodyRaw: Uint8Array | null = null;

    while (true) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        throw new Error('Timeout menunggu respons HTTP dari agen VPS.');
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const readResult = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Timeout menunggu respons HTTP dari agen VPS.')), remainingMs);
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });

      if (readResult.value && readResult.value.byteLength > 0) {
        chunks.push(readResult.value);
        raw = concatUint8Arrays(chunks);

        if (!parsedMeta) {
          const found = findHttpHeaderEnd(raw);
          if (found) {
            const headerText = new TextDecoder().decode(raw.subarray(0, found.index));
            const lines = headerText.split('\r\n');
            const statusMatch = lines[0]?.match(/^HTTP\/\d+(?:\.\d+)?\s+(\d{3})/);
            const status = statusMatch ? Number(statusMatch[1]) : 502;
            const headerMap = new Map<string, string>();
            for (let i = 1; i < lines.length; i++) {
              const sep = lines[i].indexOf(':');
              if (sep > 0) {
                headerMap.set(lines[i].slice(0, sep).trim().toLowerCase(), lines[i].slice(sep + 1).trim());
              }
            }
            const te = (headerMap.get('transfer-encoding') || '').toLowerCase();
            const clHeader = headerMap.get('content-length');
            const clNum = clHeader !== undefined ? Number(clHeader) : NaN;
            parsedMeta = {
              headerEnd: found.index,
              sepLen: found.sepLen,
              status,
              isChunked: te.includes('chunked'),
              contentLength: Number.isFinite(clNum) && clNum >= 0 ? clNum : null,
            };
          }
        }

        if (parsedMeta) {
          const bodySlice = raw.subarray(parsedMeta.headerEnd + parsedMeta.sepLen);
          if (parsedMeta.contentLength !== null && bodySlice.byteLength >= parsedMeta.contentLength) {
            finalBodyRaw = bodySlice.subarray(0, parsedMeta.contentLength);
            break;
          }
          if (parsedMeta.isChunked) {
            const decoded = tryDecodeChunkedHttpBody(bodySlice);
            if (decoded.complete) {
              finalBodyRaw = decoded.body;
              break;
            }
          }
        }
      }

      if (readResult.done) {
        break;
      }
    }

    if (!parsedMeta) {
      if (raw.byteLength === 0) {
        throw new Error('ECONNREFUSED: Agen VPS menutup koneksi sebelum mengirim respons.');
      }
      throw new Error('Respons HTTP agen VPS tidak lengkap.');
    }

    if (!finalBodyRaw) {
      const bodySlice = raw.subarray(parsedMeta.headerEnd + parsedMeta.sepLen);
      finalBodyRaw = parsedMeta.isChunked ? tryDecodeChunkedHttpBody(bodySlice).body : bodySlice;
    }

    return {
      ok: parsedMeta.status >= 200 && parsedMeta.status < 300,
      status: parsedMeta.status,
      text: new TextDecoder().decode(finalBodyRaw),
    };
  } finally {
    try {
      writer.releaseLock();
    } catch {
      // already released
    }
    await reader.cancel().catch(() => {});
    await socket.close().catch(() => {});
  }
}

async function vpsAgentHttpRequest(params: {
  host: string;
  port: number;
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  agentToken: string;
  body?: string;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number; text: string }> {
  if (isNodeRuntime()) {
    const hasBody = params.method !== 'GET' && params.body !== undefined;
    const res = await fetch(`http://${params.host}:${params.port}${params.path}`, {
      method: params.method,
      headers: {
        Authorization: `Bearer ${params.agentToken}`,
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      body: hasBody ? params.body : undefined,
      signal: AbortSignal.timeout(params.timeoutMs),
    });
    return {
      ok: res.ok,
      status: res.status,
      text: await res.text(),
    };
  }
  return cloudflareHttpRequest(params);
}

export function resolveDefaultVpsFromEnv(
  env?: Env
): { host: string; port: number; token: string } | null {
  const host = String(
    env?.DEFAULT_VPS_HOST ?? (typeof process !== 'undefined' ? process.env?.DEFAULT_VPS_HOST : '') ?? ''
  ).trim();
  const token = String(
    env?.DEFAULT_VPS_TOKEN ?? (typeof process !== 'undefined' ? process.env?.DEFAULT_VPS_TOKEN : '') ?? ''
  ).trim();
  if (!host || !token) return null;
  const rawPort =
    env?.DEFAULT_VPS_PORT ?? (typeof process !== 'undefined' ? process.env?.DEFAULT_VPS_PORT : '') ?? DEFAULT_AGENT_PORT;
  const parsedPort = Number(rawPort);
  const port = Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535 ? parsedPort : DEFAULT_AGENT_PORT;
  return { host, port, token };
}

export async function forwardCommunityEventToRemoteVps(
  evt: any,
  req: Request,
  env?: Env
): Promise<boolean> {
  const headerHost = (req.headers.get('x-vps-host') || '').trim();
  const headerToken = (req.headers.get('x-vps-token') || '').trim();
  const headerPort = Number(req.headers.get('x-vps-port') || DEFAULT_AGENT_PORT);
  const envTarget = resolveDefaultVpsFromEnv(env);

  const rawHost = headerHost || envTarget?.host || '';
  const rawToken = headerHost ? headerToken : envTarget?.token || '';
  const agentPort = headerHost
    ? Number.isInteger(headerPort) && headerPort >= 1024 && headerPort <= 65535
      ? headerPort
      : DEFAULT_AGENT_PORT
    : envTarget?.port || DEFAULT_AGENT_PORT;

  if (!rawHost || !rawToken) return false;
  const hostCheck = await validatePublicTargetHost(rawHost);
  if (!hostCheck.ok) return false;

  try {
    const res = await vpsAgentHttpRequest({
      host: hostCheck.host,
      port: agentPort,
      path: '/api/notifications/community-event',
      method: 'POST',
      agentToken: rawToken,
      body: JSON.stringify(evt),
      timeoutMs: 5000,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function proxyToRemoteVps(params: {
  req: Request;
  url: URL;
  targetPath: string;
  forwardMethod: 'GET' | 'POST' | 'PUT' | 'DELETE';
  parsedBody?: Record<string, any> | null;
  timeoutMs?: number;
  env?: Env;
}): Promise<Response | null> {
  const bodyObj =
    params.parsedBody && typeof params.parsedBody === 'object' ? params.parsedBody : null;
  const profileObj =
    bodyObj?.vpsProfile && typeof bodyObj.vpsProfile === 'object' ? bodyObj.vpsProfile : null;

  const explicitHost = String(
    bodyObj?.host ??
      profileObj?.host ??
      params.req.headers.get('x-vps-host') ??
      ''
  ).trim();

  const defaultVps = !explicitHost && !getCloudVpsOrchestrator() ? resolveDefaultVpsFromEnv(params.env) : null;
  const usingDefaultVps = Boolean(!explicitHost && defaultVps);
  const rawHost = explicitHost || defaultVps?.host || '';
  if (!rawHost) {
    return null;
  }

  const rawPort = usingDefaultVps
    ? defaultVps!.port
    : bodyObj?.agentPort ??
        profileObj?.agentPort ??
        params.req.headers.get('x-vps-port') ??
        DEFAULT_AGENT_PORT;
  const rawToken = usingDefaultVps
    ? defaultVps!.token
    : String(
        bodyObj?.agentToken ??
          profileObj?.agentToken ??
          params.req.headers.get('x-vps-token') ??
          ''
      ).trim();

  const hostCheck = await validatePublicTargetHost(rawHost);
  if (!hostCheck.ok) {
    return jsonResponse({ success: false, error: hostCheck.error }, 400, 'no-store');
  }
  const agentPort = Number(rawPort);
  if (!Number.isInteger(agentPort) || agentPort < 1024 || agentPort > 65535) {
    return jsonResponse({ success: false, error: 'Port Agen VPS tidak valid.' }, 400, 'no-store');
  }
  if (!rawToken) {
    return jsonResponse({ success: false, error: 'Token Agen VPS wajib diisi.' }, 400, 'no-store');
  }

  let forwardPath = `${params.targetPath}${params.url.search}`;
  const queryUserId = params.url.searchParams.get('userId') || '';
  const bodyUserId = typeof bodyObj?.userId === 'string' ? bodyObj.userId.trim() : '';
  const headerUserId = (params.req.headers.get('x-vps-userid') || '').trim();
  const effectiveUserId = bodyUserId || queryUserId || headerUserId;
  if (effectiveUserId && !params.url.searchParams.has('userId')) {
    const sep = forwardPath.includes('?') ? '&' : '?';
    forwardPath = `${forwardPath}${sep}userId=${encodeURIComponent(effectiveUserId)}`;
  }

  let forwardBody: string | undefined;
  if (params.forwardMethod !== 'GET' && bodyObj) {
    if (bodyObj.payload !== undefined && typeof bodyObj.payload === 'object') {
      forwardBody = JSON.stringify(bodyObj.payload);
    } else {
      const cleaned: Record<string, any> = { ...bodyObj };
      delete cleaned.host;
      delete cleaned.agentPort;
      delete cleaned.agentToken;
      delete cleaned.vpsProfile;
      forwardBody = JSON.stringify(cleaned);
    }
  }

  try {
    const res = await vpsAgentHttpRequest({
      host: hostCheck.host,
      port: agentPort,
      path: forwardPath,
      method: params.forwardMethod,
      agentToken: rawToken,
      body: forwardBody,
      timeoutMs: params.timeoutMs ?? 8000,
    });

    let parsed: any = null;
    try {
      parsed = JSON.parse(res.text);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      if (
        res.status === 404 &&
        (params.targetPath.startsWith('/api/push/') || params.targetPath.startsWith('/api/notifications'))
      ) {
        return jsonResponse(
          {
            success: false,
            error:
              'Worker VPS Anda versi lama dan belum memiliki fitur Push Notifikasi. Silakan hubungkan ulang VPS via SSH di menu VPS untuk memperbarui worker otomatis.',
          },
          426,
          'no-store'
        );
      }
      if (res.status === 404 && params.targetPath.startsWith('/api/vps/terminal/')) {
        return jsonResponse(
          {
            success: false,
            error:
              'Worker VPS Anda masih versi lama dan belum mendukung Terminal PTY. Silakan putus lalu hubungkan ulang VPS via SSH di menu Kelola Server VPS untuk memperbarui worker otomatis.',
          },
          426,
          'no-store'
        );
      }
      return jsonResponse(
        {
          success: false,
          error:
            parsed?.error ||
            (res.status === 401
              ? 'Token Agen VPS tidak cocok.'
              : `VPS merespons status ${res.status}`),
        },
        res.status,
        'no-store'
      );
    }

    return jsonResponse(
      parsed ?? { success: true },
      200,
      'no-store'
    );
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    return jsonResponse(
      {
        success: false,
        error:
          /timeout|abort|ECONNREFUSED|ENOTFOUND|fetch failed|refused|proxy request failed|no answer within/i.test(msg)
            ? `Port Agen VPS (${agentPort}) belum dapat diakses dari server. Pastikan layanan masterfx-autotrade aktif di VPS.`
            : msg || 'Gagal menghubungi VPS.',
      },
      502,
      'no-store'
    );
  }
}

/**
 * POST /api/vps/provision
 * Connects via SSH once, installs Node 22 if missing, uploads standalone worker + initial state,
 * starts systemd service `masterfx-autotrade`, and returns agentToken (never stores or returns SSH password).
 * Works on both Node.js and Cloudflare Workers.
 */
export async function handleVpsProvision(req: Request, env?: Env): Promise<Response> {
  let session: VpsSshSession | null = null;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const hostCheck = await validatePublicTargetHost(String(body.host || ''));
    if (!hostCheck.ok) {
      return jsonResponse({ success: false, error: hostCheck.error }, 400, 'no-store');
    }

    const sshPort = Number(body.sshPort ?? body.port ?? 22);
    if (!Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535) {
      return jsonResponse({ success: false, error: 'Port SSH harus antara 1 sampai 65535.' }, 400, 'no-store');
    }

    const username = String(body.username || '').trim();
    if (!SAFE_USERNAME_RE.test(username)) {
      return jsonResponse({ success: false, error: 'Username SSH tidak valid.' }, 400, 'no-store');
    }

    const password = String(body.password || '');
    if (!password) {
      return jsonResponse({ success: false, error: 'Password SSH wajib diisi.' }, 400, 'no-store');
    }

    const agentPort = Number(body.agentPort ?? DEFAULT_AGENT_PORT);
    if (!Number.isInteger(agentPort) || agentPort < 1024 || agentPort > 65535) {
      return jsonResponse({ success: false, error: 'Port Agen VPS harus antara 1024 sampai 65535.' }, 400, 'no-store');
    }

    const syncPayload = (body.syncPayload || {}) as Partial<VpsSyncPayload>;
    const workerBundle = await ensureVpsWorkerBundle(req, env);

    session = await connectSsh({
      host: hostCheck.host,
      port: sshPort,
      username,
      password,
    });

    // 1. Check Node.js >= 20 and curl on VPS; install Node 22 LTS if needed (root/sudo)
    const nodeCheck = await session.exec(
      `node -e "const v=parseInt(process.versions.node.split('.')[0],10); console.log(v>=20?'OK':'OLD')" 2>/dev/null || echo "MISSING"`,
      15_000
    );

    if (!nodeCheck.stdout.includes('OK')) {
      if (username !== 'root') {
        const sudoCheck = await session.exec('sudo -n true 2>/dev/null && echo SUDO_OK || echo NO_SUDO', 8000);
        if (!sudoCheck.stdout.includes('SUDO_OK')) {
          return jsonResponse(
            {
              success: false,
              error: 'Node.js >= 20 belum terpasang di VPS dan user SSH bukan root. Gunakan user root agar pemasangan otomatis berjalan.',
            },
            400,
            'no-store'
          );
        }
      }
      const prefix = username === 'root' ? '' : 'sudo -n ';
      const installNodeCmd = [
        `${prefix}apt-get update -y`,
        `${prefix}apt-get install -y curl ca-certificates gnupg`,
        `curl -fsSL https://deb.nodesource.com/setup_22.x | ${prefix}bash -`,
        `${prefix}apt-get install -y nodejs`,
      ].join(' && ');

      const installOut = await session.exec(
        `DEBIAN_FRONTEND=noninteractive bash -lc '${installNodeCmd}'`,
        180_000
      );
      if (installOut.code !== 0) {
        return jsonResponse(
          {
            success: false,
            error: `Gagal memasang Node.js 22 di VPS: ${(installOut.stderr || installOut.stdout).slice(0, 200)}`,
          },
          500,
          'no-store'
        );
      }
    }

    // 2. Ensure install directory exists (system-wide for root or sudo)
    const isRoot = username === 'root';
    const hasSudo =
      isRoot ||
      (await session.exec('sudo -n true 2>/dev/null && echo OK || echo NO', 5000)).stdout.includes('OK');
    if (!hasSudo) {
      return jsonResponse(
        {
          success: false,
          error: 'Gunakan username root (atau akun dengan akses sudo) untuk mendaftarkan layanan VPS 24/7.',
        },
        400,
        'no-store'
      );
    }

    const prepDirCmd = isRoot
      ? `mkdir -p ${INSTALL_DIR} && chmod 700 ${INSTALL_DIR}`
      : `sudo -n mkdir -p ${INSTALL_DIR} && sudo -n chown ${username}:${username} ${INSTALL_DIR} && chmod 700 ${INSTALL_DIR}`;
    await session.exec(prepDirCmd, 10_000);

    // 3. Upload standalone CommonJS worker atomically via .tmp.cjs file + byte/syntax/bundle verification
    // (preserving state.json, .env, SQLite DB, agentToken, MT5 credentials, and order history)
    const tmpWorkerPath = `${INSTALL_DIR}/vps-worker.tmp.cjs`;
    const activeWorkerPath = `${INSTALL_DIR}/vps-worker.cjs`;
    const expectedWorkerBytes = workerBundle.byteLength;
    const legacyBadTmpPath = `${INSTALL_DIR}/vps-worker.cjs.tmp`;

    // Remove stale broken temp files only (never touch active worker, state.json, .env, or SQLite DB)
    await session.exec(`rm -f ${legacyBadTmpPath} ${tmpWorkerPath}`, 5000).catch(() => {});

    console.info(
      `[vps-deploy] [upload] host=${hostCheck.host} target=${tmpWorkerPath} bytes=${expectedWorkerBytes} version=v${EXPECTED_VPS_WORKER_BUILD_VERSION}`
    );
    await session.writeFile(tmpWorkerPath, workerBundle, 0o700);

    // Ensure full upload finished before running CommonJS syntax validation
    const sizeCheckRes = await session.exec(
      `wc -c < ${tmpWorkerPath} 2>/dev/null || echo 0`,
      8000
    );
    const remoteBytes = Number((sizeCheckRes.stdout || '').trim().split(/\s+/)[0] || 0);
    if (!Number.isFinite(remoteBytes) || remoteBytes !== expectedWorkerBytes) {
      console.error(
        `[vps-deploy] [verify:size] FAILED host=${hostCheck.host} expected=${expectedWorkerBytes} actual=${remoteBytes}`
      );
      await session.exec(`rm -f ${tmpWorkerPath}`, 5000).catch(() => {});
      return jsonResponse(
        {
          success: false,
          error: `Upload worker VPS belum lengkap (${remoteBytes} / ${expectedWorkerBytes} bytes). Worker aktif sebelumnya tetap dipertahankan.`,
        },
        500,
        'no-store'
      );
    }
    console.info(
      `[vps-deploy] [upload] COMPLETE host=${hostCheck.host} verifiedBytes=${remoteBytes}`
    );

    // Strict CommonJS syntax check via node --check (never use import() on temp files)
    console.info(
      `[vps-deploy] [verify] host=${hostCheck.host} running node --check on ${tmpWorkerPath}`
    );
    const syntaxCheckRes = await session.exec(
      `node --check ${tmpWorkerPath} && echo SYNTAX_OK`,
      15_000
    );
    if (syntaxCheckRes.code !== 0 || !syntaxCheckRes.stdout.includes('SYNTAX_OK')) {
      const detail = (syntaxCheckRes.stderr || syntaxCheckRes.stdout || 'unknown syntax error').slice(0, 320);
      console.error(`[vps-deploy] [verify:syntax] FAILED host=${hostCheck.host} error=${detail}`);
      await session.exec(`rm -f ${tmpWorkerPath}`, 5000).catch(() => {});
      return jsonResponse(
        {
          success: false,
          error: `Bundle worker VPS gagal diverifikasi setelah unggah SSH (syntax): ${detail}. Worker aktif sebelumnya tetap dipertahankan.`,
        },
        500,
        'no-store'
      );
    }

    const contentCheckRes = await session.exec(
      `grep -q "MASTERFX_VPS_WORKER_BUILD_VERSION=${EXPECTED_VPS_WORKER_BUILD_VERSION}" ${tmpWorkerPath} && (grep -q "requireFunc(" ${tmpWorkerPath} && echo HAS_REQFUNC || echo CONTENT_OK) || echo MISSING_VERSION`,
      10_000
    );
    if (!contentCheckRes.stdout.includes('CONTENT_OK')) {
      const reason = contentCheckRes.stdout.includes('HAS_REQFUNC')
        ? 'masih ditemukan dynamic requireFunc(...) yang belum dibundel'
        : `stamp versi v${EXPECTED_VPS_WORKER_BUILD_VERSION} tidak ditemukan`;
      console.error(`[vps-deploy] [verify:content] FAILED host=${hostCheck.host} reason=${reason}`);
      await session.exec(`rm -f ${tmpWorkerPath}`, 5000).catch(() => {});
      return jsonResponse(
        {
          success: false,
          error: `Bundle worker VPS gagal diverifikasi setelah unggah SSH: ${reason}. Worker aktif sebelumnya tetap dipertahankan.`,
        },
        500,
        'no-store'
      );
    }
    console.info(
      `[vps-deploy] [verify] PASSED host=${hostCheck.host} syntax=ok version=v${EXPECTED_VPS_WORKER_BUILD_VERSION} requireFunc=0`
    );

    // Atomic replacement only after upload size + CommonJS syntax + version/content checks all pass
    const renameRes = await session.exec(
      `chmod 700 ${tmpWorkerPath} && mv -f ${tmpWorkerPath} ${activeWorkerPath} && chmod 700 ${activeWorkerPath} && echo RENAME_OK`,
      10_000
    );
    if (renameRes.code !== 0 || !renameRes.stdout.includes('RENAME_OK')) {
      const detail = (renameRes.stderr || renameRes.stdout || 'rename failed').slice(0, 260);
      console.error(`[vps-deploy] [rename] FAILED host=${hostCheck.host} error=${detail}`);
      await session.exec(`rm -f ${tmpWorkerPath}`, 5000).catch(() => {});
      return jsonResponse(
        {
          success: false,
          error: `Gagal mengaktifkan worker VPS secara atomik: ${detail}. Worker aktif sebelumnya tetap dipertahankan.`,
        },
        500,
        'no-store'
      );
    }
    console.info(
      `[vps-deploy] [rename] COMPLETE host=${hostCheck.host} active=${activeWorkerPath}`
    );

    let existingState: any = {};
    const existingRaw = await session.readFile(`${INSTALL_DIR}/state.json`);
    if (existingRaw) {
      try {
        existingState = JSON.parse(existingRaw) || {};
      } catch {
        existingState = {};
      }
    }

    const agentToken =
      typeof existingState.agentToken === 'string' && existingState.agentToken.length >= 32
        ? existingState.agentToken
        : generateAgentToken();

    const resolvedExpiresAtMs =
      syncPayload.expiresAtMs === null
        ? null
        : typeof syncPayload.expiresAtMs === 'number' &&
            Number.isFinite(syncPayload.expiresAtMs) &&
            syncPayload.expiresAtMs > 0
          ? Math.round(syncPayload.expiresAtMs)
          : typeof existingState.expiresAtMs === 'number' &&
              Number.isFinite(existingState.expiresAtMs) &&
              existingState.expiresAtMs > 0
            ? Math.round(existingState.expiresAtMs)
            : null;

    const resolvedBillingCycleDays =
      syncPayload.billingCycleDays === null
        ? null
        : typeof syncPayload.billingCycleDays === 'number' &&
            Number.isFinite(syncPayload.billingCycleDays) &&
            syncPayload.billingCycleDays >= 1
          ? Math.min(3650, Math.round(syncPayload.billingCycleDays))
          : typeof existingState.billingCycleDays === 'number' &&
              Number.isFinite(existingState.billingCycleDays) &&
              existingState.billingCycleDays >= 1
            ? Math.min(3650, Math.round(existingState.billingCycleDays))
            : null;

    const incomingProvisionSeq =
      typeof syncPayload.clientConfigSeq === 'number' &&
      Number.isFinite(syncPayload.clientConfigSeq) &&
      syncPayload.clientConfigSeq > 0
        ? Math.round(syncPayload.clientConfigSeq)
        : 0;
    const existingProvisionSeq =
      typeof existingState.lastClientConfigSeq === 'number' &&
      Number.isFinite(existingState.lastClientConfigSeq) &&
      existingState.lastClientConfigSeq > 0
        ? Math.round(existingState.lastClientConfigSeq)
        : 0;

    const mergedState = {
      agentToken,
      userId: syncPayload.userId || existingState.userId || 'default',
      _provisionedSyncAtMs: Date.now(),
      hasUserConfig: true,
      lastClientConfigSeq: Math.max(existingProvisionSeq, incomingProvisionSeq),
      autoTradeConfig: (() => {
        const incomingAt = syncPayload.autoTradeConfig;
        const existingAt = existingState.autoTradeConfig;
        if (!incomingAt && !existingAt) {
          return {
            enabled: true,
            armedAtSec: Math.floor(Date.now() / 1000),
            lotSize: 0.01,
            slEnabled: true,
            autoCloseOnSignalEnd: true,
            autoCloseOnOppositeSignal: true,
          };
        }
        if (!incomingAt) return existingAt;
        const existingArmedAt =
          typeof existingAt?.armedAtSec === 'number' &&
          Number.isFinite(existingAt.armedAtSec) &&
          existingAt.armedAtSec > 0
            ? existingAt.armedAtSec
            : null;
        if (existingAt?.enabled && incomingAt.enabled && existingArmedAt) {
          return {
            ...incomingAt,
            armedAtSec: existingArmedAt,
          };
        }
        return incomingAt;
      })(),
      signalScope: syncPayload.signalScope ?? existingState.signalScope ?? {
        symbolIds: ['bq_XAUUSD'],
      },
      slTpConfig: syncPayload.slTpConfig ?? existingState.slTpConfig,
      indicatorConfig: syncPayload.indicatorConfig ?? existingState.indicatorConfig,
      smcSettings: syncPayload.smcSettings ?? existingState.smcSettings,
      activeChart: syncPayload.activeChart ?? existingState.activeChart ?? null,
      mtCredentials: syncPayload.mtCredentials?.accountNumber
        ? {
            ...syncPayload.mtCredentials,
            password:
              syncPayload.mtCredentials.password ||
              (existingState.mtCredentials?.accountNumber === syncPayload.mtCredentials.accountNumber
                ? existingState.mtCredentials.password
                : ''),
          }
        : existingState.mtCredentials ?? null,
      expiresAtMs: resolvedExpiresAtMs,
      billingCycleDays: resolvedBillingCycleDays,
      records: Array.isArray(existingState.records) ? existingState.records : [],
      logs: Array.isArray(existingState.logs) ? existingState.logs : [],
      users:
        existingState.users && typeof existingState.users === 'object'
          ? Object.fromEntries(
              Object.entries(existingState.users).map(([k, v]: [string, any]) => {
                if (
                  syncPayload.userId &&
                  k !== syncPayload.userId &&
                  v &&
                  typeof v === 'object' &&
                  v.autoTradeConfig?.enabled
                ) {
                  return [
                    k,
                    {
                      ...v,
                      autoTradeConfig: {
                        ...v.autoTradeConfig,
                        enabled: false,
                        armedAtSec: null,
                      },
                    },
                  ];
                }
                return [k, v];
              })
            )
          : undefined,
    };

    await session.writeFile(`${INSTALL_DIR}/state.json`, JSON.stringify(mergedState, null, 2), 0o600);
    await session.exec(
      `chmod 700 ${INSTALL_DIR}/vps-worker.cjs && chmod 600 ${INSTALL_DIR}/state.json`,
      5000
    );

    const nodeBinRes = await session.exec('command -v node', 5000);
    const nodeBin = (nodeBinRes.stdout || '').trim().split('\n')[0] || '/usr/bin/node';

    const serviceUnit = `[Unit]
Description=MasterFX 24/7 MetaTrader Auto-Trade Worker
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
Environment=NODE_ENV=production
Environment=PORT=${agentPort}
Environment=VPS_STATE_FILE=${INSTALL_DIR}/state.json
EnvironmentFile=-${INSTALL_DIR}/.env
ExecStart=${nodeBin} ${INSTALL_DIR}/vps-worker.cjs
Restart=always
RestartSec=5
TimeoutStopSec=15
LimitNOFILE=65535
StandardOutput=journal
StandardError=journal
SyslogIdentifier=masterfx-autotrade

[Install]
WantedBy=multi-user.target
`;

    if (isRoot) {
      await session.writeFile(`/etc/systemd/system/${SERVICE_NAME}.service`, serviceUnit, 0o644);
      await session.exec(`chmod 644 /etc/systemd/system/${SERVICE_NAME}.service`, 5000);
    } else {
      await session.writeFile(`${INSTALL_DIR}/${SERVICE_NAME}.service`, serviceUnit, 0o644);
      await session.exec(
        `sudo -n mv ${INSTALL_DIR}/${SERVICE_NAME}.service /etc/systemd/system/${SERVICE_NAME}.service && sudo -n chmod 644 /etc/systemd/system/${SERVICE_NAME}.service`,
        10_000
      );
    }

    // 4. Open firewall ports (ufw / firewalld / iptables / ip6tables / nftables) & start systemd service
    const sysPrefix = isRoot ? '' : 'sudo -n ';
    const fwOpenScript = [
      `if command -v ufw >/dev/null 2>&1 && ${sysPrefix}ufw status 2>/dev/null | grep -qi active; then ${sysPrefix}ufw allow ${agentPort}/tcp >/dev/null 2>&1 || true; fi`,
      `if command -v firewall-cmd >/dev/null 2>&1 && ${sysPrefix}systemctl is-active --quiet firewalld 2>/dev/null; then ${sysPrefix}firewall-cmd --add-port=${agentPort}/tcp >/dev/null 2>&1 || true; ${sysPrefix}firewall-cmd --permanent --add-port=${agentPort}/tcp >/dev/null 2>&1 || true; fi`,
      `if command -v iptables >/dev/null 2>&1; then (${sysPrefix}iptables -C INPUT -p tcp --dport ${agentPort} -j ACCEPT >/dev/null 2>&1 || ${sysPrefix}iptables -I INPUT 1 -p tcp --dport ${agentPort} -j ACCEPT >/dev/null 2>&1 || true); fi`,
      `if command -v ip6tables >/dev/null 2>&1; then (${sysPrefix}ip6tables -C INPUT -p tcp --dport ${agentPort} -j ACCEPT >/dev/null 2>&1 || ${sysPrefix}ip6tables -I INPUT 1 -p tcp --dport ${agentPort} -j ACCEPT >/dev/null 2>&1 || true); fi`,
      `if ! command -v iptables >/dev/null 2>&1 && command -v nft >/dev/null 2>&1 && ${sysPrefix}nft list chain inet filter input >/dev/null 2>&1; then ${sysPrefix}nft add rule inet filter input tcp dport ${agentPort} accept >/dev/null 2>&1 || true; fi`,
    ].join('; ');
    await session.exec(`bash -lc '${fwOpenScript}'`, 12_000);

    console.info(
      `[vps-deploy] [restart] host=${hostCheck.host} reloading & restarting ${SERVICE_NAME}`
    );
    const startRes = await session.exec(
      `${sysPrefix}systemctl daemon-reload && ${sysPrefix}systemctl enable ${SERVICE_NAME} && ${sysPrefix}systemctl restart ${SERVICE_NAME}`,
      25_000
    );
    if (startRes.code !== 0) {
      const detail = (startRes.stderr || startRes.stdout).slice(0, 220);
      console.error(`[vps-deploy] [restart] FAILED host=${hostCheck.host} error=${detail}`);
      return jsonResponse(
        {
          success: false,
          error: `Service gagal dijalankan di VPS: ${detail}`,
        },
        500,
        'no-store'
      );
    }

    // 5. Verify systemd active + local HTTP API health + WebSocket /ws upgrade inside SSH
    const healthInside = await session.exec(
      `bash -lc 'for i in 1 2 3 4 5 6 7 8; do if curl -fsS http://127.0.0.1:${agentPort}/health >/dev/null 2>&1; then echo HEALTH_OK; break; fi; sleep 1; done; ${sysPrefix}systemctl is-active --quiet ${SERVICE_NAME} && echo SYSTEMD_OK || echo SYSTEMD_FAIL'`,
      20_000
    );
    const systemdOk = healthInside.stdout.includes('SYSTEMD_OK');
    const httpOk = healthInside.stdout.includes('HEALTH_OK');
    if (!httpOk || !systemdOk) {
      const journalLog = await session.exec(
        `${sysPrefix}journalctl -u ${SERVICE_NAME} -n 20 --no-pager 2>/dev/null || ${sysPrefix}systemctl status ${SERVICE_NAME} --no-pager -l 2>/dev/null || true`,
        8000
      );
      const rawLog = (journalLog.stdout || journalLog.stderr || '').trim().slice(-400);
      console.error(
        `[vps-deploy] [health] FAILED host=${hostCheck.host} systemd=${systemdOk} http=${httpOk} log=${rawLog}`
      );
      return jsonResponse(
        {
          success: false,
          error: `Worker v${EXPECTED_VPS_WORKER_BUILD_VERSION} terpasang tetapi gagal aktif (systemd=${systemdOk ? 'active' : 'failed'}, http=${httpOk ? 'ok' : 'down'}). Error: ${rawLog || 'Tidak ada log journald.'}`,
        },
        500,
        'no-store'
      );
    }

    // Verify WebSocket upgrade handshake on /ws works with bundled `ws`
    let wsOk = false;
    try {
      const wsCheck = await session.exec(
        `node -e "const http=require('http'),c=require('crypto');const k=c.randomBytes(16).toString('base64');const req=http.request({host:'127.0.0.1',port:${agentPort},path:'/ws?userId=${encodeURIComponent(mergedState.userId)}&token=${encodeURIComponent(agentToken)}',headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Key':k,'Sec-WebSocket-Version':'13'}});req.on('upgrade',(r,s)=>{console.log('WS_OK');s.destroy();process.exit(0);});req.on('response',(r)=>{console.log('WS_HTTP_'+r.statusCode);process.exit(0);});req.on('error',(e)=>{console.log('WS_ERR_'+e.message);process.exit(0);});req.setTimeout(3500,()=>{req.destroy();console.log('WS_TIMEOUT');process.exit(0);});req.end();" 2>/dev/null || true`,
        8000
      );
      wsOk = wsCheck.stdout.includes('WS_OK');
    } catch {
      wsOk = false;
    }
    console.info(
      `[vps-deploy] [health] OK host=${hostCheck.host} systemd=${systemdOk} http=${httpOk} ws=${wsOk} version=v${EXPECTED_VPS_WORKER_BUILD_VERSION}`
    );

    // 6. Probe OS install timestamp over SSH + external status reachability & network metadata
    let sshOsInstalledAtMs: number | null = null;
    try {
      const osAgeRes = await session.exec(
        `node -e "const fs=require('fs');const ps=['/var/log/installer','/etc/machine-id','/etc/ssh/ssh_host_ed25519_key','/'];let e=null;for(const p of ps){try{const s=fs.statSync(p);for(const t of [s.birthtimeMs,s.ctimeMs,s.mtimeMs]){if(t>1514764800000&&t<=Date.now()&&(e===null||t<e))e=Math.round(t)}}catch{}}console.log(e||'')" 2>/dev/null || true`,
        5000
      );
      const parsedTs = Number((osAgeRes.stdout || '').trim().split('\n')[0]);
      if (Number.isFinite(parsedTs) && parsedTs > 1_514_764_800_000) {
        sshOsInstalledAtMs = Math.round(parsedTs);
      }
    } catch {
      sshOsInstalledAtMs = null;
    }

    let externalStatus: any = null;
    let reachableExternally = false;
    let extLatencyMs: number | null = null;
    const hostInfoPromise = resolveVpsHostNetworkInfo(hostCheck.host).catch(() => null);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 700));
        }
        const t0 = Date.now();
        const extRes = await vpsAgentHttpRequest({
          host: hostCheck.host,
          port: agentPort,
          path: `/api/vps/status?userId=${encodeURIComponent(mergedState.userId)}`,
          method: 'GET',
          agentToken,
          timeoutMs: 5500,
        });
        extLatencyMs = Math.max(1, Date.now() - t0);
        if (extRes.ok) {
          externalStatus = JSON.parse(extRes.text);
          reachableExternally = true;
          break;
        }
      } catch {
        reachableExternally = false;
      }
    }

    // If external agent port is blocked (NAT VPS / provider firewall), read initial status via local SSH loopback
    if (!externalStatus) {
      try {
        const localRes = await session.exec(
          `curl -fsS -H "Authorization: Bearer ${agentToken}" "http://127.0.0.1:${agentPort}/api/vps/status?userId=${encodeURIComponent(mergedState.userId)}" 2>/dev/null || true`,
          6000
        );
        const rawJson = (localRes.stdout || '').trim();
        if (rawJson.startsWith('{')) {
          const parsedLocal = JSON.parse(rawJson);
          if (parsedLocal && parsedLocal.ok) {
            externalStatus = parsedLocal;
          }
        }
      } catch {
        // ignore local SSH status fallback failure
      }
    }

    const hostInfo = await hostInfoPromise;
    if (externalStatus) {
      externalStatus = attachLatencyAndHostInfo(externalStatus, hostInfo, extLatencyMs);
    }

    const osInstalledAtMs =
      externalStatus?.systemTelemetry?.osInstalledAtMs ?? sshOsInstalledAtMs ?? null;
    const workerFirstStartedAtMs =
      externalStatus?.workerFirstStartedAtMs ??
      externalStatus?.systemTelemetry?.workerFirstStartedAtMs ??
      null;

    return jsonResponse(
      {
        success: true,
        profile: {
          host: hostCheck.host,
          sshPort,
          username,
          agentPort,
          agentToken,
          label: `${username}@${hostCheck.host}`,
          provisionedAtMs: Date.now(),
          lastSyncedAtMs: Date.now(),
          expiresAtMs: resolvedExpiresAtMs,
          billingCycleDays: resolvedBillingCycleDays,
          osInstalledAtMs,
          workerFirstStartedAtMs,
          hostInfo: hostInfo
            ? { ...hostInfo, ...(extLatencyMs !== null ? { latencyMs: extLatencyMs } : {}) }
            : null,
        },
        reachableExternally,
        deployChecks: {
          systemdActive: systemdOk,
          httpHealthy: httpOk,
          wsUpgradeOk: wsOk,
          workerBuildVersion: externalStatus?.workerBuildVersion ?? EXPECTED_VPS_WORKER_BUILD_VERSION,
          expectedWorkerBuildVersion: EXPECTED_VPS_WORKER_BUILD_VERSION,
          mtConnected: Boolean(externalStatus?.mtConnected),
          marketFeedStatus: externalStatus?.marketFeedStatus ?? null,
          signalScannerStatus: externalStatus?.signalScannerStatus ?? null,
        },
        status: externalStatus,
      },
      200,
      'no-store'
    );
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        error: err?.message || 'Gagal menghubungkan dan memasang Auto-Trade di VPS.',
      },
      500,
      'no-store'
    );
  } finally {
    if (session) {
      await session.close().catch(() => {});
    }
  }
}

async function proxyVpsRequest(
  req: Request,
  targetPath: string,
  method: 'GET' | 'POST'
): Promise<Response> {
  let requestedAgentPort = DEFAULT_AGENT_PORT;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const hostCheck = await validatePublicTargetHost(String(body.host || ''));
    if (!hostCheck.ok) {
      return jsonResponse({ success: false, error: hostCheck.error }, 400, 'no-store');
    }
    const agentPort = Number(body.agentPort ?? DEFAULT_AGENT_PORT);
    if (!Number.isInteger(agentPort) || agentPort < 1024 || agentPort > 65535) {
      return jsonResponse({ success: false, error: 'Port Agen VPS tidak valid.' }, 400, 'no-store');
    }
    requestedAgentPort = agentPort;
    const agentToken = String(body.agentToken || '').trim();
    if (!agentToken) {
      return jsonResponse({ success: false, error: 'Token Agen VPS wajib diisi.' }, 400, 'no-store');
    }

    const userIdParam =
      typeof body.userId === 'string' && body.userId.trim()
        ? body.userId.trim()
        : typeof body.payload?.userId === 'string' && body.payload.userId.trim()
          ? body.payload.userId.trim()
          : '';
    const resolvedTargetPath =
      userIdParam && !targetPath.includes('?')
        ? `${targetPath}?userId=${encodeURIComponent(userIdParam)}`
        : targetPath;

    const reqStartedAtMs = Date.now();
    const shouldAttachHostInfo =
      targetPath === '/api/vps/status' ||
      targetPath === '/api/vps/sync' ||
      targetPath === '/api/vps/pause' ||
      targetPath === '/api/vps/clear-records';
    const hostInfoPromise = shouldAttachHostInfo
      ? resolveVpsHostNetworkInfo(hostCheck.host).catch(() => null)
      : Promise.resolve(null);

    const forwardBody =
      method === 'POST'
        ? body.payload !== undefined
          ? JSON.stringify(body.payload)
          : targetPath === '/api/vps/pause'
            ? JSON.stringify({
                userId: userIdParam || 'default',
                disconnect: Boolean(body.disconnect),
                ...(typeof body.clientConfigSeq === 'number' && body.clientConfigSeq > 0
                  ? { clientConfigSeq: Math.round(body.clientConfigSeq) }
                  : {}),
              })
            : targetPath === '/api/vps/execution-authority'
              ? JSON.stringify({
                  userId: userIdParam || 'default',
                  action: body.action,
                  ownerId: body.ownerId,
                })
              : undefined
        : undefined;

    const res = await vpsAgentHttpRequest({
      host: hostCheck.host,
      port: agentPort,
      path: resolvedTargetPath,
      method,
      agentToken,
      body: forwardBody,
      timeoutMs: 11000,
    });
    const latencyMs = Math.max(1, Date.now() - reqStartedAtMs);

    let parsed: any = null;
    try {
      parsed = JSON.parse(res.text);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      return jsonResponse(
        {
          success: false,
          error:
            parsed?.error ||
            (res.status === 401
              ? 'Token Agen VPS tidak cocok.'
              : `VPS merespons status ${res.status}`),
        },
        res.status,
        'no-store'
      );
    }

    const raceQuick = <T,>(promise: Promise<T | null>, ms: number, fallback: T | null = null) =>
      Promise.race([
        promise,
        new Promise<T | null>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const cachedHostInfo = shouldAttachHostInfo
      ? hostInfoCache.get(hostCheck.host.toLowerCase())?.value ?? null
      : null;

    const [hostInfo, probedTelemetry] = await Promise.all([
      shouldAttachHostInfo ? raceQuick(hostInfoPromise, 1200, cachedHostInfo) : Promise.resolve(null),
      targetPath === '/api/vps/status' && parsed?.ok && !parsed?.systemTelemetry
        ? raceQuick(
            probeRemoteVpsTelemetry({
              host: hostCheck.host,
              port: agentPort,
              agentToken,
            }).catch(() => null),
            2000,
            null
          )
        : Promise.resolve(null),
    ]);

    const cachedTelemetry =
      !parsed?.systemTelemetry && !probedTelemetry && shouldAttachHostInfo
        ? (() => {
            const c = remoteTelemetryCache.get(`${hostCheck.host.toLowerCase()}:${agentPort}`);
            return c && c.staleAtMs > Date.now() && c.telemetry ? { ...c.telemetry } : null;
          })()
        : null;

    const enrichedStatus = shouldAttachHostInfo
      ? attachLatencyAndHostInfo(parsed, hostInfo, latencyMs, probedTelemetry ?? cachedTelemetry)
      : parsed;

    return jsonResponse(
      {
        success: true,
        status: enrichedStatus,
      },
      200,
      'no-store'
    );
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    const isUnreachable = /timeout|abort|ECONNREFUSED|ENOTFOUND|fetch failed|refused|proxy request failed|no answer within/i.test(msg);
    return jsonResponse(
      {
        success: false,
        ...(isUnreachable ? { code: 'VPS_AGENT_UNREACHABLE' } : {}),
        error: isUnreachable
          ? `Port Agen VPS (${requestedAgentPort}) belum dapat diakses dari luar. Jika firewall provider VPS aktif, buka port ${requestedAgentPort} TCP atau sambungkan ulang via SSH.`
          : msg || 'Gagal menghubungi VPS.',
      },
      502,
      'no-store'
    );
  }
}

export async function handleVpsStatus(req: Request): Promise<Response> {
  return proxyVpsRequest(req, '/api/vps/status', 'GET');
}

export async function handleVpsSync(req: Request): Promise<Response> {
  return proxyVpsRequest(req, '/api/vps/sync', 'POST');
}

export async function handleVpsPause(req: Request): Promise<Response> {
  return proxyVpsRequest(req, '/api/vps/pause', 'POST');
}

export async function handleVpsClearRecords(req: Request): Promise<Response> {
  return proxyVpsRequest(req, '/api/vps/clear-records', 'POST');
}

export async function handleVpsSignals(req: Request): Promise<Response> {
  return proxyVpsRequest(req, '/api/vps/signals', 'GET');
}

export async function handleVpsExecutionAuthority(req: Request): Promise<Response> {
  if (req.method.toUpperCase() === 'GET') {
    return proxyVpsRequest(req, '/api/vps/execution-authority', 'GET');
  }
  return proxyVpsRequest(req, '/api/vps/execution-authority', 'POST');
}

export async function handleVpsTerminalTicket(req: Request, url: URL): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, any>;
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/vps/terminal/ticket',
    forwardMethod: 'POST',
    parsedBody: body,
    timeoutMs: 8000,
  });
  if (proxied) return proxied;
  return jsonResponse(
    {
      success: false,
      error: 'Terminal hanya tersedia untuk server VPS Linux pribadi yang terdaftar dan aktif.',
    },
    403,
    'no-store'
  );
}

export async function handleVpsTerminalAudit(req: Request, url: URL): Promise<Response> {
  const body =
    req.method.toUpperCase() === 'POST'
      ? ((await req.json().catch(() => ({}))) as Record<string, any>)
      : null;
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/vps/terminal/audit',
    forwardMethod: 'GET',
    parsedBody: body,
    timeoutMs: 8000,
  });
  if (proxied) return proxied;
  return jsonResponse(
    {
      success: false,
      error: 'Audit log terminal hanya tersedia untuk server VPS Linux pribadi.',
    },
    403,
    'no-store'
  );
}

export async function handleVpsCloudStatus(_req: Request, url: URL): Promise<Response> {
  if (!registeredCloudOrchestrator) {
    return jsonResponse({ success: false, error: 'Cloud VPS Engine hanya tersedia pada runtime Node.js.' }, 501, 'no-store');
  }
  const userId = url.searchParams.get('userId') || undefined;
  return jsonResponse({ success: true, status: registeredCloudOrchestrator.buildPublicStatus(userId) }, 200, 'no-store');
}

export async function handleVpsCloudSync(req: Request): Promise<Response> {
  if (!registeredCloudOrchestrator) {
    return jsonResponse({ success: false, error: 'Cloud VPS Engine hanya tersedia pada runtime Node.js.' }, 501, 'no-store');
  }
  const body = (await req.json().catch(() => ({}))) as Partial<VpsSyncPayload> & { payload?: Partial<VpsSyncPayload> };
  const payload = body.payload || body;
  const status = registeredCloudOrchestrator.applySyncPayload(payload.userId, payload);
  return jsonResponse({ success: true, status }, 200, 'no-store');
}

export async function handleVpsCloudPause(req: Request): Promise<Response> {
  if (!registeredCloudOrchestrator) {
    return jsonResponse({ success: false, error: 'Cloud VPS Engine hanya tersedia pada runtime Node.js.' }, 501, 'no-store');
  }
  const body = (await req.json().catch(() => ({}))) as {
    userId?: string;
    clientConfigSeq?: number;
  };
  const uid = body?.userId || 'default';
  const incomingSeq =
    typeof body?.clientConfigSeq === 'number' &&
    Number.isFinite(body.clientConfigSeq) &&
    body.clientConfigSeq > 0
      ? Math.round(body.clientConfigSeq)
      : 0;
  const prevStatus = registeredCloudOrchestrator.buildPublicStatus(uid);
  registeredCloudOrchestrator.storage.updateUserState(
    uid,
    (cur: any) => ({
      ...cur,
      ...(incomingSeq > 0
        ? { lastClientConfigSeq: Math.max(cur.lastClientConfigSeq ?? 0, incomingSeq) }
        : {}),
      autoTradeConfig: { ...cur.autoTradeConfig, enabled: false, armedAtSec: null },
    }),
    { markUserConfigured: true }
  );
  if (prevStatus?.autoTradeEnabled && (registeredCloudOrchestrator.notifications as any)?.notifyAutoTradeStateChange) {
    (registeredCloudOrchestrator.notifications as any).notifyAutoTradeStateChange(uid, false);
  }
  registeredCloudOrchestrator.storage.addLog('info', 'Auto-Trade di Cloud VPS dijeda (Analisis & Sinyal tetap 24/7)', uid);
  const pausedStatus = registeredCloudOrchestrator.buildPublicStatus(uid);
  registeredCloudOrchestrator.broadcastToUser?.(uid, {
    type: 'vps:status',
    userId: uid,
    status: pausedStatus,
  });
  return jsonResponse({ success: true, status: pausedStatus }, 200, 'no-store');
}

export async function handleVpsCloudClearRecords(req: Request): Promise<Response> {
  if (!registeredCloudOrchestrator) {
    return jsonResponse({ success: false, error: 'Cloud VPS Engine hanya tersedia pada runtime Node.js.' }, 501, 'no-store');
  }
  const body = (await req.json().catch(() => ({}))) as { userId?: string };
  const uid = body?.userId || 'default';
  registeredCloudOrchestrator.storage.clearUserRecordsAndLogs(uid);
  return jsonResponse({ success: true, status: registeredCloudOrchestrator.buildPublicStatus(uid) }, 200, 'no-store');
}

export async function handleVpsCloudSignals(_req: Request, url: URL): Promise<Response> {
  if (!registeredCloudOrchestrator) {
    return jsonResponse({ success: false, error: 'Cloud VPS Engine hanya tersedia pada runtime Node.js.' }, 501, 'no-store');
  }
  const uid = url.searchParams.get('userId') || 'default';
  const signals = registeredCloudOrchestrator.storage.getUserSignals(uid);
  return jsonResponse(
    {
      success: true,
      userId: uid,
      signals,
      lastScanAtMs: registeredCloudOrchestrator.signals.getLastScanAtMs(),
    },
    200,
    'no-store'
  );
}

export async function handleVpsCloudExecutionAuthority(req: Request, url: URL): Promise<Response> {
  if (!registeredCloudOrchestrator) {
    return jsonResponse({ success: false, error: 'Cloud VPS Engine hanya tersedia pada runtime Node.js.' }, 501, 'no-store');
  }
  const method = req.method.toUpperCase();
  const body = method === 'POST' ? ((await req.json().catch(() => ({}))) as Record<string, any>) : {};
  const uid = String(body?.userId || url.searchParams.get('userId') || 'default').trim() || 'default';

  if (method === 'GET') {
    const status = registeredCloudOrchestrator.buildPublicStatus(uid);
    return jsonResponse(
      {
        success: true,
        userId: uid,
        executionAuthority: status.executionAuthority,
        reconciliation: status.reconciliation,
        syncDiagnostics: status.syncDiagnostics,
        protectionExecutions: status.protectionExecutions || [],
      },
      200,
      'no-store'
    );
  }

  const action = String(body?.action || '').trim();
  const ownerId = String(body?.ownerId || `browser:${uid}`).trim();
  if (action === 'reconcile') {
    await registeredCloudOrchestrator.autoTrade.ensureMtSessionConnected(uid, {
      bypassBackoff: true,
      forceVerify: true,
    });
    const reconciliation = registeredCloudOrchestrator.autoTrade.runUnifiedReconciliation(uid, {
      persist: true,
    });
    const status = registeredCloudOrchestrator.buildPublicStatus(uid);
    registeredCloudOrchestrator.broadcastToUser?.(uid, {
      type: 'vps:status',
      userId: uid,
      status,
    });
    return jsonResponse(
      {
        success: true,
        reconciliation,
        executionAuthority: status.executionAuthority,
      },
      200,
      'no-store'
    );
  }

  if (action === 'acquire_failover' || action === 'release_failover') {
    const userState = registeredCloudOrchestrator.storage.getUserState(uid);
    const accId = String(userState.mtCredentials?.accountNumber || '').trim() || uid;
    const plat: 'mt4' | 'mt5' = userState.mtCredentials?.platform === 'mt4' ? 'mt4' : 'mt5';
    if (action === 'acquire_failover') {
      const rt = registeredCloudOrchestrator.autoTrade.getRuntime(uid);
      registeredCloudOrchestrator.storage.acquireExecutionLock({
        accountId: accId,
        platform: plat,
        scope: 'auto_protection',
        ownerKind: 'browser',
        ownerId,
        ttlMs: 30_000,
        reconciledAfterReconnect: rt.reconciledAfterReconnect || true,
        forceTakeover: true,
      });
    } else {
      registeredCloudOrchestrator.storage.releaseExecutionLock(accId, plat, 'auto_protection', ownerId);
    }
    const status = registeredCloudOrchestrator.buildPublicStatus(uid);
    registeredCloudOrchestrator.broadcastToUser?.(uid, {
      type: 'vps:status',
      userId: uid,
      status,
    });
    return jsonResponse(
      {
        success: true,
        executionAuthority: status.executionAuthority,
      },
      200,
      'no-store'
    );
  }

  return jsonResponse({ success: false, error: 'Aksi execution-authority tidak dikenal.' }, 400, 'no-store');
}

export interface VpsWsTicketEntry {
  host: string;
  port: number;
  token: string;
  userId: string;
  expiresAtMs: number;
}

const wsTicketMemoryStore = new Map<string, VpsWsTicketEntry>();

function toHexBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getEdgeTicketCache(): any | null {
  try {
    const cacheStorage = (globalThis as any).caches;
    if (cacheStorage && cacheStorage.default) {
      return cacheStorage.default;
    }
  } catch {
    // not in edge runtime
  }
  return null;
}

function ticketCacheKeyUrl(wsTicket: string): string {
  return `https://mfx-ws-ticket.internal/${encodeURIComponent(wsTicket)}`;
}

async function encryptStatelessWsTicket(
  entry: VpsWsTicketEntry,
  secret: string
): Promise<string | null> {
  try {
    const enc = new TextEncoder();
    const keyHash = await globalThis.crypto.subtle.digest('SHA-256', enc.encode(secret));
    const aesKey = await globalThis.crypto.subtle.importKey(
      'raw',
      keyHash,
      { name: 'AES-GCM' },
      false,
      ['encrypt']
    );
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plain = enc.encode(JSON.stringify(entry));
    const cipherBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plain);
    return `st_${toHexBytes(iv)}.${toHexBytes(new Uint8Array(cipherBuf))}`;
  } catch {
    return null;
  }
}

async function decryptStatelessWsTicket(
  wsTicket: string,
  secret: string
): Promise<VpsWsTicketEntry | null> {
  try {
    if (!wsTicket.startsWith('st_')) return null;
    const dot = wsTicket.indexOf('.');
    if (dot <= 3) return null;
    const ivHex = wsTicket.slice(3, dot);
    const cipherHex = wsTicket.slice(dot + 1);
    if (ivHex.length !== 24 || cipherHex.length < 32 || cipherHex.length % 2 !== 0) return null;

    const hexToBytes = (hex: string) => {
      const out = new Uint8Array(hex.length / 2);
      for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      }
      return out;
    };

    const enc = new TextEncoder();
    const keyHash = await globalThis.crypto.subtle.digest('SHA-256', enc.encode(secret));
    const aesKey = await globalThis.crypto.subtle.importKey(
      'raw',
      keyHash,
      { name: 'AES-GCM' },
      false,
      ['decrypt']
    );
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: hexToBytes(ivHex) },
      aesKey,
      hexToBytes(cipherHex)
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as VpsWsTicketEntry;
    if (!parsed || !parsed.host || !parsed.token || !parsed.userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function consumeVpsWsTicket(
  wsTicket: string,
  userId: string,
  env?: Env
): Promise<VpsWsTicketEntry | null> {
  const cleanTicket = (wsTicket || '').trim();
  const cleanUserId = (userId || 'default').trim() || 'default';
  if (!cleanTicket) return null;

  const now = Date.now();

  // Optional stateless encrypted ticket support across global edge PoPs
  const secret = typeof env?.VPS_TICKET_SECRET === 'string' ? env.VPS_TICKET_SECRET.trim() : '';
  if (secret && cleanTicket.startsWith('st_')) {
    const consumedMarker = `used:${cleanTicket.slice(0, 64)}`;
    if (wsTicketMemoryStore.has(consumedMarker)) {
      return null;
    }
    const decrypted = await decryptStatelessWsTicket(cleanTicket, secret);
    if (!decrypted || decrypted.expiresAtMs <= now || decrypted.userId !== cleanUserId) {
      return null;
    }
    wsTicketMemoryStore.set(consumedMarker, {
      ...decrypted,
      token: '',
    });
    return decrypted;
  }

  const memEntry = wsTicketMemoryStore.get(cleanTicket);
  if (memEntry) {
    wsTicketMemoryStore.delete(cleanTicket);
    if (memEntry.expiresAtMs > now && memEntry.userId === cleanUserId) {
      return memEntry;
    }
  }

  const edgeCache = getEdgeTicketCache();
  if (edgeCache) {
    try {
      const cacheReq = new Request(ticketCacheKeyUrl(cleanTicket), { method: 'GET' });
      const cachedRes = await edgeCache.match(cacheReq);
      if (cachedRes) {
        await edgeCache.delete(cacheReq).catch(() => {});
        const entry = (await cachedRes.json().catch(() => null)) as VpsWsTicketEntry | null;
        if (entry && entry.expiresAtMs > now && entry.userId === cleanUserId) {
          return entry;
        }
      }
    } catch {
      // ignore edge cache read error
    }
  }

  return null;
}

export async function handleVpsWsTicket(req: Request, env?: Env): Promise<Response> {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const rawHost = String(body.host || '').trim();
    const port = Number(body.agentPort ?? body.port ?? DEFAULT_AGENT_PORT);
    const token = String(body.agentToken ?? body.token ?? '').trim();
    const userId = String(body.userId || 'default').trim().slice(0, 64) || 'default';

    if (!Number.isInteger(port) || port < 1024 || port > 65535 || !token) {
      return jsonResponse({ success: false, error: 'Parameter koneksi VPS tidak valid.' }, 400, 'no-store');
    }

    const hostCheck = await validatePublicTargetHost(rawHost);
    if (!hostCheck.ok) {
      return jsonResponse({ success: false, error: hostCheck.error }, 403, 'no-store');
    }

    const now = Date.now();
    const expiresAtMs = now + 30_000;
    const entry: VpsWsTicketEntry = {
      host: hostCheck.host,
      port,
      token,
      userId,
      expiresAtMs,
    };

    for (const [k, v] of wsTicketMemoryStore.entries()) {
      if (v.expiresAtMs <= now) wsTicketMemoryStore.delete(k);
    }
    if (wsTicketMemoryStore.size > 500) {
      const oldest = wsTicketMemoryStore.keys().next().value;
      if (oldest) wsTicketMemoryStore.delete(oldest);
    }

    const secret = typeof env?.VPS_TICKET_SECRET === 'string' ? env.VPS_TICKET_SECRET.trim() : '';
    let wsTicket = '';
    if (secret) {
      const encrypted = await encryptStatelessWsTicket(entry, secret);
      if (encrypted) wsTicket = encrypted;
    }

    if (!wsTicket) {
      const bytes = new Uint8Array(24);
      globalThis.crypto.getRandomValues(bytes);
      wsTicket = toHexBytes(bytes);
      wsTicketMemoryStore.set(wsTicket, entry);

      const edgeCache = getEdgeTicketCache();
      if (edgeCache) {
        try {
          await edgeCache.put(
            new Request(ticketCacheKeyUrl(wsTicket), { method: 'GET' }),
            new Response(JSON.stringify(entry), {
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'max-age=30',
              },
            })
          );
        } catch {
          // ignore edge cache write error
        }
      }
    }

    return jsonResponse({ success: true, wsTicket, expiresAtMs }, 200, 'no-store');
  } catch (err: any) {
    return jsonResponse(
      { success: false, error: err?.message || 'Gagal membuat tiket WS.' },
      500,
      'no-store'
    );
  }
}

export async function handleVpsWsUpgrade(
  req: Request,
  url: URL,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  const upgradeHeader = (req.headers.get('upgrade') || '').trim().toLowerCase();
  if (upgradeHeader !== 'websocket') {
    return jsonResponse({ success: false, error: 'WebSocket upgrade diperlukan.' }, 426, 'no-store');
  }

  const originHeader = req.headers.get('origin');
  if (originHeader) {
    try {
      const originHostname = new URL(originHeader).hostname.toLowerCase();
      const forwardedHost =
        req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host || '';
      const expectedHostname = forwardedHost.split(',')[0].trim().split(':')[0].toLowerCase();
      const isLocalOrigin =
        (originHostname === 'localhost' || originHostname === '127.0.0.1') &&
        (!expectedHostname ||
          expectedHostname === 'localhost' ||
          expectedHostname === '127.0.0.1' ||
          expectedHostname === '0.0.0.0');
      if (expectedHostname && originHostname !== expectedHostname && !isLocalOrigin) {
        return jsonResponse({ success: false, error: 'Origin WebSocket tidak diizinkan.' }, 403, 'no-store');
      }
    } catch {
      return jsonResponse({ success: false, error: 'Origin WebSocket tidak valid.' }, 403, 'no-store');
    }
  }

  const mode = url.searchParams.get('mode') || 'cloud';
  if (mode !== 'remote') {
    return jsonResponse(
      {
        success: false,
        error: 'Cloud VPS WebSocket hanya tersedia pada runtime Node.js. Gunakan VPS Linux pribadi untuk stream & terminal.',
      },
      501,
      'no-store'
    );
  }

  const userId = (url.searchParams.get('userId') || 'default').trim() || 'default';
  const wsTicket = (url.searchParams.get('wsTicket') || '').trim();

  let resolvedHost = '';
  let resolvedPort = DEFAULT_AGENT_PORT;
  let resolvedToken = '';
  let needsHostCheck = true;

  if (wsTicket) {
    const entry = await consumeVpsWsTicket(wsTicket, userId, env);
    if (!entry) {
      return jsonResponse(
        { success: false, error: 'Tiket WebSocket tidak valid atau kedaluwarsa.' },
        401,
        'no-store'
      );
    }
    resolvedHost = entry.host;
    resolvedPort = entry.port;
    resolvedToken = entry.token;
    needsHostCheck = false;
  } else {
    resolvedHost = url.searchParams.get('host') || '';
    resolvedPort = Number(url.searchParams.get('port') || DEFAULT_AGENT_PORT);
    resolvedToken = url.searchParams.get('token') || '';
    if (!Number.isInteger(resolvedPort) || resolvedPort < 1024 || resolvedPort > 65535 || !resolvedToken) {
      return jsonResponse({ success: false, error: 'Parameter koneksi WebSocket VPS tidak lengkap.' }, 400, 'no-store');
    }
  }

  if (needsHostCheck) {
    const hostCheck = await validatePublicTargetHost(resolvedHost);
    if (!hostCheck.ok) {
      return jsonResponse({ success: false, error: hostCheck.error }, 403, 'no-store');
    }
    resolvedHost = hostCheck.host;
  }

  return connectAndBridgeCfWebSocket({
    host: resolvedHost,
    port: resolvedPort,
    pathWithQuery: `/ws?userId=${encodeURIComponent(userId)}`,
    agentToken: resolvedToken,
    ctx,
    openSocket: (h, p, timeoutMs) => openCloudflareByteSocket(h, p, timeoutMs),
  });
}
