import { Env, ExecutionContext } from '../types';
import {
  errorResponse,
  getNodeBuiltin,
  isCloudflareWorkerRuntime,
  isNodeRuntime,
  jsonResponse,
} from '../utils';
import staticTrakteerState from '../../../data/trakteer-support-state.json';

const TRAKTEER_API_BASE = 'https://api.trakteer.id/v1/public';
const TRAKTEER_KV_KEY = 'trakteer:support-ledger:v1';
const SUMMARY_CACHE_TTL_MS = 60_000;
const FORCE_REFRESH_COOLDOWN_MS = 15_000;
const MAX_SUPPORT_PAGES = 40;
const SUPPORT_PAGE_LIMIT = 25;
const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 8_000;

export interface StoredTrakteerSupport {
  orderId: string;
  supporterName: string;
  supportMessage: string | null;
  quantity: number;
  amountIdr: number;
  netAmountIdr: number | null;
  unitName: string;
  paymentMethod: string | null;
  isGuest: boolean;
  updatedAt: string;
  updatedAtDiffLabel: string | null;
  source: 'api' | 'webhook';
}

interface TrakteerLedgerState {
  transactionsById: Record<string, StoredTrakteerSupport>;
  currentBalanceIdr: number | null;
  apiPaginationTotal: number | null;
  lastSyncedAt: number | null;
  lastWebhookAt: number | null;
  lastTestWebhookAt: number | null;
}

export interface TrakteerSummaryPayload {
  ok: true;
  configured: boolean;
  configuredOrigin?: string | null;
  platformOrigin?: string | null;
  period: {
    weekKey: string;
    startIso: string;
    endIso: string;
    label: string;
    timezone: 'Asia/Jakarta';
  };
  totalAmountIdr: number;
  totalNetAmountIdr: number | null;
  transactionCount: number;
  supporterCount: number;
  currentBalanceIdr: number | null;
  recentSupports: Array<{
    orderId: string;
    supporterName: string;
    supportMessage: string | null;
    quantity: number;
    amountIdr: number;
    netAmountIdr: number | null;
    unitName: string;
    paymentMethod: string | null;
    isGuest: boolean;
    updatedAt: string;
    updatedAtDiffLabel: string | null;
  }>;
  cache: {
    hit: boolean;
    stale: boolean;
    ttlSeconds: number;
    lastSyncedAt: string | null;
    lastWebhookAt: string | null;
    source: 'api+webhook' | 'api' | 'webhook' | 'cache' | 'empty';
  };
  syncWarning: string | null;
}

let memoryLedger: TrakteerLedgerState = {
  transactionsById: {},
  currentBalanceIdr: null,
  apiPaginationTotal: null,
  lastSyncedAt: null,
  lastWebhookAt: null,
  lastTestWebhookAt: null,
};

let ledgerLoadedFromStorage = false;
let ledgerWriteQueue: Promise<void> = Promise.resolve();
let inFlightSyncPromise: Promise<void> | null = null;

function getEnvVar(name: string, env?: Env): string {
  const fromEnv = env && typeof env[name] === 'string' ? env[name] : '';
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  try {
    if (typeof process !== 'undefined' && process.env) {
      const fromProc = process.env[name];
      if (typeof fromProc === 'string' && fromProc.trim()) return fromProc.trim();
    }
  } catch {
    // ignore in Workers
  }
  return '';
}

