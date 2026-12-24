import { Env, ExecutionContext } from '../types';
import {
  errorResponse,
  getNodeBuiltin,
  isCloudflareWorkerRuntime,
  isNodeRuntime,
  jsonResponse,
} from '../utils';
import {
  getEffectivePayqrisApiKey,
  getEffectivePayqrisWebhookSecret,
  handleVpsShopPaymentWebhookUpdate,
} from './vpsShop';
import {
  getAuthenticatedUserDetailed,
  getClientIp,
  isTrustedMutationRequest,
  logAudit,
} from '../services/authService';
import { runMysqlOperation } from '../db/mysqlClient';
import { isFullAdminRole } from '../../types/auth';

const PAYQRIS_ORIGIN = 'https://payqris.id';
const PAYQRIS_API_BASE = `${PAYQRIS_ORIGIN}/api/v1`;
const PAYQRIS_PUBLIC_BASE = `${PAYQRIS_ORIGIN}/api/public`;
const PAYQRIS_KV_KEY = 'payqris:support-ledger:v1';
const PAYQRIS_DB_KEY = 'payqris_support_ledger_v1';
const LEDGER_CACHE_TTL_MS = 30_000;
const MAX_STORED_INVOICES = 500;

const SUMMARY_CACHE_TTL_MS = 60_000;
const FORCE_REFRESH_COOLDOWN_MS = 15_000;
const MAX_SYNC_PAGES = 5;
const SYNC_PAGE_LIMIT = 100;
const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MAX_JSON_BODY_BYTES = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;

export const MIN_DONATION_IDR = 100;
export const MAX_DONATION_IDR = 1_000_000;

export type PayqrisInvoiceStatus =
  | 'PENDING'
  | 'PAID'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'FAILED';

export interface StoredPayqrisInvoice {
  invoiceId: string;
  referenceId: string;
  merchantReferenceId: string | null;
  supporterUserId: string | null;
  supporterUsername: string | null;
  supporterName: string;
  supportMessage: string | null;
  amountIdr: number;
  uniqueCode: number;
  payAmountIdr: number;
  feeAmountIdr: number | null;
  netAmountIdr: number | null;
  status: PayqrisInvoiceStatus;
  qrisImageUrl: string | null;
  qrisString: string | null;
  createdAt: string;
  expiredAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  failureReason: string | null;
  updatedAt: string;
  source: 'create' | 'api' | 'webhook';
}

interface PayqrisLedgerState {
  invoicesById: Record<string, StoredPayqrisInvoice>;
  referenceToInvoiceId: Record<string, string>;
  merchantRefToInvoiceId: Record<string, string>;
  lastSyncedAt: number | null;
  lastWebhookAt: number | null;
  lastTestWebhookAt: number | null;
}

export interface PayqrisSummaryPayload {
  ok: true;
  provider: 'payqris';
  configured: boolean;
  webhookConfigured: boolean;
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
  recentSupports: Array<{
    orderId: string;
    referenceId: string;
    supporterName: string;
    supporterUsername: string | null;
    supportMessage: string | null;
    amountIdr: number;
    payAmountIdr: number;
    netAmountIdr: number | null;
    paymentMethod: string;
    updatedAt: string;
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

let memoryLedger: PayqrisLedgerState = {
  invoicesById: {},
  referenceToInvoiceId: {},
  merchantRefToInvoiceId: {},
  lastSyncedAt: null,
  lastWebhookAt: null,
  lastTestWebhookAt: null,
};

let ledgerLoadedFromStorage = false;
let ledgerLoadedAtMs = 0;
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

function getPayqrisKv(env?: Env) {
  return env?.PAYQRIS_KV || env?.AUTH_KV || env?.COMMUNITY_KV || null;
}

async function resolvePayqrisApiKey(env?: Env): Promise<string> {
  const fromEnv = getEnvVar('PAYQRIS_API_KEY', env);
  if (fromEnv) return fromEnv;
  try {
    return await getEffectivePayqrisApiKey(env);
  } catch {
    return '';
  }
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

function isPublicHttpsOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    if (!h || h === 'localhost' || h === '0.0.0.0' || h === '::1' || h === '[::1]') return false;
    if (h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return false;
    return true;
  } catch {
    return false;
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  const s = sanitizeText(raw, maxLen);
  return s.length > 0 ? s : null;
}

function sanitizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '').slice(0, 40);
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(cleaned)) return null;
  return cleaned;
}

function sanitizePayqrisId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9_-]{4,100}$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizePayqrisQrRef(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^REF-[A-Za-z0-9-]{4,80}$/i.test(trimmed)) return null;
  return trimmed;
}

function sanitizePayqrisUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'payqris.id') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseIntAmount(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    }
    const digits = trimmed.replace(/[^\d]/g, '');
    const n = Number(digits);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
  }
  return 0;
}

function parseOptionalIntAmount(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  return parseIntAmount(raw);
}

function normalizeStatus(raw: unknown): PayqrisInvoiceStatus {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'PAID') return 'PAID';
  if (s === 'EXPIRED') return 'EXPIRED';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'CANCELLED';
  if (s === 'FAILED') return 'FAILED';
  return 'PENDING';
}

function isFinalStatus(status: PayqrisInvoiceStatus): boolean {
  return status === 'PAID' || status === 'EXPIRED' || status === 'CANCELLED' || status === 'FAILED';
}

