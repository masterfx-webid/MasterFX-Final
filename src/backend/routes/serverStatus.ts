import type { Env, ExecutionContext } from '../types';
import { getMysqlPool, loadFallbackState, saveFallbackState } from '../db/mysqlClient';
import {
  corsHeadersForStatusReport,
  errorResponse,
  isNodeRuntime,
  isTrustedMasterFxRequestOrigin,
  jsonResponse,
} from '../utils';
import { getAuthenticatedUserDetailed } from '../services/authService';

export type ServerId = 'home' | 'server-1' | 'server-2' | 'server-3' | 'server-4';
export type ServerHealthState = 'online' | 'down' | 'unknown';

interface ServerTarget {
  id: ServerId;
  label: string;
  probeHost: string;
  probeUrl: string;
}

const SERVER_TARGETS: readonly ServerTarget[] = [
  {
    id: 'home',
    label: 'Server Utama (Home)',
    probeHost: 'masterfx.web.id',
    probeUrl: 'https://masterfx.web.id/api/cloudflare/usage',
  },
  {
    id: 'server-1',
    label: 'Server 1',
    probeHost: '1mfx.my.id',
    probeUrl: 'https://1mfx.my.id/api/cloudflare/usage',
  },
  {
    id: 'server-2',
    label: 'Server 2',
    probeHost: '2mfx.my.id',
    probeUrl: 'https://2mfx.my.id/api/cloudflare/usage',
  },
  {
    id: 'server-3',
    label: 'Server 3',
    probeHost: '3mfx.my.id',
    probeUrl: 'https://3mfx.my.id/api/cloudflare/usage',
  },
  {
    id: 'server-4',
    label: 'Server 4',
    probeHost: '4mfx.my.id',
    probeUrl: 'https://4mfx.my.id/api/cloudflare/usage',
  },
] as const;

const SERVER_ID_ORDER = new Map<string, number>(
  SERVER_TARGETS.map((t, idx) => [t.id, idx])
);

const SERVER_LABEL_BY_ID = new Map<string, string>(
  SERVER_TARGETS.map((t) => [t.id, t.label])
);

const SERVER_DOMAIN_BY_ID = new Map<ServerId, string>(
  SERVER_TARGETS.map((t) => [t.id, t.probeHost])
);

const PROBE_TIMEOUT_MS = 6_000;
const DB_FRESH_TTL_MS = 10_000;
const FORCE_REFRESH_COOLDOWN_MS = 3_000;
const REPORT_COOLDOWN_MS = 4_000;
const MONITOR_INTERVAL_MS = 15_000;
const CONSECUTIVE_TRANSIENT_FAILURES_FOR_DOWN = 2;