function normalizeDeployOrigin(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;

  const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed);
  const candidate = hasProtocol
    ? trimmed
    : /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'masterfx.web.id' || host === 'www.masterfx.web.id') {
      return 'https://masterfx.web.id';
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function resolveDeployOrigins(
  req: Request,
  url: URL,
  env?: Env
): { configuredOrigin: string | null; platformOrigin: string | null } {
  const configuredOrigin =
    normalizeDeployOrigin(getEnvVar('APP_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('PUBLIC_APP_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('PUBLIC_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('SITE_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('APP_DOMAIN', env)) ||
    normalizeDeployOrigin(getEnvVar('CUSTOM_DOMAIN', env)) ||
    normalizeDeployOrigin(getEnvVar('VITE_APP_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('VITE_PUBLIC_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('VITE_SITE_URL', env)) ||
    null;

  const forwardedHostRaw = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  const forwardedHost = forwardedHostRaw.split(',')[0]?.trim() || '';
  const forwardedProtoRaw = req.headers.get('x-forwarded-proto') || '';
  const forwardedProto = forwardedProtoRaw.split(',')[0]?.trim().toLowerCase() || '';
  const requestHeaderOrigin = forwardedHost
    ? normalizeDeployOrigin(
        `${forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : url.protocol.replace(/:$/, '') || 'https'}://${forwardedHost}`
      )
    : null;

  const platformOrigin =
    requestHeaderOrigin ||
    normalizeDeployOrigin(url.origin) ||
    normalizeDeployOrigin(getEnvVar('CF_PAGES_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('VERCEL_PROJECT_PRODUCTION_URL', env)) ||
    normalizeDeployOrigin(getEnvVar('VERCEL_URL', env)) ||
    null;

  return { configuredOrigin, platformOrigin };
}

function parseIdrAmount(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    // Handle formatted IDR strings such as "Rp 5.000" or numeric strings such as "18844.00"
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
    }
    const digitsOnly = trimmed.replace(/[^\d]/g, '');
    const num = Number(digitsOnly);
    return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
  }
  return 0;
}

function parseOptionalIdrAmount(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = parseIdrAmount(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  const s = sanitizeText(raw, maxLen);
  return s.length > 0 ? s : null;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const INDONESIAN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function getWibWeekInfo(ms: number): {
  weekKey: string;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
  label: string;
} {
  const wib = new Date(ms + WIB_OFFSET_MS);
  const dayOfWeek = wib.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7;

  const mondayWibUtcMs = Date.UTC(
    wib.getUTCFullYear(),
    wib.getUTCMonth(),
    wib.getUTCDate() - daysSinceMonday,
    0,
    0,
    0,
    0
  );
  const sundayWibUtcMs = mondayWibUtcMs + 6 * DAY_MS;
  const nextMondayWibUtcMs = mondayWibUtcMs + 7 * DAY_MS;

  const mondayDate = new Date(mondayWibUtcMs);
  const sundayDate = new Date(sundayWibUtcMs);

  const mYear = mondayDate.getUTCFullYear();
  const mMonth = mondayDate.getUTCMonth();
  const mDay = mondayDate.getUTCDate();
  const sYear = sundayDate.getUTCFullYear();
  const sMonth = sundayDate.getUTCMonth();
  const sDay = sundayDate.getUTCDate();

  const weekKey = `${mYear}-${String(mMonth + 1).padStart(2, '0')}-${String(mDay).padStart(2, '0')}`;
  const mMonLabel = INDONESIAN_SHORT_MONTHS[mMonth] || '';
  const sMonLabel = INDONESIAN_SHORT_MONTHS[sMonth] || '';

  let label: string;
  if (mYear === sYear && mMonth === sMonth) {
    label = `${mDay} – ${sDay} ${sMonLabel} ${sYear}`;
  } else if (mYear === sYear) {
    label = `${mDay} ${mMonLabel} – ${sDay} ${sMonLabel} ${sYear}`;
  } else {
    label = `${mDay} ${mMonLabel} ${mYear} – ${sDay} ${sMonLabel} ${sYear}`;
  }

  const startMs = mondayWibUtcMs - WIB_OFFSET_MS;
  const endMs = nextMondayWibUtcMs - WIB_OFFSET_MS;

  return {
    weekKey,
    startMs,
    endMs,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs - 1).toISOString(),
    label,
  };
}

function normalizeTimestampMs(raw: string): number {
  if (!raw) return 0;
  // Trakteer Public API returns "YYYY-MM-DD HH:mm:ss" (WIB +07:00), webhook sends ISO-8601
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw.trim())
    ? `${raw.trim().replace(' ', 'T')}+07:00`
    : raw.trim();
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatSupportTimestampIso(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = normalizeTimestampMs(raw);
    if (ms > 0) return new Date(ms).toISOString();
    return raw.trim().slice(0, 40);
  }
  return new Date().toISOString();
}

async function constantTimeTokenEqual(expected: string, actual: string): Promise<boolean> {
  if (!expected || !actual) return false;
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
    crypto.subtle.digest('SHA-256', enc.encode(actual)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

async function resolveNodeStateFilePath(): Promise<string | null> {
  if (!isNodeRuntime()) return null;
  const fs = await getNodeBuiltin('fs');
  const path = await getNodeBuiltin('path');
  if (!fs || !path) return null;

  const cwd = typeof process !== 'undefined' && typeof process.cwd === 'function' ? process.cwd() : '/tmp';
  const primaryDir = path.resolve(cwd, 'data');
  try {
    await fs.promises.mkdir(primaryDir, { recursive: true });
    return path.resolve(primaryDir, 'trakteer-support-state.json');
  } catch {
    // Fallback to /tmp for read-only serverless file systems (e.g., Vercel Node functions)
    const tmpDir = '/tmp/masterfx-trakteer';
    try {
      await fs.promises.mkdir(tmpDir, { recursive: true });
      return path.resolve(tmpDir, 'trakteer-support-state.json');
    } catch {
      return null;
    }
  }
}

function hydrateLedgerObject(raw: any): TrakteerLedgerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const txMap: Record<string, StoredTrakteerSupport> = {};
  if (raw.transactionsById && typeof raw.transactionsById === 'object') {
    for (const [k, v] of Object.entries(raw.transactionsById)) {
      if (!v || typeof v !== 'object') continue;
      const item = v as any;
      const orderId = sanitizeText(item.orderId || k, 128);
      if (!orderId || orderId.toLowerCase().startsWith('test-')) continue;
      txMap[orderId] = {
        orderId,
        supporterName: sanitizeText(item.supporterName, 80) || 'Seseorang',
        supportMessage: sanitizeOptionalText(item.supportMessage, 280),
        quantity: Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 ? Math.round(Number(item.quantity)) : 1,
        amountIdr: parseIdrAmount(item.amountIdr),
        netAmountIdr: parseOptionalIdrAmount(item.netAmountIdr),
        unitName: sanitizeText(item.unitName, 60) || 'Donasi',
        paymentMethod: sanitizeOptionalText(item.paymentMethod, 40),
        isGuest: Boolean(item.isGuest),
        updatedAt: sanitizeText(item.updatedAt, 48) || new Date().toISOString(),
        updatedAtDiffLabel: sanitizeOptionalText(item.updatedAtDiffLabel, 24),
        source: item.source === 'webhook' ? 'webhook' : 'api',
      };
    }
  }
  return {
    transactionsById: txMap,
    currentBalanceIdr: parseOptionalIdrAmount(raw.currentBalanceIdr),
    apiPaginationTotal:
      typeof raw.apiPaginationTotal === 'number' && Number.isFinite(raw.apiPaginationTotal)
        ? Math.max(0, Math.round(raw.apiPaginationTotal))
        : null,
    lastSyncedAt:
      typeof raw.lastSyncedAt === 'number' && Number.isFinite(raw.lastSyncedAt)
        ? raw.lastSyncedAt
        : null,
    lastWebhookAt:
      typeof raw.lastWebhookAt === 'number' && Number.isFinite(raw.lastWebhookAt)
        ? raw.lastWebhookAt
        : null,
    lastTestWebhookAt:
      typeof raw.lastTestWebhookAt === 'number' && Number.isFinite(raw.lastTestWebhookAt)
        ? raw.lastTestWebhookAt
        : null,
  };
}

async function ensureLedgerLoaded(env?: Env): Promise<void> {
  if (ledgerLoadedFromStorage) return;
  ledgerLoadedFromStorage = true;

  // 1. Optional Cloudflare KV binding
  try {
    if (env?.TRAKTEER_KV && typeof env.TRAKTEER_KV.get === 'function') {
      const kvRaw = await env.TRAKTEER_KV.get(TRAKTEER_KV_KEY, 'json');
      const hydrated = hydrateLedgerObject(kvRaw);
      if (hydrated) {
        memoryLedger = hydrated;
        return;
      }
    }
  } catch {
    // ignore KV read failure
  }

  // 2. Node.js filesystem durable ledger (Express or Vercel /tmp)
  if (isNodeRuntime()) {
    try {
      const filePath = await resolveNodeStateFilePath();
      if (filePath) {
        const fs = await getNodeBuiltin('fs');
        if (fs) {
          const content = await fs.promises.readFile(filePath, 'utf8');
          const parsed = JSON.parse(content);
          const hydrated = hydrateLedgerObject(parsed);
          if (hydrated) {
            memoryLedger = hydrated;
            return;
          }
        }
      }
    } catch {
      // File may not exist yet on first run
    }
  }

  // 3. Bundled seed ledger fallback (essential for Cloudflare Workers without KV/FS)
  try {
    const seeded = hydrateLedgerObject(staticTrakteerState);
    if (seeded) {
      memoryLedger = seeded;
    }
  } catch {
    // ignore invalid static seed
  }
}

async function persistLedger(env?: Env): Promise<void> {
  const snapshot = JSON.stringify(memoryLedger);
  ledgerWriteQueue = ledgerWriteQueue
    .then(async () => {
      try {
        if (env?.TRAKTEER_KV && typeof env.TRAKTEER_KV.put === 'function') {
          await env.TRAKTEER_KV.put(TRAKTEER_KV_KEY, snapshot);
        }
      } catch {
        // ignore KV write errors
      }

      try {
        const filePath = await resolveNodeStateFilePath();
        if (!filePath) return;
        const fs = await getNodeBuiltin('fs');
        if (!fs) return;
        const tmpPath = `${filePath}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tmpPath, snapshot, 'utf8');
        await fs.promises.rename(tmpPath, filePath);
      } catch {
        // ignore ephemeral FS errors
      }
    })
    .catch(() => {});

  await ledgerWriteQueue;
}

async function purgeEdgeCache(): Promise<void> {
  if (!isCloudflareWorkerRuntime()) return;
  try {
    const cfCache = (globalThis as any).caches?.default;
    if (cfCache && typeof cfCache.delete === 'function') {
      const { weekKey } = getWibWeekInfo(Date.now());
      await Promise.all([
        cfCache.delete('https://masterfx.internal/api/trakteer/summary'),
        cfCache.delete(`https://masterfx.internal/api/trakteer/summary?v=weekly&week=${weekKey}`),
      ]);
    }
  } catch {
    // ignore
  }
}

async function fetchTrakteerJson(pathWithQuery: string, apiKey: string): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${TRAKTEER_API_BASE}${pathWithQuery}`, {
      method: 'GET',
      headers: {
        key: apiKey,
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': 'MasterFX-Worker/3.3',
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Trakteer API mengembalikan respons tidak valid (HTTP ${res.status})`);
    }
    if (!res.ok || json?.status === 'error') {
      const msg = json?.message || `HTTP ${res.status}`;
      throw new Error(`Trakteer API error (${res.status}): ${msg}`);
    }
    return json;
  } finally {
    clearTimeout(timeout);
  }
}

