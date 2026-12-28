import { Env } from '../types';
import { jsonResponse, errorResponse } from '../utils';
import { mrpcStreamManager, NormalizedBrokerTick } from '../services/mrpcStreamManager';
import {
  BROKER_SPECS_VERSION,
  deriveBrokerPipSize,
  deriveBrokerPointSize,
  getBrokerUnitInfo,
  inferDigitsFromPoint,
} from '../../utils/brokerUnitMath';

export type MrpcRegion = 'de' | 'sg';

const MRPC_REGIONS: Record<MrpcRegion, Record<'mt4' | 'mt5', string>> = {
  de: {
    mt4: 'https://mt4.mrpc.pro',
    mt5: 'https://mt5.mrpc.pro',
  },
  sg: {
    mt4: 'https://mt4-sg.mrpc.pro',
    mt5: 'https://mt5-sg.mrpc.pro',
  },
};

export function getMrpcBaseUrl(platform: 'mt4' | 'mt5', region?: MrpcRegion): string {
  const safeRegion: MrpcRegion = region === 'sg' ? 'sg' : 'de';
  return MRPC_REGIONS[safeRegion][platform];
}

interface MrpcRegionProbeEntry {
  ordered: Array<{ region: MrpcRegion; pingMs: number; ok: boolean }>;
  checkedAt: number;
}

const mrpcRegionProbeCache: Partial<Record<'mt4' | 'mt5', MrpcRegionProbeEntry>> = {};
const MRPC_PROBE_TTL_MS = 60_000;
const MRPC_PROBE_TIMEOUT_MS = 2_600;

async function measureMrpcRegionPing(
  platform: 'mt4' | 'mt5',
  region: MrpcRegion
): Promise<{ region: MrpcRegion; pingMs: number; ok: boolean }> {
  const baseUrl = MRPC_REGIONS[region][platform];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MRPC_PROBE_TIMEOUT_MS);
  const start = Date.now();
  try {
    // Lightweight TLS/HTTP RTT probe (mrpc.pro /Ping requires a terminal GUID header)
    const res = await fetch(`${baseUrl}/apiui`, {
      method: 'HEAD',
      signal: controller.signal,
    }).catch(() =>
      fetch(baseUrl, {
        method: 'GET',
        signal: controller.signal,
      })
    );
    const pingMs = Math.max(1, Date.now() - start);
    try {
      res.body?.cancel?.();
    } catch {}
    return {
      region,
      pingMs,
      ok: res.status > 0 && res.status < 500,
    };
  } catch {
    return {
      region,
      pingMs: 9_999,
      ok: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function probeMrpcRegions(
  platform: 'mt4' | 'mt5',
  preferredRegion?: MrpcRegion | 'auto'
): Promise<Array<{ region: MrpcRegion; pingMs: number; ok: boolean }>> {
  const now = Date.now();
  const cached = mrpcRegionProbeCache[platform];
  let ordered: Array<{ region: MrpcRegion; pingMs: number; ok: boolean }>;
  if (cached && now - cached.checkedAt < MRPC_PROBE_TTL_MS) {
    ordered = [...cached.ordered];
  } else {
    const results = await Promise.all([
      measureMrpcRegionPing(platform, 'sg'),
      measureMrpcRegionPing(platform, 'de'),
    ]);
    ordered = results.sort((a, b) => {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      return a.pingMs - b.pingMs;
    });
    mrpcRegionProbeCache[platform] = { ordered, checkedAt: now };
  }

  if (preferredRegion === 'sg' || preferredRegion === 'de') {
    const pref = ordered.find((r) => r.region === preferredRegion);
    const rest = ordered.filter((r) => r.region !== preferredRegion);
    return pref ? [pref, ...rest] : ordered;
  }
  return ordered;
}

const MTAPI_BASE: Record<'mt4' | 'mt5', string> = {
  mt4: 'https://mt4.mtapi.io',
  mt5: 'https://mt5.mtapi.io',
};

function getMrpcApiKey(env?: Env): string {
  const fromEnv = env?.MRPC_API_KEY;
  const fromProc = typeof process !== 'undefined' ? process.env?.MRPC_API_KEY : undefined;
  const key = (fromEnv || fromProc || 'TRIAL').trim();
  return key || 'TRIAL';
}

function getMrpcHeaders(env?: Env, terminalId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json, text/json, text/plain',
    APIKey: getMrpcApiKey(env),
  };
  if (terminalId) {
    headers.id = terminalId;
  }
  return headers;
}

export type JournalProvider = 'mrpc' | 'mtapi';

export interface JournalSession {
  sessionId?: string;
  mtapiId: string;
  provider: JournalProvider;
  mrpcRegion?: MrpcRegion;
  mrpcPingMs?: number;
  platform: 'mt4' | 'mt5';
  accountNumber: string;
  password?: string;
  brokerName: string;
  serverName: string;
  accountName?: string;
  companyName?: string;
  tradeMode?: 'REAL' | 'DEMO' | 'CONTEST';
  host: string;
  port: number;
  accessList: string[];
  createdAt: number;
  lastActive: number;
  renewCount: number;
  lastRenewAttempt?: number;
  renewPromise?: Promise<boolean> | null;
  isInvestor?: boolean;
  tradingProbeDone?: boolean;
  tradingProbeAttempts?: number;
  tradingProbePromise?: Promise<{ isInvestor?: boolean; verified: boolean; reason?: string; probeSymbol?: string; probePrice?: number }> | null;
  symbolCache?: { symbols: any[]; fetchedAt: number };
  selectedSymbols?: Set<string>;
  priorityOrderUntil?: number;
  quoteCache?: Map<string, { quote: any | null; fetchedAt: number }>;
  lastValidSummary?: any;
  lastEdgePersistAt?: number;
  detectedTimeOffsetSec?: number;
}

// In-memory session store (TTL 24 hours)
const sessions = new Map<string, JournalSession>();

export function findActiveJournalSession(opts: {
  sessionId?: string;
  platform?: string;
  accountNumber?: string;
}): { sessionId: string; session: JournalSession } | null {
  cleanExpiredSessions();
  const sid = String(opts.sessionId || '').trim();
  if (sid) {
    const direct = sessions.get(sid);
    if (direct && direct.mtapiId) {
      return { sessionId: sid, session: direct };
    }
  }
  const acc = String(opts.accountNumber || '').trim();
  const normPlatform = opts.platform
    ? String(opts.platform).trim().toLowerCase() === 'mt4'
      ? 'mt4'
      : 'mt5'
    : undefined;
  if (acc) {
    let best: { sessionId: string; session: JournalSession } | null = null;
    for (const [id, sess] of sessions.entries()) {
      if (
        sess.mtapiId &&
        sess.accountNumber === acc &&
        (!normPlatform || sess.platform === normPlatform)
      ) {
        if (!best || sess.lastActive > best.session.lastActive) {
          best = { sessionId: id, session: sess };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function cleanExpiredSessions() {
  const now = Date.now();
  const maxAge = 24 * 60 * 60 * 1000;
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastActive > maxAge) {
      mrpcStreamManager.disposeSession(id);
      sessions.delete(id);
    }
  }
}

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `mfx_sess_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `mfx_sess_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
}

/**
 * Check if an IP or host is private/unroutable (10.x.x.x, 192.168.x.x, 172.16-31.x.x, 127.x.x.x, localhost)
 */
export function isPrivateHost(hostOrIp: string): boolean {
  if (!hostOrIp) return true;
  const clean = hostOrIp.split(':')[0].trim().toLowerCase();
  if (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '0.0.0.0' ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.')
  ) {
    return true;
  }
  if (clean.startsWith('172.')) {
    const parts = clean.split('.');
    const second = parseInt(parts[1], 10);
    if (!isNaN(second) && second >= 16 && second <= 31) {
      return true;
    }
  }
  return false;
}

/**
 * Filter out unroutable private IPs and prioritize public IPs and DNS hostnames
 */
export function filterPublicAccess(accessList: string[] = []): string[] {
  if (!Array.isArray(accessList)) return [];
  const publicList = accessList.filter((a) => !isPrivateHost(a));
  if (publicList.length > 0) return publicList;
  return accessList;
}

/**
 * Detect whether an error message or HTTP status code represents an expired trial, session, or token
 */
export function isExpiredError(message: string, statusCode?: number): boolean {
  if (statusCode === 401 || statusCode === 403) return true;
  if (!message || typeof message !== 'string') return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('terminal_instance_not_found') ||
    lower.includes('terminal_not_found') ||
    (lower.includes('client with id') && lower.includes('not found')) ||
    lower.includes('client not found') ||
    lower.includes('client_not_found') ||
    lower.includes('unknown client') ||
    lower.includes('terminal id not found') ||
    lower.includes('trial expired') ||
    lower.includes('cloudtrial failed') ||
    lower.includes('expired') ||
    lower.includes('kedaluwarsa') ||
    lower.includes('session not found') ||
    lower.includes('invalid token') ||
    lower.includes('token not found') ||
    lower.includes('disconnected') ||
    lower.includes('not connected') ||
    lower.includes('unauthorized') ||
    lower.includes('connection lost') ||
    lower.includes('connect_error') ||
    lower.includes('cannot access a disposed object')
  );
}

function isRateLimitOrBusyError(message: string, statusCode?: number): boolean {
  if (statusCode === 429) return true;
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('terminal_rate_limit_exceeded') ||
    lower.includes('terminal_rate_limit') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('terminal_busy') ||
    lower.includes('too_many_requests') ||
    lower.includes('too many requests') ||
    lower.includes('quota exceeded')
  );
}

function isInvalidCredentialsMessage(msg: string): boolean {
  const lower = (msg || '').toLowerCase();
  return (
    lower.includes('invalid_account') ||
    lower.includes('invalid_login') ||
    lower.includes('connect_invalid_login_error') ||
    lower.includes('connect_ex_invalid_login_error') ||
    lower.includes('invalid account') ||
    lower.includes('invalid login') ||
    lower.includes('invalid password') ||
    lower.includes('authorization failed') ||
    lower.includes('trade disabled') ||
    lower.includes('wrong password')
  );
}

function toNum(v: any, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const parsed = parseFloat(String(v ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function extractMrpcErrorMessage(errObj: any): { code: string; message: string } {
  if (!errObj) return { code: '', message: '' };
  if (typeof errObj === 'string') return { code: errObj, message: errObj };
  const code = String(
    errObj.errorCode ||
      errObj.code ||
      errObj.mqlErrorTradeCode ||
      errObj.mqlErrorCode ||
      errObj.mqlErrorTradeIntCode ||
      errObj.mqlErrorIntCode ||
      ''
  );
  const parts = [
    errObj.mqlErrorTradeDescription,
    errObj.mqlErrorDescription,
    errObj.errorMessage,
    errObj.message,
    code,
  ].filter((s) => typeof s === 'string' && s.trim().length > 0);
  return {
    code,
    message: Array.from(new Set(parts)).join(' - '),
  };
}

function mapFriendlyError(rawError: string, rawCode: string): string {
  const combined = `${rawCode} ${rawError}`.toLowerCase();
  if (isInvalidCredentialsMessage(combined)) {
    return 'Nomor Akun atau Password Investor tidak cocok untuk server broker yang dipilih. Mohon periksa kembali nomor akun dan password Anda.';
  }
  if (combined.includes('api_key_invalid') || combined.includes('api_key_expired')) {
    return 'Konfigurasi kunci layanan terminal sedang bermasalah atau kedaluwarsa. Silakan hubungi administrator.';
  }
  if (
    combined.includes('timeout') ||
    combined.includes('aborterror') ||
    combined.includes('connect_timeout')
  ) {
    return 'Batas waktu koneksi ke server broker habis. Silakan coba hubungkan kembali atau pilih server alternatif broker.';
  }
  if (
    combined.includes('connect') ||
    combined.includes('cannot connect') ||
    combined.includes('closed the socket') ||
    combined.includes('not_found') ||
    combined.includes('cluster')
  ) {
    return 'Server broker tidak merespons atau nama server belum sesuai. Silakan cek nama server broker dan coba kembali.';
  }
  if (
    combined.includes('maximum 10 accounts') ||
    combined.includes('per ip address') ||
    combined.includes('too many') ||
    combined.includes('rate limit') ||
    combined.includes('terminal_rate_limit') ||
    combined.includes('terminal_busy')
  ) {
    return 'Antrean koneksi ke server broker sedang padat saat ini. Silakan coba tekan tombol Hubungkan kembali dalam beberapa detik.';
  }
  if (combined.includes('trial expired') || combined.includes('cloudtrial') || combined.includes('expired')) {
    return 'Sesi koneksi ke broker perlu disambungkan ulang. Silakan coba tekan tombol Hubungkan kembali.';
  }
  return 'Koneksi ke server broker belum berhasil. Silakan periksa nama server serta password investor dan coba kembali.';
}

async function disconnectUpstream(
  provider: JournalProvider,
  platform: 'mt4' | 'mt5',
  terminalId: string,
  env?: Env,
  mrpcRegion?: MrpcRegion
): Promise<void> {
  if (!terminalId) return;
  try {
    if (provider === 'mrpc') {
      await fetch(`${getMrpcBaseUrl(platform, mrpcRegion)}/Disconnect?reason=MasterFXCleanup`, {
        headers: getMrpcHeaders(env, terminalId),
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
    } else {
      await fetch(`${MTAPI_BASE[platform]}/Disconnect?id=${encodeURIComponent(terminalId)}`, {
        headers: { Accept: 'application/json, text/plain' },
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
    }
  } catch {
    // ignore cleanup errors
  }
}

// Popular broker suggestions for quick selection
const POPULAR_BROKERS = [
  'Exness',
  'RoboForex',
  'IC Markets',
  'Pepperstone',
  'XM Global',
  'FBS',
  'HF Markets',
  'OctaFX',
  'Vantage',
  'Tickmill',
  'AvaTrade',
  'FXTM',
];

/**
 * GET /api/journal/search-brokers?platform=mt4|mt5&query=...
 */
export async function handleJournalSearchBrokers(_req: Request, url: URL, _env?: Env): Promise<Response> {
  const platform = (url.searchParams.get('platform') || 'mt4').toLowerCase() === 'mt5' ? 'mt5' : 'mt4';
  const query = (url.searchParams.get('query') || url.searchParams.get('company') || '').trim();

  const baseUrl = MTAPI_BASE[platform];

  if (!query) {
    return jsonResponse({
      success: true,
      platform,
      query: '',
      results: [],
      popularBrokers: POPULAR_BROKERS,
    });
  }

  try {
    const targetUrl = `${baseUrl}/Search?company=${encodeURIComponent(query)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(targetUrl, {
      headers: {
        Accept: 'application/json, text/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return jsonResponse({
        success: false,
        platform,
        query,
        error: `Gagal mencari server broker (${res.status})`,
        results: [],
        popularBrokers: POPULAR_BROKERS,
      });
    }

    const data = await res.json();
    const rawList = Array.isArray(data) ? data : [];

    const sanitizedList = rawList.map((broker: any) => {
      const servers = Array.isArray(broker.results)
        ? broker.results.map((srv: any) => {
            const rawAccess = Array.isArray(srv.access) ? srv.access : [];
            const publicAccess = filterPublicAccess(rawAccess);
            return {
              ...srv,
              access: publicAccess.length > 0 ? publicAccess : rawAccess,
            };
          })
        : [];
      return {
        ...broker,
        results: servers,
      };
    });

    return jsonResponse({
      success: true,
      platform,
      query,
      results: sanitizedList,
      popularBrokers: POPULAR_BROKERS,
    });
  } catch (err: any) {
    return jsonResponse({
      success: false,
      platform,
      query,
      error: err.name === 'AbortError' ? 'Koneksi pencarian broker timeout' : err.message || 'Gagal mencari broker',
      results: [],
      popularBrokers: POPULAR_BROKERS,
    });
  }
}

interface ConnectMetaTraderOptions {
  platform: 'mt4' | 'mt5';
  user: string | number;
  password: string;
  host: string;
  port: number;
  serverName?: string;
  accessList?: string[];
  previousMtapiId?: string;
  previousProvider?: JournalProvider;
  previousMrpcRegion?: MrpcRegion;
  preferredRegion?: MrpcRegion | 'auto';
  env?: Env;
}

interface ConnectMetaTraderResult {
  success: boolean;
  mtapiId?: string;
  provider: JournalProvider;
  mrpcRegion?: MrpcRegion;
  mrpcPingMs?: number;
  hostUsed: string;
  portUsed: number;
  error?: string;
  rawCode?: string;
}

/**
 * Establishes a MetaTrader connection via MetaRPC (mrpc.pro) as primary,
 * with bounded fast fallback to mtapi.io so requests never exceed proxy timeouts.
 */
async function establishMetaTraderConnection(options: ConnectMetaTraderOptions): Promise<ConnectMetaTraderResult> {
  const {
    platform,
    user,
    password,
    serverName,
    previousMtapiId,
    previousProvider,
    previousMrpcRegion,
    preferredRegion = 'auto',
    env,
  } = options;
  const startedAt = Date.now();
  const MAX_TOTAL_MS = 48000;

  const finalizeSuccess = (result: ConnectMetaTraderResult): ConnectMetaTraderResult => {
    if (
      result.success &&
      previousMtapiId &&
      result.mtapiId &&
      previousMtapiId !== result.mtapiId
    ) {
      disconnectUpstream(
        previousProvider || 'mrpc',
        platform,
        previousMtapiId,
        env,
        previousMrpcRegion
      ).catch(() => {});
    }
    return result;
  };

  // Build candidate public hosts
  const candidateHosts: Array<{ host: string; port: number }> = [];
  const addHost = (rawH: string, rawP?: number) => {
    if (!rawH) return;
    let h = rawH.trim();
    let p = rawP || 443;
    if (h.includes(':')) {
      const parts = h.split(':');
      h = parts[0];
      const parsedP = parseInt(parts[1], 10);
      if (!isNaN(parsedP) && parsedP > 0) p = parsedP;
    }
    if (!h || h === 'Default') return;
    if (!candidateHosts.some((c) => c.host === h && c.port === p)) {
      if (!isPrivateHost(h)) {
        candidateHosts.push({ host: h, port: p });
      }
    }
  };

  addHost(options.host, options.port);
  if (Array.isArray(options.accessList)) {
    for (const acc of options.accessList) {
      addHost(acc);
    }
  }

  let lastError = 'Koneksi gagal.';
  let lastRawCode = 'CONNECTION_FAILED';

  // =========================================================================
  // 1. PRIMARY: MetaRPC with auto low-ping region selection (SG vs DE)
  // =========================================================================
  const mrpcHeaders = getMrpcHeaders(env);
  const regionCandidates = await probeMrpcRegions(platform, preferredRegion);
  const clusterName = (serverName || '').trim();
  const isRawIpOrHost = /^\d{1,3}(\.\d{1,3}){3}$/.test(clusterName);
  const directHost = candidateHosts.find((c) => c.host !== clusterName) || candidateHosts[0];

  for (let rIdx = 0; rIdx < regionCandidates.length; rIdx++) {
    const candidate = regionCandidates[rIdx];
    const mrpcBase = getMrpcBaseUrl(platform, candidate.region);
    const hasNextRegion = rIdx < regionCandidates.length - 1;
    const regionRemainingMs = MAX_TOTAL_MS - (Date.now() - startedAt);
    if (regionRemainingMs < 8000) break;

    const perRegionBudgetMs = hasNextRegion
      ? Math.min(22000, Math.floor(regionRemainingMs * 0.52))
      : regionRemainingMs - 2000;
    const regionStartedAt = Date.now();
    let regionApiKeyError = false;

    // 1a. Try ConnectEx when we have an exact broker cluster/server name
    if (clusterName && !isRawIpOrHost) {
      try {
        const timeoutSec = Math.min(28, Math.max(10, Math.floor((perRegionBudgetMs - 3000) / 1000)));
        const url = new URL('/ConnectEx', mrpcBase);
        url.search = new URLSearchParams({
          user: String(user),
          password: String(password),
          mtClusterName: clusterName,
          timeoutSeconds: String(timeoutSec),
          name: 'MasterFX Journal',
        }).toString();

        const res = await fetch(url.toString(), {
          headers: mrpcHeaders,
          signal: AbortSignal.timeout((timeoutSec + 4) * 1000),
        });

        const text = await res.text();
        let body: any = null;
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }

        const guid = body?.data?.terminalInstanceGuid;
        if (res.ok && guid && !body?.error) {
          return finalizeSuccess({
            success: true,
            mtapiId: String(guid),
            provider: 'mrpc',
            mrpcRegion: candidate.region,
            mrpcPingMs: candidate.ok ? candidate.pingMs : undefined,
            hostUsed: candidateHosts[0]?.host || clusterName,
            portUsed: candidateHosts[0]?.port || 443,
          });
        }

        if (body?.error) {
          const { code, message } = extractMrpcErrorMessage(body.error);
          lastRawCode = code || 'MRPC_ERROR';
          lastError = message || text;

          // Clean up terminal if timeout returned a terminalId property
          const props = Array.isArray(body.error.properties) ? body.error.properties : [];
          const tidProp = props.find((p: any) => p?.errorArgKey === 'terminalId' && p?.errorArgValue);
          if (tidProp?.errorArgValue) {
            disconnectUpstream('mrpc', platform, String(tidProp.errorArgValue), env, candidate.region).catch(() => {});
          }

          if (isInvalidCredentialsMessage(`${lastRawCode} ${lastError}`)) {
            return {
              success: false,
              provider: 'mrpc',
              mrpcRegion: candidate.region,
              hostUsed: candidateHosts[0]?.host || clusterName,
              portUsed: candidateHosts[0]?.port || 443,
              error: mapFriendlyError(lastError, lastRawCode),
              rawCode: lastRawCode,
            };
          }
          if (lastRawCode.includes('API_KEY')) {
            regionApiKeyError = true;
          }
        } else if (!res.ok) {
          lastError = text || `HTTP ${res.status}`;
          lastRawCode = `HTTP_${res.status}`;
        }
      } catch (err: any) {
        lastError = err?.message || 'MetaRPC ConnectEx timeout';
        lastRawCode = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'TIMEOUT' : 'MRPC_NETWORK_ERROR';
      }
    }

    // 1b. Try MetaRPC Connect with direct host/port if ConnectEx failed or was skipped and budget remains
    const remainingInRegion = perRegionBudgetMs - (Date.now() - regionStartedAt);
    const shouldTryDirectInRegion =
      directHost &&
      remainingInRegion > 10000 &&
      !regionApiKeyError &&
      !hasNextRegion;
    if (shouldTryDirectInRegion) {
      try {
        const timeoutSec = Math.min(20, Math.max(10, Math.floor((remainingInRegion - 3000) / 1000)));
        const url = new URL('/Connect', mrpcBase);
        url.search = new URLSearchParams({
          user: String(user),
          password: String(password),
          host: directHost.host,
          port: String(directHost.port),
          timeoutSeconds: String(timeoutSec),
          name: 'MasterFX Journal',
        }).toString();

        const res = await fetch(url.toString(), {
          headers: mrpcHeaders,
          signal: AbortSignal.timeout((timeoutSec + 4) * 1000),
        });

        const text = await res.text();
        let body: any = null;
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }

        const guid = body?.data?.terminalInstanceGuid;
        if (res.ok && guid && !body?.error) {
          return finalizeSuccess({
            success: true,
            mtapiId: String(guid),
            provider: 'mrpc',
            mrpcRegion: candidate.region,
            mrpcPingMs: candidate.ok ? candidate.pingMs : undefined,
            hostUsed: directHost.host,
            portUsed: directHost.port,
          });
        }

        if (body?.error) {
          const { code, message } = extractMrpcErrorMessage(body.error);
          lastRawCode = code || lastRawCode;
          lastError = message || lastError;

          const props = Array.isArray(body.error.properties) ? body.error.properties : [];
          const tidProp = props.find((p: any) => p?.errorArgKey === 'terminalId' && p?.errorArgValue);
          if (tidProp?.errorArgValue) {
            disconnectUpstream('mrpc', platform, String(tidProp.errorArgValue), env, candidate.region).catch(() => {});
          }

          if (isInvalidCredentialsMessage(`${lastRawCode} ${lastError}`)) {
            return {
              success: false,
              provider: 'mrpc',
              mrpcRegion: candidate.region,
              hostUsed: directHost.host,
              portUsed: directHost.port,
              error: mapFriendlyError(lastError, lastRawCode),
              rawCode: lastRawCode,
            };
          }
        }
      } catch (err: any) {
        lastError = err?.message || lastError;
      }
    }
  }

  // =========================================================================
  // 2. SECONDARY FALLBACK: mtapi.io (fast bounded check if MetaRPC failed/timed out)
  // =========================================================================
  const mtapiBase = MTAPI_BASE[platform];
  const hostsForMtapi = candidateHosts.slice(0, 2);
  for (const targetCandidate of hostsForMtapi) {
    const remaining = MAX_TOTAL_MS - (Date.now() - startedAt);
    if (remaining < 7000) break;

    const connectUrl = `${mtapiBase}/Connect?user=${encodeURIComponent(String(user))}&password=${encodeURIComponent(String(password))}&host=${encodeURIComponent(targetCandidate.host)}&port=${targetCandidate.port}&connectTimeoutSeconds=7&downloadOrderHistory=true`;
    try {
      const res = await fetch(connectUrl, {
        headers: { Accept: 'application/json, text/json, text/plain' },
        signal: AbortSignal.timeout(Math.min(10000, remaining - 1000)),
      });

      const responseText = await res.text();
      let responseData: any = null;
      try {
        responseData = JSON.parse(responseText);
      } catch {
        responseData = responseText.trim();
      }

      const hasError =
        !res.ok ||
        (typeof responseData === 'object' &&
          responseData &&
          (responseData.code || responseData.error || (responseData.message && !responseData.id)));

      if (hasError) {
        const errMsg =
          responseData?.message ||
          responseData?.error ||
          responseData?.code ||
          `Koneksi gagal (${res.status})`;
        const errStr = typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg);
        const rawC = String(responseData?.code || lastRawCode);

        if (isInvalidCredentialsMessage(`${rawC} ${errStr}`)) {
          return {
            success: false,
            provider: 'mtapi',
            hostUsed: targetCandidate.host,
            portUsed: targetCandidate.port,
            error: mapFriendlyError(errStr, rawC),
            rawCode: rawC,
          };
        }
        lastError = errStr;
        lastRawCode = rawC;
        continue;
      }

      let mtapiId = '';
      if (typeof responseData === 'string') {
        mtapiId = responseData.replace(/^"|"$/g, '');
      } else if (typeof responseData === 'object' && responseData) {
        mtapiId = responseData.id || responseData.sessionId || '';
      }

      if (mtapiId) {
        return finalizeSuccess({
          success: true,
          mtapiId,
          provider: 'mtapi',
          hostUsed: targetCandidate.host,
          portUsed: targetCandidate.port,
        });
      }
    } catch (err: any) {
      lastError = err?.message || lastError;
    }
  }

  return {
    success: false,
    provider: 'mrpc',
    hostUsed: candidateHosts[0]?.host || options.host || clusterName,
    portUsed: candidateHosts[0]?.port || options.port || 443,
    error: mapFriendlyError(lastError, lastRawCode),
    rawCode: lastRawCode,
  };
}

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as any).caches?.default;
    return c && typeof c.match === 'function' && typeof c.put === 'function' ? c : null;
  } catch {
    return null;
  }
}

function getEdgeSessionCacheUrl(sessionId: string): string {
  return `https://mfx-internal.invalid/journal-session-envelope/v2/${encodeURIComponent(sessionId)}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveSessionEdgeCryptoKey(sessionId: string, env?: Env): Promise<CryptoKey | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const procEnv = typeof process !== 'undefined' ? process.env : undefined;
    const envEntropy = [
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_TICKET_SECRET,
      env?.MRPC_API_KEY,
      procEnv?.JOURNAL_SESSION_SECRET,
      procEnv?.VPS_TICKET_SECRET,
      procEnv?.MRPC_API_KEY,
      'mfx-journal-edge-session-v2',
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join('|');
    const rawMaterial = new TextEncoder().encode(`${envEntropy}|${sessionId}`);
    const digest = await subtle.digest('SHA-256', rawMaterial);
    return await subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } catch {
    return null;
  }
}

async function saveSessionToEdgeCache(
  sessionId: string,
  session: JournalSession,
  env?: Env
): Promise<void> {
  if (!sessionId || !session.password) return;
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const key = await deriveSessionEdgeCryptoKey(sessionId, env);
    if (!key) return;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const snapshot = {
      sessionId,
      mtapiId: session.mtapiId || '',
      provider: session.provider,
      ...(session.mrpcRegion ? { mrpcRegion: session.mrpcRegion } : {}),
      ...(typeof session.mrpcPingMs === 'number' ? { mrpcPingMs: session.mrpcPingMs } : {}),
      platform: session.platform,
      accountNumber: session.accountNumber,
      password: session.password,
      brokerName: session.brokerName,
      serverName: session.serverName,
      host: session.host,
      port: session.port,
      accessList: Array.isArray(session.accessList) ? session.accessList : [],
      createdAt: session.createdAt,
      lastActive: Date.now(),
      renewCount: session.renewCount || 0,
      ...(session.accountName ? { accountName: session.accountName } : {}),
      ...(session.companyName ? { companyName: session.companyName } : {}),
      ...(session.tradeMode ? { tradeMode: session.tradeMode } : {}),
      ...(typeof session.isInvestor === 'boolean' ? { isInvestor: session.isInvestor } : {}),
      ...(session.tradingProbeDone ? { tradingProbeDone: true } : {}),
      ...(session.lastValidSummary ? { lastValidSummary: session.lastValidSummary } : {}),
      ...(session.selectedSymbols && session.selectedSymbols.size > 0
        ? { selectedSymbols: Array.from(session.selectedSymbols).slice(0, 64) }
        : {}),
    };
    const encoded = new TextEncoder().encode(JSON.stringify(snapshot));
    const encrypted = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    const envelope = JSON.stringify({
      v: 2,
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(encrypted)),
      updatedAt: Date.now(),
    });
    const req = new Request(getEdgeSessionCacheUrl(sessionId), { method: 'GET' });
    const res = new Response(envelope, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=86400',
      },
    });
    await cache.put(req, res);
    session.lastEdgePersistAt = Date.now();
  } catch {
    // ignore edge cache write errors
  }
}

async function loadSessionFromEdgeCache(
  sessionId: string,
  env?: Env
): Promise<JournalSession | null> {
  if (!sessionId) return null;
  const cache = getEdgeCache();
  if (!cache) return null;
  try {
    const req = new Request(getEdgeSessionCacheUrl(sessionId), { method: 'GET' });
    const match = await cache.match(req);
    if (!match) return null;
    const envelope = (await match.json().catch(() => null)) as any;
    if (!envelope || envelope.v !== 2 || !envelope.iv || !envelope.ct) return null;
    const key = await deriveSessionEdgeCryptoKey(sessionId, env);
    if (!key) return null;
    const iv = base64ToBytes(String(envelope.iv));
    const ct = base64ToBytes(String(envelope.ct));
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    const decoded = JSON.parse(new TextDecoder().decode(decrypted));
    if (!decoded || !decoded.accountNumber || !decoded.password) return null;
    const restored: JournalSession = {
      sessionId,
      mtapiId: decoded.mtapiId ? String(decoded.mtapiId) : '',
      provider: decoded.provider === 'mtapi' ? 'mtapi' : 'mrpc',
      ...(decoded.mrpcRegion === 'sg' || decoded.mrpcRegion === 'de'
        ? { mrpcRegion: decoded.mrpcRegion }
        : {}),
      ...(typeof decoded.mrpcPingMs === 'number' && Number.isFinite(decoded.mrpcPingMs)
        ? { mrpcPingMs: decoded.mrpcPingMs }
        : {}),
      platform: decoded.platform === 'mt5' ? 'mt5' : 'mt4',
      accountNumber: String(decoded.accountNumber),
      password: String(decoded.password),
      brokerName: decoded.brokerName || 'MetaTrader Broker',
      serverName: String(decoded.serverName || decoded.host || ''),
      host: String(decoded.host || decoded.serverName || ''),
      port: Number(decoded.port) || 443,
      accessList: Array.isArray(decoded.accessList) ? decoded.accessList : [],
      createdAt: Number(decoded.createdAt) || Date.now(),
      lastActive: Date.now(),
      renewCount: Number(decoded.renewCount) || 0,
      ...(decoded.accountName ? { accountName: String(decoded.accountName) } : {}),
      ...(decoded.companyName ? { companyName: String(decoded.companyName) } : {}),
      ...(decoded.tradeMode ? { tradeMode: decoded.tradeMode } : {}),
      ...(typeof decoded.isInvestor === 'boolean' ? { isInvestor: decoded.isInvestor } : {}),
      ...(decoded.tradingProbeDone ? { tradingProbeDone: true } : {}),
      ...(decoded.lastValidSummary ? { lastValidSummary: decoded.lastValidSummary } : {}),
      ...(Array.isArray(decoded.selectedSymbols)
        ? { selectedSymbols: new Set(decoded.selectedSymbols.map((s: any) => String(s))) }
        : {}),
    };
    return restored;
  } catch {
    return null;
  }
}

async function deleteSessionFromEdgeCache(sessionId: string): Promise<void> {
  if (!sessionId) return;
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    await cache.delete(new Request(getEdgeSessionCacheUrl(sessionId), { method: 'GET' }));
  } catch {
    // ignore
  }
}

function schedulePersistSessionState(session: JournalSession, env?: Env, force = false): void {
  if (!session.sessionId || !session.password) return;
  const now = Date.now();
  if (!force && session.lastEdgePersistAt && now - session.lastEdgePersistAt < 45_000) {
    return;
  }
  saveSessionToEdgeCache(session.sessionId, session, env).catch(() => {});
}

async function ensureSessionReadyForUpstream(session: JournalSession, env?: Env): Promise<void> {
  if (session.mtapiId) return;
  if (session.sessionId) {
    const restored = await loadSessionFromEdgeCache(session.sessionId, env);
    if (restored && restored.mtapiId) {
      session.mtapiId = restored.mtapiId;
      session.provider = restored.provider;
      if (restored.mrpcRegion) session.mrpcRegion = restored.mrpcRegion;
      if (typeof restored.mrpcPingMs === 'number') session.mrpcPingMs = restored.mrpcPingMs;
      session.host = restored.host || session.host;
      session.port = restored.port || session.port;
      if (!session.lastValidSummary && restored.lastValidSummary) {
        session.lastValidSummary = restored.lastValidSummary;
      }
      return;
    }
  }
  await renewSession(session, env);
}

function sessionJsonResponse(
  session: JournalSession,
  data: any,
  status = 200,
  cacheControl = 'no-cache, no-store, must-revalidate, max-age=0',
  extraHeaders: Record<string, string> = {}
): Response {
  const headers: Record<string, string> = { ...extraHeaders };
  if (session?.mtapiId) {
    headers['x-journal-mtapi-id'] = session.mtapiId;
  }
  return jsonResponse(data, status, cacheControl, headers);
}

/**
 * Re-authenticates an expired MetaTrader session cleanly
 */
async function renewSession(session: JournalSession, env?: Env): Promise<boolean> {
  if (!session.password) {
    return false;
  }

  if (session.renewPromise) {
    return await session.renewPromise;
  }

  const now = Date.now();
  if (session.mtapiId && session.lastRenewAttempt && now - session.lastRenewAttempt < 8000) {
    return true;
  }

  const doRenew = async (): Promise<boolean> => {
    try {
      session.lastRenewAttempt = Date.now();

      const res = await establishMetaTraderConnection({
        platform: session.platform,
        user: session.accountNumber,
        password: session.password!,
        host: session.host,
        port: session.port,
        serverName: session.serverName,
        accessList: session.accessList,
        previousMtapiId: session.mtapiId,
        previousProvider: session.provider,
        previousMrpcRegion: session.mrpcRegion,
        env,
      });

      if (res.success && res.mtapiId) {
        session.mtapiId = res.mtapiId;
        session.provider = res.provider;
        if (res.mrpcRegion) session.mrpcRegion = res.mrpcRegion;
        if (typeof res.mrpcPingMs === 'number') session.mrpcPingMs = res.mrpcPingMs;
        session.host = res.hostUsed;
        session.port = res.portUsed;
        session.lastActive = Date.now();
        session.renewCount = (session.renewCount || 0) + 1;
        if (session.sessionId) {
          await saveSessionToEdgeCache(session.sessionId, session, env);
        }
        mrpcStreamManager.onTerminalRenewed(session);
        return true;
      }

      return false;
    } catch (err: any) {
      console.warn(`[Journal] Error reconnecting session for ${session.accountNumber}:`, err.message);
      return false;
    } finally {
      session.renewPromise = null;
    }
  };

  session.renewPromise = doRenew();
  return await session.renewPromise;
}

/**
 * POST /api/journal/connect
 */
export async function handleJournalConnect(req: Request, env?: Env): Promise<Response> {
  cleanExpiredSessions();

  try {
    const body = await req.json().catch(() => ({}));
    const {
      platform = 'mt4',
      user,
      password,
      host,
      port: customPort,
      brokerName,
      serverName,
      accessList,
    } = body as Record<string, any>;

    const targetServer = String(serverName || host || '').trim();
    if (!user || !password || !targetServer) {
      return errorResponse('Parameter nomor akun (user), password, dan server broker wajib diisi', 400);
    }

    const targetPlatform: 'mt4' | 'mt5' = String(platform).toLowerCase() === 'mt5' ? 'mt5' : 'mt4';
    const parsedPort = customPort ? parseInt(customPort, 10) : 443;
    const cleanAccessList = filterPublicAccess(Array.isArray(accessList) ? accessList : []);
    const cleanUser = String(user).trim();
    const previousSessionId = typeof (body as any)?.previousSessionId === 'string'
      ? (body as any).previousSessionId.trim()
      : '';

    const connectResult = await establishMetaTraderConnection({
      platform: targetPlatform,
      user: cleanUser,
      password: String(password),
      host: String(host || targetServer).trim(),
      port: parsedPort,
      serverName: targetServer,
      accessList: cleanAccessList,
      env,
    });

    if (!connectResult.success || !connectResult.mtapiId) {
      return jsonResponse(
        {
          success: false,
          error: connectResult.error || 'Gagal tersambung ke akun MetaTrader.',
          rawCode: connectResult.rawCode || 'CONNECTION_FAILED',
        },
        400
      );
    }

    // Carry over cached balance/equity metadata (but NEVER stale isInvestor flags) if reconnecting same account
    let inheritedValidSummary: any = undefined;
    if (previousSessionId) {
      const prevSess = sessions.get(previousSessionId) || (await loadSessionFromEdgeCache(previousSessionId, env));
      if (prevSess) {
        if (prevSess.accountNumber === cleanUser && prevSess.lastValidSummary) {
          const { isInvestor: _dropStaleInvestor, ...cleanInheritedSummary } = prevSess.lastValidSummary;
          inheritedValidSummary = cleanInheritedSummary;
        }
        if (prevSess.mtapiId && prevSess.mtapiId !== connectResult.mtapiId) {
          disconnectUpstream(prevSess.provider, prevSess.platform, prevSess.mtapiId, env, prevSess.mrpcRegion).catch(() => {});
        }
      }
      sessions.delete(previousSessionId);
      deleteSessionFromEdgeCache(previousSessionId).catch(() => {});
    }

    // Clean up old stale sessions for same account (> 5 minutes idle) without killing active concurrent sessions
    const staleThreshold = Date.now() - 5 * 60 * 1000;
    for (const [existingId, sess] of sessions.entries()) {
      if (sess.accountNumber === cleanUser && sess.lastActive < staleThreshold) {
        if (sess.mtapiId && sess.mtapiId !== connectResult.mtapiId) {
          disconnectUpstream(sess.provider, sess.platform, sess.mtapiId, env, sess.mrpcRegion).catch(() => {});
        }
        sessions.delete(existingId);
        deleteSessionFromEdgeCache(existingId).catch(() => {});
      }
    }

    const connectStartedAt = Date.now();
    const sessionId = generateSessionId();
    const sessionObj: JournalSession = {
      sessionId,
      mtapiId: connectResult.mtapiId,
      provider: connectResult.provider,
      ...(connectResult.mrpcRegion ? { mrpcRegion: connectResult.mrpcRegion } : {}),
      ...(typeof connectResult.mrpcPingMs === 'number' ? { mrpcPingMs: connectResult.mrpcPingMs } : {}),
      platform: targetPlatform,
      accountNumber: cleanUser,
      password: String(password),
      brokerName: brokerName || 'MetaTrader Broker',
      serverName: targetServer,
      host: connectResult.hostUsed,
      port: connectResult.portUsed,
      accessList: cleanAccessList,
      createdAt: Date.now(),
      lastActive: Date.now(),
      renewCount: 0,
      ...(inheritedValidSummary ? { lastValidSummary: inheritedValidSummary } : {}),
    };

    sessions.set(sessionId, sessionObj);
    await saveSessionToEdgeCache(sessionId, sessionObj, env);

    // Run automatic far-price limit order + immediate close probe when time budget remains
    const elapsedConnectMs = Date.now() - connectStartedAt;
    if (elapsedConnectMs < 15000) {
      await probeAccountTradingPermission(sessionObj, env, true, 12000).catch(() => null);
      await saveSessionToEdgeCache(sessionId, sessionObj, env);
    }

    return sessionJsonResponse(sessionObj, {
      success: true,
      sessionId,
      mtapiId: sessionObj.mtapiId,
      provider: sessionObj.provider,
      ...(sessionObj.mrpcRegion ? { mrpcRegion: sessionObj.mrpcRegion } : {}),
      ...(typeof sessionObj.mrpcPingMs === 'number' ? { mrpcPingMs: sessionObj.mrpcPingMs } : {}),
      account: {
        accountNumber: sessionObj.accountNumber,
        platform: targetPlatform,
        brokerName: sessionObj.brokerName,
        serverName: sessionObj.serverName,
        host: connectResult.hostUsed,
        port: connectResult.portUsed,
        accessList: cleanAccessList,
        connectedAt: sessionObj.createdAt,
        isAutoRenewActive: true,
        ...(sessionObj.mrpcRegion ? { mrpcRegion: sessionObj.mrpcRegion } : {}),
        ...(typeof sessionObj.mrpcPingMs === 'number' ? { mrpcPingMs: sessionObj.mrpcPingMs } : {}),
        ...(typeof sessionObj.isInvestor === 'boolean' ? { isInvestor: sessionObj.isInvestor } : {}),
        tradingAccessVerified: Boolean(sessionObj.tradingProbeDone),
      },
    });
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        error:
          err.name === 'AbortError' || err.name === 'TimeoutError'
            ? 'Koneksi ke broker melebihi batas waktu. Periksa pilihan server dan coba kembali.'
            : err.message || 'Gagal menyambungkan ke akun MetaTrader',
      },
      500
    );
  }
}

function decodeAuthBackupValue(authBackupHeader: string | null | undefined): any | null {
  if (!authBackupHeader) return null;
  try {
    let decodedStr = '';
    try {
      decodedStr = decodeURIComponent(
        Array.prototype.map
          .call(atob(authBackupHeader), (c: string) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
    } catch {
      decodedStr = atob(authBackupHeader);
    }
    const decoded = JSON.parse(decodedStr);
    if (decoded && decoded.accountNumber && decoded.password && (decoded.host || decoded.serverName)) {
      return decoded;
    }
  } catch {
    // ignore decoding errors
  }
  return null;
}

function decodeAuthBackupHeader(req: Request): any | null {
  return decodeAuthBackupValue(req.headers.get('x-journal-session-auth'));
}

export async function restoreSessionWithAuthString(
  sessionId: string,
  authBackupHeader: string,
  env?: Env
): Promise<JournalSession | null> {
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return null;
  const existing = sessions.get(cleanId) || (await loadSessionFromEdgeCache(cleanId, env));
  if (existing) {
    if (!existing.sessionId) existing.sessionId = cleanId;
    sessions.set(cleanId, existing);
    existing.lastActive = Date.now();
    return existing;
  }
  const decoded = decodeAuthBackupValue(authBackupHeader);
  if (!decoded) return null;
  const restoredInvestor = typeof decoded.isInvestor === 'boolean' ? decoded.isInvestor : undefined;
  const restoredVerified = decoded.tradingAccessVerified === true && typeof restoredInvestor === 'boolean';
  const session: JournalSession = {
    sessionId: cleanId,
    mtapiId: decoded.mtapiId ? String(decoded.mtapiId) : '',
    provider: decoded.provider === 'mtapi' ? 'mtapi' : 'mrpc',
    ...(decoded.mrpcRegion === 'sg' || decoded.mrpcRegion === 'de'
      ? { mrpcRegion: decoded.mrpcRegion }
      : {}),
    ...(typeof decoded.mrpcPingMs === 'number' && Number.isFinite(decoded.mrpcPingMs)
      ? { mrpcPingMs: decoded.mrpcPingMs }
      : {}),
    platform: decoded.platform === 'mt5' ? 'mt5' : 'mt4',
    accountNumber: String(decoded.accountNumber),
    password: String(decoded.password),
    brokerName: decoded.brokerName || 'Broker',
    serverName: decoded.serverName || decoded.host,
    ...(decoded.accountName ? { accountName: String(decoded.accountName) } : {}),
    ...(decoded.tradeMode ? { tradeMode: decoded.tradeMode } : {}),
    ...(typeof restoredInvestor === 'boolean' ? { isInvestor: restoredInvestor } : {}),
    ...(restoredVerified ? { tradingProbeDone: true } : {}),
    host: String(decoded.host || decoded.serverName),
    port: decoded.port ? parseInt(decoded.port, 10) : 443,
    accessList: Array.isArray(decoded.accessList) ? decoded.accessList : [],
    createdAt: Date.now(),
    lastActive: Date.now(),
    renewCount: 0,
  };
  sessions.set(cleanId, session);
  saveSessionToEdgeCache(cleanId, session, env).catch(() => {});
  return session;
}

/**
 * Helper to get active session, checking in-memory store, encrypted CF Edge Cache, and client auth backup header
 */
async function getActiveSessionAsync(
  req: Request,
  url: URL,
  env?: Env,
  overrideSessionId?: string
): Promise<{ session: JournalSession; sessionId: string } | null> {
  const sessionId = (overrideSessionId || url.searchParams.get('sessionId') || '').trim();
  if (!sessionId) return null;

  let session = sessions.get(sessionId);

  if (!session) {
    const fromEdge = await loadSessionFromEdgeCache(sessionId, env);
    if (fromEdge) {
      session = fromEdge;
      sessions.set(sessionId, session);
    }
  }

  if (!session) {
    const decoded = decodeAuthBackupHeader(req);
    if (decoded) {
      const restoredInvestor = typeof decoded.isInvestor === 'boolean' ? decoded.isInvestor : undefined;
      const restoredVerified = decoded.tradingAccessVerified === true && typeof restoredInvestor === 'boolean';
      session = {
        sessionId,
        mtapiId: decoded.mtapiId ? String(decoded.mtapiId) : '',
        provider: decoded.provider === 'mtapi' ? 'mtapi' : 'mrpc',
        ...(decoded.mrpcRegion === 'sg' || decoded.mrpcRegion === 'de'
          ? { mrpcRegion: decoded.mrpcRegion }
          : {}),
        ...(typeof decoded.mrpcPingMs === 'number' && Number.isFinite(decoded.mrpcPingMs)
          ? { mrpcPingMs: decoded.mrpcPingMs }
          : {}),
        platform: decoded.platform === 'mt5' ? 'mt5' : 'mt4',
        accountNumber: String(decoded.accountNumber),
        password: String(decoded.password),
        brokerName: decoded.brokerName || 'Broker',
        serverName: decoded.serverName || decoded.host,
        ...(decoded.accountName ? { accountName: String(decoded.accountName) } : {}),
        ...(decoded.tradeMode ? { tradeMode: decoded.tradeMode } : {}),
        ...(typeof restoredInvestor === 'boolean' ? { isInvestor: restoredInvestor } : {}),
        ...(restoredVerified ? { tradingProbeDone: true } : {}),
        host: String(decoded.host || decoded.serverName),
        port: decoded.port ? parseInt(decoded.port, 10) : 443,
        accessList: Array.isArray(decoded.accessList) ? decoded.accessList : [],
        createdAt: Date.now(),
        lastActive: Date.now(),
        renewCount: 0,
      };
      sessions.set(sessionId, session);
      saveSessionToEdgeCache(sessionId, session, env).catch(() => {});
    }
  } else {
    if (!session.sessionId) {
      session.sessionId = sessionId;
    }
    if (!session.mtapiId) {
      const decoded = decodeAuthBackupHeader(req);
      if (decoded?.mtapiId) {
        session.mtapiId = String(decoded.mtapiId);
      }
    }
  }

  if (!session) return null;
  session.lastActive = Date.now();
  return { session, sessionId };
}

function inferTradeMode(rawMode: any, isDemoFlag: any, serverName?: string, fallback?: 'REAL' | 'DEMO' | 'CONTEST'): 'REAL' | 'DEMO' | 'CONTEST' {
  const modeStr = String(rawMode ?? '').trim().toUpperCase();
  if (modeStr) {
    if (modeStr.includes('DEMO') || modeStr === '0' || modeStr.includes('TRIAL')) return 'DEMO';
    if (modeStr.includes('CONTEST') || modeStr === '1') return 'CONTEST';
    if (modeStr.includes('REAL') || modeStr.includes('LIVE') || modeStr === '2') return 'REAL';
  }
  if (typeof isDemoFlag === 'boolean') {
    return isDemoFlag ? 'DEMO' : 'REAL';
  }
  if (fallback) return fallback;
  const srv = String(serverName ?? '').toLowerCase();
  if (srv.includes('demo') || srv.includes('trial')) return 'DEMO';
  if (srv.includes('contest')) return 'CONTEST';
  return 'REAL';
}

function normalizeTradeTimestamp(val: any): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val <= 31536000) return '';
    const ms = val > 1e12 ? val : val * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) && d.getUTCFullYear() >= 1972 ? d.toISOString() : '';
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const secs = Number((val as any).seconds);
    if (Number.isFinite(secs) && secs > 31536000) {
      return new Date(secs * 1000).toISOString();
    }
    return '';
  }
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('0001-01-01') || trimmed.startsWith('1970-01-01T00:00:00')) return '';
  if (/^\d{9,13}$/.test(trimmed)) {
    return normalizeTradeTimestamp(Number(trimmed));
  }
  return trimmed;
}