function mergeStatus(
  existing: PayqrisInvoiceStatus | undefined,
  incoming: PayqrisInvoiceStatus
): PayqrisInvoiceStatus {
  // Never downgrade a PAID invoice
  if (existing === 'PAID') return 'PAID';
  if (incoming === 'PAID') return 'PAID';
  if (existing && isFinalStatus(existing) && incoming === 'PENDING') return existing;
  return incoming;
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
  const dayOfWeek = wib.getUTCDay();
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

function normalizeTimestampMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  // PayQRIS returns WIB "YYYY-MM-DD HH:mm:ss" for created_at/expired_at and ISO-8601 for paid_at
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}+07:00`
    : trimmed;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatTimestampIso(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = normalizeTimestampMs(raw);
    if (ms > 0) return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

function formatOptionalTimestampIso(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = normalizeTimestampMs(raw);
  if (ms > 0) return new Date(ms).toISOString();
  return null;
}

function generateMerchantReferenceId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const randHex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  const wib = new Date(Date.now() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  const ts = String(Date.now()).slice(-6);
  return `MFX-${y}${m}${d}-${ts}-${randHex}`;
}

async function verifyHmacSha256Hex(
  secret: string,
  rawBytes: Uint8Array,
  receivedSignatureHeader: string
): Promise<boolean> {
  const receivedHex = receivedSignatureHeader.trim().toLowerCase();
  if (!secret || !/^[0-9a-f]{64}$/.test(receivedHex)) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, rawBytes);
  const computedHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (computedHex.length !== receivedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computedHex.length; i++) {
    diff |= computedHex.charCodeAt(i) ^ receivedHex.charCodeAt(i);
  }
  return diff === 0;
}

async function resolveNodeStateFilePath(): Promise<string | null> {
  if (!isNodeRuntime()) return null;
  const fs = await getNodeBuiltin('fs');
  const path = await getNodeBuiltin('path');
  if (!fs || !path) return null;

  const cwd =
    typeof process !== 'undefined' && typeof process.cwd === 'function' ? process.cwd() : '/tmp';
  const primaryDir = path.resolve(cwd, 'data');
  try {
    await fs.promises.mkdir(primaryDir, { recursive: true });
    return path.resolve(primaryDir, 'payqris-support-state.json');
  } catch {
    const tmpDir = '/tmp/masterfx-payqris';
    try {
      await fs.promises.mkdir(tmpDir, { recursive: true });
      return path.resolve(tmpDir, 'payqris-support-state.json');
    } catch {
      return null;
    }
  }
}

function hydrateLedgerObject(raw: any): PayqrisLedgerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const invoicesById: Record<string, StoredPayqrisInvoice> = {};
  const referenceToInvoiceId: Record<string, string> = {};
  const merchantRefToInvoiceId: Record<string, string> = {};

  if (raw.invoicesById && typeof raw.invoicesById === 'object') {
    for (const [k, v] of Object.entries(raw.invoicesById)) {
      if (!v || typeof v !== 'object') continue;
      const item = v as any;
      const invoiceId = sanitizePayqrisId(item.invoiceId || k);
      if (!invoiceId) continue;
      const referenceId = sanitizePayqrisId(item.referenceId) || '';
      const merchantReferenceId = sanitizePayqrisId(item.merchantReferenceId);
      const record: StoredPayqrisInvoice = {
        invoiceId,
        referenceId,
        merchantReferenceId,
        supporterUserId: sanitizeOptionalText(item.supporterUserId, 80),
        supporterUsername: sanitizeUsername(item.supporterUsername),
        supporterName: sanitizeText(item.supporterName, 60) || 'Pendukung MasterFX',
        supportMessage: sanitizeOptionalText(item.supportMessage, 250),
        amountIdr: parseIntAmount(item.amountIdr),
        uniqueCode: parseIntAmount(item.uniqueCode),
        payAmountIdr: parseIntAmount(item.payAmountIdr) || parseIntAmount(item.amountIdr),
        feeAmountIdr: parseOptionalIntAmount(item.feeAmountIdr),
        netAmountIdr: parseOptionalIntAmount(item.netAmountIdr),
        status: normalizeStatus(item.status),
        qrisImageUrl: sanitizePayqrisUrl(item.qrisImageUrl),
        qrisString: sanitizeOptionalText(item.qrisString, 2048),
        createdAt: sanitizeText(item.createdAt, 48) || new Date().toISOString(),
        expiredAt: sanitizeOptionalText(item.expiredAt, 48),
        paidAt: sanitizeOptionalText(item.paidAt, 48),
        cancelledAt: sanitizeOptionalText(item.cancelledAt, 48),
        failureReason: sanitizeOptionalText(item.failureReason, 200),
        updatedAt: sanitizeText(item.updatedAt, 48) || new Date().toISOString(),
        source:
          item.source === 'webhook' ? 'webhook' : item.source === 'api' ? 'api' : 'create',
      };
      invoicesById[invoiceId] = record;
      if (referenceId) referenceToInvoiceId[referenceId] = invoiceId;
      if (merchantReferenceId) merchantRefToInvoiceId[merchantReferenceId] = invoiceId;
    }
  }

  return {
    invoicesById,
    referenceToInvoiceId,
    merchantRefToInvoiceId,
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

function mergeLedgerStateIntoMemory(hydrated: PayqrisLedgerState | null): void {
  if (!hydrated) return;
  for (const inv of Object.values(hydrated.invoicesById)) {
    upsertInvoice(inv);
  }
  if (
    hydrated.lastSyncedAt &&
    (!memoryLedger.lastSyncedAt || hydrated.lastSyncedAt > memoryLedger.lastSyncedAt)
  ) {
    memoryLedger.lastSyncedAt = hydrated.lastSyncedAt;
  }
  if (
    hydrated.lastWebhookAt &&
    (!memoryLedger.lastWebhookAt || hydrated.lastWebhookAt > memoryLedger.lastWebhookAt)
  ) {
    memoryLedger.lastWebhookAt = hydrated.lastWebhookAt;
  }
  if (
    hydrated.lastTestWebhookAt &&
    (!memoryLedger.lastTestWebhookAt || hydrated.lastTestWebhookAt > memoryLedger.lastTestWebhookAt)
  ) {
    memoryLedger.lastTestWebhookAt = hydrated.lastTestWebhookAt;
  }
}

function buildCompactLedgerSnapshot(): string {
  const allInvoices = Object.values(memoryLedger.invoicesById);
  allInvoices.sort(
    (a, b) =>
      normalizeTimestampMs(b.paidAt || b.updatedAt || b.createdAt) -
      normalizeTimestampMs(a.paidAt || a.updatedAt || a.createdAt)
  );
  const kept = allInvoices.slice(0, MAX_STORED_INVOICES);
  const invoicesById: Record<string, StoredPayqrisInvoice> = {};
  const referenceToInvoiceId: Record<string, string> = {};
  const merchantRefToInvoiceId: Record<string, string> = {};

  for (const inv of kept) {
    // Drop bulky QR payload once an invoice is finalized to keep DB storage lean
    const slim: StoredPayqrisInvoice = isFinalStatus(inv.status)
      ? { ...inv, qrisString: null }
      : inv;
    invoicesById[inv.invoiceId] = slim;
    if (inv.referenceId) referenceToInvoiceId[inv.referenceId] = inv.invoiceId;
    if (inv.merchantReferenceId) merchantRefToInvoiceId[inv.merchantReferenceId] = inv.invoiceId;
  }

  return JSON.stringify({
    invoicesById,
    referenceToInvoiceId,
    merchantRefToInvoiceId,
    lastSyncedAt: memoryLedger.lastSyncedAt,
    lastWebhookAt: memoryLedger.lastWebhookAt,
    lastTestWebhookAt: memoryLedger.lastTestWebhookAt,
  } satisfies PayqrisLedgerState);
}

async function ensureLedgerLoaded(env?: Env): Promise<void> {
  const now = Date.now();
  if (ledgerLoadedFromStorage && now - ledgerLoadedAtMs < LEDGER_CACHE_TTL_MS) {
    return;
  }

  let loadedFromMysql = false;
  try {
    const dbRes = await runMysqlOperation(env, async (pool) => {
      const [rows] = await pool.query(
        `SELECT setting_value FROM mfx_app_settings WHERE setting_key = ? LIMIT 1`,
        [PAYQRIS_DB_KEY]
      );
      if (Array.isArray(rows) && rows[0]) {
        const raw = (rows[0] as any).setting_value;
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return hydrateLedgerObject(parsed);
      }
      return null;
    });
    if (dbRes.usedMysql) {
      loadedFromMysql = true;
      mergeLedgerStateIntoMemory(dbRes.value);
    }
  } catch {
    // Do not permanently latch if DB read fails transiently
  }

  if (!loadedFromMysql) {
    try {
      const kv = getPayqrisKv(env);
      if (kv && typeof kv.get === 'function') {
        const kvRaw = await kv.get(PAYQRIS_KV_KEY, 'json');
        mergeLedgerStateIntoMemory(hydrateLedgerObject(kvRaw));
      }
    } catch {
      // ignore KV read failure
    }

    if (isNodeRuntime()) {
      try {
        const filePath = await resolveNodeStateFilePath();
        if (filePath) {
          const fs = await getNodeBuiltin('fs');
          if (fs) {
            const content = await fs.promises.readFile(filePath, 'utf8');
            mergeLedgerStateIntoMemory(hydrateLedgerObject(JSON.parse(content)));
          }
        }
      } catch {
        // File may not exist yet
      }
    }
  }

  if (loadedFromMysql || !ledgerLoadedFromStorage) {
    ledgerLoadedFromStorage = true;
    ledgerLoadedAtMs = Date.now();
  } else {
    ledgerLoadedAtMs = Date.now();
  }
}

async function persistLedger(env?: Env): Promise<void> {
  const snapshot = buildCompactLedgerSnapshot();
  ledgerLoadedFromStorage = true;
  ledgerLoadedAtMs = Date.now();

  ledgerWriteQueue = ledgerWriteQueue
    .then(async () => {
      try {
        await runMysqlOperation(env, async (pool) => {
          await pool.execute(
            `INSERT INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
             VALUES (?, ?, NULL, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = UTC_TIMESTAMP(3)`,
            [PAYQRIS_DB_KEY, snapshot]
          );
          return true;
        });
      } catch {
        // Fall through to KV / local file persistence
      }

      try {
        const kv = getPayqrisKv(env);
        if (kv && typeof kv.put === 'function') {
          await kv.put(PAYQRIS_KV_KEY, snapshot);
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
        cfCache.delete('https://masterfx.internal/api/payqris/summary'),
        cfCache.delete(`https://masterfx.internal/api/payqris/summary?v=weekly&week=${weekKey}`),
        cfCache.delete(`https://masterfx.internal/api/payqris/summary?v=weekly2&week=${weekKey}`),
      ]);
    }
  } catch {
    // ignore
  }
}