export interface ServerStatusRecord {
  serverId: ServerId;
  domain: string;
  label: string;
  status: ServerHealthState;
  isDown: boolean;
  creditExhausted: boolean;
  remainingCount: number | null;
  usedCount: number | null;
  quotaLimit: number | null;
  remainingPercent: number | null;
  httpStatus: number | null;
  reason: string;
  latencyMs: number | null;
  downUntil?: string | null;
  checkedAt: string;
  updatedAt?: string;
}

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS mfx_server_status (
  server_id VARCHAR(32) NOT NULL PRIMARY KEY,
  domain VARCHAR(120) NULL,
  label VARCHAR(64) NOT NULL,
  status ENUM('online','down','unknown') NOT NULL DEFAULT 'unknown',
  is_down TINYINT(1) NOT NULL DEFAULT 0,
  credit_exhausted TINYINT(1) NOT NULL DEFAULT 0,
  remaining_count INT NULL,
  used_count INT NULL,
  quota_limit INT NULL,
  remaining_percent DECIMAL(5,2) NULL,
  http_status INT NULL,
  reason VARCHAR(120) NULL,
  latency_ms INT NULL,
  down_until DATETIME(3) NULL,
  checked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_mfx_server_status_down (is_down, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`;

const UPSERT_SQL = `INSERT INTO mfx_server_status (
  server_id,
  domain,
  label,
  status,
  is_down,
  credit_exhausted,
  remaining_count,
  used_count,
  quota_limit,
  remaining_percent,
  http_status,
  reason,
  latency_ms,
  down_until,
  checked_at,
  updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE
  domain = VALUES(domain),
  label = VALUES(label),
  status = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), 'down', VALUES(status)),
  is_down = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), 1, VALUES(is_down)),
  credit_exhausted = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), 1, VALUES(credit_exhausted)),
  remaining_count = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), 0, VALUES(remaining_count)),
  used_count = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), COALESCE(VALUES(used_count), used_count), VALUES(used_count)),
  quota_limit = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), COALESCE(VALUES(quota_limit), quota_limit), VALUES(quota_limit)),
  remaining_percent = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), 0, VALUES(remaining_percent)),
  http_status = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), http_status, VALUES(http_status)),
  reason = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), reason, VALUES(reason)),
  latency_ms = IF(VALUES(checked_at) >= checked_at, VALUES(latency_ms), latency_ms),
  down_until = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), down_until, VALUES(down_until)),
  checked_at = IF(VALUES(checked_at) >= checked_at, VALUES(checked_at), checked_at),
  updated_at = IF(credit_exhausted = 1 AND down_until IS NOT NULL AND down_until > UTC_TIMESTAMP(3), updated_at, VALUES(updated_at))`;

// Plain JSON in-memory mirror used only as fallback if MySQL is briefly unreachable
// or to enforce short force-refresh cooldown inside a single isolate (no I/O handles).
const memoryStatusMap = new Map<ServerId, ServerStatusRecord>();
const consecutiveTransientFailures = new Map<ServerId, number>();
const lastReportAtByKey = new Map<string, number>();
let lastBulkProbeAtMs = 0;
let lastDbSyncAtIso: string | null = null;
let tableEnsured = false;

// Node.js-only real-time background monitor state (never started in Cloudflare Workers).
let monitorTimer: ReturnType<typeof setInterval> | null = null;
let monitorRunning = false;
let monitorTick = 0;

export function normalizeDomainHost(rawDomain: string | null | undefined): string {
  const input = String(rawDomain || '').trim().toLowerCase();
  if (!input) return '';
  let candidate = input;
  if (candidate.includes('://')) {
    try {
      candidate = new URL(candidate).hostname.toLowerCase();
    } catch {
      return '';
    }
  } else {
    candidate = candidate.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  }
  candidate = candidate.replace(/^www\./, '').trim();
  // Strict hostname characters only
  if (!/^[a-z0-9.-]+$/.test(candidate) || candidate.length > 120) return '';
  return candidate;
}

export function lookupServerTargetByDomain(rawDomain: string | null | undefined): ServerTarget | null {
  const clean = normalizeDomainHost(rawDomain);
  if (!clean) return null;
  return SERVER_TARGETS.find((t) => t.probeHost === clean) || null;
}

export function resolveServerIdFromHostname(hostname: string | null | undefined): ServerId {
  const matched = lookupServerTargetByDomain(hostname);
  return matched ? matched.id : 'home';
}

export function resolveServerIdFromRequest(req: Request, url: URL): ServerId {
  const forwardedHost = (req.headers.get('x-forwarded-host') || '').split(',')[0].trim();
  const hostHeader = (req.headers.get('host') || '').trim();
  for (const candidate of [forwardedHost, hostHeader, url.hostname]) {
    const matched = lookupServerTargetByDomain(candidate);
    if (matched) return matched.id;
  }
  return 'home';
}

export function getServerDomainById(serverId: ServerId): string {
  return SERVER_DOMAIN_BY_ID.get(serverId) || 'masterfx.web.id';
}

export function getServerLabelById(serverId: ServerId): string {
  return SERVER_LABEL_BY_ID.get(serverId) || 'Server Utama (Home)';
}

function toMysqlDateTimeUtc(iso: string): string {
  const ms = Date.parse(iso);
  const d = Number.isFinite(ms) ? new Date(ms) : new Date();
  return d.toISOString().replace('T', ' ').replace('Z', '');
}

function fromMysqlDateTimeToIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  const raw = String(value).trim();
  if (!raw) return new Date().toISOString();
  if (raw.includes('T') && raw.endsWith('Z')) return raw;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const withZ = normalized.endsWith('Z') ? normalized : `${normalized}Z`;
  const parsed = Date.parse(withZ);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

function toNullableInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null;
}

function toNullablePercent(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

function detectRateLimitOrQuotaText(rawText: string): boolean {
  const text = rawText.toLowerCase();
  return (
    text.includes('temporarily rate limited') ||
    text.includes('rate limit') ||
    text.includes('too many requests') ||
    text.includes('error 1027') ||
    text.includes('code":1027') ||
    text.includes('error 1101') ||
    text.includes('error 1102') ||
    text.includes('exceeded the daily') ||
    text.includes('daily request limit') ||
    text.includes('exceeded resource') ||
    text.includes('exceeded cpu') ||
    text.includes('exceeded memory') ||
    text.includes('worker threw exception') ||
    text.includes('worker exceeded') ||
    text.includes('quota exceeded') ||
    text.includes('kredit habis')
  );
}

export function isUsageCreditExhausted(data: Record<string, any> | null | undefined): boolean {
  if (!data || typeof data !== 'object') return false;
  if (data.isDown === true || data.status === 'down' || data.creditExhausted === true) {
    return true;
  }
  if (data.configured !== true) return false;

  const remainingCount = toNullableInt(data.remainingCount);
  if (remainingCount !== null && remainingCount <= 0) return true;

  const remainingPercent = toNullablePercent(data.remainingPercent);
  if (remainingPercent !== null && remainingPercent <= 0) return true;

  const usedCount = toNullableInt(data.usedCount);
  const quotaLimit = toNullableInt(data.quotaLimit);
  if (usedCount !== null && quotaLimit !== null && quotaLimit > 0 && usedCount >= quotaLimit) {
    return true;
  }

  return false;
}

export function getNextUtcMidnightIso(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
}

function resolveDownUntilIso(raw: unknown, referenceMs = Date.now()): string {
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed) && parsed > referenceMs) {
      return new Date(parsed).toISOString();
    }
  }
  return getNextUtcMidnightIso(referenceMs);
}

function isRecordLockedDown(rec: ServerStatusRecord | null | undefined, nowMs = Date.now()): boolean {
  if (!rec || !rec.isDown || !rec.creditExhausted || !rec.downUntil) return false;
  const untilMs = Date.parse(rec.downUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

function toNullableMysqlDateTimeUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
}

async function ensureServerStatusTable(pool: any): Promise<void> {
  if (tableEnsured) return;
  try {
    await pool.query(CREATE_TABLE_SQL);
    const [domainColRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_server_status' AND COLUMN_NAME = 'domain'`
    );
    if (Array.isArray(domainColRows) && Number((domainColRows[0] as any)?.cnt || 0) === 0) {
      await pool.query(`ALTER TABLE mfx_server_status ADD COLUMN domain VARCHAR(120) NULL AFTER server_id`);
    }
    const [downUntilColRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_server_status' AND COLUMN_NAME = 'down_until'`
    );
    if (Array.isArray(downUntilColRows) && Number((downUntilColRows[0] as any)?.cnt || 0) === 0) {
      await pool.query(`ALTER TABLE mfx_server_status ADD COLUMN down_until DATETIME(3) NULL AFTER latency_ms`);
    }
    tableEnsured = true;
  } catch {
    // non-fatal if privileges restrict DDL after initial sync
  }
}