function mapApiSupportItem(raw: any): StoredTrakteerSupport | null {
  if (!raw || typeof raw !== 'object') return null;
  const fallbackKey = `${sanitizeText(raw.updated_at, 32)}|${sanitizeText(raw.supporter_name, 40)}|${parseIdrAmount(raw.amount)}`;
  const orderId = sanitizeText(raw.order_id, 128) || fallbackKey;
  if (!orderId || orderId.toLowerCase().startsWith('test-')) return null;

  return {
    orderId,
    supporterName: sanitizeText(raw.supporter_name, 80) || 'Seseorang',
    supportMessage: sanitizeOptionalText(raw.support_message, 280),
    quantity: Number.isFinite(Number(raw.quantity)) && Number(raw.quantity) > 0 ? Math.round(Number(raw.quantity)) : 1,
    amountIdr: parseIdrAmount(raw.amount),
    netAmountIdr: parseOptionalIdrAmount(raw.net_amount),
    unitName: sanitizeText(raw.unit_name, 60) || 'Donasi',
    paymentMethod: sanitizeOptionalText(raw.payment_method, 40),
    isGuest: Boolean(raw.is_guest),
    updatedAt: formatSupportTimestampIso(raw.updated_at),
    updatedAtDiffLabel: sanitizeOptionalText(raw.updated_at_diff_label, 24),
    source: 'api',
  };
}