function upsertInvoice(record: StoredPayqrisInvoice): StoredPayqrisInvoice {
  const existing =
    memoryLedger.invoicesById[record.invoiceId] ||
    (record.referenceId
      ? memoryLedger.invoicesById[memoryLedger.referenceToInvoiceId[record.referenceId]]
      : undefined) ||
    (record.merchantReferenceId
      ? memoryLedger.invoicesById[memoryLedger.merchantRefToInvoiceId[record.merchantReferenceId]]
      : undefined);

  const nextStatus = mergeStatus(existing?.status, record.status);
  const merged: StoredPayqrisInvoice = {
    invoiceId: record.invoiceId,
    referenceId: record.referenceId || existing?.referenceId || '',
    merchantReferenceId: record.merchantReferenceId || existing?.merchantReferenceId || null,
    supporterUserId: existing?.supporterUserId || record.supporterUserId || null,
    supporterUsername: existing?.supporterUsername || record.supporterUsername || null,
    supporterName:
      existing?.supporterName && existing.supporterName !== 'Pendukung MasterFX'
        ? existing.supporterName
        : record.supporterName || 'Pendukung MasterFX',
    supportMessage: existing?.supportMessage ?? record.supportMessage ?? null,
    amountIdr: record.amountIdr || existing?.amountIdr || 0,
    uniqueCode: record.uniqueCode || existing?.uniqueCode || 0,
    payAmountIdr:
      record.payAmountIdr || existing?.payAmountIdr || record.amountIdr || existing?.amountIdr || 0,
    feeAmountIdr: record.feeAmountIdr ?? existing?.feeAmountIdr ?? null,
    netAmountIdr: record.netAmountIdr ?? existing?.netAmountIdr ?? null,
    status: nextStatus,
    qrisImageUrl: record.qrisImageUrl || existing?.qrisImageUrl || null,
    qrisString: record.qrisString || existing?.qrisString || null,
    createdAt: existing?.createdAt || record.createdAt,
    expiredAt: record.expiredAt || existing?.expiredAt || null,
    paidAt: nextStatus === 'PAID' ? record.paidAt || existing?.paidAt || new Date().toISOString() : null,
    cancelledAt:
      nextStatus === 'CANCELLED' ? record.cancelledAt || existing?.cancelledAt || null : null,
    failureReason: record.failureReason || existing?.failureReason || null,
    updatedAt:
      nextStatus === 'PAID'
        ? record.paidAt || existing?.paidAt || record.updatedAt
        : record.updatedAt,
    source: record.source,
  };

  memoryLedger.invoicesById[merged.invoiceId] = merged;
  if (merged.referenceId) {
    memoryLedger.referenceToInvoiceId[merged.referenceId] = merged.invoiceId;
  }
  if (merged.merchantReferenceId) {
    memoryLedger.merchantRefToInvoiceId[merged.merchantReferenceId] = merged.invoiceId;
  }
  return merged;
}

