import fs from 'node:fs';
import os from 'node:os';
import type { VpsSystemTelemetry } from '../../types';
import type { VpsStorage } from './vpsStorage';

interface CpuSample {
  idle: number;
  total: number;
}

let prevCpuSample: CpuSample | null = null;
let cachedStaticMeta: {
  osName: string;
  virtualization: string | null;
  osInstalledAtMs: number | null;
  cpuModel: string | null;
} | null = null;
let lastTelemetrySnapshot: VpsSystemTelemetry | null = null;
let lastTelemetryCollectedAtMs = 0;

function sampleCpuTotals(): CpuSample {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

function readTrimmedFile(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    return raw || null;
  } catch {
    return null;
  }
}

function parseLinuxOsPrettyName(): string {
  try {
    const osRelease = readTrimmedFile('/etc/os-release');
    if (osRelease) {
      const match = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(osRelease);
      if (match && match[1]) {
        return match[1].trim();
      }
      const nameMatch = /^NAME="?([^"\n]+)"?/m.exec(osRelease);
      const verMatch = /^VERSION="?([^"\n]+)"?/m.exec(osRelease);
      if (nameMatch?.[1]) {
        return `${nameMatch[1].trim()}${verMatch?.[1] ? ` ${verMatch[1].trim()}` : ''}`;
      }
    }
  } catch {
    // ignore
  }
  return `${os.type()} ${os.release()}`;
}

function parseVirtualizationVendor(): string | null {
  if (process.platform !== 'linux') return null;
  const sysVendor = readTrimmedFile('/sys/class/dmi/id/sys_vendor');
  const productName = readTrimmedFile('/sys/class/dmi/id/product_name');
  const biosVendor = readTrimmedFile('/sys/class/dmi/id/bios_vendor');

  const parts: string[] = [];
  for (const raw of [sysVendor, productName, biosVendor]) {
    if (!raw) continue;
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (
      !cleaned ||
      /^to be filled/i.test(cleaned) ||
      /^default string/i.test(cleaned) ||
      /^none$/i.test(cleaned)
    ) {
      continue;
    }
    if (!parts.some((p) => p.toLowerCase() === cleaned.toLowerCase())) {
      parts.push(cleaned);
    }
    if (parts.length >= 2) break;
  }

  if (parts.length > 0) {
    return parts.join(' · ').slice(0, 64);
  }
  if (fs.existsSync('/.dockerenv')) return 'Docker Container';
  return null;
}

function detectOsInstalledAtMs(): number | null {
  // Check reliable Linux OS provisioning / machine-id creation files
  const minPlausibleMs = Date.UTC(2018, 0, 1);
  const now = Date.now();
  const candidates = [
    '/var/log/installer',
    '/etc/machine-id',
    '/etc/ssh/ssh_host_ed25519_key',
    '/etc/ssh/ssh_host_rsa_key',
    '/',
  ];

  let earliestMs: number | null = null;
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const st = fs.statSync(p);
      const tsCandidates = [st.birthtimeMs, st.ctimeMs, st.mtimeMs];
      for (const rawTs of tsCandidates) {
        if (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs >= minPlausibleMs && rawTs <= now) {
          const rounded = Math.round(rawTs);
          if (earliestMs === null || rounded < earliestMs) {
            earliestMs = rounded;
          }
        }
      }
    } catch {
      // ignore unreadable paths
    }
  }
  return earliestMs;
}

function readLinuxMemInfo(): {
  totalBytes: number;
  availableBytes: number;
  swapTotalBytes?: number;
  swapFreeBytes?: number;
} | null {
  if (process.platform !== 'linux') return null;
  try {
    const raw = fs.readFileSync('/proc/meminfo', 'utf8');
    const getKb = (key: string): number | null => {
      const m = new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, 'm').exec(raw);
      return m ? Number(m[1]) * 1024 : null;
    };
    const total = getKb('MemTotal');
    const available = getKb('MemAvailable') ?? getKb('MemFree');
    if (!total || available === null) return null;
    const swapTotal = getKb('SwapTotal');
    const swapFree = getKb('SwapFree');
    return {
      totalBytes: total,
      availableBytes: Math.min(total, Math.max(0, available)),
      ...(swapTotal !== null ? { swapTotalBytes: swapTotal } : {}),
      ...(swapFree !== null ? { swapFreeBytes: swapFree } : {}),
    };
  } catch {
    return null;
  }
}