async function runTrakteerPublicApiSync(env?: Env): Promise<void> {
  const apiKey = getEnvVar('TRAKTEER_API_KEY', env);
  if (!apiKey) {
    throw new Error('TRAKTEER_API_KEY belum dikonfigurasi pada environment backend.');
  }

  const includes = 'order_id,net_amount,payment_method,is_guest,updated_at_diff_label';
  const fetchedMap: Record<string, StoredTrakteerSupport> = {};
  let page = 1;
  let totalPages = 1;
  let apiPaginationTotal: number | null = null;

  while (page <= totalPages && page <= MAX_SUPPORT_PAGES) {
    const payload = await fetchTrakteerJson(
      `/supports?limit=${SUPPORT_PAGE_LIMIT}&page=${page}&include=${includes}`,
      apiKey
    );
    const items = Array.isArray(payload?.result?.data) ? payload.result.data : [];
    for (const rawItem of items) {
      const mapped = mapApiSupportItem(rawItem);
      if (mapped) {
        fetchedMap[mapped.orderId] = mapped;
      }
    }

    const pagination = payload?.result?.meta?.pagination;
    if (pagination && typeof pagination === 'object') {
      const nextTotalPages = Number(pagination.total_pages);
      if (Number.isFinite(nextTotalPages) && nextTotalPages >= 1) {
        totalPages = Math.min(MAX_SUPPORT_PAGES, Math.round(nextTotalPages));
      }
      const nextTotal = Number(pagination.total);
      if (Number.isFinite(nextTotal) && nextTotal >= 0) {
        apiPaginationTotal = Math.round(nextTotal);
      }
    }
    page += 1;
  }

  // Optional: current withdrawable creator balance
  let currentBalanceIdr = memoryLedger.currentBalanceIdr;
  try {
    const balancePayload = await fetchTrakteerJson('/current-balance', apiKey);
    const parsedBalance = parseOptionalIdrAmount(balancePayload?.result);
    if (parsedBalance !== null) {
      currentBalanceIdr = parsedBalance;
    }
  } catch {
    // Non-fatal: supports history remains primary authoritative total
  }

  // Merge: authoritative Public API entries overwrite prior records with same orderId,
  // while preserving newer webhook-delivered transactions not yet reflected in API pagination.
  const merged: Record<string, StoredTrakteerSupport> = {
    ...memoryLedger.transactionsById,
    ...fetchedMap,
  };

  memoryLedger = {
    transactionsById: merged,
    currentBalanceIdr,
    apiPaginationTotal: apiPaginationTotal ?? Object.keys(merged).length,
    lastSyncedAt: Date.now(),
    lastWebhookAt: memoryLedger.lastWebhookAt,
    lastTestWebhookAt: memoryLedger.lastTestWebhookAt,
  };

  await persistLedger(env);
  await purgeEdgeCache();
}