function normalizeRecordWithLock(
  incoming: ServerStatusRecord,
  existing: ServerStatusRecord | undefined,
  nowMs = Date.now()
): ServerStatusRecord {
  const domain = normalizeDomainHost(incoming.domain) || getServerDomainById(incoming.serverId);
  const nowIso = new Date(nowMs).toISOString();

  // If the server is already locked DOWN due to daily Cloudflare credit exhaustion,
  // keep it locked DOWN until the daily reset countdown (downUntil) expires!
  if (isRecordLockedDown(existing, nowMs)) {
    return {
      ...existing!,
      domain,
      label: getServerLabelById(incoming.serverId),
      status: 'down',
      isDown: true,
      creditExhausted: true,
      remainingCount: 0,
      remainingPercent: 0,
      usedCount: incoming.usedCount ?? existing!.usedCount,
      quotaLimit: incoming.quotaLimit ?? existing!.quotaLimit,
      downUntil: existing!.downUntil,
      checkedAt: incoming.checkedAt || existing!.checkedAt,
      updatedAt: existing!.updatedAt || nowIso,
    };
  }

  const isDown = Boolean(incoming.isDown || incoming.status === 'down' || incoming.creditExhausted);
  const creditExhausted = Boolean(incoming.creditExhausted);
  const refMs = Date.parse(incoming.checkedAt || '') || nowMs;
  const downUntil =
    isDown && creditExhausted ? resolveDownUntilIso(incoming.downUntil, Math.max(nowMs, refMs)) : null;

  return {
    serverId: incoming.serverId,
    domain,
    label: getServerLabelById(incoming.serverId),
    status: isDown ? 'down' : incoming.status === 'online' ? 'online' : 'unknown',
    isDown,
    creditExhausted,
    remainingCount: creditExhausted ? 0 : toNullableInt(incoming.remainingCount),
    usedCount: toNullableInt(incoming.usedCount),
    quotaLimit: toNullableInt(incoming.quotaLimit),
    remainingPercent: creditExhausted ? 0 : toNullablePercent(incoming.remainingPercent),
    httpStatus: toNullableInt(incoming.httpStatus),
    reason: String(incoming.reason || (isDown ? 'Down' : 'Normal')).slice(0, 120),
    latencyMs: toNullableInt(incoming.latencyMs),
    downUntil,
    checkedAt: incoming.checkedAt || nowIso,
    updatedAt: incoming.updatedAt || nowIso,
  };
}

export async function upsertServerStatusToDb(
  record: ServerStatusRecord,
  env?: Env
): Promise<boolean> {
  const nowMs = Date.now();
  const existing = memoryStatusMap.get(record.serverId);
  const normalized = normalizeRecordWithLock(record, existing, nowMs);

  memoryStatusMap.set(normalized.serverId, normalized);

  try {
    const pool = await getMysqlPool(env);
    if (!pool) {
      await persistServerStatusesFallback(env);
      return false;
    }
    await ensureServerStatusTable(pool);
    const nowIso = new Date(nowMs).toISOString();
    const nowMysql = toMysqlDateTimeUtc(nowIso);
    await pool.execute(UPSERT_SQL, [
      normalized.serverId,
      normalized.domain,
      normalized.label,
      normalized.status,
      normalized.isDown ? 1 : 0,
      normalized.creditExhausted ? 1 : 0,
      normalized.remainingCount,
      normalized.usedCount,
      normalized.quotaLimit,
      normalized.remainingPercent,
      normalized.httpStatus,
      normalized.reason,
      normalized.latencyMs,
      toNullableMysqlDateTimeUtc(normalized.downUntil),
      toMysqlDateTimeUtc(normalized.checkedAt),
      nowMysql,
    ]);
    lastDbSyncAtIso = nowIso;
    return true;
  } catch {
    await persistServerStatusesFallback(env);
    return false;
  }
}

async function persistServerStatusesFallback(env?: Env): Promise<void> {
  try {
    const state = await loadFallbackState(env);
    const next: Record<string, ServerStatusRecord> = {};
    for (const [id, rec] of memoryStatusMap.entries()) {
      next[id] = rec;
    }
    state.serverStatuses = next;
    await saveFallbackState(env);
    lastDbSyncAtIso = new Date().toISOString();
  } catch {
    // ignore fallback persistence errors
  }
}