function resolveTradeTimestamp(...candidates: any[]): string {
  for (const c of candidates) {
    const normalized = normalizeTradeTimestamp(c);
    if (normalized) return normalized;
  }
  return '';
}

function sanitizeAccountDisplayStr(val: any): string {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  if (!s || s === 'undefined' || s === 'null') return '';
  return s;
}

function normalizeAccountSummary(raw: any, session?: JournalSession) {
  const s = raw?.data ?? raw ?? {};
  const rawBalanceVal = s.accountBalance ?? s.balance;
  const rawEquityVal = s.accountEquity ?? s.equity;
  const hasExplicitBalance =
    rawBalanceVal !== undefined &&
    rawBalanceVal !== null &&
    rawBalanceVal !== '' &&
    Number.isFinite(Number(rawBalanceVal));
  const hasExplicitEquity =
    rawEquityVal !== undefined &&
    rawEquityVal !== null &&
    rawEquityVal !== '' &&
    Number.isFinite(Number(rawEquityVal));

  const balance = toNum(rawBalanceVal);
  const equity = toNum(rawEquityVal, balance);
  const rawProfit = s.accountProfit ?? s.profit;
  const profit =
    typeof rawProfit === 'number'
      ? rawProfit
      : rawProfit !== undefined && rawProfit !== null && rawProfit !== ''
      ? toNum(rawProfit)
      : Number((equity - balance).toFixed(2));
  const rawFreeMargin = s.accountMarginFree ?? s.accountFreeMargin ?? s.freeMargin;
  const freeMargin =
    typeof rawFreeMargin === 'number'
      ? rawFreeMargin
      : rawFreeMargin !== undefined && rawFreeMargin !== null && rawFreeMargin !== ''
      ? toNum(rawFreeMargin)
      : equity;

  const accountName =
    sanitizeAccountDisplayStr(
      s.accountUserName ?? s.accountName ?? s.userName ?? s.name ?? s.clientName ?? s.holderName
    ) || sanitizeAccountDisplayStr(session?.accountName);
  const companyName =
    sanitizeAccountDisplayStr(s.accountCompanyName ?? s.companyName ?? s.company) ||
    sanitizeAccountDisplayStr(session?.companyName) ||
    sanitizeAccountDisplayStr(session?.brokerName);
  const tradeMode = inferTradeMode(
    s.accountTradeMode ?? s.tradeMode ?? s.accountType,
    s.isDemo,
    s.serverName ?? s.server ?? session?.serverName,
    session?.tradeMode
  );

  const rawSummaryInvestor =
    typeof s.isInvestor === 'boolean'
      ? s.isInvestor
      : typeof s.investor === 'boolean'
      ? s.investor
      : undefined;

  const isInvestor =
    session?.tradingProbeDone && typeof session.isInvestor === 'boolean'
      ? session.isInvestor
      : rawSummaryInvestor === true
      ? true
      : typeof session?.isInvestor === 'boolean' && session.tradingProbeDone
      ? session.isInvestor
      : undefined;

  if (session) {
    if (accountName && !session.accountName) session.accountName = accountName;
    if (companyName && !session.companyName) session.companyName = companyName;
    if (tradeMode) session.tradeMode = tradeMode;
    if (rawSummaryInvestor === true) {
      session.isInvestor = true;
      session.tradingProbeDone = true;
    } else if (typeof isInvestor === 'boolean') {
      session.isInvestor = isInvestor;
    }
  }

  return {
    balance,
    equity,
    currency: sanitizeAccountDisplayStr(s.accountCurrency || s.currency) || 'USD',
    freeMargin,
    margin: toNum(s.accountMargin ?? s.margin),
    marginLevel: toNum(s.accountMarginLevel ?? s.marginLevel),
    profit,
    leverage: toNum(s.accountLeverage ?? s.leverage, 100),
    credit: toNum(s.accountCredit ?? s.credit),
    ...(accountName ? { accountName } : {}),
    ...(companyName ? { companyName } : {}),
    tradeMode,
    ...(typeof isInvestor === 'boolean' ? { isInvestor } : {}),
    __hasExplicitNumbers: hasExplicitBalance || hasExplicitEquity,
  };
}

function finalizeAccountSummary(
  normalizedWithMeta: ReturnType<typeof normalizeAccountSummary> | null,
  session: JournalSession,
  openTrades: any[],
  env?: Env
): any | null {
  if (!normalizedWithMeta) {
    if (session.lastValidSummary && session.lastValidSummary.balance > 0) {
      return { ...session.lastValidSummary };
    }
    return null;
  }

  const { __hasExplicitNumbers, ...cleanSummary } = normalizedWithMeta;
  const isZeroZero = cleanSummary.balance <= 0 && cleanSummary.equity <= 0;
  const liveFloating =
    openTrades.length > 0
      ? openTrades.reduce(
          (sum, t) => sum + (typeof t.netProfit === 'number' ? t.netProfit : t.profit || 0),
          0
        )
      : null;

  if (isZeroZero) {
    const prev = session.lastValidSummary;
    if (prev && prev.balance > 0) {
      const nextProfit =
        liveFloating !== null ? Number(liveFloating.toFixed(2)) : prev.profit;
      const nextEquity =
        liveFloating !== null ? Number((prev.balance + liveFloating).toFixed(2)) : prev.equity;
      return {
        ...prev,
        ...(cleanSummary.accountName ? { accountName: cleanSummary.accountName } : {}),
        ...(cleanSummary.companyName ? { companyName: cleanSummary.companyName } : {}),
        ...(typeof cleanSummary.isInvestor === 'boolean' ? { isInvestor: cleanSummary.isInvestor } : {}),
        profit: nextProfit,
        equity: nextEquity,
      };
    }
    if (!__hasExplicitNumbers || openTrades.length > 0) {
      return null;
    }
  }

  if (openTrades.length > 0 && cleanSummary.balance > 0 && liveFloating !== null) {
    if (cleanSummary.profit === 0 && liveFloating !== 0) {
      cleanSummary.profit = Number(liveFloating.toFixed(2));
      cleanSummary.equity = Number((cleanSummary.balance + liveFloating).toFixed(2));
    }
  }

  if (cleanSummary.balance > 0 || cleanSummary.equity > 0) {
    session.lastValidSummary = { ...cleanSummary };
    schedulePersistSessionState(session, env, false);
  }

  return cleanSummary;
}