async function syncWithLock(env?: Env): Promise<void> {
  if (!inFlightSyncPromise) {
    inFlightSyncPromise = runTrakteerPublicApiSync(env).finally(() => {
      inFlightSyncPromise = null;
    });
  }
  await inFlightSyncPromise;
}

function buildSummaryPayload(
  env: Env | undefined,
  options: { cacheHit: boolean; stale: boolean; syncWarning: string | null }
): TrakteerSummaryPayload {
  const apiKeyConfigured = Boolean(getEnvVar('TRAKTEER_API_KEY', env));
  const currentPeriod = getWibWeekInfo(Date.now());

  const entries = Object.values(memoryLedger.transactionsById)
    .filter((tx) => {
      const ms = normalizeTimestampMs(tx.updatedAt);
      if (ms <= 0) return false;
      return ms >= currentPeriod.startMs && ms < currentPeriod.endMs;
    })
    .sort((a, b) => normalizeTimestampMs(b.updatedAt) - normalizeTimestampMs(a.updatedAt));

  let totalAmountIdr = 0;
  let netKnownCount = 0;
  let totalNetAmountIdr = 0;
  const supporterKeys = new Set<string>();
  let hasApiRecords = false;
  let hasWebhookRecords = false;

  for (const tx of entries) {
    totalAmountIdr += tx.amountIdr;
    if (typeof tx.netAmountIdr === 'number' && Number.isFinite(tx.netAmountIdr)) {
      totalNetAmountIdr += tx.netAmountIdr;
      netKnownCount += 1;
    }
    const supporterKey = tx.supporterName.trim().toLowerCase() || tx.orderId;
    supporterKeys.add(supporterKey);
    if (tx.source === 'api') hasApiRecords = true;
    if (tx.source === 'webhook') hasWebhookRecords = true;
  }

  let source: TrakteerSummaryPayload['cache']['source'] = 'empty';
  if (entries.length > 0) {
    if (hasApiRecords && hasWebhookRecords) source = 'api+webhook';
    else if (hasApiRecords) source = 'api';
    else if (hasWebhookRecords) source = 'webhook';
    else source = 'cache';
  }

  return {
    ok: true,
    configured: apiKeyConfigured || entries.length > 0 || Object.keys(memoryLedger.transactionsById).length > 0,
    period: {
      weekKey: currentPeriod.weekKey,
      startIso: currentPeriod.startIso,
      endIso: currentPeriod.endIso,
      label: currentPeriod.label,
      timezone: 'Asia/Jakarta',
    },
    totalAmountIdr,
    totalNetAmountIdr: netKnownCount === entries.length && entries.length > 0 ? totalNetAmountIdr : null,
    transactionCount: entries.length,
    supporterCount: supporterKeys.size,
    currentBalanceIdr: memoryLedger.currentBalanceIdr,
    recentSupports: entries.slice(0, 50).map((tx) => ({
      orderId: tx.orderId,
      supporterName: tx.supporterName,
      supportMessage: tx.supportMessage,
      quantity: tx.quantity,
      amountIdr: tx.amountIdr,
      netAmountIdr: tx.netAmountIdr,
      unitName: tx.unitName,
      paymentMethod: tx.paymentMethod,
      isGuest: tx.isGuest,
      updatedAt: tx.updatedAt,
      updatedAtDiffLabel: tx.updatedAtDiffLabel,
    })),
    cache: {
      hit: options.cacheHit,
      stale: options.stale,
      ttlSeconds: Math.round(SUMMARY_CACHE_TTL_MS / 1000),
      lastSyncedAt: memoryLedger.lastSyncedAt ? new Date(memoryLedger.lastSyncedAt).toISOString() : null,
      lastWebhookAt: memoryLedger.lastWebhookAt ? new Date(memoryLedger.lastWebhookAt).toISOString() : null,
      source,
    },
    syncWarning: options.syncWarning,
  };
}