function serializeInvoiceForClient(inv: StoredPayqrisInvoice) {
  const qrProxyUrl = sanitizePayqrisQrRef(inv.referenceId)
    ? `/api/payqris/qr/${encodeURIComponent(inv.referenceId)}`
    : null;
  return {
    invoiceId: inv.invoiceId,
    referenceId: inv.referenceId,
    merchantReferenceId: inv.merchantReferenceId,
    supporterName: inv.supporterName,
    supporterUsername: inv.supporterUsername,
    supportMessage: inv.supportMessage,
    amountIdr: inv.amountIdr,
    uniqueCode: inv.uniqueCode,
    payAmountIdr: inv.payAmountIdr,
    status: inv.status,
    qrisImageUrl: inv.qrisImageUrl,
    qrProxyUrl,
    qrisString: inv.qrisString,
    createdAt: inv.createdAt,
    expiredAt: inv.expiredAt,
    paidAt: inv.paidAt,
    cancelledAt: inv.cancelledAt,
    failureReason: inv.failureReason,
  };
}

async function fetchPayqrisUpstream(
  url: string,
  options: {
    method: 'GET' | 'POST';
    apiKey?: string;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
  }
): Promise<{ status: number; json: any }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'MasterFX-PayQRIS/1.0',
    };
    if (options.apiKey) {
      headers['X-API-Key'] = options.apiKey;
    }
    if (options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey.slice(0, 100);
    }
    let bodyStr: string | undefined;
    if (options.body) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(options.body);
    }

    const res = await fetch(url, {
      method: options.method,
      headers,
      body: bodyStr,
      signal: controller.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`PayQRIS mengembalikan respons tidak valid (HTTP ${res.status})`);
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(timeout);
  }
}

function mapUpstreamInvoiceData(
  data: any,
  source: 'create' | 'api' | 'webhook',
  extras?: {
    supporterUserId?: string | null;
    supporterUsername?: string | null;
    supporterName?: string;
    supportMessage?: string | null;
  }
): StoredPayqrisInvoice | null {
  if (!data || typeof data !== 'object') return null;
  const invoiceId = sanitizePayqrisId(data.invoice_id);
  const referenceId = sanitizePayqrisId(data.reference_id) || '';
  if (!invoiceId && !referenceId) return null;
  const resolvedId = invoiceId || referenceId;

  const merchantReferenceId = sanitizePayqrisId(data.merchant_reference_id);
  const existingByRef =
    (merchantReferenceId
      ? memoryLedger.invoicesById[memoryLedger.merchantRefToInvoiceId[merchantReferenceId]]
      : undefined) ||
    (referenceId ? memoryLedger.invoicesById[memoryLedger.referenceToInvoiceId[referenceId]] : undefined) ||
    memoryLedger.invoicesById[resolvedId];

  const amountIdr = parseIntAmount(data.amount) || existingByRef?.amountIdr || 0;
  const uniqueCode = parseIntAmount(data.unique_code ?? 0);
  const payAmountIdr = parseIntAmount(data.pay_amount) || amountIdr + uniqueCode;

  return {
    invoiceId: resolvedId,
    referenceId,
    merchantReferenceId,
    supporterUserId:
      extras?.supporterUserId !== undefined
        ? extras.supporterUserId
        : existingByRef?.supporterUserId ?? null,
    supporterUsername:
      extras?.supporterUsername !== undefined
        ? extras.supporterUsername
        : existingByRef?.supporterUsername ?? null,
    supporterName:
      sanitizeText(extras?.supporterName, 60) ||
      existingByRef?.supporterName ||
      'Pendukung MasterFX',
    supportMessage:
      extras?.supportMessage !== undefined
        ? extras.supportMessage
        : existingByRef?.supportMessage ?? null,
    amountIdr,
    uniqueCode,
    payAmountIdr,
    feeAmountIdr: parseOptionalIntAmount(data.fee_amount),
    netAmountIdr: parseOptionalIntAmount(data.net_amount),
    status: normalizeStatus(data.status),
    qrisImageUrl: sanitizePayqrisUrl(data.qris_image_url || data.qris_url),
    qrisString: sanitizeOptionalText(data.qris_string, 2048),
    createdAt: formatTimestampIso(data.created_at),
    expiredAt: formatOptionalTimestampIso(data.expired_at),
    paidAt: formatOptionalTimestampIso(data.paid_at),
    cancelledAt: formatOptionalTimestampIso(data.cancelled_at),
    failureReason: sanitizeOptionalText(data.failure_reason, 200),
    updatedAt: formatTimestampIso(data.paid_at || data.cancelled_at || data.created_at),
    source,
  };
}

async function runPayqrisApiSync(env?: Env): Promise<void> {
  const apiKey = await resolvePayqrisApiKey(env);
  if (!apiKey) {
    throw new Error('PAYQRIS_API_KEY belum dikonfigurasi.');
  }

  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_SYNC_PAGES) {
    const { status, json } = await fetchPayqrisUpstream(
      `${PAYQRIS_API_BASE}/invoices?status=PAID&limit=${SYNC_PAGE_LIMIT}&page=${page}`,
      { method: 'GET', apiKey }
    );
    if (status < 200 || status >= 300 || !json?.success) {
      throw new Error(json?.error || `PayQRIS API HTTP ${status}`);
    }

    const invoices = Array.isArray(json?.data?.invoices) ? json.data.invoices : [];
    for (const rawInv of invoices) {
      const mapped = mapUpstreamInvoiceData(rawInv, 'api');
      if (mapped) {
        upsertInvoice(mapped);
      }
    }

    const pagination = json?.data?.pagination;
    if (pagination && typeof pagination === 'object') {
      const pages = Number(pagination.pages);
      if (Number.isFinite(pages) && pages >= 1) {
        totalPages = Math.min(MAX_SYNC_PAGES, Math.round(pages));
      }
    }
    page += 1;
  }

  memoryLedger.lastSyncedAt = Date.now();
  await persistLedger(env);
  await purgeEdgeCache();
}