function resolveTradeComment(item: any): string {
  const directCandidates: unknown[] = [
    item?.comment,
    item?.positionComment,
    item?.openComment,
    item?.orderComment,
  ];
  if (Array.isArray(item?.deals)) {
    for (const d of item.deals) {
      if (d?.comment) directCandidates.push(d.comment);
    }
  }
  if (Array.isArray(item?.orders)) {
    for (const o of item.orders) {
      if (o?.comment) directCandidates.push(o.comment);
    }
  }

  let firstNonEmpty = '';
  for (const cand of directCandidates) {
    if (typeof cand !== 'string') continue;
    const trimmed = cand.trim();
    if (!trimmed) continue;
    if (!firstNonEmpty) firstNonEmpty = trimmed;
    if (/(?:MFXVPS|MFX)_[A-Z0-9]+_\d{4,}/i.test(trimmed)) {
      return trimmed;
    }
  }
  return firstNonEmpty;
}

function pickTicketField(...candidates: unknown[]): string | number | undefined {
  for (const cand of candidates) {
    if (cand === undefined || cand === null) continue;
    const str = String(cand).trim();
    if (!str || str === '0') continue;
    return typeof cand === 'number' ? cand : str;
  }
  return undefined;
}

function normalizeTradeItem(
  item: any,
  state: 'closed' | 'open',
  provider: JournalProvider,
  session?: Pick<JournalSession, 'accountNumber' | 'platform' | 'brokerName' | 'serverName'>
) {
  const profit = toNum(item.profit ?? item.positionProfit);
  const commission = toNum(item.positionCommission ?? item.commission ?? item.commision) + toNum(item.fee);
  const swap = toNum(item.positionSwap ?? item.swap);
  const netProfit = profit + commission + swap;

  const rawTypeValue = item.type ?? item.positionType ?? item.dealType ?? item.orderType ?? item.cmd ?? '';
  const rawType = String(rawTypeValue).trim().toUpperCase();
  // Skip pending orders (LIMIT / STOP) or non-trade balance entries
  if (rawType.includes('LIMIT') || rawType.includes('STOP') || rawType.includes('BALANCE') || rawType.includes('CREDIT')) {
    return null;
  }

  let typeStr = '';
  if (rawType.includes('BUY') || rawType === '0') {
    typeStr = 'BUY';
  } else if (rawType.includes('SELL') || rawType === '1') {
    typeStr = 'SELL';
  }

  if (!typeStr) return null;

  let lots = 0;
  if (provider === 'mrpc') {
    lots = toNum(item.lots ?? item.volume ?? item.positionVolume ?? item.currentVolume ?? item.initialVolume);
  } else {
    lots =
      typeof item.closeLots === 'number' && item.closeLots > 0
        ? item.closeLots
        : typeof item.lots === 'number' && item.lots > 0
        ? item.lots
        : typeof item.volume === 'number' && item.volume > 0
        ? item.volume >= 1000
          ? item.volume / 10000000
          : item.volume
        : toNum(item.lots ?? item.closeLots ?? item.volume);
  }

  const symbol = String(item.symbol || '').trim();
  if (!symbol) return null;

  const openPrice = toNum(item.priceOpen ?? item.openPrice ?? item.positionPriceOpen ?? item.price);
  const currentPrice = toNum(item.priceCurrent ?? item.currentPrice ?? item.closePrice ?? item.price, 0);
  const closePrice = toNum(item.closePrice ?? item.priceCurrent ?? item.currentPrice ?? item.price);

  const openTimeRaw = resolveTradeTimestamp(
    item.openTimeUtc,
    item.openTime,
    item.timeCreateUtc,
    item.timeCreate,
    item.timeUtc,
    item.time
  );
  const closeTimeRaw =
    resolveTradeTimestamp(item.closeTimeUtc, item.closeTime) ||
    (state === 'closed' ? resolveTradeTimestamp(item.timeUtc, item.time) || openTimeRaw : '');

  const firstDealTicket = Array.isArray(item.deals) && item.deals.length > 0
    ? pickTicketField(item.deals[0]?.ticket, item.deals[0]?.deal, item.deals[0]?.dealTicket)
    : undefined;
  const firstOrderTicket = Array.isArray(item.orders) && item.orders.length > 0
    ? pickTicketField(item.orders[0]?.ticket, item.orders[0]?.order, item.orders[0]?.orderTicket)
    : undefined;

  const positionTicket = pickTicketField(
    item.positionTicket,
    item.positionId,
    item.ticket,
    item.id
  );
  const orderTicket = pickTicketField(
    item.orderTicket,
    item.orderId,
    item.order,
    firstOrderTicket,
    item.ticket
  );
  const dealTicket = pickTicketField(
    item.dealTicket,
    item.deal,
    item.dealId,
    firstDealTicket
  );
  const primaryTicket = positionTicket ?? orderTicket ?? dealTicket ?? Math.random().toString();
  const magicVal = Number(item.magic ?? item.magicNumber);

  return {
    ticket: primaryTicket,
    ...(positionTicket !== undefined ? { positionTicket } : {}),
    ...(orderTicket !== undefined ? { orderTicket } : {}),
    ...(dealTicket !== undefined ? { dealTicket } : {}),
    ...(Number.isFinite(magicVal) && magicVal > 0 ? { magic: magicVal } : {}),
    ...(currentPrice > 0 ? { currentPrice } : {}),
    ...(session?.brokerName || session?.serverName ? { broker: session.brokerName || session.serverName } : {}),
    ...(session?.platform ? { platform: session.platform } : {}),
    ...(session?.accountNumber ? { accountNumber: session.accountNumber } : {}),
    symbol,
    type: typeStr,
    lots: Math.abs(lots),
    openPrice,
    closePrice,
    openTime: openTimeRaw,
    closeTime: closeTimeRaw,
    commission,
    swap,
    profit: toNum(item.profit ?? item.positionProfit, profit),
    netProfit,
    stopLoss: toNum(item.stopLoss ?? item.positionStopLoss ?? item.sl),
    takeProfit: toNum(item.takeProfit ?? item.positionTakeProfit ?? item.tp),
    comment: resolveTradeComment(item),
    state,
  };
}

function normalizePendingOrderItem(item: any, provider: JournalProvider) {
  if (!item || typeof item !== 'object') return null;
  const rawTypeValue = item.type ?? item.orderType ?? item.cmd ?? '';
  const rawType = String(rawTypeValue).trim().toUpperCase();

  let orderType: 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP' | null = null;
  if (rawType.includes('BUY_LIMIT') || rawType.includes('BUYLIMIT') || rawType === '2') {
    orderType = 'BUY_LIMIT';
  } else if (rawType.includes('SELL_LIMIT') || rawType.includes('SELLLIMIT') || rawType === '3') {
    orderType = 'SELL_LIMIT';
  } else if (rawType.includes('BUY_STOP') || rawType.includes('BUYSTOP') || rawType === '4') {
    orderType = 'BUY_STOP';
  } else if (rawType.includes('SELL_STOP') || rawType.includes('SELLSTOP') || rawType === '5') {
    orderType = 'SELL_STOP';
  }
  if (!orderType) return null;

  const side: 'BUY' | 'SELL' = orderType.startsWith('BUY') ? 'BUY' : 'SELL';
  const symbol = String(item.symbol || '').trim();
  if (!symbol) return null;

  let lots = 0;
  if (provider === 'mrpc') {
    lots = toNum(item.lots ?? item.volumeCurrent ?? item.volumeInitial ?? item.volume);
  } else {
    lots =
      typeof item.lots === 'number' && item.lots > 0
        ? item.lots
        : typeof item.volume === 'number' && item.volume > 0
        ? item.volume >= 1000
          ? item.volume / 10000000
          : item.volume
        : toNum(item.lots ?? item.volumeCurrent ?? item.volume);
  }

  const openPrice = toNum(item.priceOpen ?? item.openPrice ?? item.price);
  if (!Number.isFinite(openPrice) || openPrice <= 0) return null;

  const currentPrice = toNum(item.priceCurrent ?? item.currentPrice ?? item.closePrice, 0);
  const openTimeRaw = resolveTradeTimestamp(
    item.timeSetupUtc,
    item.timeSetup,
    item.openTimeUtc,
    item.openTime,
    item.timeUtc,
    item.time
  );

  return {
    ticket: item.ticket ?? item.orderTicket ?? item.id ?? item.orderId ?? Math.random().toString(),
    symbol,
    orderType,
    side,
    lots: Math.max(0.01, Math.abs(lots)),
    openPrice,
    ...(currentPrice > 0 ? { currentPrice } : {}),
    openTime: openTimeRaw,
    stopLoss: toNum(item.stopLoss ?? item.sl),
    takeProfit: toNum(item.takeProfit ?? item.tp),
    comment: item.comment || '',
  };
}

async function fetchUpstream(
  session: JournalSession,
  mrpcPath: string,
  mrpcParams: Record<string, string>,
  mtapiUrl: string,
  env?: Env,
  timeoutMs: number = 15000
): Promise<{ ok: boolean; status: number; text: string; data: any; expired: boolean; rateLimited: boolean }> {
  const targetUrl =
    session.provider === 'mrpc'
      ? (() => {
          const u = new URL(mrpcPath, getMrpcBaseUrl(session.platform, session.mrpcRegion));
          if (Object.keys(mrpcParams).length > 0) {
            u.search = new URLSearchParams(mrpcParams).toString();
          }
          return u.toString();
        })()
      : mtapiUrl;

  const headers =
    session.provider === 'mrpc'
      ? getMrpcHeaders(env, session.mtapiId)
      : { Accept: 'application/json, text/json, text/plain' };

  const runOnce = async () => {
    const res = await fetch(targetUrl, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    const errInfo = parsed?.error ? extractMrpcErrorMessage(parsed.error) : { code: '', message: '' };
    const combinedErr = `${errInfo.code} ${errInfo.message} ${!parsed ? text : ''}`;
    const hasEnvelopeError = Boolean(parsed?.error);
    const rateLimited = isRateLimitOrBusyError(combinedErr);
    const expired = !rateLimited && isExpiredError(combinedErr, res.status);

    return {
      ok: res.ok && !hasEnvelopeError,
      status: res.status,
      text,
      data: parsed,
      expired,
      rateLimited,
    };
  };

  let out = await runOnce();
  if (out.rateLimited) {
    await new Promise((r) => setTimeout(r, 350));
    out = await runOnce();
  }
  return out;
}

/**
 * GET /api/journal/status?sessionId=...
 */
export async function handleJournalStatus(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, connected: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }

  const { session } = active;

  try {
    await ensureSessionReadyForUpstream(session, env);

    let result = await fetchUpstream(
      session,
      '/CheckConnect',
      {},
      `${MTAPI_BASE[session.platform]}/CheckConnect?id=${encodeURIComponent(session.mtapiId)}`,
      env
    );

    if (result.expired) {
      const renewed = await renewSession(session, env);
      if (renewed) {
        result = await fetchUpstream(
          session,
          '/CheckConnect',
          {},
          `${MTAPI_BASE[session.platform]}/CheckConnect?id=${encodeURIComponent(session.mtapiId)}`,
          env
        );
      }
    }

    let isConnected = result.ok;
    if (session.provider === 'mrpc') {
      const hc = result.data?.data?.healthCheck;
      if (hc) {
        isConnected = Boolean(hc.terminalIsConnectedToMtServer ?? hc.isAlive);
      }
    } else if (result.data !== null) {
      if (typeof result.data === 'boolean') isConnected = result.data;
      else if (typeof result.data?.connected === 'boolean') isConnected = result.data.connected;
      else if (result.data?.code) isConnected = false;
    } else {
      isConnected = result.text.toLowerCase().includes('true') || result.text.toLowerCase().includes('connected');
    }

    return sessionJsonResponse(session, {
      success: true,
      connected: isConnected,
      mtapiId: session.mtapiId,
      provider: session.provider,
      ...(session.mrpcRegion ? { mrpcRegion: session.mrpcRegion } : {}),
      ...(typeof session.mrpcPingMs === 'number' ? { mrpcPingMs: session.mrpcPingMs } : {}),
      accountNumber: session.accountNumber,
      platform: session.platform,
      brokerName: session.brokerName,
      serverName: session.serverName,
      renewCount: session.renewCount || 0,
      isAutoRenewActive: true,
    });
  } catch (err: any) {
    return jsonResponse({
      success: false,
      connected: false,
      error: err.message || 'Gagal memeriksa koneksi',
    });
  }
}

/**
 * GET /api/journal/account?sessionId=...
 */
export async function handleJournalAccount(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }

  const { session } = active;

  try {
    await ensureSessionReadyForUpstream(session, env);

    let result = await fetchUpstream(
      session,
      '/AccountSummary',
      {},
      `${MTAPI_BASE[session.platform]}/AccountSummary?id=${encodeURIComponent(session.mtapiId)}`,
      env
    );

    if (!result.ok && !result.rateLimited) {
      const renewed = await renewSession(session, env);
      if (renewed) {
        result = await fetchUpstream(
          session,
          '/AccountSummary',
          {},
          `${MTAPI_BASE[session.platform]}/AccountSummary?id=${encodeURIComponent(session.mtapiId)}`,
          env
        );
      }
    }

    if (!result.ok || !result.data) {
      if (session.lastValidSummary && session.lastValidSummary.balance > 0) {
        return sessionJsonResponse(
          session,
          {
            success: true,
            provider: session.provider,
            platform: session.platform,
            accountNumber: session.accountNumber,
            accountName: session.accountName || session.lastValidSummary.accountName || '',
            tradeMode: session.tradeMode || session.lastValidSummary.tradeMode || 'REAL',
            ...(typeof session.isInvestor === 'boolean' ? { isInvestor: session.isInvestor } : {}),
            tradingAccessVerified: Boolean(session.tradingProbeDone),
            brokerName: session.brokerName,
            serverName: session.serverName,
            renewCount: session.renewCount || 0,
            summary: session.lastValidSummary,
          },
          200,
          'no-cache, no-store, must-revalidate, max-age=0'
        );
      }
      return jsonResponse({ success: false, error: `Gagal mengambil ringkasan akun (${result.status})` }, result.status || 502);
    }

    const rawSummary = normalizeAccountSummary(result.data, session);
    const summary = finalizeAccountSummary(rawSummary, session, [], env) || (() => {
      const { __hasExplicitNumbers: _, ...rest } = rawSummary;
      return rest;
    })();

    // If mtapi AccountSummary didn't include accountName, fetch /AccountDetails once and cache on session
    if (!summary.accountName && session.provider === 'mtapi' && session.mtapiId) {
      const detailsRes = await fetchUpstream(
        session,
        '/AccountDetails',
        {},
        `${MTAPI_BASE[session.platform]}/AccountDetails?id=${encodeURIComponent(session.mtapiId)}`,
        env,
        6000
      ).catch(() => null);
      if (detailsRes?.ok && detailsRes.data) {
        const d = detailsRes.data?.data ?? detailsRes.data;
        const detName = String(d.accountUserName ?? d.accountName ?? d.name ?? d.userName ?? '').trim();
        const detCompany = String(d.accountCompanyName ?? d.companyName ?? d.company ?? '').trim();
        const detMode = inferTradeMode(d.accountTradeMode ?? d.tradeMode ?? d.accountType, d.isDemo, session.serverName);
        if (detName) {
          session.accountName = detName;
          summary.accountName = detName;
        }
        if (detCompany) {
          session.companyName = detCompany;
          summary.companyName = detCompany;
        }
        if (detMode) {
          session.tradeMode = detMode;
          summary.tradeMode = detMode;
        }
        if (!summary.leverage && d.leverage) {
          summary.leverage = toNum(d.leverage, 100);
        }
      }
    }

    // Auto-verify Investor vs Trading permission via far-limit-order + immediate close probe if not yet verified
    if (
      !session.tradingProbeDone &&
      (session.tradingProbeAttempts || 0) < 2 &&
      url.searchParams.get('skipProbe') !== '1'
    ) {
      const probeRes = await probeAccountTradingPermission(session, env, false, 11000).catch(() => null);
      if (probeRes?.verified && typeof probeRes.isInvestor === 'boolean') {
        summary.isInvestor = probeRes.isInvestor;
        if (session.lastValidSummary) {
          session.lastValidSummary = { ...session.lastValidSummary, isInvestor: probeRes.isInvestor };
        }
      }
      schedulePersistSessionState(session, env, true);
    }

    return sessionJsonResponse(
      session,
      {
        success: true,
        provider: session.provider,
        platform: session.platform,
        accountNumber: session.accountNumber,
        accountName: session.accountName || summary.accountName || '',
        tradeMode: session.tradeMode || summary.tradeMode || 'REAL',
        ...(typeof session.isInvestor === 'boolean' ? { isInvestor: session.isInvestor } : {}),
        tradingAccessVerified: Boolean(session.tradingProbeDone),
        brokerName: session.brokerName,
        serverName: session.serverName,
        renewCount: session.renewCount || 0,
        summary,
      },
      200,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        error: err.message || 'Gagal mengambil data saldo akun',
      },
      500,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  }
}

function extractOpenedList(data: any, platform: 'mt4' | 'mt5', provider: JournalProvider): any[] {
  if (!data) return [];
  if (provider === 'mrpc') {
    const inner = data.data ?? data;
    if (platform === 'mt5') {
      const posInfos = Array.isArray(inner.positionInfos)
        ? inner.positionInfos
        : Array.isArray(inner.positions)
        ? inner.positions
        : [];
      if (posInfos.length > 0) return posInfos;
      return Array.isArray(inner.openedOrders) ? inner.openedOrders : [];
    }
    return Array.isArray(inner.orderInfos) ? inner.orderInfos : [];
  }
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.orders)) return data.orders;
  if (Array.isArray(data.positionInfos)) return data.positionInfos;
  if (Array.isArray(data.orderInfos)) return data.orderInfos;
  return [];
}

function extractPendingList(data: any, platform: 'mt4' | 'mt5', provider: JournalProvider): any[] {
  if (!data) return [];
  if (provider === 'mrpc') {
    const inner = data.data ?? data;
    if (platform === 'mt5') {
      const openedArr = Array.isArray(inner.openedOrders) ? inner.openedOrders : [];
      const orderArr = Array.isArray(inner.orderInfos) ? inner.orderInfos : [];
      const posArr = Array.isArray(inner.positionInfos) ? inner.positionInfos : [];
      return [...openedArr, ...orderArr, ...posArr];
    }
    return Array.isArray(inner.orderInfos) ? inner.orderInfos : [];
  }
  return extractOpenedList(data, platform, provider);
}

function extractHistoryList(data: any, platform: 'mt4' | 'mt5', provider: JournalProvider): any[] {
  if (!data) return [];
  if (provider === 'mrpc') {
    const inner = data.data ?? data;
    if (platform === 'mt5') {
      return Array.isArray(inner.historyPositions) ? inner.historyPositions : [];
    }
    return Array.isArray(inner.ordersInfo) ? inner.ordersInfo : [];
  }
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.orders)) return data.orders;
  if (Array.isArray(data.historyPositions)) return data.historyPositions;
  if (Array.isArray(data.ordersInfo)) return data.ordersInfo;
  return [];
}

async function fetchLiveStateForSession(
  session: JournalSession,
  env?: Env
): Promise<{
  summary: any | null;
  openTradesOk: boolean;
  openTrades: any[];
  pendingOrders: any[];
  isInvestor?: boolean;
  tradingAccessVerified?: boolean;
}> {
  if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) {
    return {
      summary: session.lastValidSummary || null,
      openTradesOk: false,
      openTrades: [],
      pendingOrders: [],
      ...(typeof session.isInvestor === 'boolean' ? { isInvestor: session.isInvestor } : {}),
      tradingAccessVerified: Boolean(session.tradingProbeDone),
    };
  }

  await ensureSessionReadyForUpstream(session, env);

  const fetchBoth = async () =>
    Promise.all([
      fetchUpstream(
        session,
        '/AccountSummary',
        {},
        `${MTAPI_BASE[session.platform]}/AccountSummary?id=${encodeURIComponent(session.mtapiId)}`,
        env
      ).catch(() => null),
      fetchUpstream(
        session,
        '/OpenedOrders',
        {},
        `${MTAPI_BASE[session.platform]}/OpenedOrders?id=${encodeURIComponent(session.mtapiId)}`,
        env
      ).catch(() => null),
    ]);

  let [summaryRes, openedRes] = await fetchBoth();

  const needsRenew =
    !session.mtapiId ||
    (summaryRes && summaryRes.expired) ||
    (openedRes && openedRes.expired);

  if (needsRenew) {
    const renewed = await renewSession(session, env);
    if (renewed) {
      [summaryRes, openedRes] = await fetchBoth();
    }
  }

  let openTrades: any[] = [];
  let pendingOrders: any[] = [];
  const openTradesOk = Boolean(openedRes && openedRes.ok && openedRes.data);
  if (openTradesOk && openedRes?.data) {
    const rawList = extractOpenedList(openedRes.data, session.platform, session.provider);
    openTrades = rawList
      .map((item) => normalizeTradeItem(item, 'open', session.provider, session))
      .filter((t): t is NonNullable<typeof t> => t !== null);

    const rawPending = extractPendingList(openedRes.data, session.platform, session.provider);
    pendingOrders = rawPending
      .map((item) => normalizePendingOrderItem(item, session.provider))
      .filter((p): p is NonNullable<typeof p> => p !== null);
  }

  const rawSummary =
    summaryRes && summaryRes.ok && summaryRes.data
      ? normalizeAccountSummary(summaryRes.data, session)
      : null;
  const summary = finalizeAccountSummary(rawSummary, session, openTrades, env);

  return {
    ...(typeof session.isInvestor === 'boolean' ? { isInvestor: session.isInvestor } : {}),
    tradingAccessVerified: Boolean(session.tradingProbeDone),
    summary,
    openTradesOk,
    openTrades,
    pendingOrders,
  };
}

/**
 * GET /api/journal/live?sessionId=...
 */