async function upsertManyServerStatusesToDb(
  records: ServerStatusRecord[],
  env?: Env
): Promise<boolean> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowMysql = toMysqlDateTimeUtc(nowIso);
  const normalizedRecords = records.map((rec) => {
    const existing = memoryStatusMap.get(rec.serverId);
    const normalized = normalizeRecordWithLock(rec, existing, nowMs);
    memoryStatusMap.set(rec.serverId, normalized);
    return normalized;
  });
  try {
    const pool = await getMysqlPool(env);
    if (!pool) {
      await persistServerStatusesFallback(env);
      return false;
    }
    await ensureServerStatusTable(pool);
    await Promise.all(
      normalizedRecords.map((rec) =>
        pool.execute(UPSERT_SQL, [
          rec.serverId,
          rec.domain,
          rec.label,
          rec.isDown ? 'down' : rec.status,
          rec.isDown ? 1 : 0,
          rec.creditExhausted ? 1 : 0,
          rec.remainingCount,
          rec.usedCount,
          rec.quotaLimit,
          rec.remainingPercent,
          rec.httpStatus,
          rec.reason,
          rec.latencyMs,
          toNullableMysqlDateTimeUtc(rec.downUntil),
          toMysqlDateTimeUtc(rec.checkedAt),
          nowMysql,
        ])
      )
    );
    lastDbSyncAtIso = nowIso;
    return true;
  } catch {
    await persistServerStatusesFallback(env);
    return false;
  }
}

async function readServerStatusesFromDb(env?: Env): Promise<{
  rows: ServerStatusRecord[];
  engine: 'mysql' | 'memory';
}> {
  const nowMs = Date.now();
  try {
    const pool = await getMysqlPool(env);
    if (pool) {
      await ensureServerStatusTable(pool);
      const [dbRows] = await pool.query(
        `SELECT server_id, domain, label, status, is_down, credit_exhausted,
                remaining_count, used_count, quota_limit, remaining_percent,
                http_status, reason, latency_ms, down_until, checked_at, updated_at
         FROM mfx_server_status`
      );
      if (Array.isArray(dbRows)) {
        const parsed: ServerStatusRecord[] = [];
        for (const row of dbRows as any[]) {
          const id = String(row.server_id || '').trim() as ServerId;
          if (!SERVER_ID_ORDER.has(id)) continue;
          const creditExhausted = Boolean(Number(row.credit_exhausted));
          const isDown = Boolean(Number(row.is_down) || row.status === 'down' || creditExhausted);
          const checkedAt = fromMysqlDateTimeToIso(row.checked_at);
          const rawDownUntil = row.down_until ? fromMysqlDateTimeToIso(row.down_until) : null;
          // Legacy rows without down_until still stay locked until next UTC midnight from checked_at
          const downUntil =
            isDown && creditExhausted
              ? rawDownUntil || getNextUtcMidnightIso(Date.parse(checkedAt) || nowMs)
              : null;
          const rec: ServerStatusRecord = {
            serverId: id,
            domain: normalizeDomainHost(row.domain) || getServerDomainById(id),
            label: getServerLabelById(id),
            status: isDown ? 'down' : row.status === 'online' ? 'online' : 'unknown',
            isDown,
            creditExhausted,
            remainingCount: creditExhausted ? 0 : toNullableInt(row.remaining_count),
            usedCount: toNullableInt(row.used_count),
            quotaLimit: toNullableInt(row.quota_limit),
            remainingPercent: creditExhausted ? 0 : toNullablePercent(row.remaining_percent),
            httpStatus: toNullableInt(row.http_status),
            reason: String(row.reason || (isDown ? 'Down' : 'Normal')),
            latencyMs: toNullableInt(row.latency_ms),
            downUntil,
            checkedAt,
            updatedAt: fromMysqlDateTimeToIso(row.updated_at || row.checked_at),
          };
          parsed.push(rec);
          memoryStatusMap.set(id, rec);
        }
        parsed.sort((a, b) => (SERVER_ID_ORDER.get(a.serverId) ?? 99) - (SERVER_ID_ORDER.get(b.serverId) ?? 99));
        return { rows: parsed, engine: 'mysql' };
      }
    }
  } catch {
    // fall through to in-memory mirror
  }

  if (memoryStatusMap.size === 0) {
    try {
      const state = await loadFallbackState(env);
      const saved = state?.serverStatuses;
      if (saved && typeof saved === 'object') {
        for (const [key, val] of Object.entries(saved)) {
          const id = String(key || '').trim() as ServerId;
          if (!SERVER_ID_ORDER.has(id) || !val || typeof val !== 'object') continue;
          const creditExhausted = Boolean((val as any).creditExhausted);
          const isDown = Boolean((val as any).isDown || (val as any).status === 'down' || creditExhausted);
          const checkedAt = String((val as any).checkedAt || new Date(nowMs).toISOString());
          const rawDownUntil = typeof (val as any).downUntil === 'string' ? (val as any).downUntil : null;
          const downUntil =
            isDown && creditExhausted
              ? rawDownUntil || getNextUtcMidnightIso(Date.parse(checkedAt) || nowMs)
              : null;
          memoryStatusMap.set(id, {
            serverId: id,
            domain: normalizeDomainHost((val as any).domain) || getServerDomainById(id),
            label: getServerLabelById(id),
            status: isDown ? 'down' : (val as any).status === 'online' ? 'online' : 'unknown',
            isDown,
            creditExhausted,
            remainingCount: creditExhausted ? 0 : toNullableInt((val as any).remainingCount),
            usedCount: toNullableInt((val as any).usedCount),
            quotaLimit: toNullableInt((val as any).quotaLimit),
            remainingPercent: creditExhausted ? 0 : toNullablePercent((val as any).remainingPercent),
            httpStatus: toNullableInt((val as any).httpStatus),
            reason: String((val as any).reason || (isDown ? 'Down' : 'Normal')),
            latencyMs: toNullableInt((val as any).latencyMs),
            downUntil,
            checkedAt,
            updatedAt: String((val as any).updatedAt || checkedAt),
          });
        }
      }
    } catch {
      // ignore fallback read errors
    }
  }

  const fallback = Array.from(memoryStatusMap.values()).sort(
    (a, b) => (SERVER_ID_ORDER.get(a.serverId) ?? 99) - (SERVER_ID_ORDER.get(b.serverId) ?? 99)
  );
  return { rows: fallback, engine: 'memory' };
}

