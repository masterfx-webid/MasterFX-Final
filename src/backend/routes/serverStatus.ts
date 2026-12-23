import type { Env, ExecutionContext } from '../types';
import { getMysqlPool, loadFallbackState, saveFallbackState } from '../db/mysqlClient';
import { errorResponse, isNodeRuntime, jsonResponse } from '../utils';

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

const PROBE_TIMEOUT_MS = 5_000;
const DB_FRESH_TTL_MS = 10_000;
const FORCE_REFRESH_COOLDOWN_MS = 3_000;
const MONITOR_INTERVAL_MS = 15_000;

export interface ServerStatusRecord {
  serverId: ServerId;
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
  checkedAt: string;
  updatedAt?: string;
}

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS mfx_server_status (
  server_id VARCHAR(32) NOT NULL PRIMARY KEY,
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
  checked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_mfx_server_status_down (is_down, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`;

const UPSERT_SQL = `INSERT INTO mfx_server_status (
  server_id,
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
  checked_at,
  updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE
  label = VALUES(label),
  status = VALUES(status),
  is_down = VALUES(is_down),
  credit_exhausted = VALUES(credit_exhausted),
  remaining_count = VALUES(remaining_count),
  used_count = VALUES(used_count),
  quota_limit = VALUES(quota_limit),
  remaining_percent = VALUES(remaining_percent),
  http_status = VALUES(http_status),
  reason = VALUES(reason),
  latency_ms = VALUES(latency_ms),
  checked_at = VALUES(checked_at),
  updated_at = VALUES(updated_at)`;

// Plain JSON in-memory mirror used only as fallback if MySQL is briefly unreachable
// or to enforce short force-refresh cooldown inside a single isolate (no I/O handles).
const memoryStatusMap = new Map<ServerId, ServerStatusRecord>();
let lastBulkProbeAtMs = 0;
let lastDbSyncAtIso: string | null = null;
let tableEnsured = false;

// Node.js-only real-time background monitor state (never started in Cloudflare Workers).
let monitorTimer: ReturnType<typeof setInterval> | null = null;
let monitorRunning = false;
let monitorTick = 0;

export function resolveServerIdFromHostname(hostname: string | null | undefined): ServerId {
  const clean = String(hostname || '').trim().toLowerCase().replace(/^www\./, '');
  const matched = SERVER_TARGETS.find((t) => t.probeHost === clean);
  return matched ? matched.id : 'home';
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

async function ensureServerStatusTable(pool: any): Promise<void> {
  if (tableEnsured) return;
  try {
    await pool.query(CREATE_TABLE_SQL);
    tableEnsured = true;
  } catch {
    // non-fatal if privileges restrict DDL after initial sync
  }
}

export async function upsertServerStatusToDb(
  record: ServerStatusRecord,
  env?: Env
): Promise<boolean> {
  const normalized: ServerStatusRecord = {
    serverId: record.serverId,
    label: getServerLabelById(record.serverId),
    status: record.status,
    isDown: Boolean(record.isDown || record.status === 'down' || record.creditExhausted),
    creditExhausted: Boolean(record.creditExhausted),
    remainingCount: toNullableInt(record.remainingCount),
    usedCount: toNullableInt(record.usedCount),
    quotaLimit: toNullableInt(record.quotaLimit),
    remainingPercent: toNullablePercent(record.remainingPercent),
    httpStatus: toNullableInt(record.httpStatus),
    reason: String(record.reason || (record.isDown ? 'Down' : 'Normal')).slice(0, 120),
    latencyMs: toNullableInt(record.latencyMs),
    checkedAt: record.checkedAt || new Date().toISOString(),
    updatedAt: record.updatedAt || new Date().toISOString(),
  };

  if (normalized.isDown) {
    normalized.status = 'down';
  }

  memoryStatusMap.set(normalized.serverId, normalized);

  try {
    const pool = await getMysqlPool(env);
    if (!pool) {
      await persistServerStatusesFallback(env);
      return false;
    }
    await ensureServerStatusTable(pool);
    const nowIso = new Date().toISOString();
    const nowMysql = toMysqlDateTimeUtc(nowIso);
    await pool.execute(UPSERT_SQL, [
      normalized.serverId,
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
  const nowIso = new Date().toISOString();
  const nowMysql = toMysqlDateTimeUtc(nowIso);
  for (const rec of records) {
    memoryStatusMap.set(rec.serverId, { ...rec, updatedAt: nowIso });
  }
  try {
    const pool = await getMysqlPool(env);
    if (!pool) {
      await persistServerStatusesFallback(env);
      return false;
    }
    await ensureServerStatusTable(pool);
    await Promise.all(
      records.map((rec) =>
        pool.execute(UPSERT_SQL, [
          rec.serverId,
          getServerLabelById(rec.serverId),
          rec.isDown ? 'down' : rec.status,
          rec.isDown ? 1 : 0,
          rec.creditExhausted ? 1 : 0,
          toNullableInt(rec.remainingCount),
          toNullableInt(rec.usedCount),
          toNullableInt(rec.quotaLimit),
          toNullablePercent(rec.remainingPercent),
          toNullableInt(rec.httpStatus),
          String(rec.reason || (rec.isDown ? 'Down' : 'Normal')).slice(0, 120),
          toNullableInt(rec.latencyMs),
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
  try {
    const pool = await getMysqlPool(env);
    if (pool) {
      await ensureServerStatusTable(pool);
      const [dbRows] = await pool.query(
        `SELECT server_id, label, status, is_down, credit_exhausted,
                remaining_count, used_count, quota_limit, remaining_percent,
                http_status, reason, latency_ms, checked_at, updated_at
         FROM mfx_server_status`
      );
      if (Array.isArray(dbRows)) {
        const parsed: ServerStatusRecord[] = [];
        for (const row of dbRows as any[]) {
          const id = String(row.server_id || '').trim() as ServerId;
          if (!SERVER_ID_ORDER.has(id)) continue;
          const isDown = Boolean(Number(row.is_down) || row.status === 'down' || Number(row.credit_exhausted));
          const rec: ServerStatusRecord = {
            serverId: id,
            label: getServerLabelById(id),
            status: isDown ? 'down' : row.status === 'online' ? 'online' : 'unknown',
            isDown,
            creditExhausted: Boolean(Number(row.credit_exhausted)),
            remainingCount: toNullableInt(row.remaining_count),
            usedCount: toNullableInt(row.used_count),
            quotaLimit: toNullableInt(row.quota_limit),
            remainingPercent: toNullablePercent(row.remaining_percent),
            httpStatus: toNullableInt(row.http_status),
            reason: String(row.reason || (isDown ? 'Down' : 'Normal')),
            latencyMs: toNullableInt(row.latency_ms),
            checkedAt: fromMysqlDateTimeToIso(row.checked_at),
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
          const isDown = Boolean((val as any).isDown || (val as any).status === 'down' || (val as any).creditExhausted);
          memoryStatusMap.set(id, {
            serverId: id,
            label: getServerLabelById(id),
            status: isDown ? 'down' : (val as any).status === 'online' ? 'online' : 'unknown',
            isDown,
            creditExhausted: Boolean((val as any).creditExhausted),
            remainingCount: toNullableInt((val as any).remainingCount),
            usedCount: toNullableInt((val as any).usedCount),
            quotaLimit: toNullableInt((val as any).quotaLimit),
            remainingPercent: toNullablePercent((val as any).remainingPercent),
            httpStatus: toNullableInt((val as any).httpStatus),
            reason: String((val as any).reason || (isDown ? 'Down' : 'Normal')),
            latencyMs: toNullableInt((val as any).latencyMs),
            checkedAt: String((val as any).checkedAt || new Date().toISOString()),
            updatedAt: String((val as any).updatedAt || (val as any).checkedAt || new Date().toISOString()),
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

async function probeSingleServer(
  target: ServerTarget,
  forceRefresh: boolean
): Promise<ServerStatusRecord> {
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
        serverId: target.id,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: true,
        remainingCount: 0,
        usedCount: null,
        quotaLimit: null,
        remainingPercent: 0,
        httpStatus,
        reason: 'Kredit habis',
        latencyMs,
        checkedAt,
      };
    }

    if (!res.ok) {
      return {
        serverId: target.id,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: isQuotaText,
        remainingCount: isQuotaText ? 0 : null,
        usedCount: null,
        quotaLimit: null,
        remainingPercent: isQuotaText ? 0 : null,
        httpStatus,
        reason: isQuotaText ? 'Kredit habis' : `Down (HTTP ${httpStatus})`,
        latencyMs,
        checkedAt,
      };
    }

    const trimmedText = rawText.trim();
    if (!trimmedText) {
      return {
        serverId: target.id,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: true,
        remainingCount: 0,
        usedCount: null,
        quotaLimit: null,
        remainingPercent: 0,
        httpStatus,
        reason: 'Server blank / down',
        latencyMs,
        checkedAt,
      };
    }

    let json: Record<string, any> | null = null;
    try {
      json = JSON.parse(trimmedText);
    } catch {
      return {
        serverId: target.id,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: isQuotaText,
        remainingCount: isQuotaText ? 0 : null,
        usedCount: null,
        quotaLimit: null,
        remainingPercent: isQuotaText ? 0 : null,
        httpStatus,
        reason: isQuotaText ? 'Kredit habis' : 'Server blank / down',
        latencyMs,
        checkedAt,
      };
    }

    if (!json || typeof json !== 'object' || json.ok === false) {
      const jsonQuota = isQuotaText || isUsageCreditExhausted(json);
      return {
        serverId: target.id,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: jsonQuota,
        remainingCount: jsonQuota ? 0 : null,
        usedCount: toNullableInt(json?.usedCount),
        quotaLimit: toNullableInt(json?.quotaLimit),
        remainingPercent: jsonQuota ? 0 : null,
        httpStatus,
        reason: jsonQuota ? 'Kredit habis' : 'Server down',
        latencyMs,
        checkedAt,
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
        serverId: target.id,
        label: target.label,
        status: 'down',
        isDown: true,
        creditExhausted: true,
        remainingCount: 0,
        usedCount,
        quotaLimit,
        remainingPercent: 0,
        httpStatus,
        reason: 'Kredit habis',
        latencyMs,
        checkedAt,
      };
    }

    return {
      serverId: target.id,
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
    };
  } catch (err: any) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const isAbort = String(err?.name || '').toLowerCase() === 'aborterror';
    return {
      serverId: target.id,
      label: target.label,
      status: 'down',
      isDown: true,
      creditExhausted: false,
      remainingCount: null,
      usedCount: null,
      quotaLimit: null,
      remainingPercent: null,
      httpStatus: null,
      reason: isAbort ? 'Timeout' : 'Server down',
      latencyMs,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildPublicPayload(
  rows: ServerStatusRecord[],
  engine: 'mysql' | 'memory',
  source: 'mysql-cache' | 'live-probe',
  dbSynced: boolean
) {
  const safeRows = rows.map((r) => ({
    serverId: r.serverId,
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
  const probed = await Promise.all(
    SERVER_TARGETS.map((target) => {
      const prev = memoryStatusMap.get(target.id);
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