export async function handleJournalLive(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }

  const { session } = active;

  // Yield immediately while an interactive order is actively executing on this terminal
  if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) {
    return jsonResponse(
      {
        success: true,
        timestamp: Date.now(),
        provider: session.provider,
        summary: session.lastValidSummary || null,
        openTradesOk: false,
        openTrades: [],
        pendingOrders: [],
        skippedForOrderPriority: true,
      },
      200,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  }

  try {
    const liveState = await fetchLiveStateForSession(session, env);

    return sessionJsonResponse(
      session,
      {
        success: true,
        timestamp: Date.now(),
        provider: session.provider,
        ...liveState,
        openCount: liveState.openTrades.length,
        pendingCount: liveState.pendingOrders.length,
      },
      200,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  } catch (err: any) {
    return jsonResponse(
      { success: false, error: err.message || 'Gagal sinkronisasi data live' },
      500,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  }
}

function buildRawTradeDedupKey(item: any, idxFallback: number): string {
  const ticket = item?.positionTicket ?? item?.ticket ?? item?.id ?? item?.orderId;
  const closeTime = item?.closeTime ?? item?.closeTimeUtc ?? '';
  const openTime = item?.openTime ?? item?.openTimeUtc ?? item?.time ?? '';
  const vol = item?.volume ?? item?.lots ?? '';
  const sym = item?.symbol ?? '';
  if (ticket !== undefined && ticket !== null && String(ticket) !== '') {
    return `${ticket}|${openTime}|${closeTime}|${vol}|${sym}`;
  }
  return `idx:${item?.index ?? item?.sortIndex ?? idxFallback}|${openTime}|${closeTime}|${vol}|${sym}`;
}

function getMrpcRetryDelayMs(data: any): number {
  const props = Array.isArray(data?.error?.properties) ? data.error.properties : [];
  const retryProp = props.find(
    (p: any) => String(p?.errorArgKey || '').toLowerCase() === 'retryafterseconds'
  );
  const secs = Number(retryProp?.errorArgValue);
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(4000, Math.max(500, secs * 1000));
  }
  return 1500;
}

/**
 * GET /api/journal/orders?sessionId=...&from=...&to=...
 */
export async function handleJournalOrders(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }

  const { session } = active;

  const explicitFrom = (url.searchParams.get('from') || '').trim();
  const explicitTo = (url.searchParams.get('to') || '').trim();

  const now = new Date();
  const mtapiFrom = explicitFrom || '2000-01-01T00:00:00.000Z';
  const mtapiTo = explicitTo || new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  try {
    await ensureSessionReadyForUpstream(session, env);

    const fetchOpenedOrders = async () => {
      return await fetchUpstream(
        session,
        '/OpenedOrders',
        {},
        `${MTAPI_BASE[session.platform]}/OpenedOrders?id=${encodeURIComponent(session.mtapiId)}`,
        env,
        15000
      ).catch(() => null);
    };

    const fetchAllMrpcHistory = async (): Promise<{
      rawItems: any[];
      expired: boolean;
      ok: boolean;
      pagesFetched: number;
    }> => {
      const historyPath = session.platform === 'mt5' ? '/PositionsHistory' : '/OrdersHistory';
      const REQUESTED_PAGE_SIZE = 500;
      const MIN_ASSUMED_PAGE_SIZE = 250; // MetaRPC reliably serves >=250 rows/page before partial final page
      const MAX_PAGES = 50; // Up to 12,500 - 25,000 trades

      const collected: any[] = [];
      const seenKeys = new Set<string>();
      let pagesFetched = 0;

      for (let page = 0; page < MAX_PAGES; page++) {
        const historyParams: Record<string, string> =
          session.platform === 'mt5'
            ? {
                sortType: 'AH_POSITION_OPEN_TIME_DESC',
                pageNumber: String(page),
                itemsPerPage: String(REQUESTED_PAGE_SIZE),
              }
            : {
                inputSortMode: 'HISTORY_SORT_BY_CLOSE_TIME_DESC',
                pageNumber: String(page),
                itemsPerPage: String(REQUESTED_PAGE_SIZE),
              };

        if (explicitFrom) {
          historyParams[session.platform === 'mt5' ? 'positionOpenTimeFromUtc' : 'inputFromUtc'] = explicitFrom;
        }
        if (explicitTo) {
          historyParams[session.platform === 'mt5' ? 'positionOpenTimeToUtc' : 'inputToUtc'] = explicitTo;
        }

        let res = await fetchUpstream(
          session,
          historyPath,
          historyParams,
          `${MTAPI_BASE[session.platform]}/OrderHistory?id=${encodeURIComponent(session.mtapiId)}`,
          env,
          25000
        ).catch(() => null);

        if (res && res.rateLimited) {
          await new Promise((r) => setTimeout(r, getMrpcRetryDelayMs(res?.data)));
          res = await fetchUpstream(
            session,
            historyPath,
            historyParams,
            `${MTAPI_BASE[session.platform]}/OrderHistory?id=${encodeURIComponent(session.mtapiId)}`,
            env,
            25000
          ).catch(() => null);
        }

        if (!res) {
          return {
            rawItems: collected,
            expired: false,
            ok: pagesFetched > 0,
            pagesFetched,
          };
        }

        if (res.expired) {
          return {
            rawItems: collected,
            expired: true,
            ok: false,
            pagesFetched,
          };
        }

        if (!res.ok || !res.data) {
          return {
            rawItems: collected,
            expired: false,
            ok: pagesFetched > 0,
            pagesFetched,
          };
        }

        pagesFetched++;
        const inner = res.data?.data ?? res.data;
        const pageItems = extractHistoryList(res.data, session.platform, session.provider);
        const reportedTotal = toNum(inner?.totalCount ?? inner?.arrayTotal, 0);
        const reportedPageSize = toNum(inner?.itemsPerPage, 0);

        if (pageItems.length === 0) {
          // If page 0 returned empty, check page 1 once in case upstream strictly requires 1-based paging
          if (page === 0) {
            continue;
          }
          break;
        }

        let addedInPage = 0;
        for (let i = 0; i < pageItems.length; i++) {
          const item = pageItems[i];
          const dedupKey = buildRawTradeDedupKey(item, collected.length + i);
          if (!seenKeys.has(dedupKey)) {
            seenKeys.add(dedupKey);
            collected.push(item);
            addedInPage++;
          }
        }

        // Stop if we've reached totalCount reported by MT4/MT5
        if (reportedTotal > 0 && collected.length >= reportedTotal) {
          break;
        }

        // Stop if upstream repeated a page or returned zero new trades
        // (Allow checking page 2 if page 1 duplicated page 0, in case a 1-based server clamped page 0 -> 1)
        if (addedInPage === 0) {
          if (page === 1 && (reportedTotal === 0 || collected.length < reportedTotal)) {
            continue;
          }
          break;
        }

        // Stop if this is clearly the final partial page
        const effectiveThreshold =
          reportedPageSize > 0
            ? Math.min(REQUESTED_PAGE_SIZE, reportedPageSize)
            : MIN_ASSUMED_PAGE_SIZE;
        if (pageItems.length < effectiveThreshold) {
          break;
        }
      }

      return {
        rawItems: collected,
        expired: false,
        ok: true,
        pagesFetched,
      };
    };

    const fetchAllOrdersOnce = async () => {
      if (session.provider === 'mrpc') {
        const [historyBundle, openedRes] = await Promise.all([
          fetchAllMrpcHistory(),
          fetchOpenedOrders(),
        ]);
        return { historyBundle, openedRes };
      }

      const [mtapiHistRes, openedRes] = await Promise.all([
        fetchUpstream(
          session,
          '/OrdersHistory',
          {},
          `${MTAPI_BASE[session.platform]}/OrderHistory?id=${encodeURIComponent(session.mtapiId)}&from=${encodeURIComponent(mtapiFrom)}&to=${encodeURIComponent(mtapiTo)}`,
          env,
          25000
        ).catch(() => null),
        fetchOpenedOrders(),
      ]);

      const rawItems =
        mtapiHistRes && mtapiHistRes.ok && mtapiHistRes.data
          ? extractHistoryList(mtapiHistRes.data, session.platform, session.provider)
          : [];

      return {
        historyBundle: {
          rawItems,
          expired: Boolean(mtapiHistRes?.expired),
          ok: Boolean(mtapiHistRes?.ok),
          pagesFetched: mtapiHistRes?.ok ? 1 : 0,
        },
        openedRes,
      };
    };

    let { historyBundle, openedRes } = await fetchAllOrdersOnce();

    const needsRenew =
      !session.mtapiId ||
      historyBundle.expired ||
      Boolean(openedRes && openedRes.expired);

    if (needsRenew) {
      const renewed = await renewSession(session, env);
      if (renewed) {
        ({ historyBundle, openedRes } = await fetchAllOrdersOnce());
      }
    }

    if (!historyBundle.ok && historyBundle.rawItems.length === 0) {
      return jsonResponse(
        {
          success: false,
          error: 'Gagal mengambil riwayat transaksi dari server MetaTrader. Silakan coba sinkronisasi ulang.',
        },
        502,
        'no-cache, no-store, must-revalidate, max-age=0'
      );
    }

    const openTradesOk = Boolean(openedRes && openedRes.ok && openedRes.data);
    const rawOpened = openTradesOk && openedRes?.data
      ? extractOpenedList(openedRes.data, session.platform, session.provider)
      : [];
    const rawPending = openTradesOk && openedRes?.data
      ? extractPendingList(openedRes.data, session.platform, session.provider)
      : [];

    const validClosedTrades = historyBundle.rawItems
      .map((t) => normalizeTradeItem(t, 'closed', session.provider, session))
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => {
        const tA = new Date(a.closeTime || a.openTime || 0).getTime() || 0;
        const tB = new Date(b.closeTime || b.openTime || 0).getTime() || 0;
        return tB - tA;
      });

    const openTrades = rawOpened
      .map((t) => normalizeTradeItem(t, 'open', session.provider, session))
      .filter((t): t is NonNullable<typeof t> => t !== null);

    const pendingOrders = rawPending
      .map((p) => normalizePendingOrderItem(p, session.provider))
      .filter((p): p is NonNullable<typeof p> => p !== null);

    return sessionJsonResponse(
      session,
      {
        success: true,
        provider: session.provider,
        platform: session.platform,
        accountNumber: session.accountNumber,
        renewCount: session.renewCount || 0,
        trades: validClosedTrades,
        openTradesOk,
        openTrades,
        pendingOrders,
        count: validClosedTrades.length,
        openCount: openTrades.length,
        pendingCount: pendingOrders.length,
        pagesFetched: historyBundle.pagesFetched,
      },
      200,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        error: err.message || 'Gagal mengambil riwayat transaksi',
      },
      500
    );
  }
}

/**
 * POST /api/journal/renew
 */
export async function handleJournalRenew(req: Request, env?: Env): Promise<Response> {
  try {
    const body = await req.json().catch(() => ({}));
    const { sessionId, user, password, host, port, platform, serverName, accessList } = body as Record<string, any>;
    const url = new URL(req.url);

    let session = sessionId
      ? (await getActiveSessionAsync(req, url, env, String(sessionId).trim()))?.session || null
      : null;

    const newSessionId = sessionId || generateSessionId();
    if (!session && user && password && (host || serverName)) {
      const targetPlatform: 'mt4' | 'mt5' = String(platform).toLowerCase() === 'mt5' ? 'mt5' : 'mt4';
      const targetServer = String(serverName || host).trim();
      const connectRes = await establishMetaTraderConnection({
        platform: targetPlatform,
        user: String(user).trim(),
        password: String(password),
        host: String(host || targetServer).trim(),
        port: port ? parseInt(port, 10) : 443,
        serverName: targetServer,
        accessList: filterPublicAccess(Array.isArray(accessList) ? accessList : []),
        env,
      });

      if (!connectRes.success || !connectRes.mtapiId) {
        return jsonResponse({ success: false, error: connectRes.error || 'Gagal memperbarui sesi.' }, 400);
      }

      session = {
        sessionId: newSessionId,
        mtapiId: connectRes.mtapiId,
        provider: connectRes.provider,
        platform: targetPlatform,
        accountNumber: String(user).trim(),
        password: String(password),
        brokerName: serverName || 'Broker',
        serverName: targetServer,
        host: connectRes.hostUsed,
        port: connectRes.portUsed,
        accessList: filterPublicAccess(Array.isArray(accessList) ? accessList : []),
        createdAt: Date.now(),
        lastActive: Date.now(),
        renewCount: 1,
      };
      sessions.set(newSessionId, session);
      await saveSessionToEdgeCache(newSessionId, session, env);

      return sessionJsonResponse(session, {
        success: true,
        sessionId: newSessionId,
        mtapiId: session.mtapiId,
        provider: session.provider,
        renewed: true,
      });
    }

    if (!session) {
      return jsonResponse({ success: false, error: 'Sesi tidak ditemukan untuk diperbarui' }, 404);
    }

    const renewed = await renewSession(session, env);
    if (!renewed) {
      return jsonResponse({ success: false, error: 'Gagal memperbarui koneksi ke broker' }, 500);
    }

    return sessionJsonResponse(session, {
      success: true,
      sessionId: session.sessionId || newSessionId,
      mtapiId: session.mtapiId,
      provider: session.provider,
      renewed: true,
      renewCount: session.renewCount,
    });
  } catch (err: any) {
    return jsonResponse({ success: false, error: err.message || 'Gagal memperbarui sesi' }, 500);
  }
}

/**
 * POST /api/journal/disconnect
 */
export async function handleJournalDisconnect(req: Request, url: URL, env?: Env): Promise<Response> {
  let sessionId = url.searchParams.get('sessionId') || '';
  if (!sessionId) {
    try {
      const body = await req.json().catch(() => ({}));
      sessionId = body.sessionId || '';
    } catch {
      // ignore
    }
  }

  if (sessionId) {
    mrpcStreamManager.disposeSession(sessionId);
    const restored = sessions.get(sessionId) || (await loadSessionFromEdgeCache(sessionId, env));
    await deleteSessionFromEdgeCache(sessionId);
    if (restored) {
      await disconnectUpstream(restored.provider, restored.platform, restored.mtapiId, env, restored.mrpcRegion);
      sessions.delete(sessionId);
    }
  }

  return jsonResponse({
    success: true,
    message: 'Koneksi MetaTrader berhasil diputuskan.',
  });
}

// =========================================================================
// BROKER SYMBOLS, LIVE QUOTES, HISTORICAL BARS & REAL ORDER EXECUTION
// =========================================================================

const ALLOWED_ORDER_OPS = new Set([
  'BUY',
  'SELL',
  'BUY_LIMIT',
  'SELL_LIMIT',
  'BUY_STOP',
  'SELL_STOP',
]);