async function syncWithLock(env?: Env): Promise<void> {
  if (!inFlightSyncPromise) {
    inFlightSyncPromise = runPayqrisApiSync(env).finally(() => {
      inFlightSyncPromise = null;
    });
  }
  await inFlightSyncPromise;
}

function buildSummaryPayload(
  env: Env | undefined,
  options: { cacheHit: boolean; stale: boolean; syncWarning: string | null; apiKeyConfigured?: boolean }
): PayqrisSummaryPayload {
  const apiKeyConfigured =
    options.apiKeyConfigured ?? Boolean(getEnvVar('PAYQRIS_API_KEY', env));
  const webhookConfigured = Boolean(getEnvVar('PAYQRIS_WEBHOOK_SECRET', env));
  const currentPeriod = getWibWeekInfo(Date.now());

  const paidEntries = Object.values(memoryLedger.invoicesById)
    .filter((inv) => {
      if (inv.status !== 'PAID') return false;
      const ms = normalizeTimestampMs(inv.paidAt || inv.updatedAt || inv.createdAt);
      if (ms <= 0) return false;
      return ms >= currentPeriod.startMs && ms < currentPeriod.endMs;
    })
    .sort(
      (a, b) =>
        normalizeTimestampMs(b.paidAt || b.updatedAt || b.createdAt) -
        normalizeTimestampMs(a.paidAt || a.updatedAt || a.createdAt)
    );

  let totalAmountIdr = 0;
  let totalNetAmountIdr = 0;
  let netKnownCount = 0;
  const supporterKeys = new Set<string>();
  let hasApi = false;
  let hasWebhook = false;

  for (const inv of paidEntries) {
    totalAmountIdr += inv.amountIdr;
    if (typeof inv.netAmountIdr === 'number' && Number.isFinite(inv.netAmountIdr)) {
      totalNetAmountIdr += inv.netAmountIdr;
      netKnownCount += 1;
    }
    const supporterKey = inv.supporterUserId
      ? `uid:${inv.supporterUserId}`
      : inv.supporterUsername
        ? `un:${inv.supporterUsername.toLowerCase()}`
        : inv.supporterName.trim().toLowerCase() || inv.invoiceId;
    supporterKeys.add(supporterKey);
    if (inv.source === 'api') hasApi = true;
    if (inv.source === 'webhook') hasWebhook = true;
  }

  let source: PayqrisSummaryPayload['cache']['source'] = 'empty';
  if (paidEntries.length > 0) {
    if (hasApi && hasWebhook) source = 'api+webhook';
    else if (hasApi) source = 'api';
    else if (hasWebhook) source = 'webhook';
    else source = 'cache';
  }

  return {
    ok: true,
    provider: 'payqris',
    configured: apiKeyConfigured,
    webhookConfigured,
    period: {
      weekKey: currentPeriod.weekKey,
      startIso: currentPeriod.startIso,
      endIso: currentPeriod.endIso,
      label: currentPeriod.label,
      timezone: 'Asia/Jakarta',
    },
    totalAmountIdr,
    totalNetAmountIdr:
      netKnownCount === paidEntries.length && paidEntries.length > 0 ? totalNetAmountIdr : null,
    transactionCount: paidEntries.length,
    supporterCount: supporterKeys.size,
    recentSupports: paidEntries.slice(0, 50).map((inv) => ({
      orderId: inv.invoiceId,
      referenceId: inv.referenceId,
      supporterName: inv.supporterName,
      supporterUsername: inv.supporterUsername,
      supportMessage: inv.supportMessage,
      amountIdr: inv.amountIdr,
      payAmountIdr: inv.payAmountIdr,
      netAmountIdr: inv.netAmountIdr,
      paymentMethod: 'QRIS',
      updatedAt: inv.paidAt || inv.updatedAt || inv.createdAt,
    })),
    cache: {
      hit: options.cacheHit,
      stale: options.stale,
      ttlSeconds: Math.round(SUMMARY_CACHE_TTL_MS / 1000),
      lastSyncedAt: memoryLedger.lastSyncedAt
        ? new Date(memoryLedger.lastSyncedAt).toISOString()
        : null,
      lastWebhookAt: memoryLedger.lastWebhookAt
        ? new Date(memoryLedger.lastWebhookAt).toISOString()
        : null,
      source,
    },
    syncWarning: options.syncWarning,
  };
}

export async function handlePayqrisSummary(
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

  const forceRefresh =
    url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
  const now = Date.now();
  const currentPeriod = getWibWeekInfo(now);
  const edgeCacheKey = `https://masterfx.internal/api/payqris/summary?v=weekly2&week=${currentPeriod.weekKey}`;
  const hasEntries = Object.keys(memoryLedger.invoicesById).length > 0;
  const ageMs = memoryLedger.lastSyncedAt ? now - memoryLedger.lastSyncedAt : Number.POSITIVE_INFINITY;

  const { configuredOrigin, platformOrigin } = resolveDeployOrigins(req, url, env);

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
            const cachedJson = (await cachedRes.clone().json()) as PayqrisSummaryPayload;
            return jsonResponse(
              { ...cachedJson, configuredOrigin, platformOrigin },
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

  const apiKey = await resolvePayqrisApiKey(env);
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
    syncWarning = null;
  } else if (shouldSync) {
    try {
      await syncWithLock(env);
      cacheHit = false;
    } catch {
      stale = true;
      cacheHit = hasEntries;
      syncWarning = 'Sinkronisasi transaksi tertunda sementara.';
    }
  }

  const payload: PayqrisSummaryPayload = {
    ...buildSummaryPayload(env, {
      cacheHit,
      stale,
      syncWarning,
      apiKeyConfigured: Boolean(apiKey),
    }),
    configuredOrigin,
    platformOrigin,
  };

  const response = jsonResponse(payload, 200, 'no-store, no-cache, must-revalidate', {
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
      // ignore Edge Cache write error
    }
  }

  if (method === 'HEAD') {
    return new Response(null, { status: response.status, headers: response.headers });
  }

  return response;
}