export async function handleTrakteerSummary(
  req: Request,
  url: URL,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return errorResponse('Method not allowed', 405);
  }

  await ensureLedgerLoaded(env);

  const forceRefresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
  const now = Date.now();
  const currentPeriod = getWibWeekInfo(now);
  const edgeCacheKey = `https://masterfx.internal/api/trakteer/summary?v=weekly&week=${currentPeriod.weekKey}`;
  const hasEntries = Object.keys(memoryLedger.transactionsById).length > 0;
  const ageMs = memoryLedger.lastSyncedAt ? now - memoryLedger.lastSyncedAt : Number.POSITIVE_INFINITY;

  const { configuredOrigin, platformOrigin } = resolveDeployOrigins(req, url, env);

  // Check Cloudflare Edge Cache when not explicitly forced
  if (!forceRefresh && isCloudflareWorkerRuntime()) {
    try {
      const cfCache = (globalThis as any).caches?.default;
      if (cfCache && typeof cfCache.match === 'function') {
        const cachedRes = await cfCache.match(edgeCacheKey);
        if (cachedRes) {
          if (method === 'HEAD') {
            return new Response(null, { status: cachedRes.status, headers: cachedRes.headers });
          }
          try {
            const cachedJson = (await cachedRes.clone().json()) as TrakteerSummaryPayload;
            return jsonResponse(
              {
                ...cachedJson,
                configuredOrigin,
                platformOrigin,
              },
              cachedRes.status,
              'no-store, no-cache, must-revalidate',
              { 'X-Cache': cachedRes.headers.get('X-Cache') || 'HIT' }
            );
          } catch {
            return cachedRes;
          }
        }
      }
    } catch {
      // ignore Edge Cache error
    }
  }

  const apiKey = getEnvVar('TRAKTEER_API_KEY', env);
  const shouldSync =
    Boolean(apiKey) &&
    (memoryLedger.lastSyncedAt === null ||
      ageMs >= SUMMARY_CACHE_TTL_MS ||
      (forceRefresh && ageMs >= FORCE_REFRESH_COOLDOWN_MS));

  let cacheHit = !shouldSync && Boolean(apiKey);
  let stale = false;
  let syncWarning: string | null = null;

  if (!apiKey) {
    stale = true;
    cacheHit = hasEntries;
    syncWarning = hasEntries
      ? 'Menampilkan data donasi tersimpan.'
      : null;
  } else if (shouldSync) {
    try {
      await syncWithLock(env);
      cacheHit = false;
    } catch {
      stale = true;
      cacheHit = hasEntries;
      syncWarning = 'Sinkronisasi data donasi tertunda sementara.';
    }
  }

  const payload: TrakteerSummaryPayload = {
    ...buildSummaryPayload(env, { cacheHit, stale, syncWarning }),
    configuredOrigin,
    platformOrigin,
  };
  const cacheControl = 'no-store, no-cache, must-revalidate';

  const response = jsonResponse(payload, 200, cacheControl, {
    'X-Cache': cacheHit ? 'HIT' : 'MISS',
  });

  if (!stale && apiKey && isCloudflareWorkerRuntime()) {
    try {
      const cfCache = (globalThis as any).caches?.default;
      if (cfCache && typeof cfCache.put === 'function') {
        const putPromise = cfCache.put(edgeCacheKey, response.clone());
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(putPromise.catch(() => {}));
        } else {
          await putPromise;
        }
      }
    } catch {
      // ignore Edge Cache write failure
    }
  }

  if (method === 'HEAD') {
    return new Response(null, { status: response.status, headers: response.headers });
  }

  return response;
}