function isValidBrokerSymbolName(symbol: unknown): symbol is string {
  if (typeof symbol !== 'string') return false;
  const trimmed = symbol.trim();
  return trimmed.length > 0 && trimmed.length <= 32 && /^[A-Za-z0-9._#+\-/=]+$/.test(trimmed);
}

function isValidTicketValue(ticket: unknown): boolean {
  if (typeof ticket === 'number') return Number.isSafeInteger(ticket) && ticket > 0;
  if (typeof ticket === 'string') return /^[0-9]{1,24}$/.test(ticket.trim());
  return false;
}

function isValidPositiveTradeNumber(val: unknown, min = 0.000001, max = 1e9): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

function isFrozenOrderError(rawCode: string, rawMsg: string): boolean {
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();
  const codeTrim = String(rawCode || '').trim().toLowerCase();
  return (
    combined.includes('trade_retcode_frozen') ||
    combined.includes('order or position frozen') ||
    combined.includes('position frozen') ||
    combined.includes('order frozen') ||
    /\b10029\b/.test(combined) ||
    codeTrim === '10029' ||
    /\bfrozen\b/.test(combined)
  );
}

/**
 * Errors that explicitly prove the session is logged in with an Investor (Read-Only) password.
 * Never classify symbol-level TRADE_DISABLED (10017), FROZEN (10029), or transient AT flags as Investor.
 */
function isStrictAccountInvestorError(rawCode: string, rawMsg: string): boolean {
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();
  return (
    combined.includes('investor') ||
    combined.includes('only_investor') ||
    combined.includes('read_only') ||
    combined.includes('readonly') ||
    combined.includes('read-only') ||
    combined.includes('trade_retcode_only_investor')
  );
}

/**
 * Terminal-level AutoTrading / trade-prohibited codes (can happen on investor accounts OR when AT/EA disabled).
 */
function isTerminalTradeProhibitedError(rawCode: string, rawMsg: string): boolean {
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();
  return (
    combined.includes('autotrading disabled') ||
    combined.includes('auto trading disabled') ||
    combined.includes('client_disables_at') ||
    combined.includes('server_disables_at') ||
    combined.includes('trade_prohibited') ||
    /\b10027\b/.test(combined) ||
    /\b10026\b/.test(combined) ||
    /\b4109\b/.test(combined) ||
    /\b4752\b/.test(combined) ||
    /\b4753\b/.test(combined)
  );
}

/**
 * Broad trading-rejected signal used across multi-symbol probing (where a single symbol might return 10017 TRADE_DISABLED
 * on Cent/suffix accounts, while genuine Investor accounts reject ALL tradable symbols).
 */
function isInvestorErrorSignal(rawCode: string, rawMsg: string): boolean {
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();
  const codeTrim = String(rawCode || '').trim().toLowerCase();
  return (
    isStrictAccountInvestorError(rawCode, rawMsg) ||
    isTerminalTradeProhibitedError(rawCode, rawMsg) ||
    combined.includes('trade_disabled') ||
    combined.includes('trade disabled') ||
    combined.includes('trading is disabled') ||
    combined.includes('trading disabled') ||
    combined.includes('not_allowed') ||
    combined.includes('not allowed') ||
    combined.includes('no_trading') ||
    /\b10017\b/.test(combined) ||
    /\berror\s*133\b/.test(combined) ||
    codeTrim === '133' ||
    codeTrim === 'err_trade_disabled'
  );
}

function markSessionTradingConfirmed(session: JournalSession, env?: Env) {
  const needsUpdate = session.isInvestor !== false || !session.tradingProbeDone;
  session.isInvestor = false;
  session.tradingProbeDone = true;
  if (session.lastValidSummary && session.lastValidSummary.isInvestor !== false) {
    session.lastValidSummary = { ...session.lastValidSummary, isInvestor: false };
  }
  if (needsUpdate) {
    schedulePersistSessionState(session, env, true);
  }
}

function mapTradingError(
  rawCode: string,
  rawMsg: string,
  confirmedInvestorSession: boolean = false
): { message: string; isReadOnlyInvestor: boolean; frozen?: boolean } {
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();
  const codeTrim = String(rawCode || '').trim().toLowerCase();

  if (isFrozenOrderError(rawCode, rawMsg)) {
    return {
      message:
        'Order atau posisi sedang dibekukan sementara oleh server broker (Frozen). Sistem akan mencoba ulang otomatis.',
      isReadOnlyInvestor: false,
      frozen: true,
    };
  }
  if (isStrictAccountInvestorError(rawCode, rawMsg)) {
    return {
      message:
        'Akun terhubung dengan Password Investor (Read-Only). Hubungkan ulang dengan Trading Password untuk mengeksekusi order.',
      isReadOnlyInvestor: true,
    };
  }
  if (isTerminalTradeProhibitedError(rawCode, rawMsg)) {
    if (confirmedInvestorSession) {
      return {
        message:
          'Akun terhubung dengan Password Investor (Read-Only). Hubungkan ulang dengan Trading Password untuk mengeksekusi order.',
        isReadOnlyInvestor: true,
      };
    }
    return {
      message:
        'Eksekusi / AutoTrading sementara dinonaktifkan pada terminal atau server broker. Pastikan izin trading akun aktif.',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('trade_disabled') ||
    combined.includes('trade disabled') ||
    combined.includes('trading is disabled') ||
    combined.includes('trading disabled') ||
    combined.includes('not_allowed') ||
    combined.includes('not allowed') ||
    combined.includes('no_trading') ||
    /\b10017\b/.test(combined) ||
    /\berror\s*133\b/.test(combined) ||
    codeTrim === '133' ||
    codeTrim === 'err_trade_disabled'
  ) {
    if (confirmedInvestorSession) {
      return {
        message:
          'Akun terhubung dengan Password Investor (Read-Only). Hubungkan ulang dengan Trading Password untuk mengeksekusi order.',
        isReadOnlyInvestor: true,
      };
    }
    return {
      message:
        'Trading untuk instrumen atau order ini sedang dinonaktifkan sementara oleh broker (Trade Disabled).',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('not_enough_money') ||
    combined.includes('no money') ||
    combined.includes('10019') ||
    /\berror\s*134\b/.test(combined)
  ) {
    return {
      message: 'Margin atau saldo akun MetaTrader tidak mencukupi untuk membuka order ini.',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('market_closed') ||
    combined.includes('market is closed') ||
    combined.includes('10018') ||
    /\berror\s*132\b/.test(combined)
  ) {
    return {
      message: 'Pasar sedang tutup untuk instrumen ini pada server broker.',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('invalid_volume') ||
    combined.includes('invalid lots') ||
    combined.includes('10014') ||
    /\berror\s*131\b/.test(combined)
  ) {
    return {
      message: 'Ukuran volume (lot) tidak sesuai aturan minimum/step broker.',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('invalid_stops') ||
    combined.includes('invalid s/l') ||
    combined.includes('invalid t/p') ||
    combined.includes('10016') ||
    /\berror\s*130\b/.test(combined)
  ) {
    return {
      message: 'Level Stop Loss atau Take Profit terlalu dekat dengan harga pasar atau tidak valid.',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('invalid_price') ||
    combined.includes('requote') ||
    combined.includes('off quotes') ||
    combined.includes('10015') ||
    /\berror\s*129\b/.test(combined) ||
    /\berror\s*136\b/.test(combined) ||
    /\berror\s*138\b/.test(combined)
  ) {
    return {
      message: 'Harga order berubah atau di luar batas pasar saat ini. Silakan coba ulang.',
      isReadOnlyInvestor: false,
    };
  }
  if (
    combined.includes('invalid_fill') ||
    combined.includes('unsupported filling') ||
    combined.includes('filling mode') ||
    combined.includes('10030')
  ) {
    return {
      message: 'Mode filling order MT5 tidak didukung untuk simbol ini pada server broker.',
      isReadOnlyInvestor: false,
    };
  }
  if (isRateLimitOrBusyError(combined)) {
    return {
      message: 'Server MetaTrader sedang padat (rate limit). Tunggu beberapa detik lalu coba eksekusi ulang.',
      isReadOnlyInvestor: false,
    };
  }
  if (isExpiredError(combined)) {
    return {
      message: 'Sesi koneksi MetaTrader kedaluwarsa. Sistem akan menyambungkan ulang, silakan coba lagi atau tekan Sinkron.',
      isReadOnlyInvestor: false,
    };
  }
  if (combined.includes('timeout') || combined.includes('aborterror')) {
    return {
      message: 'Waktu tunggu eksekusi ke server broker habis. Periksa posisi terbuka Anda.',
      isReadOnlyInvestor: false,
    };
  }
  const cleanMsg = (rawMsg || rawCode || '').trim();
  return {
    message: cleanMsg ? `Gagal mengeksekusi order MetaTrader: ${cleanMsg}` : 'Gagal mengeksekusi order ke server broker.',
    isReadOnlyInvestor: false,
  };
}

function buildMtapiUrl(
  session: JournalSession,
  path: string,
  params: Record<string, string | string[]>
): string {
  const u = new URL(path, MTAPI_BASE[session.platform]);
  u.searchParams.set('id', session.mtapiId);
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) {
      v.forEach((item) => u.searchParams.append(k, item));
    } else if (v !== undefined && v !== '') {
      u.searchParams.set(k, v);
    }
  }
  return u.toString();
}

async function fetchUpstreamFlex(
  session: JournalSession,
  mrpcPath: string,
  mrpcParams: Array<[string, string]>,
  mtapiPath: string,
  mtapiParams: Record<string, string | string[]>,
  env?: Env,
  timeoutMs: number = 15000,
  fastRetry: boolean = false
): Promise<{ ok: boolean; status: number; text: string; data: any; expired: boolean; rateLimited: boolean; errCode: string; errMsg: string }> {
  const runOnce = async () => {
    const targetUrl =
      session.provider === 'mrpc'
        ? (() => {
            const u = new URL(mrpcPath, getMrpcBaseUrl(session.platform, session.mrpcRegion));
            for (const [k, v] of mrpcParams) {
              u.searchParams.append(k, v);
            }
            return u.toString();
          })()
        : buildMtapiUrl(session, mtapiPath, mtapiParams);

    const headers =
      session.provider === 'mrpc'
        ? getMrpcHeaders(env, session.mtapiId)
        : { Accept: 'application/json, text/json, text/plain' };

    const res = await fetch(targetUrl, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    const mrpcErr = parsed?.error ? extractMrpcErrorMessage(parsed.error) : { code: '', message: '' };
    const retCodeRaw = parsed?.data?.returnedCode;
    const hasMt5TradeFailure =
      session.provider === 'mrpc' &&
      session.platform === 'mt5' &&
      typeof retCodeRaw === 'number' &&
      retCodeRaw !== 0 &&
      retCodeRaw !== 10008 &&
      retCodeRaw !== 10009 &&
      retCodeRaw !== 10010;
    const mt5RetErrCode = hasMt5TradeFailure
      ? String(parsed?.data?.returnedStringCode || retCodeRaw)
      : '';
    const mt5RetErrMsg = hasMt5TradeFailure
      ? String(parsed?.data?.returnedCodeDescription || parsed?.data?.comment || mt5RetErrCode)
      : '';

    const mtapiErrCode = !parsed?.error && !hasMt5TradeFailure && parsed?.code && !parsed?.ticket && !parsed?.order ? String(parsed.code) : '';
    const mtapiErrMsg =
      !parsed?.error && !hasMt5TradeFailure && (parsed?.message || parsed?.error) && !parsed?.ticket && !parsed?.order
        ? String(parsed.message || parsed.error || '')
        : '';

    const errCode = mrpcErr.code || mt5RetErrCode || mtapiErrCode;
    const errMsg = mrpcErr.message || mt5RetErrMsg || mtapiErrMsg || (!res.ok ? text : '');
    const combinedErr = `${errCode} ${errMsg} ${!parsed ? text : ''}`;
    const hasEnvelopeError = Boolean(parsed?.error) || hasMt5TradeFailure || Boolean(mtapiErrCode);
    const rateLimited = isRateLimitOrBusyError(combinedErr, res.status);
    const expired = !rateLimited && isExpiredError(combinedErr, res.status);

    return {
      ok: res.ok && !hasEnvelopeError,
      status: res.status,
      text,
      data: parsed,
      expired,
      rateLimited,
      errCode,
      errMsg,
    };
  };

  await ensureSessionReadyForUpstream(session, env);

  let res = await runOnce();
  if (res.rateLimited) {
    const baseDelay = fastRetry
      ? Math.max(200, getMrpcRetryDelayMs(res.data))
      : Math.max(700, getMrpcRetryDelayMs(res.data));
    const delays = fastRetry
      ? [Math.min(250, baseDelay), Math.min(500, baseDelay * 2)]
      : [baseDelay, Math.min(3000, baseDelay * 2)];
    for (const delay of delays) {
      await new Promise((r) => setTimeout(r, delay));
      res = await runOnce();
      if (!res.rateLimited) break;
    }
  }
  if (res.expired) {
    const renewed = await renewSession(session, env);
    if (renewed) {
      res = await runOnce();
      if (res.rateLimited) {
        await new Promise((r) => setTimeout(r, fastRetry ? 250 : Math.max(1000, getMrpcRetryDelayMs(res.data))));
        res = await runOnce();
      }
    }
  }
  return res;
}

async function ensureSymbolSelected(
  session: JournalSession,
  symbol: string,
  env?: Env
): Promise<{ ok: boolean; errCode: string; errMsg: string }> {
  if (!session.selectedSymbols) {
    session.selectedSymbols = new Set<string>();
  }
  if (session.selectedSymbols.has(symbol)) {
    return { ok: true, errCode: '', errMsg: '' };
  }

  if (session.provider === 'mrpc') {
    const res = await fetchUpstreamFlex(
      session,
      '/SymbolSelect',
      [
        ['symbol', symbol],
        ['select', 'true'],
      ],
      '/SymbolSelect',
      { symbol, select: 'true' },
      env,
      3000,
      true
    ).catch((err: any) => ({
      ok: false,
      errCode: 'SYMBOL_SELECT_ERROR',
      errMsg: err?.message || 'SymbolSelect request failed',
    }));

    if (res?.ok) {
      session.selectedSymbols.add(symbol);
      schedulePersistSessionState(session, env, false);
      return { ok: true, errCode: '', errMsg: '' };
    }
    return {
      ok: false,
      errCode: String(res?.errCode || 'SYMBOL_SELECT_ERROR'),
      errMsg: String(res?.errMsg || ''),
    };
  }

  session.selectedSymbols.add(symbol);
  schedulePersistSessionState(session, env, false);
  return { ok: true, errCode: '', errMsg: '' };
}

const PRIORITY_SYMBOL_RANK = [
  'XAUUSD',
  'XAGUSD',
  'USOIL',
  'UKOIL',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'AUDUSD',
  'USDCAD',
  'USDCHF',
  'NZDUSD',
  'EURJPY',
  'GBPJPY',
  'EURGBP',
  'BTCUSD',
  'ETHUSD',
  'USTEC',
  'US30',
  'US500',
  'DE30',
  'UK100',
  'JP225',
  'HK50',
];

function getSymbolSortPriority(sym: string, tradeAllowed?: boolean): number {
  const canon = canonicalizeBrokerSymbolServer(sym);
  const idx = PRIORITY_SYMBOL_RANK.indexOf(canon);
  const baseRank = idx >= 0 ? idx : 100;
  const disabledPenalty = tradeAllowed === false ? 1000 : 0;
  return disabledPenalty + baseRank * 10 + Math.min(9, sym.length - canon.length);
}

function normalizeBrokerSymbolItem(raw: any, fallbackName?: string) {
  const info =
    raw?.symbolInfo && typeof raw.symbolInfo === 'object'
      ? raw.symbolInfo
      : raw?.symbol && typeof raw.symbol === 'object'
      ? raw.symbol
      : {};
  const grp =
    raw?.symbolGroup && typeof raw.symbolGroup === 'object'
      ? raw.symbolGroup
      : raw?.symbolGroupInfo && typeof raw.symbolGroupInfo === 'object'
      ? raw.symbolGroupInfo
      : raw?.group && typeof raw.group === 'object'
      ? raw.group
      : raw?.groupParams && typeof raw.groupParams === 'object'
      ? raw.groupParams
      : {};

  const sym = String(
    (typeof raw === 'string' ? raw : '') ||
      (typeof raw?.symbol === 'string' ? raw.symbol : '') ||
      (typeof raw?.symbolName === 'string' ? raw.symbolName : '') ||
      (typeof raw?.symbolname === 'string' ? raw.symbolname : '') ||
      (typeof raw?.name === 'string' ? raw.name : '') ||
      (typeof info?.symbolName === 'string' ? info.symbolName : '') ||
      (typeof info?.symbolname === 'string' ? info.symbolname : '') ||
      (typeof info?.symbol === 'string' ? info.symbol : '') ||
      (typeof info?.name === 'string' ? info.name : '') ||
      fallbackName ||
      ''
  ).trim();
  if (!sym) return null;

  const rawPointVal = toNum(raw?.point ?? raw?.points ?? info?.point ?? info?.points, 0);
  const rawTickSizeVal = toNum(
    raw?.tradeTickSize ??
      raw?.tradeticksize ??
      raw?.tickSize ??
      raw?.ticksize ??
      info?.tradeTickSize ??
      info?.tradeticksize ??
      info?.tickSize ??
      info?.ticksize,
    0
  );
  const rawDigits = raw?.digits ?? info?.digits ?? raw?.precision ?? info?.precision;
  const hasExplicitDigits = rawDigits !== undefined && rawDigits !== null && Number.isFinite(Number(rawDigits));
  const digits = Math.max(
    0,
    Math.min(
      10,
      Math.round(
        hasExplicitDigits
          ? Number(rawDigits)
          : inferDigitsFromPoint(rawPointVal > 0 ? rawPointVal : rawTickSizeVal > 0 ? rawTickSizeVal : undefined, 5)
      )
    )
  );
  const point = deriveBrokerPointSize(digits, rawPointVal > 0 ? rawPointVal : undefined);
  const tickSize = rawTickSizeVal > 0 ? rawTickSizeVal : point;
  const bid = toNum(raw?.bid ?? raw?.lastQuote?.bid ?? raw?.tick?.bid ?? info?.bid, 0);
  const ask = toNum(raw?.ask ?? raw?.lastQuote?.ask ?? raw?.tick?.ask ?? info?.ask, 0);
  const pipSize = deriveBrokerPipSize(
    digits,
    point,
    tickSize,
    sym,
    undefined,
    bid > 0 ? bid : ask > 0 ? ask : undefined
  );

  const tickValue =
    toNum(
      raw?.tradeTickValue ??
        raw?.tradetickvalue ??
        raw?.tickValue ??
        raw?.tickvalue ??
        info?.tradeTickValue ??
        info?.tradetickvalue ??
        info?.tickValue ??
        info?.tickvalue,
      0
    ) || undefined;
  const tickValueProfit =
    toNum(
      raw?.tradeTickValueProfit ??
        raw?.tradetickvalueprofit ??
        raw?.tickValueProfit ??
        raw?.tickvalueprofit ??
        info?.tradeTickValueProfit ??
        info?.tickValueProfit,
      0
    ) || undefined;
  const tickValueLoss =
    toNum(
      raw?.tradeTickValueLoss ??
        raw?.tradetickvalueloss ??
        raw?.tickValueLoss ??
        raw?.tickvalueloss ??
        info?.tradeTickValueLoss ??
        info?.tickValueLoss,
      0
    ) || undefined;

  const stopsLevelRaw =
    raw?.tradeStopsLevel ??
    raw?.tradestopslevel ??
    raw?.stopsLevel ??
    raw?.stopslevel ??
    info?.tradeStopsLevel ??
    info?.stopsLevel;
  const freezeLevelRaw =
    raw?.tradeFreezeLevel ??
    raw?.tradefreezelevel ??
    raw?.freezeLevel ??
    raw?.freezelevel ??
    info?.tradeFreezeLevel ??
    info?.freezeLevel;
  const stopsLevel =
    stopsLevelRaw !== undefined && stopsLevelRaw !== null && Number.isFinite(Number(stopsLevelRaw))
      ? Math.max(0, Math.round(Number(stopsLevelRaw)))
      : undefined;
  const freezeLevel =
    freezeLevelRaw !== undefined && freezeLevelRaw !== null && Number.isFinite(Number(freezeLevelRaw))
      ? Math.max(0, Math.round(Number(freezeLevelRaw)))
      : undefined;

  const tradeModeVal = String(raw?.tradeMode ?? raw?.trademode ?? info?.tradeMode ?? grp?.tradeMode ?? '').toUpperCase();
  const tradeDisabled =
    tradeModeVal.includes('DISABLED') ||
    tradeModeVal.includes('CLOSE') ||
    tradeModeVal === '0' ||
    tradeModeVal === '3' ||
    raw?.tradeAllowed === false ||
    info?.tradeAllowed === false;

  const minLotsRaw = grp?.minLots ?? raw?.volumeMin ?? raw?.volumemin ?? raw?.minLot ?? info?.volumeMin;
  const maxLotsRaw = grp?.maxLots ?? raw?.volumeMax ?? raw?.volumemax ?? raw?.maxLot ?? info?.volumeMax;
  const stepLotsRaw = grp?.lotsStep ?? raw?.volumeStep ?? raw?.volumestep ?? raw?.lotStep ?? info?.volumeStep;

  const minVolume =
    minLotsRaw !== undefined && Number(minLotsRaw) > 0
      ? Number(minLotsRaw)
      : raw?.minVolume !== undefined && Number(raw.minVolume) > 0 && Number(raw.minVolume) <= 10
      ? Number(raw.minVolume)
      : 0.01;
  const maxVolume =
    maxLotsRaw !== undefined && Number(maxLotsRaw) > 0
      ? Number(maxLotsRaw)
      : raw?.maxVolume !== undefined && Number(raw.maxVolume) > 0 && Number(raw.maxVolume) <= 10000
      ? Number(raw.maxVolume)
      : 100;
  const volumeStep =
    stepLotsRaw !== undefined && Number(stepLotsRaw) > 0
      ? Number(stepLotsRaw)
      : raw?.volumeStep !== undefined && Number(raw.volumeStep) > 0 && Number(raw.volumeStep) <= 10
      ? Number(raw.volumeStep)
      : 0.01;

  const groupName =
    String(
      grp?.groupName ??
        grp?.name ??
        raw?.groupName ??
        raw?.category ??
        raw?.sectorName ??
        (typeof raw?.group === 'string' ? raw.group : '') ??
        raw?.path ??
        raw?.basis ??
        info?.category ??
        info?.basis ??
        ''
    ).trim() || undefined;

  const description = String(
    raw?.symDescription ?? raw?.symdescription ?? raw?.description ?? info?.symDescription ?? info?.description ?? ''
  ).trim();

  const currencyBase =
    String(
      raw?.currencyBase ??
        raw?.currencybase ??
        raw?.baseCurrency ??
        info?.currencyBase ??
        info?.baseCurrency ??
        ''
    ).trim() || undefined;
  const currencyProfit =
    String(
      raw?.currencyProfit ??
        raw?.currencyprofit ??
        raw?.profitCurrency ??
        info?.currencyProfit ??
        info?.profitCurrency ??
        ''
    ).trim() || undefined;
  const currencyMargin =
    String(
      raw?.currencyMargin ??
        raw?.currencymargin ??
        raw?.marginCurrency ??
        info?.currencyMargin ??
        info?.marginCurrency ??
        ''
    ).trim() || undefined;

  return {
    symbol: sym,
    description: description || undefined,
    digits,
    point,
    tickSize,
    ...(tickValue !== undefined ? { tickValue } : {}),
    ...(tickValueProfit !== undefined ? { tickValueProfit } : {}),
    ...(tickValueLoss !== undefined ? { tickValueLoss } : {}),
    pipSize,
    contractSize:
      toNum(
        raw?.contractSize ??
          raw?.tradeContractSize ??
          raw?.tradecontractsize ??
          info?.contractSize ??
          info?.tradeContractSize,
        0
      ) || undefined,
    ...(stopsLevel !== undefined ? { stopsLevel } : {}),
    ...(freezeLevel !== undefined ? { freezeLevel } : {}),
    minVolume,
    maxVolume,
    volumeStep,
    tradeAllowed: !tradeDisabled,
    currencyBase,
    currencyProfit,
    currencyMargin,
    spread: toNum(raw?.spread ?? info?.spread, 0) || undefined,
    specsVersion: BROKER_SPECS_VERSION,
    ...(groupName ? { groupName } : {}),
    ...(bid > 0 ? { bid } : {}),
    ...(ask > 0 ? { ask } : {}),
  };
}

function extractRawSymbolEntries(payload: any): Array<{ raw: any; fallbackName?: string }> {
  if (!payload) return [];
  const inner = payload?.data !== undefined ? payload.data : payload;
  const candidateArrays = [
    payload,
    inner,
    inner?.symbolInfos,
    inner?.symbolNameInfos,
    inner?.symbolParams,
    inner?.params,
    inner?.symbols,
    inner?.symbolNames,
    inner?.list,
    inner?.items,
    payload?.symbolInfos,
    payload?.symbolNameInfos,
    payload?.symbolParams,
    payload?.params,
    payload?.symbols,
    payload?.symbolNames,
    payload?.list,
  ];
  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      return arr.map((item) =>
        typeof item === 'string'
          ? { raw: { symbol: item }, fallbackName: item }
          : { raw: item }
      );
    }
  }
  const mapObj =
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? inner
      : typeof payload === 'object' && !Array.isArray(payload)
      ? payload
      : null;
  if (mapObj) {
    const entries: Array<{ raw: any; fallbackName?: string }> = [];
    for (const [k, v] of Object.entries(mapObj)) {
      if (['success', 'error', 'message', 'code', 'timestamp', 'count', 'symbolsTotal', 'pageNumber', 'itemsPerPage'].includes(k)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        entries.push({ raw: v, fallbackName: k });
      } else if (typeof v === 'string' && v.trim()) {
        entries.push({ raw: { symbol: v }, fallbackName: v });
      }
    }
    if (entries.length > 0) return entries;
  }
  return [];
}

async function fetchAndCacheBrokerSymbols(
  session: JournalSession,
  env?: Env,
  force: boolean = false
): Promise<{ symbols: any[]; cached: boolean }> {
  const cacheIsCurrent =
    session.symbolCache &&
    session.symbolCache.symbols.length > 0 &&
    session.symbolCache.symbols.every((s: any) => s?.specsVersion === BROKER_SPECS_VERSION);
  if (
    !force &&
    cacheIsCurrent &&
    Date.now() - session.symbolCache!.fetchedAt < 600_000
  ) {
    return { symbols: session.symbolCache!.symbols, cached: true };
  }

  const bySymbol = new Map<string, any>();
  const upsertItems = (entries: Array<{ raw: any; fallbackName?: string }>) => {
    for (const entry of entries) {
      const norm = normalizeBrokerSymbolItem(entry.raw, entry.fallbackName);
      if (!norm) continue;
      const existing = bySymbol.get(norm.symbol);
      if (
        !existing ||
        (!existing.description && norm.description) ||
        (!existing.contractSize && norm.contractSize) ||
        (!existing.tickSize && norm.tickSize) ||
        (!existing.tickValue && norm.tickValue) ||
        existing.specsVersion !== BROKER_SPECS_VERSION
      ) {
        bySymbol.set(norm.symbol, { ...existing, ...norm });
      }
    }
  };

  if (session.provider === 'mrpc') {
    if (session.platform === 'mt5') {
      // On MT5 MetaRPC, /SymbolParamsMany supports pageNumber/itemsPerPage and /SymbolList returns all symbol names
      const [paramsPage0, listRes] = await Promise.all([
        fetchUpstreamFlex(
          session,
          '/SymbolParamsMany',
          [
            ['pageNumber', '0'],
            ['itemsPerPage', '250'],
            ['sortType', 'AH_PARAMS_MANY_SORT_TYPE_SYMBOL_NAME_ASC'],
          ],
          '/SymbolParamsMany',
          { limit: '250' },
          env,
          14000
        ).catch(() => null),
        fetchUpstreamFlex(session, '/SymbolList', [], '/Symbols', {}, env, 12000).catch(() => null),
      ]);

      const enrichedSet = new Set<string>();
      const addEnriched = (res: any) => {
        if (res?.ok && res.data) {
          const entries = extractRawSymbolEntries(res.data);
          upsertItems(entries);
          for (const e of entries) {
            const norm = normalizeBrokerSymbolItem(e.raw, e.fallbackName);
            if (norm) enrichedSet.add(norm.symbol);
          }
          return entries.length;
        }
        return 0;
      };

      const p0Count = addEnriched(paramsPage0);
      const totalReported = toNum(paramsPage0?.data?.data?.symbolsTotal ?? paramsPage0?.data?.symbolsTotal, 0);

      // If SymbolParamsMany returned page 0 empty, check pageNumber=1 in case server uses 1-based paging
      if (p0Count === 0) {
        const paramsPage1 = await fetchUpstreamFlex(
          session,
          '/SymbolParamsMany',
          [
            ['pageNumber', '1'],
            ['itemsPerPage', '250'],
            ['sortType', 'AH_PARAMS_MANY_SORT_TYPE_SYMBOL_NAME_ASC'],
          ],
          '/SymbolParamsMany',
          {},
          env,
          12000
        ).catch(() => null);
        addEnriched(paramsPage1);
      } else if (totalReported > 250 || p0Count >= 200) {
        // Fetch up to 3 extra pages in parallel (covering ~1000 full specs quickly)
        const extraPages = await Promise.allSettled(
          [1, 2, 3].map((pg) =>
            fetchUpstreamFlex(
              session,
              '/SymbolParamsMany',
              [
                ['pageNumber', String(pg)],
                ['itemsPerPage', '250'],
                ['sortType', 'AH_PARAMS_MANY_SORT_TYPE_SYMBOL_NAME_ASC'],
              ],
              '/SymbolParamsMany',
              {},
              env,
              10000
            )
          )
        );
        for (const r of extraPages) {
          if (r.status === 'fulfilled') addEnriched(r.value);
        }
      }

      if (listRes?.ok && listRes.data) {
        upsertItems(extractRawSymbolEntries(listRes.data));
      }

      // Enrich top prioritized trading symbols that were not covered by the paginated response
      const missingPriority = Array.from(bySymbol.values())
        .filter((s) => !enrichedSet.has(s.symbol))
        .sort((a, b) => getSymbolSortPriority(a.symbol, a.tradeAllowed) - getSymbolSortPriority(b.symbol, b.tradeAllowed))
        .slice(0, 24)
        .map((s) => s.symbol);

      if (missingPriority.length > 0) {
        const batchResults = await Promise.allSettled(
          missingPriority.map((symName) =>
            fetchUpstreamFlex(
              session,
              '/SymbolParamsMany',
              [['symbolName', symName]],
              '/SymbolParamsMany',
              { symbol: symName },
              env,
              8000
            )
          )
        );
        for (const r of batchResults) {
          if (r.status === 'fulfilled') addEnriched(r.value);
        }
      }

      // If catalog exceeded 1000 symbols (e.g. Exness A-Z puts XAUUSDm past page 3) and XAUUSD is still missing, probe remaining pages/variants
      const hasXau = Array.from(bySymbol.values()).some(
        (s) => canonicalizeBrokerSymbolServer(s.symbol) === 'XAUUSD' && s.tradeAllowed !== false
      );
      if (!hasXau) {
        if (totalReported > 1000) {
          const tailPages = await Promise.allSettled(
            [4, 5, 6].map((pg) =>
              fetchUpstreamFlex(
                session,
                '/SymbolParamsMany',
                [
                  ['pageNumber', String(pg)],
                  ['itemsPerPage', '250'],
                  ['sortType', 'AH_PARAMS_MANY_SORT_TYPE_SYMBOL_NAME_ASC'],
                ],
                '/SymbolParamsMany',
                {},
                env,
                9000
              )
            )
          );
          for (const r of tailPages) {
            if (r.status === 'fulfilled') addEnriched(r.value);
          }
        }
        const hasXauAfterTail = Array.from(bySymbol.values()).some(
          (s) => canonicalizeBrokerSymbolServer(s.symbol) === 'XAUUSD' && s.tradeAllowed !== false
        );
        if (!hasXauAfterTail) {
          const probeRes = await Promise.allSettled(
            ['XAUUSDm', 'XAUUSD', 'XAUUSDc', 'XAUUSD.pro', 'GOLD'].map((symName) =>
              fetchUpstreamFlex(
                session,
                '/SymbolParamsMany',
                [['symbolName', symName]],
                '/SymbolParamsMany',
                { symbol: symName },
                env,
                6000
              )
            )
          );
          for (const r of probeRes) {
            if (r.status === 'fulfilled') addEnriched(r.value);
          }
        }
      }
    } else {
      // On MT4 MetaRPC, /SymbolParamsMany with no symbolName returns ALL symbols with full parameters
      const paramsRes = await fetchUpstreamFlex(
        session,
        '/SymbolParamsMany',
        [],
        '/SymbolParamsMany',
        {},
        env,
        14000
      ).catch(() => null);
      if (paramsRes?.ok && paramsRes.data) {
        upsertItems(extractRawSymbolEntries(paramsRes.data));
      }

      if (bySymbol.size === 0) {
        const listRes = await fetchUpstreamFlex(session, '/Symbols', [], '/Symbols', {}, env, 12000).catch(
          () => null
        );
        if (listRes?.ok && listRes.data) {
          upsertItems(extractRawSymbolEntries(listRes.data));
        }

        if (bySymbol.size > 0) {
          const prioritized = Array.from(bySymbol.values())
            .sort((a, b) => getSymbolSortPriority(a.symbol, a.tradeAllowed) - getSymbolSortPriority(b.symbol, b.tradeAllowed))
            .slice(0, 30)
            .map((s) => s.symbol);

          const batchResults = await Promise.allSettled(
            prioritized.map((symName) =>
              fetchUpstreamFlex(
                session,
                '/SymbolParamsMany',
                [['symbolName', symName]],
                '/SymbolParamsMany',
                { symbol: symName },
                env,
                8000
              )
            )
          );
          for (const r of batchResults) {
            if (r.status === 'fulfilled' && r.value?.ok && r.value.data) {
              upsertItems(extractRawSymbolEntries(r.value.data));
            }
          }
        }
      }
    }
  } else {
    const primaryPath = session.platform === 'mt5' ? '/Symbols' : '/SymbolList';
    const listRes = await fetchUpstreamFlex(session, primaryPath, [], primaryPath, {}, env, 14000).catch(
      () => null
    );
    if (listRes?.ok && listRes.data) {
      upsertItems(extractRawSymbolEntries(listRes.data));
    }
    if (bySymbol.size === 0) {
      const fallbackPath = session.platform === 'mt5' ? '/SymbolList' : '/Symbols';
      const fbRes = await fetchUpstreamFlex(session, fallbackPath, [], fallbackPath, {}, env, 12000).catch(
        () => null
      );
      if (fbRes?.ok && fbRes.data) {
        upsertItems(extractRawSymbolEntries(fbRes.data));
      }
    }
  }

  const collected = Array.from(bySymbol.values()).sort(
    (a, b) => getSymbolSortPriority(a.symbol, a.tradeAllowed) - getSymbolSortPriority(b.symbol, b.tradeAllowed)
  );

  if (collected.length > 0) {
    session.symbolCache = { symbols: collected, fetchedAt: Date.now() };
  }
  return { symbols: collected, cached: false };
}

/**
 * GET /api/journal/symbols?sessionId=...
 */
export async function handleJournalSymbols(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }
  const { session } = active;
  const force = url.searchParams.get('force') === '1';

  try {
    await ensureSessionReadyForUpstream(session, env);
    const { symbols, cached } = await fetchAndCacheBrokerSymbols(session, env, force);
    return sessionJsonResponse(session, {
      success: true,
      symbols,
      count: symbols.length,
      ...(cached ? { cached: true } : {}),
    });
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal memuat daftar pair broker' }, 500);
  }
}

function normalizeQuotePayload(raw: any, fallbackSymbol: string, session?: JournalSession): NormalizedBrokerTick | null {
  const q = raw?.data?.symbolTick ?? raw?.data ?? raw;
  if (!q || typeof q !== 'object') return null;
  const bid = toNum(q.bid ?? q.Bid ?? q.priceBid, 0);
  const ask = toNum(q.ask ?? q.Ask ?? q.priceAsk, 0);
  const last = toNum(q.last ?? q.Last, 0);
  if (bid <= 0 && ask <= 0 && last <= 0) return null;
  const symbol = String(q.symbol ?? q.Symbol ?? q.symbolName ?? q.SymbolName ?? fallbackSymbol).trim();
  if (!symbol) return null;
  const rawUtcTime =
    q.timeMSCUTC ?? q.timeMscUtc ?? q.timeUTC ?? q.timeUtc ?? q.dateTimeUtc;
  const timeVal = rawUtcTime ?? q.dateTime ?? q.time ?? q.timeMSC ?? q.timeMsc ?? q.timeMs ?? q.timestamp;
  let timeNum = parseBrokerBarTimestampSec(timeVal);
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  if (timeNum <= 0) {
    timeNum = nowSec;
  } else if (!rawUtcTime && timeNum > nowSec + 1200) {
    // Adjust integer-hour broker server timezone offset if upstream sent local server clock without UTC offset
    const shiftHours = Math.round((timeNum - nowSec) / 3600);
    if (shiftHours >= 1 && shiftHours <= 6 && timeNum - shiftHours * 3600 <= nowSec + 600) {
      const shiftSec = shiftHours * 3600;
      timeNum -= shiftSec;
      if (session) session.detectedTimeOffsetSec = shiftSec;
    }
  } else if (!rawUtcTime && session?.detectedTimeOffsetSec && session.detectedTimeOffsetSec > 0) {
    const shifted = timeNum - session.detectedTimeOffsetSec;
    if (shifted <= nowSec + 600 && nowSec - shifted < 7 * 86400) {
      timeNum = shifted;
    }
  }
  const rawMscVal = toNum(q.timeMSCUTC ?? q.timeMSC ?? q.timeMsc ?? q.timeMs, 0);
  let timeMsc = rawMscVal > 1e11 ? Math.floor(rawMscVal) : timeNum * 1000;
  if (Math.abs(Math.floor(timeMsc / 1000) - timeNum) > 3600) {
    timeMsc = timeNum * 1000;
  }
  return {
    symbol,
    bid: bid > 0 ? bid : last || ask,
    ask: ask > 0 ? ask : last || bid,
    last: last > 0 ? last : bid > 0 ? bid : ask,
    ...(typeof q.spread === 'number' ? { spread: q.spread } : {}),
    time: timeNum,
    timeMsc,
  };
}

async function fetchRecentM1BarQuoteFallback(
  session: JournalSession,
  sym: string,
  env?: Env
): Promise<NormalizedBrokerTick | null> {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const barsRes =
      session.provider === 'mrpc' && session.platform === 'mt5'
        ? await fetchUpstreamFlex(
            session,
            '/PriceHistory',
            [
              ['symbol', sym],
              ['timeframe', '1'],
              ['fromTime', '0'],
              ['toTime', '0'],
              ['maxBars', '2'],
            ],
            '/PriceHistory',
            { symbol: sym },
            env,
            5000
          ).catch(() => null)
        : await fetchUpstreamFlex(
            session,
            '/QuoteHistory/Bars',
            [
              ['symbol', sym],
              ['timeframe', mapMtTimeframeToMrpcBarsEnum('M1', session.platform)],
              ['fromTimeUtc', String(nowSec - 1800)],
              ['toTimeUtc', String(nowSec + 86400)],
              ['pageNumber', '0'],
              ['pageSize', '3'],
            ],
            session.platform === 'mt5' ? '/PriceHistory' : '/QuoteHistory',
            {
              symbol: sym,
              timeframe: '1',
              from: new Date((nowSec - 1800) * 1000).toISOString(),
              to: new Date((nowSec + 86400) * 1000).toISOString(),
            },
            env,
            5000
          ).catch(() => null);

    const rawBars = barsRes?.ok && barsRes.data ? extractRawBarsArray(barsRes.data) : [];
    const normalized = normalizeAndAggregateBrokerBars(rawBars, 60, undefined, undefined, session);
    const latestBar = normalized.length > 0 ? normalized[normalized.length - 1] : null;
    if (latestBar && latestBar.close > 0 && nowSec - latestBar.time <= 150) {
      return {
        symbol: sym,
        bid: latestBar.close,
        ask: latestBar.close,
        last: latestBar.close,
        time: latestBar.time,
        timeMsc: latestBar.time * 1000,
        fromSnapshot: true,
      };
    }
  } catch {
    // ignore fallback errors
  }
  return null;
}

export async function fetchSnapshotQuotesForSession(
  session: JournalSession,
  rawSymbols: string[],
  env?: Env
): Promise<NormalizedBrokerTick[]> {
  const symbols = Array.from(new Set(rawSymbols.filter(isValidBrokerSymbolName))).slice(0, 24);
  if (symbols.length === 0) return [];
  if (!session.quoteCache) {
    session.quoteCache = new Map();
  }
  const nowMs = Date.now();
  if (session.priorityOrderUntil && nowMs < session.priorityOrderUntil) {
    return symbols
      .map((s) => session.quoteCache?.get(s)?.quote)
      .filter((q): q is NormalizedBrokerTick => Boolean(q));
  }

  await ensureSessionReadyForUpstream(session, env);
  const quotes: NormalizedBrokerTick[] = [];
  const symbolsToFetch: string[] = [];

  for (const sym of symbols) {
    const cached = session.quoteCache.get(sym);
    if (cached) {
      const age = nowMs - cached.fetchedAt;
      if (cached.quote && age < 150) {
        quotes.push(cached.quote);
        continue;
      }
      if (!cached.quote && age < 300) {
        continue;
      }
    }
    symbolsToFetch.push(sym);
  }

  if (symbolsToFetch.length > 0) {
    if (session.provider === 'mrpc') {
      if (session.platform === 'mt4' && symbolsToFetch.length > 1) {
        const manyRes = await fetchUpstreamFlex(
          session,
          '/QuoteMany',
          symbolsToFetch.map((s) => ['symbols', s] as [string, string]),
          '/Quote',
          { symbol: symbolsToFetch[0] },
          env,
          6000
        ).catch(() => null);

        const manyArr =
          manyRes?.ok && manyRes.data
            ? Array.isArray(manyRes.data)
              ? manyRes.data
              : Array.isArray(manyRes.data?.data)
              ? manyRes.data.data
              : Array.isArray(manyRes.data?.data?.quotes)
              ? manyRes.data.data.quotes
              : []
            : [];

        for (const item of manyArr) {
          const norm = normalizeQuotePayload(item, String(item?.symbol || ''), session);
          if (norm) {
            quotes.push(norm);
            session.quoteCache.set(norm.symbol, { quote: norm, fetchedAt: Date.now() });
          }
        }
      }

      const fetchedNames = new Set(quotes.map((q) => String(q.symbol || '')));
      const remaining = symbolsToFetch.filter((s) => !fetchedNames.has(s));

      // Throttle concurrent MT5 /SymbolInfoTick calls to max 3 at a time so orders are never starved
      for (let i = 0; i < remaining.length; i += 3) {
        if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) {
          break;
        }
        const batch = remaining.slice(i, i + 3);
        const results = await Promise.all(
          batch.map(async (sym) => {
            if (!session.selectedSymbols?.has(sym)) {
              await ensureSymbolSelected(session, sym, env);
            }
            if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) {
              return null;
            }
            const mrpcPath = session.platform === 'mt5' ? '/SymbolInfoTick' : '/Quote';
            const res = await fetchUpstreamFlex(
              session,
              mrpcPath,
              [['symbol', sym]],
              session.platform === 'mt5' ? '/GetQuote' : '/Quote',
              { symbol: sym },
              env,
              5000
            ).catch(() => null);

            let norm = res?.ok && res.data ? normalizeQuotePayload(res.data, sym, session) : null;
            if (!norm && session.platform === 'mt5') {
              const gqRes = await fetchUpstreamFlex(
                session,
                '/GetQuote',
                [['symbol', sym]],
                '/GetQuote',
                { symbol: sym },
                env,
                4000
              ).catch(() => null);
              norm = gqRes?.ok && gqRes.data ? normalizeQuotePayload(gqRes.data, sym, session) : null;
            }
            if (!norm) {
              norm = await fetchRecentM1BarQuoteFallback(session, sym, env);
            }
            session.quoteCache?.set(sym, { quote: norm, fetchedAt: Date.now() });
            return norm;
          })
        );
        for (const q of results) {
          if (q) quotes.push(q);
        }
      }
    } else {
      for (let i = 0; i < symbolsToFetch.length; i += 3) {
        if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) {
          break;
        }
        const batch = symbolsToFetch.slice(i, i + 3);
        const results = await Promise.all(
          batch.map(async (sym) => {
            const mtapiPath = session.platform === 'mt5' ? '/GetQuote' : '/Quote';
            const res = await fetchUpstreamFlex(
              session,
              '/Quote',
              [['symbol', sym]],
              mtapiPath,
              { symbol: sym },
              env,
              5000
            ).catch(() => null);
            let norm = res?.ok && res.data ? normalizeQuotePayload(res.data, sym, session) : null;
            if (!norm) {
              norm = await fetchRecentM1BarQuoteFallback(session, sym, env);
            }
            session.quoteCache?.set(sym, { quote: norm, fetchedAt: Date.now() });
            return norm;
          })
        );
        for (const q of results) {
          if (q) quotes.push(q);
        }
      }
    }
  }

  return quotes;
}

/**
 * GET /api/journal/quotes?sessionId=...&symbols=XAUUSDm,EURUSDm
 */