async function probeSingleServerOnce(
  target: ServerTarget,
  forceRefresh: boolean
): Promise<{ record: ServerStatusRecord; isConfirmedLimit: boolean; isConfigured: boolean }> {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

  try {
    const url = forceRefresh
      ? `${target.probeUrl}?refresh=1&_t=${Date.now()}`
      : target.probeUrl;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MasterFX-HealthCheck/1.0',
      },
      signal: controller.signal,
    });

    const latencyMs = Math.max(0, Date.now() - startedAt);
    const httpStatus = res.status;
    const rawText = await res.text();
    const isQuotaText = detectRateLimitOrQuotaText(rawText);

    if (httpStatus === 429 || (isQuotaText && !rawText.trim().startsWith('{'))) {
      return {
        isConfirmedLimit: true,
        isConfigured: false,
        record: {
          serverId: target.id,
          domain: target.probeHost,
          label: target.label,
          status: 'down',
          isDown: true,
          creditExhausted: true,
          remainingCount: 0,
          usedCount: null,
          quotaLimit: null,
          remainingPercent: 0,
          httpStatus,
          reason: `Limit Cloudflare Workers (${target.probeHost})`,
          latencyMs,
          checkedAt,
        },
      };
    }

    if (!res.ok) {
      return {
        isConfirmedLimit: isQuotaText,
        isConfigured: false,
        record: {
          serverId: target.id,
          domain: target.probeHost,
          label: target.label,
          status: 'down',
          isDown: true,
          creditExhausted: isQuotaText,
          remainingCount: isQuotaText ? 0 : null,
          usedCount: null,
          quotaLimit: null,
          remainingPercent: isQuotaText ? 0 : null,
          httpStatus,
          reason: isQuotaText
            ? `Limit Cloudflare Workers (${target.probeHost})`
            : `Down (HTTP ${httpStatus})`,
          latencyMs,
          checkedAt,
        },
      };
    }

    const trimmedText = rawText.trim();
    if (!trimmedText) {
      return {
        isConfirmedLimit: true,
        isConfigured: false,
        record: {
          serverId: target.id,
          domain: target.probeHost,
          label: target.label,
          status: 'down',
          isDown: true,
          creditExhausted: true,
          remainingCount: 0,
          usedCount: null,
          quotaLimit: null,
          remainingPercent: 0,
          httpStatus,
          reason: `Server blank / down (${target.probeHost})`,
          latencyMs,
          checkedAt,
        },
      };
    }

    let json: Record<string, any> | null = null;
    try {
      json = JSON.parse(trimmedText);
    } catch {
      return {
        isConfirmedLimit: isQuotaText,
        isConfigured: false,
        record: {
          serverId: target.id,
          domain: target.probeHost,
          label: target.label,
          status: 'down',
          isDown: true,
          creditExhausted: isQuotaText,
          remainingCount: isQuotaText ? 0 : null,
          usedCount: null,
          quotaLimit: null,
          remainingPercent: isQuotaText ? 0 : null,
          httpStatus,
          reason: isQuotaText
            ? `Limit Cloudflare Workers (${target.probeHost})`
            : `Respons tidak valid (${target.probeHost})`,
          latencyMs,
          checkedAt,
        },
      };
    }

    if (!json || typeof json !== 'object' || json.ok === false) {
      const jsonQuota = isQuotaText || isUsageCreditExhausted(json);
      return {
        isConfirmedLimit: jsonQuota,
        isConfigured: Boolean(json?.configured),
        record: {
          serverId: target.id,
          domain: target.probeHost,
          label: target.label,
          status: 'down',
          isDown: true,
          creditExhausted: jsonQuota,
          remainingCount: jsonQuota ? 0 : null,
          usedCount: toNullableInt(json?.usedCount),
          quotaLimit: toNullableInt(json?.quotaLimit),
          remainingPercent: jsonQuota ? 0 : null,
          httpStatus,
          reason: jsonQuota
            ? `Limit Cloudflare Workers (${target.probeHost})`
            : `Server down (${target.probeHost})`,
          latencyMs,
          checkedAt,
        },
      };
    }

    const exhausted = isUsageCreditExhausted(json);
    const configured = Boolean(json?.configured);
    const remainingCount = configured ? toNullableInt(json?.remainingCount) : null;
    const usedCount = configured ? toNullableInt(json?.usedCount) : null;
    const quotaLimit = configured ? toNullableInt(json?.quotaLimit) : null;
    const remainingPercent = configured ? toNullablePercent(json?.remainingPercent) : null;

    if (exhausted) {
      return {
        isConfirmedLimit: true,
        isConfigured: configured,
        record: {
          serverId: target.id,
          domain: target.probeHost,
          label: target.label,
          status: 'down',
          isDown: true,
          creditExhausted: true,
          remainingCount: 0,
          usedCount,
          quotaLimit,
          remainingPercent: 0,
          httpStatus,
          reason: `Limit Cloudflare Workers (${target.probeHost})`,
          latencyMs,
          downUntil: resolveDownUntilIso(json?.window?.resetsAtIso),
          checkedAt,
        },
      };
    }

    return {
      isConfirmedLimit: false,
      isConfigured: configured,
      record: {
        serverId: target.id,
        domain: target.probeHost,
        label: target.label,
        status: 'online',
        isDown: false,
        creditExhausted: false,
        remainingCount,
        usedCount,
        quotaLimit,
        remainingPercent,
        httpStatus,
        reason: 'Normal',
        latencyMs,
        checkedAt,
      },
    };
  } catch (err: any) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const isAbort = String(err?.name || '').toLowerCase() === 'aborterror';
    return {
      isConfirmedLimit: false,
      isConfigured: false,
      record: {
        serverId: target.id,
        domain: target.probeHost,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: false,
        remainingCount: null,
        usedCount: null,
        quotaLimit: null,
        remainingPercent: null,
        httpStatus: null,
        reason: isAbort ? 'Timeout' : `Server down (${target.probeHost})`,
        latencyMs,
        checkedAt,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeSingleServer(
  target: ServerTarget,
  forceRefresh: boolean
): Promise<ServerStatusRecord> {
  const prev = memoryStatusMap.get(target.id);
  let res = await probeSingleServerOnce(target, forceRefresh);

  if (!res.record.isDown) {
    consecutiveTransientFailures.set(target.id, 0);
    return res.record;
  }

  // Confirmed Cloudflare Workers limit / blank down -> mark Down immediately
  if (res.isConfirmedLimit) {
    consecutiveTransientFailures.set(target.id, CONSECUTIVE_TRANSIENT_FAILURES_FOR_DOWN);
    return res.record;
  }

  // Non-limit failure: retry once quickly before recording down
  await new Promise((resolve) => setTimeout(resolve, 650));
  res = await probeSingleServerOnce(target, true);
  if (!res.record.isDown) {
    consecutiveTransientFailures.set(target.id, 0);
    return res.record;
  }
  if (res.isConfirmedLimit) {
    consecutiveTransientFailures.set(target.id, CONSECUTIVE_TRANSIENT_FAILURES_FOR_DOWN);
    return res.record;
  }

  const nextFailCount = (consecutiveTransientFailures.get(target.id) || 0) + 1;
  consecutiveTransientFailures.set(target.id, nextFailCount);

  // Guard against false flickering on a single transient timeout/5xx when server was healthy
  if (
    prev &&
    !prev.isDown &&
    prev.status === 'online' &&
    nextFailCount < CONSECUTIVE_TRANSIENT_FAILURES_FOR_DOWN
  ) {
    return {
      ...prev,
      domain: target.probeHost,
      latencyMs: res.record.latencyMs,
      checkedAt: res.record.checkedAt,
    };
  }

  return res.record;
}

function buildPublicPayload(
  rows: ServerStatusRecord[],
  engine: 'mysql' | 'memory',
  source: 'mysql-cache' | 'live-probe',
  dbSynced: boolean
) {
  const safeRows = rows.map((r) => ({
    serverId: r.serverId,
    domain: normalizeDomainHost(r.domain) || getServerDomainById(r.serverId),
    label: r.label,
    status: r.status,
    isDown: r.isDown,
    creditExhausted: r.creditExhausted,
    remainingCount: r.remainingCount,
    usedCount: r.usedCount,
    quotaLimit: r.quotaLimit,
    remainingPercent: r.remainingPercent,
    reason: r.reason,
    latencyMs: r.latencyMs,
    downUntil: r.downUntil || null,
    checkedAt: r.checkedAt,
    updatedAt: r.updatedAt || r.checkedAt,
  }));

  const latestSyncMs = safeRows.reduce((max, r) => {
    const ms = Date.parse(r.updatedAt || r.checkedAt || '') || 0;
    return ms > max ? ms : max;
  }, 0);

  return {
    ok: true,
    dbEngine: engine,
    dbSynced,
    source,
    lastDbSyncAt: latestSyncMs > 0 ? new Date(latestSyncMs).toISOString() : lastDbSyncAtIso,
    updatedAt: new Date().toISOString(),
    downCount: safeRows.filter((r) => r.isDown).length,
    servers: safeRows,
  };
}

export async function probeAllAndPersistServerStatuses(
  env?: Env,
  options: { forceRefresh?: boolean } = {}
): Promise<{
  records: ServerStatusRecord[];
  savedToMysql: boolean;
}> {
  const existing = await readServerStatusesFromDb(env);
  const existingMap = new Map<ServerId, ServerStatusRecord>();
  for (const row of existing.rows) existingMap.set(row.serverId, row);

  const nowMs = Date.now();
  const probed = await Promise.all(
    SERVER_TARGETS.map((target) => {
      const prev = existingMap.get(target.id) || memoryStatusMap.get(target.id);
      // Keep credit-exhausted servers locked DOWN until the daily reset countdown finishes
      if (isRecordLockedDown(prev, nowMs)) {
        return Promise.resolve(prev!);
      }
      const isLowCreditOrDown =
        Boolean(prev?.isDown) ||
        (prev?.remainingPercent !== null && prev?.remainingPercent !== undefined && prev.remainingPercent <= 5) ||
        (prev?.remainingCount !== null && prev?.remainingCount !== undefined && prev.remainingCount <= 5000);
      return probeSingleServer(target, Boolean(options.forceRefresh) || isLowCreditOrDown);
    })
  );
  lastBulkProbeAtMs = Date.now();
  const savedToMysql = await upsertManyServerStatusesToDb(probed, env);
  return { records: probed, savedToMysql };
}

export function startServerStatusMonitor(env?: Env): void {
  if (!isNodeRuntime() || monitorTimer) return;
  const runTick = async () => {
    if (monitorRunning) return;
    monitorRunning = true;
    try {
      const currentTick = monitorTick++;
      // Force remote GraphQL refresh every 4th cycle (~60s) to bypass 30s edge caches accurately
      const forceRefresh = currentTick % 4 === 0;
      await probeAllAndPersistServerStatuses(env, { forceRefresh });
    } catch {
      // keep running on transient probe/DB failures
    } finally {
      monitorRunning = false;
    }
  };
  void runTick();
  monitorTimer = setInterval(() => {
    void runTick();
  }, MONITOR_INTERVAL_MS);
  (monitorTimer as any).unref?.();
}

export function stopServerStatusMonitor(): void {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
}

export async function handleGetServerStatuses(
  req: Request,
  url: URL,
  env?: Env,
  _ctx?: ExecutionContext
): Promise<Response> {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const now = Date.now();
  const forceRefresh =
    method === 'POST' ||
    url.searchParams.get('refresh') === '1' ||
    url.searchParams.get('refresh') === 'true';

  const existing = await readServerStatusesFromDb(env);
  const hasAllServers = existing.rows.length === SERVER_TARGETS.length;
  const oldestCheckedMs = hasAllServers
    ? Math.min(...existing.rows.map((r) => Date.parse(r.checkedAt) || 0))
    : 0;
  const isFreshCache = hasAllServers && now - oldestCheckedMs < DB_FRESH_TTL_MS;
  const inForceCooldown =
    hasAllServers &&
    forceRefresh &&
    now - lastBulkProbeAtMs < FORCE_REFRESH_COOLDOWN_MS &&
    now - oldestCheckedMs < FORCE_REFRESH_COOLDOWN_MS;

  if ((!forceRefresh && isFreshCache) || inForceCooldown) {
    const res = jsonResponse(
      buildPublicPayload(existing.rows, existing.engine, 'mysql-cache', existing.engine === 'mysql'),
      200,
      'no-store'
    );
    return method === 'HEAD'
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  }

  // Strictly request-scoped parallel probing (safe on Cloudflare Workers).
  const { records: probed, savedToMysql } = await probeAllAndPersistServerStatuses(env, {
    forceRefresh,
  });
  const engine: 'mysql' | 'memory' = savedToMysql ? 'mysql' : existing.engine;

  const res = jsonResponse(
    buildPublicPayload(probed, engine, 'live-probe', savedToMysql),
    200,
    'no-store'
  );
  return method === 'HEAD'
    ? new Response(null, { status: res.status, headers: res.headers })
    : res;
}

function statusReportJson(
  req: Request,
  data: any,
  status = 200
): Response {
  const headers = new Headers(corsHeadersForStatusReport(req, 'application/json; charset=utf-8'));
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

export async function handleReportServerStatus(
  req: Request,
  url: URL,
  env?: Env,
  _ctx?: ExecutionContext
): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return statusReportJson(req, { ok: false, message: 'Method not allowed' }, 405);
  }

  let body: Record<string, any> = {};
  try {
    const parsed = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed;
    }
  } catch {
    return statusReportJson(req, { ok: false, message: 'Body JSON tidak valid' }, 400);
  }

  const rawDomain = typeof body.domain === 'string' ? body.domain : '';
  const target = lookupServerTargetByDomain(rawDomain);
  if (!target) {
    return statusReportJson(
      req,
      { ok: false, message: 'Domain server tidak dikenali.' },
      400
    );
  }

  const clientIp =
    (req.headers.get('cf-connecting-ip') || '').trim() ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown';
  const rateKey = `${target.id}:${clientIp}`;
  const now = Date.now();
  const prevReportMs = lastReportAtByKey.get(rateKey) || 0;
  if (now - prevReportMs < REPORT_COOLDOWN_MS) {
    const existing = await readServerStatusesFromDb(env);
    const currentRecord =
      existing.rows.find((r) => r.serverId === target.id) || memoryStatusMap.get(target.id) || null;
    return statusReportJson(req, {
      ok: true,
      throttled: true,
      serverId: target.id,
      domain: target.probeHost,
      label: target.label,
      status: currentRecord?.status || 'unknown',
      isDown: Boolean(currentRecord?.isDown),
      creditExhausted: Boolean(currentRecord?.creditExhausted),
      dbSynced: existing.engine === 'mysql',
      record: currentRecord,
      ...buildPublicPayload(existing.rows, existing.engine, 'mysql-cache', existing.engine === 'mysql'),
    });
  }
  lastReportAtByKey.set(rateKey, now);
  if (lastReportAtByKey.size > 400) {
    const oldestKey = lastReportAtByKey.keys().next().value;
    if (oldestKey) lastReportAtByKey.delete(oldestKey);
  }

  const httpStatusNum = toNullableInt(body.httpStatus);
  const errorCodeRaw = body.errorCode !== undefined && body.errorCode !== null ? String(body.errorCode) : '';
  const reportedReasonRaw = typeof body.reason === 'string' ? body.reason.trim().slice(0, 120) : '';
  const reportedCreditExhausted =
    body.creditExhausted === true ||
    httpStatusNum === 429 ||
    errorCodeRaw === '1027' ||
    errorCodeRaw === '1101' ||
    errorCodeRaw === '1102' ||
    detectRateLimitOrQuotaText(`${reportedReasonRaw} ${errorCodeRaw}`);

  // Check if this server is already locked DOWN until the daily reset countdown finishes
  const existingSnapshot = await readServerStatusesFromDb(env);
  const existingTarget = existingSnapshot.rows.find((r) => r.serverId === target.id);
  if (isRecordLockedDown(existingTarget, now)) {
    return statusReportJson(req, {
      ok: true,
      verification: 'locked-down-until-reset',
      serverId: target.id,
      domain: target.probeHost,
      label: target.label,
      status: 'down',
      isDown: true,
      creditExhausted: true,
      downUntil: existingTarget!.downUntil,
      dbSynced: existingSnapshot.engine === 'mysql',
      record: existingTarget,
      ...buildPublicPayload(existingSnapshot.rows, existingSnapshot.engine, 'mysql-cache', existingSnapshot.engine === 'mysql'),
    });
  }

  // Independent live probe against the allowlisted server URL to prevent false/spoofed down states
  const probe = await probeSingleServerOnce(target, true);

  let recordToPersist: ServerStatusRecord = probe.record;
  let verification: 'probe-down' | 'probe-online' | 'trusted-limit-report' | 'rejected-unverified' = 'probe-online';

  if (probe.record.isDown || probe.isConfirmedLimit) {
    verification = 'probe-down';
    consecutiveTransientFailures.set(target.id, CONSECUTIVE_TRANSIENT_FAILURES_FOR_DOWN);
    const creditExhausted = probe.record.creditExhausted || reportedCreditExhausted;
    recordToPersist = {
      ...probe.record,
      domain: target.probeHost,
      status: 'down',
      isDown: true,
      creditExhausted,
      httpStatus: probe.record.httpStatus ?? httpStatusNum,
      downUntil: creditExhausted ? resolveDownUntilIso(probe.record.downUntil) : null,
      reason: creditExhausted
        ? `Limit Cloudflare Workers (${target.probeHost})`
        : probe.record.reason,
    };
  } else if (reportedCreditExhausted && !probe.isConfigured) {
    // Allow marking down when the target server has no GraphQL token configured AND
    // the report comes from a trusted MasterFX origin or authenticated user.
    let trustedCaller = isTrustedMasterFxRequestOrigin(req);
    if (!trustedCaller) {
      const authCheck = await getAuthenticatedUserDetailed(req, env).catch(() => null);
      trustedCaller = Boolean(authCheck?.auth?.user);
    }
    if (trustedCaller) {
      verification = 'trusted-limit-report';
      consecutiveTransientFailures.set(target.id, CONSECUTIVE_TRANSIENT_FAILURES_FOR_DOWN);
      recordToPersist = {
        serverId: target.id,
        domain: target.probeHost,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: true,
        remainingCount: 0,
        usedCount: null,
        quotaLimit: null,
        remainingPercent: 0,
        httpStatus: httpStatusNum ?? 429,
        reason: `Limit Cloudflare Workers (${target.probeHost})`,
        latencyMs: probe.record.latencyMs,
        downUntil: getNextUtcMidnightIso(),
        checkedAt: new Date().toISOString(),
      };
    } else {
      verification = 'rejected-unverified';
    }
  } else {
    // Verified healthy online response with real credit remaining
    consecutiveTransientFailures.set(target.id, 0);
    verification = 'probe-online';
  }

  const savedToMysql = await upsertServerStatusToDb(recordToPersist, env);
  const latest = await readServerStatusesFromDb(env);
  const engine: 'mysql' | 'memory' = savedToMysql ? 'mysql' : latest.engine;

  void url;
  return statusReportJson(req, {
    ok: true,
    verification,
    serverId: target.id,
    domain: target.probeHost,
    label: target.label,
    status: recordToPersist.status,
    isDown: recordToPersist.isDown,
    creditExhausted: recordToPersist.creditExhausted,
    dbSynced: savedToMysql,
    record: recordToPersist,
    ...buildPublicPayload(latest.rows, engine, 'live-probe', savedToMysql),
  });
}