export async function handleTrakteerWebhook(
  req: Request,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const expectedToken = getEnvVar('TRAKTEER_WEBHOOK_TOKEN', env);
  if (!expectedToken) {
    return errorResponse(
      'TRAKTEER_WEBHOOK_TOKEN belum dikonfigurasi di server.',
      503
    );
  }

  const providedToken = (req.headers.get('x-webhook-token') || '').trim();
  const tokenValid = await constantTimeTokenEqual(expectedToken, providedToken);
  if (!tokenValid) {
    return errorResponse('Token webhook Trakteer tidak valid.', 401);
  }

  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch {
    return errorResponse('Gagal membaca body webhook.', 400);
  }

  if (rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
    return errorResponse('Payload webhook terlalu besar.', 413);
  }

  let body: any = null;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return errorResponse('Payload webhook harus berupa JSON valid.', 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return errorResponse('Struktur payload webhook tidak valid.', 400);
  }

  await ensureLedgerLoaded(env);

  const transactionId = sanitizeText(body.transaction_id || body.order_id, 128);
  if (!transactionId) {
    return errorResponse('transaction_id wajib ada pada payload webhook.', 400);
  }

  // Acknowledge official Trakteer dashboard test webhook without polluting live totals
  if (transactionId.toLowerCase().startsWith('test-')) {
    memoryLedger.lastTestWebhookAt = Date.now();
    await persistLedger(env);
    return jsonResponse(
      {
        ok: true,
        status: 'test_acknowledged',
        transactionId,
        recordedInTotals: false,
      },
      200,
      'no-store'
    );
  }

  const eventType = sanitizeText(body.type, 40).toLowerCase();
  if (eventType && eventType !== 'tip' && eventType !== 'support') {
    return jsonResponse(
      {
        ok: true,
        status: 'ignored_event_type',
        type: eventType,
      },
      200,
      'no-store'
    );
  }

  // Prevent duplicate transaction processing
  if (memoryLedger.transactionsById[transactionId]) {
    return jsonResponse(
      {
        ok: true,
        status: 'duplicate_ignored',
        deduplicated: true,
        orderId: transactionId,
      },
      200,
      'no-store'
    );
  }

  const amountIdr = parseIdrAmount(body.price ?? body.amount);
  const netAmountIdr = parseOptionalIdrAmount(body.net_amount);
  const quantity =
    Number.isFinite(Number(body.quantity)) && Number(body.quantity) > 0
      ? Math.round(Number(body.quantity))
      : 1;

  if (amountIdr <= 0) {
    return errorResponse('Nominal dukungan pada webhook tidak valid.', 400);
  }

  const record: StoredTrakteerSupport = {
    orderId: transactionId,
    supporterName: sanitizeText(body.supporter_name, 80) || 'Seseorang',
    supportMessage: sanitizeOptionalText(body.supporter_message ?? body.support_message, 280),
    quantity,
    amountIdr,
    netAmountIdr,
    unitName: sanitizeText(body.unit ?? body.unit_name, 60) || 'Donasi',
    paymentMethod: sanitizeOptionalText(body.payment_method, 40),
    isGuest: false,
    updatedAt: formatSupportTimestampIso(body.created_at),
    updatedAtDiffLabel: 'Baru saja',
    source: 'webhook',
  };

  memoryLedger = {
    ...memoryLedger,
    transactionsById: {
      ...memoryLedger.transactionsById,
      [transactionId]: record,
    },
    apiPaginationTotal: Math.max(
      memoryLedger.apiPaginationTotal || 0,
      Object.keys(memoryLedger.transactionsById).length + 1
    ),
    lastWebhookAt: Date.now(),
  };

  await persistLedger(env);
  await purgeEdgeCache();

  // Trigger non-blocking reconciliation with Trakteer Public API when configured
  const apiKey = getEnvVar('TRAKTEER_API_KEY', env);
  if (apiKey && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(syncWithLock(env).catch(() => {}));
  }

  return jsonResponse(
    {
      ok: true,
      status: 'recorded',
      deduplicated: false,
      orderId: transactionId,
    },
    200,
    'no-store'
  );
}