export async function handleJournalQuotes(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }
  const { session } = active;

  const rawSymbols = (url.searchParams.get('symbols') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const symbols = Array.from(new Set(rawSymbols.filter(isValidBrokerSymbolName))).slice(0, 10);

  if (symbols.length === 0) {
    return jsonResponse({ success: true, quotes: [] });
  }

  if (!session.quoteCache) {
    session.quoteCache = new Map();
  }
  const nowMs = Date.now();

  // Yield terminal bandwidth immediately when an interactive order is in flight
  if (session.priorityOrderUntil && nowMs < session.priorityOrderUntil) {
    const cachedQuotes = symbols
      .map((s) => session.quoteCache?.get(s)?.quote)
      .filter((q) => Boolean(q));
    return jsonResponse(
      {
        success: true,
        quotes: cachedQuotes,
        skippedForOrderPriority: true,
        timestamp: nowMs,
      },
      200,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  }

  try {
    const quotes = await fetchSnapshotQuotesForSession(session, symbols, env);

    return sessionJsonResponse(
      session,
      {
        success: true,
        quotes,
        timestamp: Date.now(),
      },
      200,
      'no-cache, no-store, must-revalidate, max-age=0'
    );
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal memuat harga live dari broker' }, 500);
  }
}

function mapGranularityToMtTimeframe(sec: number, platform: 'mt4' | 'mt5'): string {
  if (sec <= 60) return 'M1';
  if (sec <= 120) return platform === 'mt5' ? 'M2' : 'M1';
  if (sec <= 180) return platform === 'mt5' ? 'M3' : 'M1';
  if (sec <= 300) return 'M5';
  if (sec <= 600) return 'M5';
  if (sec <= 900) return 'M15';
  if (sec <= 1800) return 'M30';
  if (sec <= 3600) return 'H1';
  if (sec <= 7200) return platform === 'mt5' ? 'H2' : 'H1';
  if (sec <= 14400) return 'H4';
  if (sec <= 28800) return 'H4';
  if (sec <= 86400) return 'D1';
  if (sec <= 604800) return 'W1';
  return 'MN1';
}

function resolveBrokerFetchPlan(
  tfSec: number,
  platform: 'mt4' | 'mt5'
): { mtTimeframe: string; fetchTfSec: number; aggregateBucketSec?: number } {
  if (tfSec === 120 && platform === 'mt4') {
    return { mtTimeframe: 'M1', fetchTfSec: 60, aggregateBucketSec: 120 };
  }
  if (tfSec === 180 && platform === 'mt4') {
    return { mtTimeframe: 'M1', fetchTfSec: 60, aggregateBucketSec: 180 };
  }
  if (tfSec === 600) {
    return { mtTimeframe: 'M5', fetchTfSec: 300, aggregateBucketSec: 600 };
  }
  if (tfSec === 7200 && platform === 'mt4') {
    return { mtTimeframe: 'H1', fetchTfSec: 3600, aggregateBucketSec: 7200 };
  }
  if (tfSec === 28800) {
    return { mtTimeframe: 'H4', fetchTfSec: 14400, aggregateBucketSec: 28800 };
  }
  return {
    mtTimeframe: mapGranularityToMtTimeframe(tfSec, platform),
    fetchTfSec: tfSec,
    aggregateBucketSec: undefined,
  };
}

function mapMtTimeframeToMrpcBarsEnum(tf: string, platform: 'mt4' | 'mt5'): string {
  const prefix = platform === 'mt5' ? 'QH_PERIOD_' : 'QHB_PERIOD_';
  return `${prefix}${tf}`;
}

function mapMtTimeframeToMql5PeriodInt(tf: string): number {
  switch (tf) {
    case 'M1': return 1;
    case 'M2': return 2;
    case 'M3': return 3;
    case 'M5': return 5;
    case 'M15': return 15;
    case 'M30': return 30;
    case 'H1': return 16385;
    case 'H2': return 16386;
    case 'H4': return 16388;
    case 'D1': return 16408;
    case 'W1': return 32769;
    case 'MN1': return 49153;
    default: return 5;
  }
}

function extractRawBarsArray(data: any): any[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.data?.bars)) return data.data.bars;
  if (Array.isArray(data?.data?.historicalQuotes)) return data.data.historicalQuotes;
  if (Array.isArray(data?.data?.quotes)) return data.data.quotes;
  if (Array.isArray(data?.data?.candles)) return data.data.candles;
  if (Array.isArray(data?.bars)) return data.bars;
  if (Array.isArray(data?.historicalQuotes)) return data.historicalQuotes;
  if (Array.isArray(data?.quotes)) return data.quotes;
  if (Array.isArray(data?.candles)) return data.candles;
  return [];
}

function parseBrokerBarTimestampSec(rawTime: any): number {
  if (rawTime === undefined || rawTime === null) return 0;
  if (typeof rawTime === 'number' && Number.isFinite(rawTime)) {
    return rawTime > 1e12 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
  }
  if (typeof rawTime === 'object' && 'seconds' in rawTime) {
    const secs = Number((rawTime as any).seconds);
    return Number.isFinite(secs) && secs > 0 ? Math.floor(secs) : 0;
  }
  if (typeof rawTime === 'string') {
    const trimmed = rawTime.trim();
    if (!trimmed) return 0;
    if (/^\d{9,13}$/.test(trimmed)) {
      const numT = Number(trimmed);
      return numT > 1e12 ? Math.floor(numT / 1000) : Math.floor(numT);
    }
    let isoCandidate = trimmed;
    if (/^\d{4}[.\-/]\d{2}[.\-/]\d{2}[\sT]\d{2}:\d{2}/.test(trimmed)) {
      isoCandidate = trimmed
        .replace(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})[\sT]+/, '$1-$2-$3T');
      if (!/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(isoCandidate)) {
        isoCandidate += 'Z';
      }
    }
    const parsedMs = Date.parse(isoCandidate);
    if (Number.isFinite(parsedMs) && parsedMs > 0) return Math.floor(parsedMs / 1000);
  }
  return 0;
}

function normalizeAndAggregateBrokerBars(
  rawBars: any[],
  targetTfSec: number,
  aggregateBucketSec?: number,
  referenceMaxSec?: number,
  session?: JournalSession
) {
  let hasExplicitUtcField = false;
  let mapped = rawBars
    .map((b: any) => {
      const explicitUtc = b?.timeUtc ?? b?.openTimeUtc ?? b?.dateTimeUtc;
      if (explicitUtc !== undefined && explicitUtc !== null) {
        hasExplicitUtcField = true;
      }
      const rawTime = explicitUtc ?? b?.time ?? b?.openTime ?? b?.timestamp ?? b?.dateTime;
      const timeSec = parseBrokerBarTimestampSec(rawTime);
      const open = toNum(b?.open ?? b?.openPrice, 0);
      const high = toNum(b?.high ?? b?.highPrice, 0);
      const low = toNum(b?.low ?? b?.lowPrice, 0);
      const close = toNum(b?.close ?? b?.closePrice, 0);
      const volume = toNum(b?.tickVolume ?? b?.volume ?? b?.realVolume, 1);
      if (timeSec <= 0 || close <= 0 || open <= 0) return null;
      return {
        time: timeSec,
        open,
        high: Math.max(high || open, open, close),
        low: Math.min(low || close, open, close),
        close,
        volume,
      };
    })
    .filter((c: any): c is NonNullable<typeof c> => c !== null)
    .sort((a: any, b: any) => a.time - b.time);

  if (mapped.length === 0) return [];

  // Guard against broker endpoints returning non-UTC server timestamps (e.g. UTC+2/UTC+3)
  const anchorCompareSec =
    referenceMaxSec && referenceMaxSec > 0 ? referenceMaxSec : Math.floor(Date.now() / 1000);
  const newestTime = mapped[mapped.length - 1].time;
  if (!hasExplicitUtcField && newestTime > anchorCompareSec + 1200) {
    const shiftHours = Math.round((newestTime - anchorCompareSec) / 3600);
    if (shiftHours >= 1 && shiftHours <= 6 && newestTime - shiftHours * 3600 <= anchorCompareSec + 600) {
      const shiftSec = shiftHours * 3600;
      if (session) session.detectedTimeOffsetSec = shiftSec;
      mapped = mapped.map((bar) => ({
        ...bar,
        time: bar.time - shiftSec,
      }));
    }
  } else if (!hasExplicitUtcField && session?.detectedTimeOffsetSec && session.detectedTimeOffsetSec > 0) {
    const shiftSec = session.detectedTimeOffsetSec;
    if (newestTime - shiftSec <= anchorCompareSec + 600) {
      mapped = mapped.map((bar) => ({
        ...bar,
        time: bar.time - shiftSec,
      }));
    }
  }

  // Deduplicate identical timestamps after merging primary + recency fallback fetches
  const deduped: typeof mapped = [];
  for (const bar of mapped) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.time === bar.time) {
      deduped[deduped.length - 1] = bar;
    } else {
      deduped.push(bar);
    }
  }
  mapped = deduped;

  if (!aggregateBucketSec || aggregateBucketSec <= 0) {
    return mapped;
  }

  const agg: typeof mapped = [];
  for (const bar of mapped) {
    const bucket = Math.floor(bar.time / aggregateBucketSec) * aggregateBucketSec;
    const last = agg[agg.length - 1];
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
      last.volume = (last.volume || 0) + (bar.volume || 1);
    } else {
      agg.push({
        time: bucket,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume || 1,
      });
    }
  }
  return agg;
}

function getMinimumLookbackMs(tfSec: number, fetchCount: number, isHistoricalPage = false): number {
  const nominalSpanMs = fetchCount * Math.max(tfSec, 60) * 1000;
  if (isHistoricalPage) {
    // Keep historical page lookback tight first so pageNumber=0 returns bars immediately before endEpoch
    const paddedHist = Math.round(nominalSpanMs * 1.35) + 4 * 3600 * 1000;
    if (tfSec <= 60) return Math.max(paddedHist, 16 * 3600 * 1000);
    if (tfSec <= 300) return Math.max(paddedHist, 3 * 24 * 3600 * 1000);
    if (tfSec <= 900) return Math.max(paddedHist, 7 * 24 * 3600 * 1000);
    if (tfSec <= 1800) return Math.max(paddedHist, 14 * 24 * 3600 * 1000);
    if (tfSec <= 3600) return Math.max(paddedHist, 30 * 24 * 3600 * 1000);
    if (tfSec <= 14400) return Math.max(paddedHist, 90 * 24 * 3600 * 1000);
    if (tfSec <= 86400) return Math.max(paddedHist, 450 * 24 * 3600 * 1000);
    return 2000 * 24 * 3600 * 1000;
  }
  // Size lookback to match requested page size (+ weekend closure pad) so MetaRPC pageNumber=0
  // includes current bars right up to now rather than truncating at old bars.
  const weekendPadMs = tfSec <= 14400 ? 58 * 3600 * 1000 : 72 * 3600 * 1000;
  const padded = Math.round(nominalSpanMs * 1.45) + weekendPadMs;
  if (tfSec <= 60) return Math.max(padded, 3 * 24 * 3600 * 1000);
  if (tfSec <= 300) return Math.max(padded, 4 * 24 * 3600 * 1000);
  if (tfSec <= 900) return Math.max(padded, 7 * 24 * 3600 * 1000);
  if (tfSec <= 1800) return Math.max(padded, 14 * 24 * 3600 * 1000);
  if (tfSec <= 3600) return Math.max(padded, 28 * 24 * 3600 * 1000);
  if (tfSec <= 14400) return Math.max(padded, 90 * 24 * 3600 * 1000);
  if (tfSec <= 86400) return Math.max(padded, 450 * 24 * 3600 * 1000);
  return 2000 * 24 * 3600 * 1000;
}

/**
 * GET /api/journal/bars?sessionId=...&symbol=...&timeframe=300&count=300&end=...
 */
export async function handleJournalBars(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }
  const { session } = active;

  const requestedSymbol = (url.searchParams.get('symbol') || '').trim();
  if (!isValidBrokerSymbolName(requestedSymbol)) {
    return errorResponse('Simbol instrumen tidak valid', 400);
  }

  const tfRaw = parseInt(url.searchParams.get('timeframe') || '300', 10);
  const tfSec = Number.isFinite(tfRaw) && tfRaw > 0 ? tfRaw : 300;
  const { mtTimeframe, fetchTfSec: effectiveFetchTfSec, aggregateBucketSec } = resolveBrokerFetchPlan(
    tfSec,
    session.platform
  );
  const countRaw = parseInt(url.searchParams.get('count') || '350', 10);
  const baseCount = Number.isFinite(countRaw) ? Math.max(10, Math.min(1000, countRaw)) : 350;
  const aggRatio = aggregateBucketSec && effectiveFetchTfSec > 0 ? Math.max(1, Math.round(aggregateBucketSec / effectiveFetchTfSec)) : 1;
  const fetchCount = Math.min(1000, baseCount * aggRatio);

  const endRaw =
    url.searchParams.get('end') ||
    url.searchParams.get('before') ||
    url.searchParams.get('beforeEpoch') ||
    url.searchParams.get('to');
  let endEpochSec: number | undefined;
  if (endRaw) {
    const parsedNum = Number(endRaw);
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      endEpochSec = parsedNum > 1e12 ? Math.floor(parsedNum / 1000) : Math.floor(parsedNum);
    } else {
      const parsedMs = Date.parse(endRaw);
      if (Number.isFinite(parsedMs) && parsedMs > 0) {
        endEpochSec = Math.floor(parsedMs / 1000);
      }
    }
  }

  const fetchBarsForResolvedSymbol = async (targetSymbol: string, lookbackMultiplier = 1): Promise<any[]> => {
    await ensureSymbolSelected(session, targetSymbol, env);

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const isHistorical = Boolean(endEpochSec && endEpochSec > 0 && endEpochSec < nowSec + 60);
    const anchorMs = isHistorical ? endEpochSec! * 1000 : nowMs;
    const anchorSec = isHistorical ? endEpochSec! : nowSec;
    // +24h future pad for live requests (handles UTC+2/+3 brokers); +6h pad on historical requests if non-UTC endpoint shifts timestamps
    const toDate = isHistorical
      ? new Date(anchorMs + 6 * 60 * 60 * 1000)
      : new Date(nowMs + 24 * 60 * 60 * 1000);
    const toUnixUtcSec = isHistorical ? Math.max(1, endEpochSec!) : Math.floor(toDate.getTime() / 1000);
    const lookbackMs = getMinimumLookbackMs(effectiveFetchTfSec, fetchCount, isHistorical) * lookbackMultiplier;
    const fromDate = new Date(Math.max(0, anchorMs - lookbackMs));
    const fromUnixSec = Math.floor(fromDate.getTime() / 1000);
    const mrpcBarsTf = mapMtTimeframeToMrpcBarsEnum(mtTimeframe, session.platform);
    const mtapiBarsPath = session.platform === 'mt5' ? '/PriceHistory' : '/QuoteHistory';

    let barsRes = await fetchUpstreamFlex(
      session,
      '/QuoteHistory/Bars',
      [
        ['symbol', targetSymbol],
        ['timeframe', mrpcBarsTf],
        ['fromTimeUtc', String(fromUnixSec)],
        ['toTimeUtc', String(toUnixUtcSec)],
        ['pageNumber', '0'],
        ['pageSize', String(fetchCount)],
      ],
      mtapiBarsPath,
      {
        symbol: targetSymbol,
        timeframe: String(Math.max(1, Math.round(effectiveFetchTfSec / 60))),
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
      env,
      18000
    );

    let rawBars = barsRes?.ok && barsRes.data ? extractRawBarsArray(barsRes.data) : [];

    // When paginating historical windows that span weekend/holiday closures or multiple pages,
    // widen lookback up to 4x/12x/30x if empty, and advance up to 2 follow-up windows if page 0 stopped before anchorSec.
    if (isHistorical && rawBars.length === 0 && lookbackMultiplier === 1) {
      for (const mult of [4, 12, 30]) {
        const widerFromMs = Math.max(0, anchorMs - getMinimumLookbackMs(effectiveFetchTfSec, fetchCount, true) * mult);
        const widerFromDate = new Date(widerFromMs);
        const widerRes = await fetchUpstreamFlex(
          session,
          '/QuoteHistory/Bars',
          [
            ['symbol', targetSymbol],
            ['timeframe', mrpcBarsTf],
            ['fromTimeUtc', String(Math.floor(widerFromMs / 1000))],
            ['toTimeUtc', String(toUnixUtcSec)],
            ['pageNumber', '0'],
            ['pageSize', String(fetchCount)],
          ],
          mtapiBarsPath,
          {
            symbol: targetSymbol,
            timeframe: String(Math.max(1, Math.round(effectiveFetchTfSec / 60))),
            from: widerFromDate.toISOString(),
            to: toDate.toISOString(),
          },
          env,
          16000
        ).catch(() => null);
        const widerBars = widerRes?.ok && widerRes.data ? extractRawBarsArray(widerRes.data) : [];
        if (widerBars.length > 0) {
          rawBars = widerBars;
          break;
        }
      }
    }

    // Check whether paginated pageNumber=0 truncated before anchorSec (missing bars closest to anchorSec!)
    const getMaxBarSec = (arr: any[]): number => {
      let maxT = 0;
      for (let i = 0; i < arr.length; i++) {
        const b = arr[i];
        const t = parseBrokerBarTimestampSec(
          b?.timeUtc ?? b?.openTimeUtc ?? b?.dateTimeUtc ?? b?.time ?? b?.openTime ?? b?.timestamp ?? b?.dateTime
        );
        if (t > maxT) maxT = t;
      }
      return maxT;
    };

    let maxBarSec = getMaxBarSec(rawBars);
    const recencyLagThresholdSec = Math.max(effectiveFetchTfSec * 8, 2400);
    const isPageTruncatedBeforeAnchor =
      rawBars.length >= Math.max(10, Math.floor(fetchCount * 0.6)) &&
      maxBarSec > 0 &&
      maxBarSec < anchorSec - recencyLagThresholdSec;

    if (isHistorical && isPageTruncatedBeforeAnchor) {
      let cursorFromSec = Math.max(fromUnixSec, maxBarSec + 1);
      for (let hop = 0; hop < 2 && cursorFromSec < anchorSec - recencyLagThresholdSec; hop++) {
        const tightHistDate = new Date(cursorFromSec * 1000);
        const pageFollowRes = await fetchUpstreamFlex(
          session,
          '/QuoteHistory/Bars',
          [
            ['symbol', targetSymbol],
            ['timeframe', mrpcBarsTf],
            ['fromTimeUtc', String(cursorFromSec)],
            ['toTimeUtc', String(toUnixUtcSec)],
            ['pageNumber', '0'],
            ['pageSize', String(fetchCount)],
          ],
          mtapiBarsPath,
          {
            symbol: targetSymbol,
            timeframe: String(Math.max(1, Math.round(effectiveFetchTfSec / 60))),
            from: tightHistDate.toISOString(),
            to: toDate.toISOString(),
          },
          env,
          14000
        ).catch(() => null);
        const tailBars = pageFollowRes?.ok && pageFollowRes.data ? extractRawBarsArray(pageFollowRes.data) : [];
        if (tailBars.length === 0) break;
        const nextMax = getMaxBarSec(tailBars);
        rawBars = rawBars.concat(tailBars);
        if (nextMax <= cursorFromSec) break;
        cursorFromSec = nextMax + 1;
      }
    }

    // Fallback endpoints when primary response was empty OR truncated before now
    if (rawBars.length === 0 || (!isHistorical && isPageTruncatedBeforeAnchor)) {
      if (session.provider === 'mrpc') {
        if (session.platform === 'mt5') {
          const recentRes = await fetchUpstreamFlex(
            session,
            '/PriceHistory',
            [
              ['symbol', targetSymbol],
              ['timeframe', String(mapMtTimeframeToMql5PeriodInt(mtTimeframe))],
              ['fromTime', isHistorical ? String(fromUnixSec) : '0'],
              ['toTime', isHistorical ? String(toUnixUtcSec) : '0'],
              ['maxBars', String(fetchCount)],
            ],
            '/PriceHistory',
            { symbol: targetSymbol },
            env,
            14000
          ).catch(() => null);
          const recentBars = recentRes?.ok && recentRes.data ? extractRawBarsArray(recentRes.data) : [];
          if (recentBars.length > 0) {
            rawBars = rawBars.length > 0 ? rawBars.concat(recentBars) : recentBars;
          }
        } else {
          // Tight window on MT4 so recent bars fit within page 0
          const tightFromDate = new Date(
            Math.max(0, anchorMs - Math.max(fetchCount * Math.max(effectiveFetchTfSec, 60) * 1000, 12 * 3600 * 1000))
          );
          const mt4TightRes = await fetchUpstreamFlex(
            session,
            '/QuoteHistory/Bars',
            [
              ['symbol', targetSymbol],
              ['timeframe', mrpcBarsTf],
              ['fromTimeUtc', String(Math.floor(tightFromDate.getTime() / 1000))],
              ['toTimeUtc', String(toUnixUtcSec)],
              ['pageNumber', '0'],
              ['pageSize', String(fetchCount)],
            ],
            mtapiBarsPath,
            {
              symbol: targetSymbol,
              timeframe: String(Math.max(1, Math.round(effectiveFetchTfSec / 60))),
              from: tightFromDate.toISOString(),
              to: toDate.toISOString(),
            },
            env,
            14000
          ).catch(() => null);
          let mt4Recent = mt4TightRes?.ok && mt4TightRes.data ? extractRawBarsArray(mt4TightRes.data) : [];

          if (mt4Recent.length === 0) {
            const mt4QhTf = `QH_PERIOD_${mtTimeframe === 'M2' || mtTimeframe === 'M3' ? 'M1' : mtTimeframe === 'H2' ? 'H1' : mtTimeframe}`;
            const qhRes = await fetchUpstreamFlex(
              session,
              '/QuoteHistory',
              [
                ['symbol', targetSymbol],
                ['timeframe', mt4QhTf],
                ['fromtimeutc', (isPageTruncatedBeforeAnchor ? tightFromDate : fromDate).toISOString()],
                ['totimeutc', toDate.toISOString()],
              ],
              '/QuoteHistory',
              { symbol: targetSymbol },
              env,
              14000
            ).catch(() => null);
            mt4Recent = qhRes?.ok && qhRes.data ? extractRawBarsArray(qhRes.data) : [];
          }
          if (mt4Recent.length > 0) {
            rawBars = rawBars.length > 0 ? rawBars.concat(mt4Recent) : mt4Recent;
          }
        }
      }
    }

    return rawBars;
  };

  try {
    await ensureSessionReadyForUpstream(session, env);

    // Resolve exact case-sensitive broker symbol from cached broker symbols first (e.g. XAUUSDM -> XAUUSDm)
    let resolvedSymbol = requestedSymbol;
    const cachedSyms = session.symbolCache?.symbols || [];
    if (cachedSyms.length > 0) {
      const exactCaseInsensitive = cachedSyms.find(
        (s: any) => typeof s?.symbol === 'string' && s.symbol.toUpperCase() === requestedSymbol.toUpperCase()
      );
      if (exactCaseInsensitive?.symbol) {
        resolvedSymbol = exactCaseInsensitive.symbol;
      } else {
        const candidates = buildOrderSymbolCandidates(requestedSymbol, cachedSyms);
        if (candidates[0]?.symbol) {
          resolvedSymbol = candidates[0].symbol;
        }
      }
    }

    let rawBars = await fetchBarsForResolvedSymbol(resolvedSymbol, 1);

    // If empty, ensure broker symbols are loaded and try matching exact broker symbol casing/canonical alias
    if (rawBars.length === 0) {
      const { symbols: brokerSymbols } = await fetchAndCacheBrokerSymbols(session, env, false).catch(() => ({
        symbols: cachedSyms,
        cached: true,
      }));
      const candidates = buildOrderSymbolCandidates(requestedSymbol, brokerSymbols).map((c) => c.symbol);
      for (const cand of candidates) {
        if (cand === resolvedSymbol) continue;
        rawBars = await fetchBarsForResolvedSymbol(cand, 2);
        if (rawBars.length > 0) {
          resolvedSymbol = cand;
          break;
        }
      }
      // Last retry with wider lookback (e.g. holiday stretch) on the resolved symbol
      if (rawBars.length === 0) {
        rawBars = await fetchBarsForResolvedSymbol(resolvedSymbol, 4);
      }
    }

    let candles = normalizeAndAggregateBrokerBars(
      rawBars,
      tfSec,
      aggregateBucketSec,
      endEpochSec,
      session
    );

    if (endEpochSec && endEpochSec > 0) {
      candles = candles.filter((c) => c.time < endEpochSec!);
      if (candles.length > baseCount) {
        candles = candles.slice(-baseCount);
      }
    }

    return sessionJsonResponse(session, {
      success: true,
      symbol: resolvedSymbol,
      requestedSymbol,
      timeframe: mapGranularityToMtTimeframe(tfSec, session.platform),
      granularity: tfSec,
      candles,
    });
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal memuat candlestick broker' }, 500);
  }
}

const SERVER_BROKER_ALIAS_MAP: Record<string, string> = {
  GOLD: 'XAUUSD',
  XAUUSD: 'XAUUSD',
  SILVER: 'XAGUSD',
  XAGUSD: 'XAGUSD',
  WTI: 'USOIL',
  USOIL: 'USOIL',
  USO: 'USOIL',
  XTIUSD: 'USOIL',
  BRENT: 'UKOIL',
  UKOIL: 'UKOIL',
  XBRUSD: 'UKOIL',
  NGAS: 'XNGUSD',
  XNGUSD: 'XNGUSD',
  USTECH: 'USTEC',
  USTEC: 'USTEC',
  NAS100: 'USTEC',
  NDX: 'USTEC',
  NDX100: 'USTEC',
  US100: 'USTEC',
  US30: 'US30',
  DJ30: 'US30',
  DOW30: 'US30',
  WS30: 'US30',
  US500: 'US500',
  SPX500: 'US500',
  SP500: 'US500',
  SPX: 'US500',
  DAX: 'DE30',
  DAX40: 'DE30',
  GER40: 'DE30',
  GER30: 'DE30',
  DE40: 'DE30',
  DE30: 'DE30',
  FTSE: 'UK100',
  UK100: 'UK100',
  JP225: 'JP225',
  JPN225: 'JP225',
  NI225: 'JP225',
  NIKKEI: 'JP225',
  HK50: 'HK50',
  HSI: 'HK50',
  AUS200: 'AUS200',
  ASX200: 'AUS200',
  BTC: 'BTCUSD',
  BTCUSD: 'BTCUSD',
  ETH: 'ETHUSD',
  ETHUSD: 'ETHUSD',
  SOL: 'SOLUSD',
  SOLUSD: 'SOLUSD',
  XRP: 'XRPUSD',
  XRPUSD: 'XRPUSD',
};