function readDiskStats(targetDir: string): {
  totalBytes: number | null;
  freeBytes: number | null;
  usedBytes: number | null;
  freePct: number | null;
} {
  try {
    const anyFs = fs as unknown as {
      statfsSync?: (path: string) => { bsize: number; blocks: number; bfree: number; bavail: number };
    };
    if (typeof anyFs.statfsSync !== 'function') {
      return { totalBytes: null, freeBytes: null, usedBytes: null, freePct: null };
    }
    const probePath = fs.existsSync(targetDir) ? targetDir : '/';
    const st = anyFs.statfsSync(probePath);
    const bsize = Number(st.bsize) || 4096;
    const blocks = Number(st.blocks) || 0;
    const bavail = Number(st.bavail ?? st.bfree) || 0;
    const bfree = Number(st.bfree ?? bavail) || 0;
    if (blocks <= 0) {
      return { totalBytes: null, freeBytes: null, usedBytes: null, freePct: null };
    }
    const totalBytes = blocks * bsize;
    const freeBytes = Math.min(totalBytes, Math.max(0, bavail * bsize));
    const usedBytes = Math.max(0, totalBytes - bfree * bsize);
    const freePct = Math.round((freeBytes / totalBytes) * 1000) / 10;
    return { totalBytes, freeBytes, usedBytes, freePct };
  } catch {
    return { totalBytes: null, freeBytes: null, usedBytes: null, freePct: null };
  }
}

export function collectVpsSystemTelemetry(storage: VpsStorage): VpsSystemTelemetry {
  const now = Date.now();
  if (lastTelemetrySnapshot && now - lastTelemetryCollectedAtMs < 2000) {
    return lastTelemetrySnapshot;
  }

  if (!cachedStaticMeta) {
    const cpus = os.cpus() || [];
    cachedStaticMeta = {
      osName: parseLinuxOsPrettyName(),
      virtualization: parseVirtualizationVendor(),
      osInstalledAtMs: detectOsInstalledAtMs(),
      cpuModel: cpus[0]?.model ? cpus[0].model.replace(/\s+/g, ' ').trim() : null,
    };
  }

  const cpus = os.cpus() || [];
  const cpuCores = Math.max(1, cpus.length);
  const loads = os.loadavg();
  const loadAvg1m = Math.round((loads[0] || 0) * 100) / 100;
  const loadAvg5m = Math.round((loads[1] || 0) * 100) / 100;
  const loadAvg15m = Math.round((loads[2] || 0) * 100) / 100;

  const currentSample = sampleCpuTotals();
  let cpuUsagePct: number;
  if (prevCpuSample && currentSample.total > prevCpuSample.total) {
    const totalDelta = currentSample.total - prevCpuSample.total;
    const idleDelta = Math.max(0, currentSample.idle - prevCpuSample.idle);
    cpuUsagePct = Math.max(
      0,
      Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 1000) / 10)
    );
  } else {
    cpuUsagePct = Math.max(0, Math.min(100, Math.round((loadAvg1m / cpuCores) * 1000) / 10));
  }
  prevCpuSample = currentSample;
  const cpuRemainingPct = Math.max(0, Math.round((100 - cpuUsagePct) * 10) / 10);

  const linuxMem = readLinuxMemInfo();
  const ramTotalBytes = linuxMem?.totalBytes ?? os.totalmem();
  const ramFreeBytes = linuxMem?.availableBytes ?? os.freemem();
  const ramUsedBytes = Math.max(0, ramTotalBytes - ramFreeBytes);
  const ramFreePct =
    ramTotalBytes > 0 ? Math.round((ramFreeBytes / ramTotalBytes) * 1000) / 10 : 0;

  const disk = readDiskStats(storage.getDataDir());

  const snapshot: VpsSystemTelemetry = {
    hostname: os.hostname(),
    osName: cachedStaticMeta.osName,
    platform: os.platform(),
    arch: os.arch(),
    kernel: os.release(),
    nodeVersion: process.version,
    virtualization: cachedStaticMeta.virtualization,
    osUptimeSec: Math.max(0, Math.floor(os.uptime())),
    osInstalledAtMs: cachedStaticMeta.osInstalledAtMs,
    workerFirstStartedAtMs: storage.getFirstStartedAtMs(),
    cpuCores,
    cpuModel: cachedStaticMeta.cpuModel,
    cpuUsagePct,
    cpuRemainingPct,
    loadAvg1m,
    loadAvg5m,
    loadAvg15m,
    ramTotalBytes,
    ramUsedBytes,
    ramFreeBytes,
    ramFreePct,
    ...(linuxMem?.swapTotalBytes !== undefined ? { swapTotalBytes: linuxMem.swapTotalBytes } : {}),
    ...(linuxMem?.swapFreeBytes !== undefined ? { swapFreeBytes: linuxMem.swapFreeBytes } : {}),
    processRssBytes: process.memoryUsage().rss,
    diskTotalBytes: disk.totalBytes,
    diskUsedBytes: disk.usedBytes,
    diskFreeBytes: disk.freeBytes,
    diskFreePct: disk.freePct,
    dbFileSizeBytes: storage.getStorageFootprintBytes(),
    collectedAtMs: now,
  };

  lastTelemetrySnapshot = snapshot;
  lastTelemetryCollectedAtMs = now;
  return snapshot;
}