export async function handlePayqrisCreateInvoice(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const apiKey = await resolvePayqrisApiKey(env);
  if (!apiKey) {
    return errorResponse(
      'Layanan pembayaran QRIS sedang tidak tersedia. Silakan coba kembali beberapa saat lagi.',
      503
    );
  }

  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch {
    return errorResponse('Gagal membaca permintaan pembayaran.', 400);
  }

  if (rawBody.length > MAX_JSON_BODY_BYTES) {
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

  const rawAmount = Number(body.amount);
  if (
    !Number.isFinite(rawAmount) ||
    !Number.isInteger(rawAmount) ||
    rawAmount < MIN_DONATION_IDR ||
    rawAmount > MAX_DONATION_IDR
  ) {
    return errorResponse(
      `Nominal donasi harus bilangan bulat antara Rp ${MIN_DONATION_IDR.toLocaleString('id-ID')} sampai Rp ${MAX_DONATION_IDR.toLocaleString('id-ID')}.`,
      400
    );
  }

  // Always derive donor account identity server-side from verified session (never trust body)
  let verifiedUser: { id: string; username: string; fullName: string } | null = null;
  try {
    const authRes = await getAuthenticatedUserDetailed(req, env);
    if (authRes?.auth?.user) {
      verifiedUser = {
        id: authRes.auth.user.id,
        username: authRes.auth.user.username,
        fullName: authRes.auth.user.fullName,
      };
    }
  } catch {
    verifiedUser = null;
  }

  const supporterUserId = verifiedUser ? sanitizeOptionalText(verifiedUser.id, 80) : null;
  const supporterUsername = verifiedUser ? sanitizeUsername(verifiedUser.username) : null;
  const supporterName =
    sanitizeText(body.supporterName, 60) ||
    (verifiedUser ? sanitizeText(verifiedUser.fullName, 60) : '') ||
    supporterUsername ||
    'Pendukung MasterFX';
  const supportMessage = sanitizeOptionalText(body.supportMessage, 250);
  const merchantReferenceId = generateMerchantReferenceId();
  const clientIdemKey = sanitizePayqrisId(body.idempotencyKey);
  const idempotencyKey = clientIdemKey || merchantReferenceId;

  const { configuredOrigin, platformOrigin } = resolveDeployOrigins(req, url, env);
  const callbackOrigin = isPublicHttpsOrigin(configuredOrigin)
    ? configuredOrigin
    : isPublicHttpsOrigin(platformOrigin)
      ? platformOrigin
      : null;

  const upstreamPayload: Record<string, unknown> = {
    amount: rawAmount,
    reference_id: merchantReferenceId,
  };
  if (callbackOrigin) {
    upstreamPayload.callback_url = `${callbackOrigin}/api/payqris/webhook`;
  }

  try {
    const { status, json } = await fetchPayqrisUpstream(`${PAYQRIS_API_BASE}/invoices`, {
      method: 'POST',
      apiKey,
      idempotencyKey,
      body: upstreamPayload,
    });

    if (status < 200 || status >= 300 || !json?.success || !json?.data) {
      const upstreamError = sanitizeText(json?.error || json?.message, 200);
      const httpStatus = status === 429 ? 429 : status >= 400 && status < 500 ? status : 502;
      return errorResponse(
        upstreamError || `Gagal membuat pembayaran QRIS (HTTP ${status}).`,
        httpStatus
      );
    }

    await ensureLedgerLoaded(env);
    const mapped = mapUpstreamInvoiceData(json.data, 'create', {
      supporterUserId,
      supporterUsername,
      supporterName,
      supportMessage,
    });
    if (!mapped) {
      return errorResponse('Respons pembayaran QRIS tidak lengkap.', 502);
    }

    const saved = upsertInvoice(mapped);
    await persistLedger(env);

    return jsonResponse(
      {
        ok: true,
        invoice: serializeInvoiceForClient(saved),
      },
      201,
      'no-store'
    );
  } catch (err: any) {
    const msg =
      err?.name === 'AbortError'
        ? 'Koneksi ke layanan pembayaran melebihi batas waktu. Silakan coba lagi.'
        : 'Gagal menghubungi layanan pembayaran. Silakan coba lagi.';
    return errorResponse(msg, 502);
  }
}

export async function handlePayqrisInvoiceStatus(
  req: Request,
  url: URL,
  env?: Env,
  pathInvoiceId?: string
): Promise<Response> {
  if (req.method.toUpperCase() !== 'GET') {
    return errorResponse('Method not allowed', 405);
  }

  await ensureLedgerLoaded(env);

  const invoiceIdParam = sanitizePayqrisId(
    pathInvoiceId || url.searchParams.get('invoiceId') || ''
  );
  const referenceIdParam = sanitizePayqrisId(url.searchParams.get('referenceId') || '');

  if (!invoiceIdParam && !referenceIdParam) {
    return errorResponse('invoiceId atau referenceId wajib diisi.', 400);
  }

  // Locate known record in ledger
  let existing: StoredPayqrisInvoice | undefined;
  if (invoiceIdParam) {
    existing =
      memoryLedger.invoicesById[invoiceIdParam] ||
      (memoryLedger.referenceToInvoiceId[invoiceIdParam]
        ? memoryLedger.invoicesById[memoryLedger.referenceToInvoiceId[invoiceIdParam]]
        : undefined);
  }
  if (!existing && referenceIdParam) {
    existing =
      memoryLedger.invoicesById[memoryLedger.referenceToInvoiceId[referenceIdParam]] ||
      memoryLedger.invoicesById[referenceIdParam];
  }

  // If already in a final state (e.g. PAID via webhook), return immediately
  if (existing && isFinalStatus(existing.status)) {
    return jsonResponse(
      {
        ok: true,
        invoice: serializeInvoiceForClient(existing),
      },
      200,
      'no-store'
    );
  }

  const apiKey = await resolvePayqrisApiKey(env);
  const resolvedInvoiceId = existing?.invoiceId || invoiceIdParam;
  const resolvedReferenceId = existing?.referenceId || referenceIdParam;

  try {
    let upstreamData: any = null;

    if (apiKey && resolvedInvoiceId && /^INV-/i.test(resolvedInvoiceId)) {
      const { status, json } = await fetchPayqrisUpstream(
        `${PAYQRIS_API_BASE}/invoices/${encodeURIComponent(resolvedInvoiceId)}`,
        { method: 'GET', apiKey }
      );
      if (status >= 200 && status < 300 && json?.success && json?.data) {
        upstreamData = json.data;
      } else if (status === 404 && !resolvedReferenceId) {
        return errorResponse('Invoice tidak ditemukan.', 404);
      }
    }

    if (!upstreamData && resolvedReferenceId && /^REF-/i.test(resolvedReferenceId)) {
      const { status, json } = await fetchPayqrisUpstream(
        `${PAYQRIS_PUBLIC_BASE}/payment-links/${encodeURIComponent(resolvedReferenceId)}`,
        { method: 'GET' }
      );
      if (status >= 200 && status < 300 && json?.success && json?.data) {
        upstreamData = json.data;
      } else if (status === 404) {
        return errorResponse('Transaksi QRIS tidak ditemukan.', 404);
      }
    }

    if (!upstreamData && existing) {
      return jsonResponse(
        {
          ok: true,
          invoice: serializeInvoiceForClient(existing),
        },
        200,
        'no-store'
      );
    }

    if (!upstreamData) {
      return errorResponse('Status invoice belum dapat diperiksa saat ini.', 502);
    }

    const mapped = mapUpstreamInvoiceData(upstreamData, 'api');
    if (!mapped) {
      return errorResponse('Data status pembayaran tidak valid.', 502);
    }

    const saved = upsertInvoice({
      ...mapped,
      invoiceId: existing?.invoiceId || mapped.invoiceId,
      referenceId: existing?.referenceId || mapped.referenceId,
    });
    await persistLedger(env);
    if (saved.status === 'PAID') {
      await purgeEdgeCache();
    }

    return jsonResponse(
      {
        ok: true,
        invoice: serializeInvoiceForClient(saved),
      },
      200,
      'no-store'
    );
  } catch {
    if (existing) {
      return jsonResponse(
        {
          ok: true,
          invoice: serializeInvoiceForClient(existing),
        },
        200,
        'no-store'
      );
    }
    return errorResponse('Gagal memeriksa status pembayaran.', 502);
  }
}

export async function handlePayqrisCancelInvoice(
  req: Request,
  url: URL,
  env?: Env,
  pathInvoiceId?: string
): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const apiKey = getEnvVar('PAYQRIS_API_KEY', env);
  if (!apiKey) {
    return errorResponse('Layanan pembayaran QRIS sedang tidak tersedia.', 503);
  }

  let invoiceId = sanitizePayqrisId(pathInvoiceId || url.searchParams.get('invoiceId') || '');
  if (!invoiceId) {
    try {
      const body = await req.json();
      invoiceId = sanitizePayqrisId((body as any)?.invoiceId);
    } catch {
      // ignore empty/invalid body
    }
  }

  if (!invoiceId) {
    return errorResponse('invoiceId tidak valid.', 400);
  }

  await ensureLedgerLoaded(env);

  try {
    const { status, json } = await fetchPayqrisUpstream(
      `${PAYQRIS_API_BASE}/invoices/${encodeURIComponent(invoiceId)}/cancel`,
      { method: 'POST', apiKey }
    );

    if (status < 200 || status >= 300 || !json?.success) {
      const errMsg = sanitizeText(json?.error || json?.message, 200);
      const httpStatus = status === 400 || status === 404 || status === 409 ? status : 502;
      return errorResponse(errMsg || 'Gagal membatalkan invoice QRIS.', httpStatus);
    }

    const existing = memoryLedger.invoicesById[invoiceId];
    if (existing && existing.status !== 'PAID') {
      const updated = upsertInvoice({
        ...existing,
        status: 'CANCELLED',
        cancelledAt: formatOptionalTimestampIso(json?.data?.cancelled_at) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        source: 'api',
      });
      await persistLedger(env);
      return jsonResponse(
        {
          ok: true,
          invoice: serializeInvoiceForClient(updated),
        },
        200,
        'no-store'
      );
    }

    return jsonResponse(
      {
        ok: true,
        status: 'CANCELLED',
        invoiceId,
      },
      200,
      'no-store'
    );
  } catch {
    return errorResponse('Gagal menghubungi layanan pembayaran untuk membatalkan transaksi.', 502);
  }
}