function canonicalizeBrokerSymbolServer(rawSymbol: string): string {
  const upper = String(rawSymbol || '')
    .replace(/^bq_(?:broker_)?/i, '')
    .replace(/^frx/i, '')
    .replace(/^cry/i, '')
    .trim()
    .toUpperCase();
  if (!upper) return '';
  if (SERVER_BROKER_ALIAS_MAP[upper]) return SERVER_BROKER_ALIAS_MAP[upper];

  const stripped = upper
    .replace(/[._#+-](PRO|RAW|ECN|STD|CENT|MINI|MICRO|FX|CASH|SPOT|CFD|PR|PM|VIP|STD2|M|C|I|R|E|S|Z|B|A|P|K|X|H)$/i, '')
    .replace(/[._#+\-!]+$/g, '');
  if (SERVER_BROKER_ALIAS_MAP[stripped]) return SERVER_BROKER_ALIAS_MAP[stripped];

  const match6 = stripped.match(/^([A-Z]{6})(?:M|C|I|R|E|S|Z|B|K|P|X|H|PRO|ECN|RAW|CENT|STD|MINI|MICRO)$/);
  if (match6?.[1]) return SERVER_BROKER_ALIAS_MAP[match6[1]] || match6[1];

  const matchAlias = stripped.match(
    /^(GOLD|SILVER|BRENT|WTI|USTEC|USTECH|NAS100|US100|US30|DJ30|US500|SPX500|SP500|GER40|DE30|DE40|UK100|JP225|HK50|AUS200|BTCUSD|ETHUSD)(?:MICRO|MINI|CENT|PRO|RAW|ECN|CASH|SPOT|M|C|I|R|E|S|P|\.?[A-Z0-9]{1,5})?$/
  );
  if (matchAlias?.[1]) return SERVER_BROKER_ALIAS_MAP[matchAlias[1]] || matchAlias[1];

  if (/^[A-Z0-9]{5,10}(M|C|I|R|E|P)$/.test(stripped)) {
    const shorter = stripped.slice(0, -1);
    return SERVER_BROKER_ALIAS_MAP[shorter] || shorter;
  }

  const alnum = stripped.replace(/[^A-Z0-9]/g, '');
  return SERVER_BROKER_ALIAS_MAP[alnum] || alnum || stripped;
}

function isSymbolNotFoundOrDisabledError(errCode: string, errMsg: string): boolean {
  const combined = `${errCode} ${errMsg}`.toLowerCase();
  if (isExpiredError(combined) || isRateLimitOrBusyError(combined)) {
    return false;
  }
  if (
    combined.includes('client with id') ||
    combined.includes('client not found') ||
    combined.includes('order not found') ||
    combined.includes('ticket not found') ||
    combined.includes('position not found') ||
    combined.includes('session not found') ||
    combined.includes('token not found')
  ) {
    return false;
  }
  return (
    combined.includes('symbol not found') ||
    combined.includes('not found') ||
    combined.includes('unknown symbol') ||
    combined.includes('unknown_symbol') ||
    combined.includes('invalid symbol') ||
    combined.includes('symbol_not_found') ||
    combined.includes('err_unknown_symbol') ||
    combined.includes('no symbol') ||
    combined.includes("can't be selected") ||
    combined.includes('cannot be selected') ||
    combined.includes('market watch') ||
    combined.includes('symbolselect') ||
    combined.includes('symbol_select') ||
    combined.includes('marketinfosymbolselect') ||
    combined.includes('not selected') ||
    combined.includes('trade_mode_disabled') ||
    combined.includes('symbol is disabled') ||
    combined.includes('symbol disabled') ||
    combined.includes('4106') ||
    combined.includes('4301') ||
    combined.includes('4302') ||
    combined.includes('10011') ||
    combined.includes('10017')
  );
}

function buildOrderSymbolCandidates(
  requestedSymbol: string,
  brokerSymbols: any[]
): Array<{ symbol: string; info?: any }> {
  const reqTrim = requestedSymbol.trim();
  const reqUpper = reqTrim.toUpperCase();
  const reqCanonical = canonicalizeBrokerSymbolServer(reqTrim);

  const exactTradable: Array<{ symbol: string; info?: any }> = [];
  const canonicalTradable: Array<{ symbol: string; info?: any }> = [];
  const exactOther: Array<{ symbol: string; info?: any }> = [];
  const canonicalOther: Array<{ symbol: string; info?: any }> = [];

  for (const item of brokerSymbols) {
    const bSym = String(item?.symbol || '').trim();
    if (!bSym) continue;
    const bUpper = bSym.toUpperCase();
    const isExact = bUpper === reqUpper;
    const isCanon =
      !isExact &&
      (canonicalizeBrokerSymbolServer(bSym) === reqCanonical ||
        (reqCanonical.length >= 5 && bUpper.startsWith(reqCanonical)));

    if (!isExact && !isCanon) continue;

    if (item?.tradeAllowed !== false) {
      if (isExact) exactTradable.push({ symbol: bSym, info: item });
      else canonicalTradable.push({ symbol: bSym, info: item });
    } else {
      if (isExact) exactOther.push({ symbol: bSym, info: item });
      else canonicalOther.push({ symbol: bSym, info: item });
    }
  }

  canonicalTradable.sort((a, b) => a.symbol.length - b.symbol.length);
  canonicalOther.sort((a, b) => a.symbol.length - b.symbol.length);

  const ordered = [
    ...exactTradable,
    ...canonicalTradable,
    ...exactOther,
    ...canonicalOther,
  ];

  const deduped: Array<{ symbol: string; info?: any }> = [];
  const seen = new Set<string>();
  for (const item of ordered) {
    if (!seen.has(item.symbol)) {
      seen.add(item.symbol);
      deduped.push(item);
    }
  }

  // If no catalog match at all, or if only bare/non-tradable symbols matched without suffix alternatives,
  // append standard broker suffix fallbacks after catalog candidates so Market Watch / disabled bare symbols auto-recover.
  if (deduped.length === 0) {
    seen.add(reqTrim);
    deduped.push({ symbol: reqTrim });
  }

  if (brokerSymbols.length === 0 || (canonicalTradable.length === 0 && deduped.length <= 2)) {
    const baseRoot = reqCanonical || reqTrim;
    const commonSuffixes = ['m', 'c', '.p', '.pro', '.raw', '.i', 'micro', '_m', '.m', '+'];
    for (const sfx of commonSuffixes) {
      for (const prefix of Array.from(new Set([reqTrim, baseRoot]))) {
        const candidate = `${prefix}${sfx}`;
        if (!seen.has(candidate)) {
          seen.add(candidate);
          deduped.push({ symbol: candidate });
        }
      }
    }
    if (reqCanonical === 'XAUUSD') {
      for (const alias of ['XAUUSDm', 'GOLD', 'GOLDm', 'XAUUSD.']) {
        if (!seen.has(alias)) {
          seen.add(alias);
          deduped.push({ symbol: alias });
        }
      }
    }
  }

  return deduped;
}

/**
 * POST /api/journal/order/send
 */
export async function handleJournalOrderSend(req: Request, env?: Env): Promise<Response> {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const url = new URL(req.url);
    const active = await getActiveSessionAsync(req, url, env, body.sessionId);
    if (!active) {
      return jsonResponse({ success: false, error: 'Sesi MetaTrader tidak ditemukan atau kedaluwarsa' }, 401);
    }
    const { session } = active;

    const requestedSymbol = String(body.symbol || '').trim();
    const operation = String(body.operation || '').trim().toUpperCase();
    const requestedVolume = Number(body.volume);
    const initialPrice = body.price !== undefined && body.price !== null && body.price !== '' ? Number(body.price) : 0;
    const marketPriceHint =
      body.marketPriceHint !== undefined && body.marketPriceHint !== null && body.marketPriceHint !== ''
        ? Number(body.marketPriceHint)
        : 0;
    const stopLoss = body.stopLoss !== undefined && body.stopLoss !== null && body.stopLoss !== '' ? Number(body.stopLoss) : 0;
    const takeProfit = body.takeProfit !== undefined && body.takeProfit !== null && body.takeProfit !== '' ? Number(body.takeProfit) : 0;
    const requestedSlippage =
      body.slippage !== undefined && body.slippage !== null && body.slippage !== '' && Number.isFinite(Number(body.slippage))
        ? Math.max(0, Math.min(1000, Math.round(Number(body.slippage))))
        : null;
    const comment = typeof body.comment === 'string' ? body.comment.slice(0, 31) : 'MasterFX';

    if (!isValidBrokerSymbolName(requestedSymbol)) {
      return errorResponse('Simbol instrumen tidak valid', 400);
    }
    if (!ALLOWED_ORDER_OPS.has(operation)) {
      return errorResponse('Tipe order tidak valid', 400);
    }
    if (!isValidPositiveTradeNumber(requestedVolume, 0.01, 500)) {
      return errorResponse('Volume lot harus antara 0.01 dan 500', 400);
    }
    const isPending = operation.includes('LIMIT') || operation.includes('STOP');
    if (isPending && !isValidPositiveTradeNumber(initialPrice, 0.000001, 1e9)) {
      return errorResponse('Harga trigger wajib diisi untuk pending order', 400);
    }
    if (stopLoss !== 0 && !isValidPositiveTradeNumber(stopLoss, 0.000001, 1e9)) {
      return errorResponse('Nilai Stop Loss tidak valid', 400);
    }
    if (takeProfit !== 0 && !isValidPositiveTradeNumber(takeProfit, 0.000001, 1e9)) {
      return errorResponse('Nilai Take Profit tidak valid', 400);
    }

    const mrpcOpMapMt4: Record<string, string> = {
      BUY: 'OC_OP_BUY',
      SELL: 'OC_OP_SELL',
      BUY_LIMIT: 'OC_OP_BUYLIMIT',
      SELL_LIMIT: 'OC_OP_SELLLIMIT',
      BUY_STOP: 'OC_OP_BUYSTOP',
      SELL_STOP: 'OC_OP_SELLSTOP',
    };
    const mrpcOpMapMt5: Record<string, string> = {
      BUY: 'TMT5_ORDER_TYPE_BUY',
      SELL: 'TMT5_ORDER_TYPE_SELL',
      BUY_LIMIT: 'TMT5_ORDER_TYPE_BUY_LIMIT',
      SELL_LIMIT: 'TMT5_ORDER_TYPE_SELL_LIMIT',
      BUY_STOP: 'TMT5_ORDER_TYPE_BUY_STOP',
      SELL_STOP: 'TMT5_ORDER_TYPE_SELL_STOP',
    };
    const mtapiOpMap: Record<string, string> = {
      BUY: 'Buy',
      SELL: 'Sell',
      BUY_LIMIT: 'BuyLimit',
      SELL_LIMIT: 'SellLimit',
      BUY_STOP: 'BuyStop',
      SELL_STOP: 'SellStop',
    };

    // Use cached broker symbols immediately without blocking order execution; cold fallback refreshes only if symbol fails
    const cachedSymbols =
      session.symbolCache && session.symbolCache.symbols.length > 0
        ? session.symbolCache.symbols
        : [];
    let candidates = buildOrderSymbolCandidates(requestedSymbol, cachedSymbols);

    const execOrderForSymbol = async (symName: string, symInfo: any, orderPrice: number, forceSelect: boolean = false) => {
      if (forceSelect) {
        const selRes = await ensureSymbolSelected(session, symName, env);
        if (!selRes.ok && isSymbolNotFoundOrDisabledError(selRes.errCode, selRes.errMsg)) {
          return {
            ok: false,
            status: 400,
            text: selRes.errMsg,
            data: null,
            expired: false,
            rateLimited: false,
            errCode: selRes.errCode,
            errMsg: selRes.errMsg,
          };
        }
      }

      const minVol = toNum(symInfo?.minVolume, 0.01);
      const maxVol = toNum(symInfo?.maxVolume, 500);
      const stepVol = toNum(symInfo?.volumeStep, 0.01);
      let volume = Math.max(minVol, Math.min(maxVol, requestedVolume));
      if (stepVol > 0) {
        const steps = Math.max(1, Math.round(volume / stepVol));
        volume = Number(Math.max(minVol, Math.min(maxVol, steps * stepVol)).toFixed(2));
      }

      const unitInfo = getBrokerUnitInfo(symInfo);
      const candSpreadPts = toNum(symInfo?.spread, 0);
      const effectiveSlippage =
        requestedSlippage !== null
          ? requestedSlippage
          : Math.max(15, Math.min(500, Math.max(unitInfo.pointsPerPip * 3, Math.round(candSpreadPts * 1.5))));

      const mrpcParams: Array<[string, string]> =
        session.platform === 'mt5'
          ? [
              ['symbol', symName],
              ['operation', mrpcOpMapMt5[operation]],
              ['volume', String(volume)],
              ...(orderPrice > 0 ? [['price', String(orderPrice)] as [string, string]] : []),
              ['slippage', String(effectiveSlippage)],
              ...(stopLoss > 0 ? [['stopLoss', String(stopLoss)] as [string, string]] : []),
              ...(takeProfit > 0 ? [['takeProfit', String(takeProfit)] as [string, string]] : []),
              ['comment', comment],
            ]
          : [
              ['symbol', symName],
              ['operationType', mrpcOpMapMt4[operation]],
              ['volume', String(volume)],
              ...(orderPrice > 0 ? [['price', String(orderPrice)] as [string, string]] : []),
              ['slippage', String(effectiveSlippage)],
              ...(stopLoss > 0 ? [['stoploss', String(stopLoss)] as [string, string]] : []),
              ...(takeProfit > 0 ? [['takeprofit', String(takeProfit)] as [string, string]] : []),
              ['comment', comment],
            ];

      const mtapiParams: Record<string, string> = {
        symbol: symName,
        operation: mtapiOpMap[operation],
        volume: String(volume),
        ...(orderPrice > 0 ? { price: String(orderPrice) } : {}),
        slippage: String(effectiveSlippage),
        ...(stopLoss > 0 ? { stoploss: String(stopLoss) } : {}),
        ...(takeProfit > 0 ? { takeprofit: String(takeProfit) } : {}),
        comment,
      };

      return await fetchUpstreamFlex(
        session,
        '/OrderSend',
        mrpcParams,
        '/OrderSend',
        mtapiParams,
        env,
        15000,
        true
      );
    };

    const fetchMarketPriceForSymbol = async (symName: string): Promise<number> => {
      const mrpcQuotePath = session.platform === 'mt5' ? '/SymbolInfoTick' : '/Quote';
      const mtapiQuotePath = session.platform === 'mt5' ? '/GetQuote' : '/Quote';
      const qRes = await fetchUpstreamFlex(
        session,
        mrpcQuotePath,
        [['symbol', symName]],
        mtapiQuotePath,
        { symbol: symName },
        env,
        4000,
        true
      ).catch(() => null);
      const qNorm = qRes?.ok && qRes.data ? normalizeQuotePayload(qRes.data, symName) : null;
      if (!qNorm) return 0;
      return operation.startsWith('BUY') ? qNorm.ask || qNorm.bid : qNorm.bid || qNorm.ask;
    };

    let lastRes: Awaited<ReturnType<typeof execOrderForSymbol>> | null = null;
    let usedSymbol = candidates[0]?.symbol || requestedSymbol;
    session.priorityOrderUntil = Date.now() + 8000;

    const triedSymbols = new Set<string>();
    const runCandidateBatch = async (batch: Array<{ symbol: string; info?: any }>) => {
      for (const cand of batch) {
        if (triedSymbols.has(cand.symbol)) continue;
        triedSymbols.add(cand.symbol);
        usedSymbol = cand.symbol;
        let orderPrice = initialPrice;
        // On MT5 market orders, omit price unless explicitly passed so MT5 fills instantly at live market tick without stale requotes
        if (!isPending && orderPrice <= 0 && session.platform === 'mt4') {
          if (Number.isFinite(marketPriceHint) && marketPriceHint > 0) {
            orderPrice = marketPriceHint;
          } else if (cand.info) {
            orderPrice = operation.startsWith('BUY')
              ? toNum(cand.info.ask || cand.info.bid, 0)
              : toNum(cand.info.bid || cand.info.ask, 0);
          }
          if (orderPrice <= 0) {
            orderPrice = await fetchMarketPriceForSymbol(usedSymbol);
          }
        }

        let res = await execOrderForSymbol(usedSymbol, cand.info, orderPrice, false);

        // If symbol wasn't selected in Market Watch yet, try explicit SymbolSelect and retry only if selection succeeded
        if (!res.ok && isSymbolNotFoundOrDisabledError(res.errCode, res.errMsg) && !session.selectedSymbols?.has(usedSymbol)) {
          const selRes = await ensureSymbolSelected(session, usedSymbol, env);
          if (selRes.ok) {
            res = await execOrderForSymbol(usedSymbol, cand.info, orderPrice, false);
          }
        }

        // If market execution failed due to missing/stale price, fetch fresh tick and retry once
        if (
          !res.ok &&
          !isPending &&
          (`${res.errCode} ${res.errMsg}`.toLowerCase().includes('price') ||
            `${res.errCode} ${res.errMsg}`.toLowerCase().includes('requote') ||
            `${res.errCode} ${res.errMsg}`.toLowerCase().includes('10015') ||
            `${res.errCode} ${res.errMsg}`.toLowerCase().includes('129') ||
            `${res.errCode} ${res.errMsg}`.toLowerCase().includes('138'))
        ) {
          const freshPx = await fetchMarketPriceForSymbol(usedSymbol);
          if (freshPx > 0 && freshPx !== orderPrice) {
            res = await execOrderForSymbol(usedSymbol, cand.info, freshPx, false);
          }
        }

        lastRes = res;
        if (res.ok) return true;
        if (isStrictAccountInvestorError(res.errCode, res.errMsg)) {
          return true;
        }
        if (!isSymbolNotFoundOrDisabledError(res.errCode, res.errMsg) && !isInvestorErrorSignal(res.errCode, res.errMsg)) {
          return true;
        }
      }
      return false;
    };

    try {
      const done = await runCandidateBatch(candidates.slice(0, 10));
      // If all candidates failed due to symbol/Market Watch errors, force-refresh broker symbols once and try newly discovered variants
      if (!done && lastRes && !lastRes.ok && isSymbolNotFoundOrDisabledError(lastRes.errCode, lastRes.errMsg)) {
        const refreshed = await fetchAndCacheBrokerSymbols(session, env, true).catch(() => ({
          symbols: [],
          cached: false,
        }));
        if (refreshed.symbols.length > 0) {
          candidates = buildOrderSymbolCandidates(requestedSymbol, refreshed.symbols);
          await runCandidateBatch(candidates.slice(0, 10));
        }
      }
    } finally {
      session.priorityOrderUntil = Date.now() + 200;
    }

    if (!lastRes || !lastRes.ok) {
      const errCode = lastRes?.errCode || '';
      const errMsg = lastRes?.errMsg || '';
      const confirmedInvestor = Boolean(session.isInvestor === true && session.tradingProbeDone);
      const mapped = mapTradingError(errCode, errMsg, confirmedInvestor);
      const strictInvestor = isStrictAccountInvestorError(errCode, errMsg);
      if (strictInvestor) {
        session.isInvestor = true;
        session.tradingProbeDone = true;
        schedulePersistSessionState(session, env, true);
      }
      const isSessionExpiredErr = Boolean(lastRes?.expired) || isExpiredError(`${errCode} ${errMsg}`);
      const isRateLimitErr = Boolean(lastRes?.rateLimited) || isRateLimitOrBusyError(`${errCode} ${errMsg}`, lastRes?.status);
      return jsonResponse(
        {
          success: false,
          error: mapped.message,
          rawCode: errCode || undefined,
          isReadOnlyInvestor: strictInvestor || mapped.isReadOnlyInvestor,
          frozen: Boolean(mapped.frozen),
          sessionExpired: isSessionExpiredErr,
          rateLimited: isRateLimitErr,
        },
        isRateLimitErr ? 429 : isSessionExpiredErr ? 401 : 400
      );
    }

    markSessionTradingConfirmed(session, env);

    const d = lastRes.data?.data ?? lastRes.data ?? {};
    const positionTicket = pickTicketField(d?.positionTicket, d?.positionId, d?.position, d?.result?.positionTicket);
    const orderTicket = pickTicketField(d?.orderTicket, d?.order, d?.orderId, d?.resultOrder, d?.result?.order, d?.ticket);
    const dealTicket = pickTicketField(d?.dealTicket, d?.deal, d?.dealId, d?.result?.deal);
    const ticket = positionTicket ?? orderTicket ?? dealTicket ?? d?.ticket ?? d?.id;
    const execPrice = toNum(d?.openPrice ?? d?.price ?? d?.priceOpen ?? d?.resultPrice ?? initialPrice ?? marketPriceHint, 0);

    return jsonResponse({
      success: true,
      ticket,
      ...(positionTicket !== undefined ? { positionTicket } : {}),
      ...(orderTicket !== undefined ? { orderTicket } : {}),
      ...(dealTicket !== undefined ? { dealTicket } : {}),
      symbol: usedSymbol,
      price: execPrice > 0 ? execPrice : undefined,
    });
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal mengirim order ke MetaTrader' }, 500);
  }
}

/**
 * POST /api/journal/order/modify
 */
export async function handleJournalOrderModify(req: Request, env?: Env): Promise<Response> {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const url = new URL(req.url);
    const active = await getActiveSessionAsync(req, url, env, body.sessionId);
    if (!active) {
      return jsonResponse({ success: false, error: 'Sesi MetaTrader tidak ditemukan atau kedaluwarsa' }, 401);
    }
    const { session } = active;

    const ticket = body.ticket;
    if (!isValidTicketValue(ticket)) {
      return errorResponse('Nomor tiket order tidak valid', 400);
    }

    const stopLoss = body.stopLoss !== undefined && body.stopLoss !== null && body.stopLoss !== '' ? Number(body.stopLoss) : 0;
    const takeProfit = body.takeProfit !== undefined && body.takeProfit !== null && body.takeProfit !== '' ? Number(body.takeProfit) : 0;
    const price = body.price !== undefined && body.price !== null && body.price !== '' ? Number(body.price) : 0;

    if (stopLoss !== 0 && !isValidPositiveTradeNumber(stopLoss, 0.000001, 1e9)) {
      return errorResponse('Nilai Stop Loss tidak valid', 400);
    }
    if (takeProfit !== 0 && !isValidPositiveTradeNumber(takeProfit, 0.000001, 1e9)) {
      return errorResponse('Nilai Take Profit tidak valid', 400);
    }
    if (price !== 0 && !isValidPositiveTradeNumber(price, 0.000001, 1e9)) {
      return errorResponse('Nilai harga order tidak valid', 400);
    }

    const ticketStr = String(ticket).trim();
    const mrpcParams: Array<[string, string]> =
      session.platform === 'mt5'
        ? [
            ['ticket', ticketStr],
            ['stopLoss', String(stopLoss)],
            ['takeProfit', String(takeProfit)],
            ...(price > 0 ? [['price', String(price)] as [string, string]] : []),
          ]
        : [
            ['orderTicket', ticketStr],
            ...(price > 0 ? [['newPrice', String(price)] as [string, string]] : []),
            ['newStopLoss', String(stopLoss)],
            ['newTakeProfit', String(takeProfit)],
          ];

    const mtapiParams: Record<string, string> = {
      ticket: ticketStr,
      stoploss: String(stopLoss),
      takeprofit: String(takeProfit),
      ...(price > 0 ? { price: String(price) } : {}),
    };

    session.priorityOrderUntil = Date.now() + 8000;
    let res;
    try {
      res = await fetchUpstreamFlex(
        session,
        '/OrderModify',
        mrpcParams,
        '/OrderModify',
        mtapiParams,
        env,
        14000,
        true
      );
      if (!res.ok && isFrozenOrderError(res.errCode, res.errMsg)) {
        await new Promise((r) => setTimeout(r, 220));
        res = await fetchUpstreamFlex(
          session,
          '/OrderModify',
          mrpcParams,
          '/OrderModify',
          mtapiParams,
          env,
          12000,
          true
        );
      }
    } finally {
      session.priorityOrderUntil = Date.now() + 200;
    }

    if (!res.ok) {
      const confirmedInvestor = Boolean(session.isInvestor === true && session.tradingProbeDone);
      const mapped = mapTradingError(res.errCode, res.errMsg, confirmedInvestor);
      const strictInvestor = isStrictAccountInvestorError(res.errCode, res.errMsg);
      if (strictInvestor) {
        session.isInvestor = true;
        session.tradingProbeDone = true;
        schedulePersistSessionState(session, env, true);
      }
      return jsonResponse(
        {
          success: false,
          error: mapped.message,
          rawCode: res.errCode || undefined,
          isReadOnlyInvestor: strictInvestor || mapped.isReadOnlyInvestor,
          frozen: Boolean(mapped.frozen),
        },
        400
      );
    }

    markSessionTradingConfirmed(session, env);
    return jsonResponse({ success: true, ticket: ticketStr });
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal memodifikasi order' }, 500);
  }
}

/**
 * POST /api/journal/order/close
 */
export async function handleJournalOrderClose(req: Request, env?: Env): Promise<Response> {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const url = new URL(req.url);
    const active = await getActiveSessionAsync(req, url, env, body.sessionId);
    if (!active) {
      return jsonResponse({ success: false, error: 'Sesi MetaTrader tidak ditemukan atau kedaluwarsa' }, 401);
    }
    const { session } = active;

    const ticket = body.ticket;
    if (!isValidTicketValue(ticket)) {
      return errorResponse('Nomor tiket order tidak valid', 400);
    }
    const ticketStr = String(ticket).trim();
    const oppositeTicket = body.oppositeTicket;
    const isPending = Boolean(body.isPending);
    const rawLotsInput = body.lots !== undefined && body.lots !== null && body.lots !== '' ? body.lots : body.volume;
    let lots = 0;
    if (rawLotsInput !== undefined && rawLotsInput !== null && rawLotsInput !== '') {
      if (typeof rawLotsInput === 'boolean' || typeof rawLotsInput === 'object') {
        return errorResponse('Volume lot penutupan tidak valid', 400);
      }
      const normalizedLotStr = String(rawLotsInput).trim().replace(',', '.');
      const parsedLots = Number(normalizedLotStr);
      if (!Number.isFinite(parsedLots)) {
        return errorResponse('Volume lot penutupan tidak valid', 400);
      }
      lots = Math.round(parsedLots * 10000) / 10000;
    }

    if (lots !== 0 && !isValidPositiveTradeNumber(lots, 0.01, 500)) {
      return errorResponse('Volume lot penutupan tidak valid', 400);
    }
    if (oppositeTicket && !isValidTicketValue(oppositeTicket)) {
      return errorResponse('Nomor tiket lawan (Close By) tidak valid', 400);
    }

    const lotsStr = lots > 0 ? String(lots) : '';
    const closeSlippage = '50';
    const mtapiClosePath = isPending
      ? session.platform === 'mt5'
        ? '/OrderCloseSafe'
        : '/OrderDelete'
      : session.platform === 'mt5'
        ? '/OrderCloseSafe'
        : '/OrderClose';

    session.priorityOrderUntil = Date.now() + 8000;
    let res;
    try {
    if (oppositeTicket) {
      const oppStr = String(oppositeTicket).trim();
      if (session.provider === 'mrpc' && session.platform === 'mt4') {
        res = await fetchUpstreamFlex(
          session,
          '/OrderCloseBy',
          [
            ['ticketToClose', ticketStr],
            ['oppositeTicketClosingBy', oppStr],
          ],
          '/OrderCloseBy',
          { ticket1: ticketStr, ticket2: oppStr },
          env,
          14000,
          true
        );
      } else if (session.provider === 'mrpc' && session.platform === 'mt5') {
        // On MetaRPC MT5, /OrderCloseBy does not exist; close primary and opposite positions via /OrderClose
        res = await fetchUpstreamFlex(
          session,
          '/OrderClose',
          [
            ['ticket', ticketStr],
            ['slippage', closeSlippage],
          ],
          '/OrderCloseSafe',
          { ticket: ticketStr },
          env,
          14000,
          true
        );
        if (res.ok && oppStr !== ticketStr) {
          await fetchUpstreamFlex(
            session,
            '/OrderClose',
            [
              ['ticket', oppStr],
              ['slippage', closeSlippage],
            ],
            '/OrderCloseSafe',
            { ticket: oppStr },
            env,
            12000,
            true
          ).catch(() => null);
        }
      } else {
        res = await fetchUpstreamFlex(
          session,
          '/OrderCloseBy',
          [],
          '/OrderCloseBy',
          { ticket1: ticketStr, ticket2: oppStr },
          env,
          14000,
          true
        );
      }
    } else if (session.provider === 'mrpc') {
      if (session.platform === 'mt5') {
        res = await fetchUpstreamFlex(
          session,
          '/OrderClose',
          [
            ['ticket', ticketStr],
            ...(lotsStr ? [['volume', lotsStr] as [string, string]] : []),
            ['slippage', closeSlippage],
          ],
          mtapiClosePath,
          { ticket: ticketStr, ...(lotsStr ? { lots: lotsStr } : {}), slippage: closeSlippage },
          env,
          14000,
          true
        );
      } else {
        res = await fetchUpstreamFlex(
          session,
          '/OrderCloseDelete',
          [
            ['orderTicket', ticketStr],
            ...(lotsStr ? [['lots', lotsStr] as [string, string]] : []),
            ['slippage', closeSlippage],
          ],
          mtapiClosePath,
          { ticket: ticketStr, ...(lotsStr ? { lots: lotsStr } : {}), slippage: closeSlippage },
          env,
          14000,
          true
        );
      }
    } else {
      res = await fetchUpstreamFlex(
        session,
        '/OrderClose',
        [],
        mtapiClosePath,
        { ticket: ticketStr, ...(lotsStr ? { lots: lotsStr } : {}), slippage: closeSlippage },
        env,
        14000,
        true
      );
      if (!res.ok && isPending && session.platform !== 'mt5') {
        res = await fetchUpstreamFlex(
          session,
          '/OrderClose',
          [],
          '/OrderClose',
          { ticket: ticketStr, slippage: closeSlippage },
          env,
          10000,
          true
        );
      }
    }
    } finally {
      session.priorityOrderUntil = Date.now() + 200;
    }

    if (!res.ok && isFrozenOrderError(res.errCode, res.errMsg)) {
      await new Promise((r) => setTimeout(r, 200));
      session.priorityOrderUntil = Date.now() + 6000;
      try {
        if (session.provider === 'mrpc') {
          res = await fetchUpstreamFlex(
            session,
            session.platform === 'mt5' ? '/OrderClose' : '/OrderCloseDelete',
            session.platform === 'mt5'
              ? [
                  ['ticket', ticketStr],
                  ...(lotsStr ? [['volume', lotsStr] as [string, string]] : []),
                  ['slippage', closeSlippage],
                ]
              : [
                  ['orderTicket', ticketStr],
                  ...(lotsStr ? [['lots', lotsStr] as [string, string]] : []),
                  ['slippage', closeSlippage],
                ],
            mtapiClosePath,
            { ticket: ticketStr, ...(lotsStr ? { lots: lotsStr } : {}), slippage: closeSlippage },
            env,
            12000,
            true
          );
        } else {
          res = await fetchUpstreamFlex(
            session,
            '/OrderClose',
            [],
            mtapiClosePath,
            { ticket: ticketStr, ...(lotsStr ? { lots: lotsStr } : {}), slippage: closeSlippage },
            env,
            12000,
            true
          );
        }
      } finally {
        session.priorityOrderUntil = Date.now() + 200;
      }
    }

    if (!res.ok) {
      const confirmedInvestor = Boolean(session.isInvestor === true && session.tradingProbeDone);
      const mapped = mapTradingError(res.errCode, res.errMsg, confirmedInvestor);
      const strictInvestor = isStrictAccountInvestorError(res.errCode, res.errMsg);
      if (strictInvestor) {
        session.isInvestor = true;
        session.tradingProbeDone = true;
        schedulePersistSessionState(session, env, true);
      }
      return jsonResponse(
        {
          success: false,
          error: mapped.message,
          rawCode: res.errCode || undefined,
          isReadOnlyInvestor: strictInvestor || mapped.isReadOnlyInvestor,
          frozen: Boolean(mapped.frozen),
        },
        400
      );
    }

    markSessionTradingConfirmed(session, env);
    const replyData = res.data?.data ?? res.data ?? {};
    const closedLotsNum = toNum(replyData?.volume ?? replyData?.lots, lots > 0 ? lots : 0);
    const closePriceNum = toNum(replyData?.price ?? replyData?.closePrice, 0);
    const retCode = typeof replyData?.returnedCode === 'number' ? replyData.returnedCode : undefined;
    return jsonResponse({
      success: true,
      ticket: ticketStr,
      ...(closedLotsNum > 0 ? { closedLots: Math.round(closedLotsNum * 10000) / 10000 } : {}),
      ...(closePriceNum > 0 ? { price: closePriceNum } : {}),
      ...(retCode !== undefined ? { returnedCode: retCode } : {}),
      ...(replyData?.closeMode ? { closeMode: String(replyData.closeMode) } : {}),
    });
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal menutup order' }, 500);
  }
}

async function deleteProbePendingOrder(
  session: JournalSession,
  ticketStr: string,
  symbolName: string,
  targetPrice: number,
  point: number,
  env?: Env
): Promise<boolean> {
  const tryDeleteTicket = async (tStr: string): Promise<{ ok: boolean; errCode: string; errMsg: string }> => {
    if (!tStr) return { ok: false, errCode: '', errMsg: '' };
    if (session.provider === 'mrpc') {
      if (session.platform === 'mt5') {
        const closeRes = await fetchUpstreamFlex(
          session,
          '/OrderClose',
          [
            ['ticket', tStr],
            ['slippage', '20'],
          ],
          '/OrderDelete',
          { ticket: tStr },
          env,
          7000,
          true
        ).catch(() => null);
        return {
          ok: Boolean(closeRes?.ok),
          errCode: String(closeRes?.errCode || ''),
          errMsg: String(closeRes?.errMsg || ''),
        };
      } else {
        const closeRes = await fetchUpstreamFlex(
          session,
          '/OrderCloseDelete',
          [
            ['orderTicket', tStr],
            ['slippage', '20'],
          ],
          '/OrderDelete',
          { ticket: tStr },
          env,
          7000,
          true
        ).catch(() => null);
        return {
          ok: Boolean(closeRes?.ok),
          errCode: String(closeRes?.errCode || ''),
          errMsg: String(closeRes?.errMsg || ''),
        };
      }
    } else {
      let closeRes = await fetchUpstreamFlex(
        session,
        '/OrderDelete',
        [],
        '/OrderDelete',
        { ticket: tStr },
        env,
        7000,
        true
      ).catch(() => null);
      if (closeRes?.ok) {
        return { ok: true, errCode: '', errMsg: '' };
      }
      closeRes = await fetchUpstreamFlex(
        session,
        '/OrderClose',
        [],
        '/OrderClose',
        { ticket: tStr, slippage: '20' },
        env,
        7000,
        true
      ).catch(() => null);
      return {
        ok: Boolean(closeRes?.ok),
        errCode: String(closeRes?.errCode || ''),
        errMsg: String(closeRes?.errMsg || ''),
      };
    }
  };

  if (ticketStr) {
    const firstDel = await tryDeleteTicket(ticketStr);
    if (firstDel.ok) return true;

    // If order just opened and is briefly frozen/settling on broker, retry once immediately after 60ms
    const errLow = `${firstDel.errCode} ${firstDel.errMsg}`.toLowerCase();
    if (!errLow.includes('not found') && !errLow.includes('unknown')) {
      await new Promise((r) => setTimeout(r, 60));
      const quickRetry = await tryDeleteTicket(ticketStr);
      if (quickRetry.ok) return true;
    }
  }

  // Safety sweep: check OpenedOrders for any matching probe order and remove all of them in parallel
  const sweepDelays = [0, 100, 250];
  for (let attempt = 0; attempt < sweepDelays.length; attempt++) {
    if (sweepDelays[attempt] > 0) {
      await new Promise((r) => setTimeout(r, sweepDelays[attempt]));
    }
    const openedRes = await fetchUpstream(
      session,
      '/OpenedOrders',
      {},
      `${MTAPI_BASE[session.platform]}/OpenedOrders?id=${encodeURIComponent(session.mtapiId)}`,
      env,
      6500
    ).catch(() => null);

    if (openedRes?.ok && openedRes.data) {
      const rawPending = extractPendingList(openedRes.data, session.platform, session.provider);
      const pendingItems = rawPending
        .map((p) => normalizePendingOrderItem(p, session.provider))
        .filter((p): p is NonNullable<typeof p> => p !== null);

      const matches = pendingItems.filter(
        (p) =>
          (ticketStr && String(p.ticket) === ticketStr) ||
          p.comment === 'MFX_PROBE' ||
          (symbolName && p.symbol === symbolName && Math.abs(p.openPrice - targetPrice) <= Math.max(point * 10, 0.0001))
      );

      if (matches.length === 0) {
        return true;
      }

      const delResults = await Promise.all(matches.map((m) => tryDeleteTicket(String(m.ticket))));
      if (delResults.every((r) => r.ok)) return true;
    }
  }

  return false;
}

/**
 * Automatically detects Investor (Read-Only) vs Trading account by placing a far-price Limit Order
 * and immediately closing/deleting it upon confirmation.
 */
async function probeAccountTradingPermission(
  session: JournalSession,
  env?: Env,
  force: boolean = false,
  timeoutBudgetMs: number = 12000
): Promise<{
  isInvestor?: boolean;
  verified: boolean;
  reason?: string;
  probeSymbol?: string;
  probePrice?: number;
}> {
  if (!force && session.tradingProbeDone && typeof session.isInvestor === 'boolean') {
    return { isInvestor: session.isInvestor, verified: true, reason: 'cached' };
  }
  if (session.tradingProbePromise) {
    return await session.tradingProbePromise;
  }

  const runProbe = async (): Promise<{
    isInvestor?: boolean;
    verified: boolean;
    reason?: string;
    probeSymbol?: string;
    probePrice?: number;
  }> => {
    const startedAt = Date.now();
    session.tradingProbeAttempts = (session.tradingProbeAttempts || 0) + 1;
    session.priorityOrderUntil = Date.now() + Math.max(8000, timeoutBudgetMs);

    let hadAmbiguousSend = false;

    try {
      const { symbols } = await fetchAndCacheBrokerSymbols(session, env, false);
      const tradableSymbols = symbols.filter((s) => s && s.tradeAllowed !== false);
      const pool = tradableSymbols.length > 0 ? tradableSymbols : symbols;

      const acctCurrency = String(session.lastValidSummary?.currency || '').trim().toUpperCase();
      const isCentAccount = acctCurrency === 'USC';
      const hasCentSuffixedSymbols = pool.some((item) => /^[A-Z]{6}c$/i.test(String(item?.symbol || '')));
      const preferCentSuffix = isCentAccount || hasCentSuffixedSymbols;

      const rankProbeCandidate = (item: any): number => {
        const sym = String(item?.symbol || '').trim();
        const upper = sym.toUpperCase();
        const hasLivePrice = toNum(item?.bid, 0) > 0 || toNum(item?.ask, 0) > 0;
        const hasSpecs = Boolean(item?.contractSize || item?.description || hasLivePrice);

        let baseScore = 500;
        if (/^EURUSD/i.test(sym)) baseScore = 0;
        else if (/^GBPUSD/i.test(sym)) baseScore = 10;
        else if (/^USDJPY/i.test(sym)) baseScore = 20;
        else if (/^AUDUSD/i.test(sym)) baseScore = 30;
        else if (/^USDCAD/i.test(sym)) baseScore = 40;
        else if (/^USDCHF/i.test(sym)) baseScore = 50;
        else if (/^XAUUSD/i.test(sym)) baseScore = 60;
        else if (/^BTCUSD/i.test(sym)) baseScore = 70;
        else if (/^ETHUSD/i.test(sym)) baseScore = 80;

        // Prioritize cent suffix (e.g. EURUSDc / GBPUSDc) on Cent accounts or when cent variants exist alongside bare names
        const isCentVariant = /[a-z0-9]c$/i.test(sym) && !upper.includes('BTC') && !upper.includes('USDC') && !upper.includes('ETC');
        const isBareMajor = /^(EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|XAUUSD)$/.test(upper);

        let suffixAdj = 0;
        if (preferCentSuffix) {
          if (isCentVariant) suffixAdj = -5;
          else if (isBareMajor) suffixAdj = isCentAccount ? 95 : 18;
        }
        const specAdj = hasLivePrice ? -4 : hasSpecs ? -2 : 4;
        return baseScore + suffixAdj + specAdj + Math.min(5, sym.length / 10);
      };

      const candidates: any[] = [...pool]
        .filter((item) => item && typeof item.symbol === 'string' && item.symbol.trim().length > 0)
        .sort((a, b) => rankProbeCandidate(a) - rankProbeCandidate(b));

      if (candidates.length === 0) {
        const fallbackList = isCentAccount
          ? ['EURUSDc', 'GBPUSDc', 'XAUUSDc', 'EURUSD']
          : ['EURUSD', 'EURUSDc', 'EURUSDm', 'XAUUSD', 'BTCUSD'];
        for (const fallbackSym of fallbackList) {
          candidates.push({
            symbol: fallbackSym,
            minVolume: 0.01,
          });
        }
      }

      const mrpcOpMapMt4: Record<string, string> = {
        BUY_LIMIT: 'OC_OP_BUYLIMIT',
        SELL_LIMIT: 'OC_OP_SELLLIMIT',
      };
      const mrpcOpMapMt5: Record<string, string> = {
        BUY_LIMIT: 'TMT5_ORDER_TYPE_BUY_LIMIT',
        SELL_LIMIT: 'TMT5_ORDER_TYPE_SELL_LIMIT',
      };
      const mtapiOpMap: Record<string, string> = {
        BUY_LIMIT: 'BuyLimit',
        SELL_LIMIT: 'SellLimit',
      };

      const sendLimitProbe = async (
        symName: string,
        op: 'BUY_LIMIT' | 'SELL_LIMIT',
        vol: number,
        limitPrice: number
      ) => {
        const mrpcParams: Array<[string, string]> =
          session.platform === 'mt5'
            ? [
                ['symbol', symName],
                ['operation', mrpcOpMapMt5[op]],
                ['volume', String(vol)],
                ['price', String(limitPrice)],
                ['slippage', '20'],
                ['comment', 'MFX_PROBE'],
              ]
            : [
                ['symbol', symName],
                ['operationType', mrpcOpMapMt4[op]],
                ['volume', String(vol)],
                ['price', String(limitPrice)],
                ['slippage', '20'],
                ['comment', 'MFX_PROBE'],
              ];

        const mtapiParams: Record<string, string> = {
          symbol: symName,
          operation: mtapiOpMap[op],
          volume: String(vol),
          price: String(limitPrice),
          slippage: '20',
          comment: 'MFX_PROBE',
        };

        return await fetchUpstreamFlex(
          session,
          '/OrderSend',
          mrpcParams,
          '/OrderSend',
          mtapiParams,
          env,
          7500,
          true
        );
      };

      let testedLiveSymbols = 0;
      let terminalProhibitedHits = 0;
      let lastRejectReason = '';
      let lastRejectSymbol = '';
      let lastRejectPrice: number | undefined;

      for (const cand of candidates.slice(0, 6)) {
        if (Date.now() - startedAt > timeoutBudgetMs) break;

        const symName = String(cand.symbol).trim();
        if (!symName) continue;

        let bid = toNum(cand.bid, 0);
        let ask = toNum(cand.ask, 0);
        if (bid <= 0 && ask <= 0) {
          await ensureSymbolSelected(session, symName, env);
          const mrpcQuotePath = session.platform === 'mt5' ? '/SymbolInfoTick' : '/Quote';
          const mtapiQuotePath = session.platform === 'mt5' ? '/GetQuote' : '/Quote';
          const qRes = await fetchUpstreamFlex(
            session,
            mrpcQuotePath,
            [['symbol', symName]],
            mtapiQuotePath,
            { symbol: symName },
            env,
            4000,
            true
          ).catch(() => null);
          const qNorm = qRes?.ok && qRes.data ? normalizeQuotePayload(qRes.data, symName) : null;
          if (qNorm) {
            bid = qNorm.bid;
            ask = qNorm.ask;
          }
        } else if (!session.selectedSymbols?.has(symName)) {
          await ensureSymbolSelected(session, symName, env);
        }

        const refBid = bid > 0 ? bid : ask;
        const refAsk = ask > 0 ? ask : bid;
        if (refBid <= 0 || refAsk <= 0) continue;

        testedLiveSymbols++;

        const candUnit = getBrokerUnitInfo(cand);
        const digits = typeof cand.digits === 'number' && Number.isFinite(cand.digits) ? cand.digits : candUnit.digits;
        const point = deriveBrokerPointSize(digits, cand.point);
        const minVol = Math.max(0.01, Math.min(1, toNum(cand.minVolume, 0.01)));
        const minStepDist = point * 250;

        // Place BUY_LIMIT safely far below market (~3.5% away so brokers accept without INVALID_PRICE and never fills),
        // with ~1.5% below and SELL_LIMIT ~3.5% above as fast fallbacks.
        const priceAttempts: Array<{ op: 'BUY_LIMIT' | 'SELL_LIMIT'; price: number }> = [];
        const farBuy1 = Number(Math.max(point * 10, Math.min(refBid * 0.965, refBid - minStepDist)).toFixed(digits));
        const farBuy2 = Number(Math.max(point * 10, Math.min(refBid * 0.985, refBid - minStepDist)).toFixed(digits));
        const farSell = Number(Math.max(refAsk * 1.035, refAsk + minStepDist).toFixed(digits));
        if (farBuy1 > 0 && farBuy1 < refBid) priceAttempts.push({ op: 'BUY_LIMIT', price: farBuy1 });
        if (farBuy2 > 0 && farBuy2 < refBid && farBuy2 !== farBuy1) priceAttempts.push({ op: 'BUY_LIMIT', price: farBuy2 });
        if (farSell > refAsk) priceAttempts.push({ op: 'SELL_LIMIT', price: farSell });

        for (const attempt of priceAttempts) {
          if (Date.now() - startedAt > timeoutBudgetMs) break;

          const sendRes = await sendLimitProbe(symName, attempt.op, minVol, attempt.price).catch((err: any) => {
            hadAmbiguousSend = true;
            return {
              ok: false,
              status: 500,
              text: '',
              data: null,
              expired: false,
              rateLimited: false,
              errCode: 'PROBE_NETWORK',
              errMsg: err?.message || 'probe_network_error',
            };
          });

          if (sendRes.ok) {
            const d = sendRes.data?.data ?? sendRes.data ?? {};
            const ticket =
              d?.ticket ??
              d?.order ??
              d?.orderId ??
              d?.orderTicket ??
              d?.positionTicket ??
              d?.id ??
              d?.resultOrder ??
              d?.result?.order ??
              d?.result?.ticket;
            const ticketStr = ticket !== undefined && ticket !== null ? String(ticket).trim() : '';

            // Immediately close/delete the temporary far-price limit order
            await deleteProbePendingOrder(session, ticketStr, symName, attempt.price, point, env);

            markSessionTradingConfirmed(session, env);
            return {
              isInvestor: false,
              verified: true,
              reason: 'limit_order_placed_and_closed',
              probeSymbol: symName,
              probePrice: attempt.price,
            };
          }

          if (`${sendRes.errCode} ${sendRes.errMsg}`.toLowerCase().includes('timeout')) {
            hadAmbiguousSend = true;
          }

          // Only explicit Investor/Read-Only strings immediately classify the account as Investor without testing more symbols
          if (isStrictAccountInvestorError(sendRes.errCode, sendRes.errMsg)) {
            session.isInvestor = true;
            session.tradingProbeDone = true;
            return {
              isInvestor: true,
              verified: true,
              reason: sendRes.errCode || sendRes.errMsg || 'investor_rejected',
              probeSymbol: symName,
              probePrice: attempt.price,
            };
          }

          if (isFrozenOrderError(sendRes.errCode, sendRes.errMsg)) {
            break;
          }

          if (isTerminalTradeProhibitedError(sendRes.errCode, sendRes.errMsg)) {
            terminalProhibitedHits++;
            lastRejectReason = sendRes.errCode || sendRes.errMsg || 'trade_prohibited';
            lastRejectSymbol = symName;
            lastRejectPrice = attempt.price;
            // Continue checking other symbols in case this symbol has a group restriction
            break;
          }

          if (isInvestorErrorSignal(sendRes.errCode, sendRes.errMsg) || isSymbolNotFoundOrDisabledError(sendRes.errCode, sendRes.errMsg)) {
            // Symbol-level disabled (e.g. bare EURUSD on a Cent account): move directly to next symbol candidate
            lastRejectReason = sendRes.errCode || sendRes.errMsg || 'symbol_trade_disabled';
            lastRejectSymbol = symName;
            lastRejectPrice = attempt.price;
            break;
          }

          const errCombined = `${sendRes.errCode} ${sendRes.errMsg}`.toLowerCase();
          if (
            errCombined.includes('market_closed') ||
            errCombined.includes('market is closed') ||
            errCombined.includes('10018') ||
            /\b132\b/.test(errCombined) ||
            errCombined.includes('trade_mode_disabled') ||
            errCombined.includes('not_enough_money') ||
            errCombined.includes('10019') ||
            /\b134\b/.test(errCombined)
          ) {
            break;
          }
          // Otherwise (e.g. invalid_price / invalid_stops / off_quotes), try the next price attempt on this symbol
        }
      }

      if (hadAmbiguousSend) {
        await deleteProbePendingOrder(session, '', '', 0, 0.0001, env).catch(() => false);
      }

      // Only classify as Investor if >= 2 distinct live-quoted symbols hit terminal-level AT/TradeProhibited rejection
      if (terminalProhibitedHits >= 2 && testedLiveSymbols >= 2) {
        session.isInvestor = true;
        session.tradingProbeDone = true;
        return {
          isInvestor: true,
          verified: true,
          reason: lastRejectReason || 'terminal_trade_prohibited',
          probeSymbol: lastRejectSymbol || undefined,
          probePrice: lastRejectPrice,
        };
      }

      return { isInvestor: session.tradingProbeDone ? session.isInvestor : undefined, verified: false, reason: 'inconclusive' };
    } catch (err: any) {
      return { isInvestor: session.tradingProbeDone ? session.isInvestor : undefined, verified: false, reason: err?.message || 'probe_error' };
    } finally {
      session.priorityOrderUntil = Date.now() + 200;
      session.tradingProbePromise = null;
    }
  };

  session.tradingProbePromise = runProbe();
  return await session.tradingProbePromise;
}

/**
 * POST /api/journal/probe-access?sessionId=...
 */
export async function handleJournalProbeAccess(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, any>;
  const active = await getActiveSessionAsync(req, url, env, body.sessionId);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi MetaTrader tidak ditemukan atau kedaluwarsa' }, 401);
  }
  const { session } = active;
  const force = body.force === true || url.searchParams.get('force') === '1';

  const result = await probeAccountTradingPermission(session, env, force, 14000);
  schedulePersistSessionState(session, env, true);
  return jsonResponse({
    success: true,
    ...(typeof result.isInvestor === 'boolean' ? { isInvestor: result.isInvestor } : {}),
    verified: result.verified,
    reason: result.reason,
    ...(result.probeSymbol ? { probeSymbol: result.probeSymbol } : {}),
    ...(result.probePrice ? { probePrice: result.probePrice } : {}),
  });
}