const TRAKTEER_CREATOR_HANDLE = 'master_fx';
const TRAKTEER_UNIT_NAME = 'Donasi';
const TRAKTEER_UNIT_PRICE_IDR = 5000;
const TRAKTEER_CHECKOUT_BASE_URL = `https://trakteer.id/${TRAKTEER_CREATOR_HANDLE}/tip`;
const MAX_CHECKOUT_BODY_BYTES = 8 * 1024;
const ALLOWED_PAYMENT_METHODS = new Set([
  'qris',
  'gopay',
  'ovo',
  'dana',
  'shopeepay',
  'linkaja',
  'va',
]);

export async function handleTrakteerCheckout(
  req: Request,
  env?: Env
): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch {
    return errorResponse('Gagal membaca permintaan pembayaran.', 400);
  }

  if (rawBody.length > MAX_CHECKOUT_BODY_BYTES) {
    return errorResponse('Ukuran permintaan terlalu besar.', 413);
  }

  let body: any = null;
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return errorResponse('Format permintaan harus JSON valid.', 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return errorResponse('Struktur permintaan tidak valid.', 400);
  }

  const rawQty = Number(body.quantity);
  if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty < 1 || rawQty > 500) {
    return errorResponse('Jumlah unit harus bilangan bulat antara 1 sampai 500.', 400);
  }

  const quantity = rawQty;
  const supporterName = sanitizeOptionalText(body.supporterName, 60);
  const supportMessage = sanitizeOptionalText(body.supportMessage, 250);
  const rawMethod = sanitizeText(body.paymentMethod, 24).toLowerCase();
  const paymentMethod = ALLOWED_PAYMENT_METHODS.has(rawMethod) ? rawMethod : 'qris';

  const checkoutUrl = new URL(TRAKTEER_CHECKOUT_BASE_URL);
  checkoutUrl.searchParams.set('quantity', String(quantity));
  if (supporterName) {
    checkoutUrl.searchParams.set('display_name', supporterName);
  }
  if (supportMessage) {
    checkoutUrl.searchParams.set('supporter_message', supportMessage);
  }
  if (paymentMethod) {
    checkoutUrl.searchParams.set('payment_method', paymentMethod);
  }

  const amountIdr = quantity * TRAKTEER_UNIT_PRICE_IDR;
  const apiKeyConfigured = Boolean(getEnvVar('TRAKTEER_API_KEY', env));
  const webhookConfigured = Boolean(getEnvVar('TRAKTEER_WEBHOOK_TOKEN', env));

  return jsonResponse(
    {
      ok: true,
      creatorHandle: TRAKTEER_CREATOR_HANDLE,
      unitName: TRAKTEER_UNIT_NAME,
      unitPriceIdr: TRAKTEER_UNIT_PRICE_IDR,
      quantity,
      amountIdr,
      paymentMethod,
      supporterName,
      supportMessage,
      checkoutUrl: checkoutUrl.toString(),
      verification: {
        apiConfigured: apiKeyConfigured,
        webhookConfigured,
        mode: 'redirect_and_verify',
      },
      createdAt: new Date().toISOString(),
    },
    200,
    'no-store'
  );
}