export async function handlePayqrisQrProxy(
  req: Request,
  referenceIdRaw: string
): Promise<Response> {
  if (req.method.toUpperCase() !== 'GET' && req.method.toUpperCase() !== 'HEAD') {
    return errorResponse('Method not allowed', 405);
  }

  const refId = sanitizePayqrisQrRef(referenceIdRaw);
  if (!refId) {
    return errorResponse('Referensi QRIS tidak valid.', 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${PAYQRIS_ORIGIN}/qr/${encodeURIComponent(refId)}`, {
      method: 'GET',
      headers: {
        Accept: 'image/png,image/webp,image/*;q=0.8',
        'User-Agent': 'MasterFX-PayQRIS/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return errorResponse('Gambar QRIS tidak ditemukan.', res.status === 404 ? 404 : 502);
    }
    const contentType = res.headers.get('content-type') || 'image/png';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return errorResponse('Format QRIS tidak valid.', 502);
    }
    const bytes = await res.arrayBuffer();
    return new Response(req.method.toUpperCase() === 'HEAD' ? null : bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return errorResponse('Gagal memuat gambar QRIS.', 502);
  } finally {
    clearTimeout(timeout);
  }
}

export async function handlePayqrisWebhook(
  req: Request,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const webhookSecret =
    getEnvVar('PAYQRIS_WEBHOOK_SECRET', env) || (await getEffectivePayqrisWebhookSecret(env));
  if (!webhookSecret) {
    return errorResponse('Webhook belum tersedia di server.', 503);
  }

  let rawBuffer: ArrayBuffer;
  try {
    rawBuffer = await req.arrayBuffer();
  } catch {
    return errorResponse('Gagal membaca raw body webhook.', 400);
  }

  if (rawBuffer.byteLength > MAX_WEBHOOK_BODY_BYTES) {
    return errorResponse('Payload webhook terlalu besar.', 413);
  }

  const rawBytes = new Uint8Array(rawBuffer);
  const signatureHeader = req.headers.get('x-signature') || '';
  const signatureValid = await verifyHmacSha256Hex(webhookSecret, rawBytes, signatureHeader);
  if (!signatureValid) {
    return errorResponse('Signature webhook tidak valid.', 401);
  }

  let payload: any = null;
  try {
    const text = new TextDecoder('utf-8').decode(rawBytes);
    payload = JSON.parse(text);
  } catch {
    return errorResponse('Payload webhook harus berupa JSON valid.', 400);
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return errorResponse('Struktur payload webhook tidak valid.', 400);
  }

  await ensureLedgerLoaded(env);

  const eventName = sanitizeText(
    req.headers.get('x-event') || payload.event,
    60
  ).toLowerCase();

  if (eventName === 'webhook.test') {
    memoryLedger.lastTestWebhookAt = Date.now();
    await persistLedger(env);
    return jsonResponse(
      {
        ok: true,
        received: true,
        status: 'test_acknowledged',
      },
      200,
      'no-store'
    );
  }

  const invoiceId = sanitizePayqrisId(payload.invoice_id);
  if (!invoiceId) {
    return errorResponse('invoice_id wajib ada pada payload webhook.', 400);
  }

  const existing = memoryLedger.invoicesById[invoiceId];
  const incomingStatus =
    eventName === 'payment.paid'
      ? 'PAID'
      : eventName === 'payment.expired'
        ? 'EXPIRED'
        : eventName === 'payment.cancelled'
          ? 'CANCELLED'
          : eventName === 'payment.failed'
            ? 'FAILED'
            : normalizeStatus(payload.status);

  // Deduplicate already-paid invoices
  if (existing && existing.status === 'PAID' && incomingStatus === 'PAID') {
    return jsonResponse(
      {
        ok: true,
        received: true,
        deduplicated: true,
        invoiceId,
      },
      200,
      'no-store'
    );
  }

  const mapped = mapUpstreamInvoiceData(
    {
      ...payload,
      status: incomingStatus,
    },
    'webhook'
  );
  if (!mapped) {
    return errorResponse('Data webhook tidak lengkap.', 400);
  }

  const saved = upsertInvoice(mapped);
  memoryLedger.lastWebhookAt = Date.now();
  await persistLedger(env);

  if (saved.status === 'PAID') {
    await purgeEdgeCache();
    const apiKey = getEnvVar('PAYQRIS_API_KEY', env);
    if (apiKey && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(syncWithLock(env).catch(() => {}));
    }
  }

  // Notify VPS Shop order engine so PAID VPS orders provision automatically
  const vpsHookPromise = handleVpsShopPaymentWebhookUpdate(
    saved.invoiceId,
    saved.status,
    env
  ).catch(() => false);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(vpsHookPromise);
  } else {
    await vpsHookPromise;
  }

  return jsonResponse(
    {
      ok: true,
      received: true,
      deduplicated: false,
      invoiceId: saved.invoiceId,
      status: saved.status,
    },
    200,
    'no-store'
  );
}

/**
 * Admin-only endpoint to update donor attribution (name, @username, message)
 * on a stored PayQRIS donation record — useful for historical invoices created
 * before account attribution tracking was added.
 */
export async function handleAdminUpdatePayqrisSupport(
  req: Request,
  env: Env | undefined,
  rawInvoiceId: string
): Promise<Response> {
  if (req.method.toUpperCase() !== 'PATCH' && req.method.toUpperCase() !== 'PUT') {
    return errorResponse('Method not allowed', 405);
  }

  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    return errorResponse(
      transientError
        ? 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.'
        : 'Akses ditolak. Silakan masuk terlebih dahulu.',
      transientError ? 503 : 401
    );
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return errorResponse('Permintaan lintas origin tidak diizinkan.', 403);
  }
  if (!isFullAdminRole(auth.user.role)) {
    return errorResponse('Aksi ini hanya dapat dilakukan oleh Admin atau Super Admin.', 403);
  }

  const invoiceId = sanitizePayqrisId(rawInvoiceId);
  if (!invoiceId) {
    return errorResponse('ID invoice tidak valid.', 400);
  }

  let body: any = null;
  try {
    const raw = await req.text();
    if (raw.length > MAX_JSON_BODY_BYTES) {
      return errorResponse('Ukuran permintaan terlalu besar.', 413);
    }
    body = JSON.parse(raw || '{}');
  } catch {
    return errorResponse('Format permintaan harus JSON valid.', 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return errorResponse('Struktur permintaan tidak valid.', 400);
  }

  await ensureLedgerLoaded(env);
  const existing =
    memoryLedger.invoicesById[invoiceId] ||
    (memoryLedger.referenceToInvoiceId[invoiceId]
      ? memoryLedger.invoicesById[memoryLedger.referenceToInvoiceId[invoiceId]]
      : undefined);

  if (!existing) {
    return errorResponse('Transaksi donasi tidak ditemukan.', 404);
  }

  const nextName =
    body.supporterName !== undefined
      ? sanitizeText(body.supporterName, 60) || 'Pendukung MasterFX'
      : existing.supporterName;
  const nextUsername =
    body.supporterUsername !== undefined
      ? sanitizeText(body.supporterUsername, 40)
        ? sanitizeUsername(body.supporterUsername)
        : null
      : existing.supporterUsername;
  if (
    body.supporterUsername !== undefined &&
    sanitizeText(body.supporterUsername, 40).length > 0 &&
    !nextUsername
  ) {
    return errorResponse(
      'Username tidak valid (gunakan 2–40 huruf, angka, titik, garis bawah, atau strip).',
      400
    );
  }
  const nextMessage =
    body.supportMessage !== undefined
      ? sanitizeOptionalText(body.supportMessage, 250)
      : existing.supportMessage;

  const updated: StoredPayqrisInvoice = {
    ...existing,
    supporterName: nextName,
    supporterUsername: nextUsername,
    supportMessage: nextMessage,
  };
  memoryLedger.invoicesById[updated.invoiceId] = updated;
  await persistLedger(env);
  await purgeEdgeCache();

  await logAudit(env, {
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: 'payqris.support.update',
    targetType: 'payqris_invoice',
    targetId: updated.invoiceId,
    details: {
      supporterName: nextName,
      supporterUsername: nextUsername,
      hasMessage: Boolean(nextMessage),
    },
    ipAddress: getClientIp(req),
  }).catch(() => {});

  return jsonResponse(
    {
      ok: true,
      support: {
        orderId: updated.invoiceId,
        referenceId: updated.referenceId,
        supporterName: updated.supporterName,
        supporterUsername: updated.supporterUsername,
        supportMessage: updated.supportMessage,
        amountIdr: updated.amountIdr,
        payAmountIdr: updated.payAmountIdr,
        netAmountIdr: updated.netAmountIdr,
        paymentMethod: 'QRIS',
        updatedAt: updated.paidAt || updated.updatedAt || updated.createdAt,
      },
    },
    200,
    'no-store'
  );
}