/**
 * POST /api/journal/order/close-all
 */
export async function handleJournalOrderCloseAll(req: Request, env?: Env): Promise<Response> {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const url = new URL(req.url);
    const active = await getActiveSessionAsync(req, url, env, body.sessionId);
    if (!active) {
      return jsonResponse({ success: false, error: 'Sesi MetaTrader tidak ditemukan atau kedaluwarsa' }, 401);
    }
    const { session } = active;

    session.priorityOrderUntil = Date.now() + 12000;
    try {
      const suppliedTickets = Array.isArray(body.tickets)
        ? body.tickets.filter(isValidTicketValue).map((t) => String(t).trim())
        : [];

      let ticketList: string[] = suppliedTickets;
      if (ticketList.length === 0) {
        const openedRes = await fetchUpstreamFlex(
          session,
          '/OpenedOrders',
          [],
          '/OpenedOrders',
          {},
          env,
          15000
        );

        if (!openedRes.ok || !openedRes.data) {
          return jsonResponse({ success: false, error: 'Gagal memuat daftar posisi terbuka untuk ditutup' }, 502);
        }

        const rawList = extractOpenedList(openedRes.data, session.platform, session.provider);
        ticketList = rawList
          .map((item) => normalizeTradeItem(item, 'open', session.provider, session))
          .filter((t): t is NonNullable<typeof t> => t !== null)
          .map((t) => String(t.positionTicket ?? t.ticket).trim());
      }

      if (ticketList.length === 0) {
        return jsonResponse({ success: true, closedCount: 0, failedCount: 0 });
      }

      let closedCount = 0;
      let failedCount = 0;
      let firstError = '';
      let isReadOnlyInvestor = false;

      const results = await Promise.all(
        ticketList.map(async (ticketStr) => {
          const res =
            session.provider === 'mrpc'
              ? session.platform === 'mt5'
                ? await fetchUpstreamFlex(
                    session,
                    '/OrderClose',
                    [
                      ['ticket', ticketStr],
                      ['slippage', '50'],
                    ],
                    '/OrderCloseSafe',
                    { ticket: ticketStr, slippage: '50' },
                    env,
                    15000,
                    true
                  )
                : await fetchUpstreamFlex(
                    session,
                    '/OrderCloseDelete',
                    [
                      ['orderTicket', ticketStr],
                      ['slippage', '50'],
                    ],
                    '/OrderClose',
                    { ticket: ticketStr, slippage: '50' },
                    env,
                    15000,
                    true
                  )
              : await fetchUpstreamFlex(
                  session,
                  '/OrderClose',
                  [],
                  session.platform === 'mt5' ? '/OrderCloseSafe' : '/OrderClose',
                  { ticket: ticketStr, slippage: '50' },
                  env,
                  15000,
                  true
                );
          return { ticketStr, res };
        })
      );

      const confirmedInvestor = Boolean(session.isInvestor === true && session.tradingProbeDone);
      for (const { res } of results) {
        if (res.ok) {
          closedCount++;
        } else {
          failedCount++;
          const mapped = mapTradingError(res.errCode, res.errMsg, confirmedInvestor);
          if (!firstError) firstError = mapped.message;
          if (isStrictAccountInvestorError(res.errCode, res.errMsg)) {
            isReadOnlyInvestor = true;
            session.isInvestor = true;
            session.tradingProbeDone = true;
            schedulePersistSessionState(session, env, true);
          } else if (mapped.isReadOnlyInvestor) {
            isReadOnlyInvestor = true;
          }
        }
      }

      if (closedCount > 0) {
        markSessionTradingConfirmed(session, env);
      }

      if (closedCount === 0 && failedCount > 0) {
        return jsonResponse(
          {
            success: false,
            closedCount,
            failedCount,
            error: firstError || 'Gagal menutup posisi terbuka',
            isReadOnlyInvestor,
          },
          400
        );
      }

      return jsonResponse({
        success: true,
        closedCount,
        failedCount,
        ...(firstError ? { error: firstError } : {}),
        isReadOnlyInvestor,
      });
    } finally {
      session.priorityOrderUntil = Date.now() + 200;
    }
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || 'Gagal menutup semua posisi' }, 500);
  }
}

mrpcStreamManager.registerTerminalAdapter({
  getSessionById: (sessionId) => sessions.get(sessionId),
  restoreSessionWithAuth: restoreSessionWithAuthString,
  renewSession,
  ensureSymbolSelected,
  fetchSnapshotQuotes: fetchSnapshotQuotesForSession,
  fetchLiveSnapshot: fetchLiveStateForSession,
  isExpiredError,
  isValidBrokerSymbolName,
  getMrpcApiKey,
});

/**
 * GET /api/journal/stream?sessionId=...&symbols=XAUUSDm,EURUSDm (Server-Sent Events fallback transport)
 */
export async function handleJournalStream(req: Request, url: URL, env?: Env): Promise<Response> {
  const active = await getActiveSessionAsync(req, url, env);
  if (!active) {
    return jsonResponse({ success: false, error: 'Sesi tidak ditemukan atau kedaluwarsa' }, 401);
  }

  const { sessionId } = active;
  const rawSymbols = (url.searchParams.get('symbols') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(isValidBrokerSymbolName);
  const symbols = Array.from(new Set(rawSymbols)).slice(0, 40);

  const clientId = mrpcStreamManager.generateClientId('sse');
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream({
    start(controller) {
      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (keepaliveTimer) {
          clearInterval(keepaliveTimer);
          keepaliveTimer = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {}
      };

      req.signal?.addEventListener('abort', cleanup);

      unsubscribe = mrpcStreamManager.subscribeClient({
        sessionId,
        clientId,
        symbols,
        env,
        emit: (event) => {
          if (closed) return;
          try {
            const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
            controller.enqueue(encoder.encode(payload));
          } catch {
            cleanup();
          }
        },
      });

      keepaliveTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          cleanup();
        }
      }, 15_000);
    },
    cancel() {
      closed = true;
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
