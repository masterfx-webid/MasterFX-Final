import crypto from 'node:crypto';
import type { Env } from '../types';
import { corsHeadersForRequest, getNodeBuiltin, isNodeRuntime } from '../utils';
import { releaseWorkerMysqlConnection, runMysqlOperation } from '../db/mysqlClient';
import { getAuthenticatedUserDetailed, getClientIp, isTrustedMutationRequest, logAudit } from '../services/authService';
import { isAdminRole, isFullAdminRole, type AuthUser } from '../../types/auth';
import {
  handleVpsProvision,
  resolveVpsHostNetworkInfo,
  vpsAgentHttpRequest,
} from './vps';
import type {
  UpdateVpsShopAdminConfigInput,
  VpsCatalogLocation,
  VpsCatalogOs,
  VpsCatalogPlan,
  VpsCatalogTemplate,
  VpsConnectionDetails,
  VpsOrderStatus,
  VpsPowerAction,
  VpsResourceRange,
  VpsShopAdminConfig,
  VpsShopCatalogResponse,
  VpsShopOrder,
  VpsShopPlanOverride,
  VpsShopPublicConfig,
} from '../../types/vpsShop';

const TOKENKODING_API_BASE = 'https://api.tokenkoding.id/api/vps';
const PAYQRIS_ORIGIN = 'https://payqris.id';
const PAYQRIS_API_BASE = `${PAYQRIS_ORIGIN}/api/v1`;
const LEGACY_SETTINGS_DB_KEY = 'vps_shop_state_v1';
const CONFIG_DB_KEY = 'vps_shop_config_v1';
const CONFIG_CACHE_TTL_MS = 15_000;
const CATALOG_CACHE_TTL_MS = 60_000;
const TOKENKODING_TIMEOUT_MS = 20_000;
const TOKENKODING_CREATE_TIMEOUT_MS = 180_000;
const PAYQRIS_TIMEOUT_MS = 12_000;
const MAX_ORDERS_STORED = 500;
const MAX_USER_ORDERS_RETURNED = 200;
const VALID_PERIODS = [1, 3, 6, 9, 12];
const VPS_NAME_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;

interface RawTokenKodingCatalog {
  enabled?: boolean;
  plans?: Array<{
    key: string;
    vcpu: number;
    ram_mb: number;
    disk_gb: number;
    price_idr: number;
    available?: boolean;
    os_family?: string;
    ipv4_included?: boolean;
    ipv4_max?: number;
    backup_idr?: number;
  }>;
  os?: string[];
  os_list?: Array<{ key: string; family?: string }>;
  locations?: Array<{
    key: string;
    name?: string;
    city?: string;
    country_code?: string;
    available?: boolean;
    ipv6?: boolean;
    ipv4_dedicated?: boolean;
  }>;
  templates?: Array<{
    key: string;
    label?: string;
    description?: string;
    min_ram_mb?: number;
    min_disk_gb?: number;
    os?: string[];
    requires_ipv4?: boolean;
    requires_agreement?: { label?: string; url?: string } | null;
  }>;
  ports_per_vps?: number;
  period_days?: number;
  prepay_options?: number[];
  grace_days?: number;
  ended_delete_days?: number;
}

interface StoredVpsShopConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  supportNote: string;
  markupPercent: number;
  markupFlatIdr: number;
  allowedPeriods: number[];
  autoProvision: boolean;
  allowCustomTemplate: boolean;
  defaultLocation: string;
  defaultOs: string;
  defaultTemplate: string;
  planOverrides: Record<string, VpsShopPlanOverride>;
  tokenkodingApiKeyEnc: string | null;
  payqrisApiKeyEnc: string | null;
  payqrisWebhookSecretEnc: string | null;
  updatedAt: string | null;
}

interface StoredVpsShopOrder extends VpsShopOrder {
  passwordEnc: string | null;
  merchantReferenceId: string;
}

interface VpsShopPersistedState {
  config: StoredVpsShopConfig;
  orders: StoredVpsShopOrder[];
}

const DEFAULT_STORED_CONFIG: StoredVpsShopConfig = {
  enabled: true,
  title: 'Beli Cloud VPS 24/7',
  subtitle: 'Server trading otomatis & aplikasi dengan pembayaran QRIS instan.',
  supportNote: 'VPS otomatis diproses setelah pembayaran QRIS terkonfirmasi.',
  markupPercent: 15,
  markupFlatIdr: 0,
  allowedPeriods: [1, 3, 6, 12],
  autoProvision: true,
  allowCustomTemplate: true,
  defaultLocation: '',
  defaultOs: 'ubuntu-24.04',
  defaultTemplate: '',
  planOverrides: {},
  tokenkodingApiKeyEnc: null,
  payqrisApiKeyEnc: null,
  payqrisWebhookSecretEnc: null,
  updatedAt: null,
};

let memoryState: VpsShopPersistedState = {
  config: { ...DEFAULT_STORED_CONFIG },
  orders: [],
};
let configLoadedAtMs = 0;
let mysqlOrdersTableReady = false;
let legacyMigrationDone = false;
let legacyMigrationPromise: Promise<void> | null = null;
let fallbackWriteQueue: Promise<void> = Promise.resolve();
const ENC_KEY_DB_KEY = 'vps_shop_enc_key_v1';
const ENC_KEY_KV_KEY = 'vps_shop:enc_key:v1';
const ENC_SECRET_ENV_NAMES = [
  'VPS_CREDENTIAL_SECRET',
  'AUTH_SESSION_SECRET',
  'JOURNAL_SESSION_SECRET',
  'AI_SESSION_SECRET',
  'DEATCODE_SESSION_SECRET',
] as const;
let persistedMasterKey: Buffer | null = null;
let persistedMasterKeyPromise: Promise<Buffer | null> | null = null;
let ephemeralEncKey: Buffer | null = null;
let warnedEphemeralKey = false;
const inFlightProvision = new Map<string, Promise<StoredVpsShopOrder>>();
const planOrderLocks = new Map<string, Promise<unknown>>();
const PENDING_EXPIRY_GRACE_MS = 60_000;
const MAX_STOCK_LIMIT = 100_000;

async function withPlanOrderLock<T>(planKey: string, task: () => Promise<T>): Promise<T> {
  const key = planKey.trim().toLowerCase() || '__default__';
  const prev = planOrderLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  planOrderLocks.set(key, next);
  try {
    return await next;
  } finally {
    if (planOrderLocks.get(key) === next) {
      planOrderLocks.delete(key);
    }
  }
}

let catalogCache: {
  data: RawTokenKodingCatalog;
  fetchedAtMs: number;
} | null = null;

function shopJson(req: Request, data: unknown, status = 200): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    })
  );
  return new Response(JSON.stringify(data), { status, headers });
}

function shopError(req: Request, message: string, status = 400): Response {
  return shopJson(req, { status: 'error', message }, status);
}

function getEnvVar(name: string, env?: Env): string {
  const fromEnv = env && typeof env[name] === 'string' ? env[name] : '';
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  try {
    if (typeof process !== 'undefined' && process.env) {
      const fromProc = process.env[name];
      if (typeof fromProc === 'string' && fromProc.trim()) return fromProc.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

function parseStoredMasterKey(raw: unknown): Buffer | null {
  try {
    let candidate = '';
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed.key === 'string') {
          candidate = parsed.key.trim();
        }
      } else {
        candidate = trimmed;
      }
    } else if (raw && typeof raw === 'object' && typeof (raw as any).key === 'string') {
      candidate = (raw as any).key.trim();
    }
    if (!candidate) return null;
    const buf = Buffer.from(candidate, 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

function getVpsShopKv(env?: Env) {
  return env?.AUTH_KV || env?.COMMUNITY_KV || env?.PAYQRIS_KV || null;
}

async function resolveNodeMasterKeyFilePath(): Promise<string | null> {
  if (!isNodeRuntime()) return null;
  const fs = await getNodeBuiltin('fs');
  const path = await getNodeBuiltin('path');
  if (!fs || !path) return null;
  const baseDir = path.resolve(process.cwd(), 'data');
  try {
    await fs.promises.mkdir(baseDir, { recursive: true });
  } catch {
    return null;
  }
  return path.join(baseDir, '.vps-shop-master.key');
}

function getEnvSecretKeys(env?: Env): Buffer[] {
  const keys: Buffer[] = [];
  const seen = new Set<string>();
  for (const name of ENC_SECRET_ENV_NAMES) {
    const secret = getEnvVar(name, env);
    if (!secret) continue;
    const buf = crypto.createHash('sha256').update(`mfx-vps-shop:${secret}`).digest();
    const hex = buf.toString('hex');
    if (!seen.has(hex)) {
      seen.add(hex);
      keys.push(buf);
    }
  }
  return keys;
}

async function ensurePersistentEncKey(env?: Env): Promise<Buffer | null> {
  if (persistedMasterKey) return persistedMasterKey;
  if (persistedMasterKeyPromise) return persistedMasterKeyPromise;

  const task = (async (): Promise<Buffer | null> => {
    const kv = getVpsShopKv(env);

    // 1. Try reading existing key from MySQL (authoritative shared store across isolates)
    try {
      const readRes = await runMysqlOperation(env, async (pool) => {
        const [rows] = await pool.query(
          `SELECT setting_value FROM mfx_app_settings WHERE setting_key = ? LIMIT 1`,
          [ENC_KEY_DB_KEY]
        );
        if (Array.isArray(rows) && rows[0]) {
          return parseStoredMasterKey((rows[0] as any).setting_value);
        }
        return null;
      });
      if (readRes.usedMysql && readRes.value) {
        persistedMasterKey = readRes.value;
        return persistedMasterKey;
      }
    } catch {
      // Fall through to KV / file fallback
    }

    // 2. Try reading existing key from KV
    let seedKey: Buffer | null = null;
    if (kv) {
      try {
        const kvRaw = await kv.get(ENC_KEY_KV_KEY, 'text');
        seedKey = parseStoredMasterKey(kvRaw);
      } catch {
        // ignore KV read failure
      }
    }

    // 3. Try reading existing key from local Node file
    if (!seedKey) {
      try {
        const keyPath = await resolveNodeMasterKeyFilePath();
        if (keyPath) {
          const fs = await getNodeBuiltin('fs');
          if (fs) {
            const raw = await fs.promises.readFile(keyPath, 'utf8');
            seedKey = parseStoredMasterKey(raw);
          }
        }
      } catch {
        // file may not exist yet
      }
    }

    const generated = seedKey || crypto.randomBytes(32);
    const jsonPayload = JSON.stringify({
      key: generated.toString('base64'),
      createdAt: new Date().toISOString(),
    });

    // 4. Persist atomically into MySQL with INSERT IGNORE so concurrent isolates converge on one key
    try {
      const writeRes = await runMysqlOperation(env, async (pool) => {
        await pool.execute(
          `INSERT IGNORE INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
           VALUES (?, ?, 'system', UTC_TIMESTAMP(3))`,
          [ENC_KEY_DB_KEY, jsonPayload]
        );
        const [rows] = await pool.query(
          `SELECT setting_value FROM mfx_app_settings WHERE setting_key = ? LIMIT 1`,
          [ENC_KEY_DB_KEY]
        );
        if (Array.isArray(rows) && rows[0]) {
          return parseStoredMasterKey((rows[0] as any).setting_value);
        }
        return null;
      });
      if (writeRes.usedMysql && writeRes.value) {
        persistedMasterKey = writeRes.value;
        if (kv) {
          await kv.put(ENC_KEY_KV_KEY, writeRes.value.toString('base64')).catch(() => {});
        }
        return persistedMasterKey;
      }
    } catch {
      // Continue to KV / file persistence
    }

    // 5. Fallback persist to KV if available
    if (kv) {
      try {
        await kv.put(ENC_KEY_KV_KEY, generated.toString('base64'));
        persistedMasterKey = generated;
        return persistedMasterKey;
      } catch {
        // ignore KV write failure
      }
    }

    // 6. Fallback persist to Node file (dev / single-node runtime)
    try {
      const keyPath = await resolveNodeMasterKeyFilePath();
      if (keyPath) {
        const fs = await getNodeBuiltin('fs');
        if (fs) {
          await fs.promises.writeFile(keyPath, generated.toString('base64'), {
            encoding: 'utf8',
            mode: 0o600,
          });
          persistedMasterKey = generated;
          return persistedMasterKey;
        }
      }
    } catch {
      // ignore FS failure
    }

    return null;
  })().finally(() => {
    persistedMasterKeyPromise = null;
  });

  persistedMasterKeyPromise = task;
  return task;
}

function derivePrimaryEncryptionKey(env?: Env): Buffer {
  const envKeys = getEnvSecretKeys(env);
  if (envKeys.length > 0) {
    return envKeys[0];
  }
  if (persistedMasterKey) {
    return persistedMasterKey;
  }
  if (!ephemeralEncKey) {
    ephemeralEncKey = crypto.randomBytes(32);
    if (!warnedEphemeralKey) {
      warnedEphemeralKey = true;
      console.warn('[vps-shop] Using temporary in-memory encryption key; configure VPS_CREDENTIAL_SECRET or persistent DB.');
    }
  }
  return ephemeralEncKey;
}

function deriveCandidateDecryptionKeys(env?: Env): Buffer[] {
  const candidates: Buffer[] = [];
  const seen = new Set<string>();
  const push = (buf: Buffer | null) => {
    if (!buf) return;
    const hex = buf.toString('hex');
    if (!seen.has(hex)) {
      seen.add(hex);
      candidates.push(buf);
    }
  };
  for (const k of getEnvSecretKeys(env)) push(k);
  push(persistedMasterKey);
  push(ephemeralEncKey);
  return candidates;
}

function encryptSecret(plaintext: string, env?: Env): string {
  const key = derivePrimaryEncryptionKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptSecret(encoded: string | null | undefined, env?: Env): string {
  if (!encoded || typeof encoded !== 'string') return '';
  if (!encoded.startsWith('v1:')) return '';
  const parts = encoded.split(':');
  if (parts.length !== 4) return '';
  let iv: Buffer;
  let tag: Buffer;
  let data: Buffer;
  try {
    iv = Buffer.from(parts[1], 'base64');
    tag = Buffer.from(parts[2], 'base64');
    data = Buffer.from(parts[3], 'base64');
  } catch {
    return '';
  }
  const keys = deriveCandidateDecryptionKeys(env);
  for (const key of keys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const dec = Buffer.concat([decipher.update(data), decipher.final()]);
      return dec.toString('utf8');
    } catch {
      // try next candidate key
    }
  }
  return '';
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeUrl(raw: unknown, allowedHost?: string): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (allowedHost && parsed.hostname.toLowerCase() !== allowedHost.toLowerCase()) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function formatOsLabel(key: string): string {
  const map: Record<string, string> = {
    'ubuntu-26.04': 'Ubuntu 26.04 LTS',
    'ubuntu-24.04': 'Ubuntu 24.04 LTS',
    'ubuntu-22.04': 'Ubuntu 22.04 LTS',
    'debian-13': 'Debian 13',
    'debian-12': 'Debian 12',
    'almalinux-10': 'AlmaLinux 10',
    'almalinux-9': 'AlmaLinux 9',
    'rocky-10': 'Rocky Linux 10',
    'rocky-9': 'Rocky Linux 9',
  };
  if (map[key]) return map[key];
  return key
    .split('-')
    .map((p) => (p.length > 0 ? p[0].toUpperCase() + p.slice(1) : p))
    .join(' ');
}

function formatPlanDisplayName(plan: { vcpu: number; ram_mb: number; disk_gb: number }): string {
  const ramGb = plan.ram_mb >= 1024 ? `${Math.round((plan.ram_mb / 1024) * 10) / 10} GB` : `${plan.ram_mb} MB`;
  return `${plan.vcpu} vCPU · ${ramGb} · ${plan.disk_gb} GB`;
}

function computeSellPriceIdr(
  basePriceIdr: number,
  config: StoredVpsShopConfig,
  override?: VpsShopPlanOverride
): number {
  if (override?.customPriceIdr && Number.isFinite(override.customPriceIdr) && override.customPriceIdr >= 100) {
    return Math.round(override.customPriceIdr);
  }
  const pct = Number.isFinite(config.markupPercent) ? Math.max(0, config.markupPercent) : 0;
  const flat = Number.isFinite(config.markupFlatIdr) ? Math.max(0, config.markupFlatIdr) : 0;
  const raw = basePriceIdr * (1 + pct / 100) + flat;
  return Math.max(100, Math.ceil(raw / 100) * 100);
}

function normalizeConfig(raw: any): StoredVpsShopConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STORED_CONFIG };
  const allowedPeriods: number[] = Array.isArray(raw.allowedPeriods)
    ? Array.from(
        new Set<number>(
          raw.allowedPeriods
            .map((p: any) => Number(p))
            .filter((n: number) => VALID_PERIODS.includes(n))
        )
      ).sort((a, b) => a - b)
    : [...DEFAULT_STORED_CONFIG.allowedPeriods];

  const planOverrides: Record<string, VpsShopPlanOverride> = {};
  if (raw.planOverrides && typeof raw.planOverrides === 'object' && !Array.isArray(raw.planOverrides)) {
    for (const [key, val] of Object.entries(raw.planOverrides)) {
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(key) || !val || typeof val !== 'object') continue;
      const v = val as any;
      const customPrice =
        v.customPriceIdr === null || v.customPriceIdr === undefined || v.customPriceIdr === ''
          ? null
          : Number.isFinite(Number(v.customPriceIdr)) && Number(v.customPriceIdr) >= 100
            ? Math.round(Number(v.customPriceIdr))
            : null;
      const rawStockLimit = v.stockLimit;
      const stockLimit =
        rawStockLimit === null || rawStockLimit === undefined || rawStockLimit === ''
          ? null
          : Number.isFinite(Number(rawStockLimit)) && Number(rawStockLimit) >= 0
            ? Math.min(MAX_STOCK_LIMIT, Math.floor(Number(rawStockLimit)))
            : null;
      planOverrides[key] = {
        enabled: v.enabled !== false,
        customPriceIdr: customPrice,
        displayName: sanitizeText(v.displayName, 60) || null,
        badge: sanitizeText(v.badge, 24) || null,
        recommended: Boolean(v.recommended),
        stockLimit,
      };
    }
  }

  return {
    enabled: raw.enabled !== false,
    title: sanitizeText(raw.title, 80) || DEFAULT_STORED_CONFIG.title,
    subtitle: sanitizeText(raw.subtitle, 180) || DEFAULT_STORED_CONFIG.subtitle,
    supportNote: sanitizeText(raw.supportNote, 240) || DEFAULT_STORED_CONFIG.supportNote,
    markupPercent: Number.isFinite(Number(raw.markupPercent))
      ? Math.max(0, Math.min(500, Number(raw.markupPercent)))
      : DEFAULT_STORED_CONFIG.markupPercent,
    markupFlatIdr: Number.isFinite(Number(raw.markupFlatIdr))
      ? Math.max(0, Math.min(5_000_000, Math.round(Number(raw.markupFlatIdr))))
      : DEFAULT_STORED_CONFIG.markupFlatIdr,
    allowedPeriods: allowedPeriods.length > 0 ? allowedPeriods : [1],
    autoProvision: raw.autoProvision !== false,
    allowCustomTemplate: raw.allowCustomTemplate !== false,
    defaultLocation: sanitizeText(raw.defaultLocation, 20).toLowerCase(),
    defaultOs: (() => {
      const cleaned = sanitizeText(raw.defaultOs, 40).toLowerCase();
      return !cleaned || cleaned.startsWith('windows') ? 'ubuntu-24.04' : cleaned;
    })(),
    defaultTemplate: sanitizeText(raw.defaultTemplate, 40).toLowerCase(),
    planOverrides,
    tokenkodingApiKeyEnc: typeof raw.tokenkodingApiKeyEnc === 'string' ? raw.tokenkodingApiKeyEnc : null,
    payqrisApiKeyEnc: typeof raw.payqrisApiKeyEnc === 'string' ? raw.payqrisApiKeyEnc : null,
    payqrisWebhookSecretEnc: typeof raw.payqrisWebhookSecretEnc === 'string' ? raw.payqrisWebhookSecretEnc : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

async function resolveNodeStateFilePath(): Promise<string | null> {
  if (!isNodeRuntime()) return null;
  const fs = await getNodeBuiltin('fs');
  const path = await getNodeBuiltin('path');
  if (!fs || !path) return null;
  const baseDir = path.resolve(process.cwd(), 'data');
  try {
    await fs.promises.mkdir(baseDir, { recursive: true });
  } catch {
    return null;
  }
  return path.join(baseDir, 'vps-shop-state.json');
}

const VPS_ORDERS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS mfx_vps_shop_orders (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  user_email VARCHAR(191) NOT NULL DEFAULT '',
  user_name VARCHAR(120) NOT NULL DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'AWAITING_PAYMENT',
  vps_name VARCHAR(64) NOT NULL,
  plan_key VARCHAR(40) NOT NULL,
  payqris_invoice_id VARCHAR(128) NULL,
  order_json LONGTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_mfx_vps_orders_user_created (user_id, created_at),
  KEY idx_mfx_vps_orders_status (status),
  KEY idx_mfx_vps_orders_vps_name (vps_name),
  KEY idx_mfx_vps_orders_invoice (payqris_invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

function toMysqlDatetime(iso: string | null | undefined): string {
  const parsed = iso ? Date.parse(iso) : NaN;
  const d = Number.isFinite(parsed) ? new Date(parsed) : new Date();
  return d.toISOString().slice(0, 23).replace('T', ' ');
}

function parseStoredOrder(raw: unknown): StoredVpsShopOrder | null {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return null;
    const o = obj as Partial<StoredVpsShopOrder>;
    if (typeof o.id !== 'string' || !o.id || typeof o.userId !== 'string' || !o.userId) {
      return null;
    }
    return o as StoredVpsShopOrder;
  } catch {
    return null;
  }
}

async function readFallbackFileState(): Promise<VpsShopPersistedState | null> {
  try {
    const filePath = await resolveNodeStateFilePath();
    if (!filePath) return null;
    const fs = await getNodeBuiltin('fs');
    if (!fs) return null;
    const text = await fs.promises.readFile(filePath, 'utf8');
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') {
      return {
        config: normalizeConfig(parsed.config),
        orders: Array.isArray(parsed.orders)
          ? parsed.orders.map(parseStoredOrder).filter((o): o is StoredVpsShopOrder => Boolean(o)).slice(0, MAX_ORDERS_STORED)
          : [],
      };
    }
  } catch {
    // file does not exist yet
  }
  return null;
}

async function writeFallbackFileState(): Promise<void> {
  if (!isNodeRuntime()) return;
  const snapshot: VpsShopPersistedState = {
    config: memoryState.config,
    orders: memoryState.orders.slice(0, MAX_ORDERS_STORED),
  };
  const serialized = JSON.stringify(snapshot);
  fallbackWriteQueue = fallbackWriteQueue
    .then(async () => {
      try {
        const filePath = await resolveNodeStateFilePath();
        if (!filePath) return;
        const fs = await getNodeBuiltin('fs');
        if (!fs) return;
        const tmp = `${filePath}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tmp, serialized, 'utf8');
        await fs.promises.rename(tmp, filePath);
      } catch {
        // ignore ephemeral FS failure
      }
    })
    .catch(() => {});
  await fallbackWriteQueue;
}

async function ensureOrdersTableAndMigrate(pool: any): Promise<void> {
  if (!mysqlOrdersTableReady) {
    await pool.query(VPS_ORDERS_TABLE_SQL);
    mysqlOrdersTableReady = true;
  }
  if (legacyMigrationDone) return;
  if (legacyMigrationPromise) {
    await legacyMigrationPromise;
    return;
  }
  const task = (async () => {
    const legacyOrders: StoredVpsShopOrder[] = [];
    let legacyConfig: StoredVpsShopConfig | null = null;

    // 1. Read legacy single-blob JSON from mfx_app_settings (vps_shop_state_v1)
    try {
      const [rows] = await pool.query(
        `SELECT setting_value FROM mfx_app_settings WHERE setting_key = ? LIMIT 1`,
        [LEGACY_SETTINGS_DB_KEY]
      );
      if (Array.isArray(rows) && rows[0]) {
        const raw = (rows[0] as any).setting_value;
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed && typeof parsed === 'object') {
          if (parsed.config && typeof parsed.config === 'object') {
            legacyConfig = normalizeConfig(parsed.config);
          }
          if (Array.isArray(parsed.orders)) {
            for (const item of parsed.orders) {
              const o = parseStoredOrder(item);
              if (o) legacyOrders.push(o);
            }
          }
        }
      }
    } catch {
      // non-fatal during migration check
    }

    // 2. Also inspect local fallback file if present
    const fileState = await readFallbackFileState();
    if (fileState) {
      if (!legacyConfig && fileState.config?.updatedAt) {
        legacyConfig = fileState.config;
      }
      for (const o of fileState.orders) {
        legacyOrders.push(o);
      }
    }

    // 3. Seed config into CONFIG_DB_KEY only if it doesn't exist yet
    if (legacyConfig) {
      try {
        await pool.execute(
          `INSERT IGNORE INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
           VALUES (?, ?, ?, UTC_TIMESTAMP(3))`,
          [CONFIG_DB_KEY, JSON.stringify(legacyConfig), null]
        );
      } catch {
        // non-fatal
      }
    }

    // 4. Insert legacy orders safely with INSERT IGNORE (never overwrites newer DB rows)
    const seenIds = new Set<string>();
    for (const order of legacyOrders) {
      if (seenIds.has(order.id)) continue;
      seenIds.add(order.id);
      try {
        await pool.execute(
          `INSERT IGNORE INTO mfx_vps_shop_orders
             (id, user_id, user_email, user_name, status, vps_name, plan_key, payqris_invoice_id, order_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            order.id,
            order.userId,
            String(order.userEmail || '').slice(0, 191),
            String(order.userName || '').slice(0, 120),
            String(order.status || 'AWAITING_PAYMENT').slice(0, 32),
            String(order.vpsName || '').slice(0, 64),
            String(order.planKey || '').slice(0, 40),
            order.payqrisInvoiceId ? String(order.payqrisInvoiceId).slice(0, 128) : null,
            JSON.stringify(order),
            toMysqlDatetime(order.createdAt),
            toMysqlDatetime(order.updatedAt || order.createdAt),
          ]
        );
      } catch {
        // skip invalid legacy row
      }
    }

    legacyMigrationDone = true;
  })().finally(() => {
    legacyMigrationPromise = null;
  });
  legacyMigrationPromise = task;
  await task;
}

async function ensureStateLoaded(env?: Env, options: { force?: boolean } = {}): Promise<void> {
  const now = Date.now();
  const hasKey = Boolean(persistedMasterKey) || getEnvSecretKeys(env).length > 0;
  if (!options.force && configLoadedAtMs > 0 && now - configLoadedAtMs < CONFIG_CACHE_TTL_MS && hasKey) {
    return;
  }

  let loadedKeyFromMysql = false;
  try {
    const dbRes = await runMysqlOperation(env, async (pool) => {
      await ensureOrdersTableAndMigrate(pool);
      const [rows] = await pool.query(
        `SELECT setting_key, setting_value FROM mfx_app_settings WHERE setting_key IN (?, ?, ?)`,
        [CONFIG_DB_KEY, LEGACY_SETTINGS_DB_KEY, ENC_KEY_DB_KEY]
      );
      let primaryCfg: StoredVpsShopConfig | null = null;
      let legacyCfg: StoredVpsShopConfig | null = null;
      let encKey: Buffer | null = null;
      if (Array.isArray(rows)) {
        for (const row of rows as any[]) {
          const sk = String(row.setting_key || '');
          const raw = row.setting_value;
          if (sk === ENC_KEY_DB_KEY) {
            encKey = parseStoredMasterKey(raw);
            continue;
          }
          try {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (parsed && typeof parsed === 'object') {
              const cfgObj = parsed.config && typeof parsed.config === 'object' ? parsed.config : parsed;
              if (sk === CONFIG_DB_KEY) primaryCfg = normalizeConfig(cfgObj);
              else if (sk === LEGACY_SETTINGS_DB_KEY) legacyCfg = normalizeConfig(cfgObj);
            }
          } catch {
            // ignore malformed JSON row
          }
        }
      }
      return { config: primaryCfg || legacyCfg, encKey };
    });

    if (dbRes.usedMysql) {
      if (dbRes.value?.config) {
        memoryState.config = dbRes.value.config;
      }
      if (dbRes.value?.encKey) {
        persistedMasterKey = dbRes.value.encKey;
        loadedKeyFromMysql = true;
      }
      configLoadedAtMs = Date.now();
      if (!loadedKeyFromMysql && !persistedMasterKey) {
        await ensurePersistentEncKey(env);
      }
      return;
    }
  } catch {
    // Do NOT permanently latch configLoadedAtMs on transient MySQL errors
  }

  // Fallback to local JSON only when MySQL is unavailable/unconfigured
  if (configLoadedAtMs === 0) {
    const fileState = await readFallbackFileState();
    if (fileState) {
      memoryState.config = fileState.config;
      memoryState.orders = fileState.orders;
    }
  }
  if (!persistedMasterKey) {
    await ensurePersistentEncKey(env);
  }
}

async function saveConfigToStore(env: Env | undefined, next: StoredVpsShopConfig, updatedBy?: string | null): Promise<void> {
  memoryState.config = next;
  configLoadedAtMs = Date.now();
  const serialized = JSON.stringify(next);

  try {
    const dbRes = await runMysqlOperation(env, async (pool) => {
      await ensureOrdersTableAndMigrate(pool);
      await pool.execute(
        `INSERT INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
         VALUES (?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by), updated_at = UTC_TIMESTAMP(3)`,
        [CONFIG_DB_KEY, serialized, updatedBy || null]
      );
      return true;
    });
    if (dbRes.usedMysql) {
      return;
    }
  } catch (err) {
    if (isNodeRuntime()) {
      await writeFallbackFileState();
    }
    throw err;
  }

  await writeFallbackFileState();
}

function upsertMemoryOrder(order: StoredVpsShopOrder): void {
  const idx = memoryState.orders.findIndex((o) => o.id === order.id);
  if (idx >= 0) {
    memoryState.orders[idx] = order;
  } else {
    memoryState.orders.unshift(order);
    if (memoryState.orders.length > MAX_ORDERS_STORED) {
      memoryState.orders = memoryState.orders.slice(0, MAX_ORDERS_STORED);
    }
  }
}

async function persistOrder(order: StoredVpsShopOrder, env?: Env): Promise<void> {
  upsertMemoryOrder(order);
  const serialized = JSON.stringify(order);
  const createdAt = toMysqlDatetime(order.createdAt);
  const updatedAt = toMysqlDatetime(order.updatedAt || order.createdAt);

  try {
    const dbRes = await runMysqlOperation(env, async (pool) => {
      await ensureOrdersTableAndMigrate(pool);
      await pool.execute(
        `INSERT INTO mfx_vps_shop_orders
           (id, user_id, user_email, user_name, status, vps_name, plan_key, payqris_invoice_id, order_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           user_email = VALUES(user_email),
           user_name = VALUES(user_name),
           status = VALUES(status),
           vps_name = VALUES(vps_name),
           plan_key = VALUES(plan_key),
           payqris_invoice_id = VALUES(payqris_invoice_id),
           order_json = VALUES(order_json),
           updated_at = VALUES(updated_at)`,
        [
          order.id,
          order.userId,
          String(order.userEmail || '').slice(0, 191),
          String(order.userName || '').slice(0, 120),
          String(order.status || 'AWAITING_PAYMENT').slice(0, 32),
          String(order.vpsName || '').slice(0, 64),
          String(order.planKey || '').slice(0, 40),
          order.payqrisInvoiceId ? String(order.payqrisInvoiceId).slice(0, 128) : null,
          serialized,
          createdAt,
          updatedAt,
        ]
      );
      return true;
    });
    if (dbRes.usedMysql) {
      return;
    }
  } catch (err) {
    // Keep in-memory & fallback copy as emergency safety net, but bubble DB write error to callers that care
    await writeFallbackFileState();
    throw err;
  }

  await writeFallbackFileState();
}

async function listOrdersByUserFromDb(userId: string, env?: Env): Promise<StoredVpsShopOrder[]> {
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT order_json FROM mfx_vps_shop_orders
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, MAX_USER_ORDERS_RETURNED]
    );
    const parsed: StoredVpsShopOrder[] = [];
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const o = parseStoredOrder((r as any).order_json);
        if (o) parsed.push(o);
      }
    }
    return parsed;
  });

  if (dbRes.usedMysql) {
    return dbRes.value;
  }

  const fileState = await readFallbackFileState();
  const source = fileState ? fileState.orders : memoryState.orders;
  return source
    .filter((o) => o.userId === userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_USER_ORDERS_RETURNED);
}

async function listAllOrdersFromDb(env?: Env): Promise<StoredVpsShopOrder[]> {
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT order_json FROM mfx_vps_shop_orders
       ORDER BY created_at DESC
       LIMIT ?`,
      [MAX_ORDERS_STORED]
    );
    const parsed: StoredVpsShopOrder[] = [];
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const o = parseStoredOrder((r as any).order_json);
        if (o) parsed.push(o);
      }
    }
    return parsed;
  });

  if (dbRes.usedMysql) {
    return dbRes.value;
  }

  const fileState = await readFallbackFileState();
  const source = fileState ? fileState.orders : memoryState.orders;
  return [...source]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_ORDERS_STORED);
}

async function findOrderByIdFromDb(orderId: string, env?: Env): Promise<StoredVpsShopOrder | null> {
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT order_json FROM mfx_vps_shop_orders WHERE id = ? LIMIT 1`,
      [orderId]
    );
    if (Array.isArray(rows) && rows[0]) {
      return parseStoredOrder((rows[0] as any).order_json);
    }
    return null;
  });

  if (dbRes.usedMysql) {
    return dbRes.value;
  }

  const fileState = await readFallbackFileState();
  const source = fileState ? fileState.orders : memoryState.orders;
  return source.find((o) => o.id === orderId) || null;
}

async function findOrderByInvoiceIdFromDb(invoiceId: string, env?: Env): Promise<StoredVpsShopOrder | null> {
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT order_json FROM mfx_vps_shop_orders WHERE payqris_invoice_id = ? LIMIT 1`,
      [invoiceId]
    );
    if (Array.isArray(rows) && rows[0]) {
      return parseStoredOrder((rows[0] as any).order_json);
    }
    return null;
  });

  if (dbRes.usedMysql) {
    return dbRes.value;
  }

  const fileState = await readFallbackFileState();
  const source = fileState ? fileState.orders : memoryState.orders;
  return source.find((o) => o.payqrisInvoiceId === invoiceId) || null;
}

async function fetchActiveVpsNamesFromDb(env?: Env): Promise<Set<string>> {
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT vps_name FROM mfx_vps_shop_orders
       WHERE status NOT IN ('CANCELLED', 'EXPIRED', 'FAILED')`
    );
    const set = new Set<string>();
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const name = String((r as any).vps_name || '').trim().toLowerCase();
        if (name) set.add(name);
      }
    }
    return set;
  });

  if (dbRes.usedMysql) {
    return dbRes.value;
  }

  const set = new Set<string>();
  const fileState = await readFallbackFileState();
  const source = fileState ? fileState.orders : memoryState.orders;
  for (const o of source) {
    if (o.status !== 'CANCELLED' && o.status !== 'EXPIRED' && o.status !== 'FAILED') {
      set.add(o.vpsName.toLowerCase());
    }
  }
  return set;
}

async function isVpsNameTakenInDb(name: string, env?: Env): Promise<boolean> {
  const target = name.trim().toLowerCase();
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT id FROM mfx_vps_shop_orders
       WHERE vps_name = ? AND status NOT IN ('CANCELLED', 'EXPIRED', 'FAILED')
       LIMIT 1`,
      [target]
    );
    return Array.isArray(rows) && rows.length > 0;
  });
  if (dbRes.usedMysql) {
    return dbRes.value;
  }
  const names = await fetchActiveVpsNamesFromDb(env);
  return names.has(target);
}

function isOrderConsumingStock(
  status: string,
  paymentExpiredAt: string | null | undefined,
  nowMs: number
): boolean {
  if (status === 'CANCELLED' || status === 'EXPIRED' || status === 'FAILED') {
    return false;
  }
  if (status === 'AWAITING_PAYMENT' && paymentExpiredAt) {
    const expMs = Date.parse(paymentExpiredAt);
    if (Number.isFinite(expMs) && expMs + PENDING_EXPIRY_GRACE_MS < nowMs) {
      return false;
    }
  }
  return true;
}

async function countStockUsedByPlanFromDb(env?: Env): Promise<Record<string, number>> {
  const nowMs = Date.now();
  const dbRes = await runMysqlOperation(env, async (pool) => {
    await ensureOrdersTableAndMigrate(pool);
    const [rows] = await pool.query(
      `SELECT plan_key, status,
              CASE WHEN status = 'AWAITING_PAYMENT' THEN order_json ELSE NULL END AS pending_json
       FROM mfx_vps_shop_orders
       WHERE status NOT IN ('CANCELLED', 'EXPIRED', 'FAILED')`
    );
    const counts: Record<string, number> = {};
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const row = r as any;
        const planKey = String(row.plan_key || '').trim().toLowerCase();
        if (!planKey) continue;
        const status = String(row.status || '').trim().toUpperCase();
        let paymentExpiredAt: string | null = null;
        if (status === 'AWAITING_PAYMENT' && row.pending_json) {
          const parsed = parseStoredOrder(row.pending_json);
          paymentExpiredAt = parsed?.paymentExpiredAt || null;
        }
        if (!isOrderConsumingStock(status, paymentExpiredAt, nowMs)) continue;
        counts[planKey] = (counts[planKey] || 0) + 1;
      }
    }
    return counts;
  });

  if (dbRes.usedMysql) {
    return dbRes.value;
  }

  const counts: Record<string, number> = {};
  const fileState = await readFallbackFileState();
  const source = fileState ? fileState.orders : memoryState.orders;
  for (const o of source) {
    const planKey = String(o.planKey || '').trim().toLowerCase();
    if (!planKey) continue;
    if (!isOrderConsumingStock(o.status, o.paymentExpiredAt, nowMs)) continue;
    counts[planKey] = (counts[planKey] || 0) + 1;
  }
  return counts;
}

function resolveSecret(
  encrypted: string | null,
  envName: string,
  env?: Env
): { value: string; source: 'admin' | 'env' | 'none' } {
  const fromAdmin = decryptSecret(encrypted, env).trim();
  if (fromAdmin) return { value: fromAdmin, source: 'admin' };
  const fromEnv = getEnvVar(envName, env);
  if (fromEnv) return { value: fromEnv, source: 'env' };
  return { value: '', source: 'none' };
}

function getEffectiveTokenKodingKey(env?: Env) {
  return resolveSecret(memoryState.config.tokenkodingApiKeyEnc, 'TOKENKODING_API_KEY', env);
}

function getEffectivePayqrisKey(env?: Env) {
  return resolveSecret(memoryState.config.payqrisApiKeyEnc, 'PAYQRIS_API_KEY', env);
}

export async function getEffectivePayqrisApiKey(env?: Env): Promise<string> {
  await ensureStateLoaded(env);
  return resolveSecret(memoryState.config.payqrisApiKeyEnc, 'PAYQRIS_API_KEY', env).value;
}

export async function getEffectivePayqrisWebhookSecret(env?: Env): Promise<string> {
  await ensureStateLoaded(env);
  return resolveSecret(memoryState.config.payqrisWebhookSecretEnc, 'PAYQRIS_WEBHOOK_SECRET', env).value;
}

function resolveCallbackOrigin(req: Request, url: URL, env?: Env): string | null {
  const candidates = [
    getEnvVar('APP_URL', env),
    getEnvVar('PUBLIC_APP_URL', env),
    getEnvVar('VITE_APP_URL', env),
    url.origin,
  ];
  const forwardedHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(',')[0]?.trim();
  const forwardedProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0]?.trim() || 'https';
  if (forwardedHost) {
    candidates.push(`${forwardedProto}://${forwardedHost}`);
  }
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      if (parsed.protocol !== 'https:') continue;
      const h = parsed.hostname.toLowerCase();
      if (!h || h === 'localhost' || h === '0.0.0.0' || h.startsWith('127.') || h.startsWith('10.') || h.startsWith('192.168.')) {
        continue;
      }
      return parsed.origin;
    } catch {
      continue;
    }
  }
  return null;
}

function buildPublicConfig(env?: Env): VpsShopPublicConfig {
  const cfg = memoryState.config;
  const tk = getEffectiveTokenKodingKey(env);
  const pq = getEffectivePayqrisKey(env);
  const wh = resolveSecret(cfg.payqrisWebhookSecretEnc, 'PAYQRIS_WEBHOOK_SECRET', env);
  return {
    enabled: cfg.enabled,
    title: cfg.title,
    subtitle: cfg.subtitle,
    supportNote: cfg.supportNote,
    markupPercent: cfg.markupPercent,
    markupFlatIdr: cfg.markupFlatIdr,
    allowedPeriods: cfg.allowedPeriods,
    autoProvision: cfg.autoProvision,
    allowCustomTemplate: cfg.allowCustomTemplate,
    defaultLocation: cfg.defaultLocation,
    defaultOs: cfg.defaultOs,
    defaultTemplate: cfg.defaultTemplate,
    planOverrides: cfg.planOverrides,
    qrisReady: Boolean(pq.value),
    tokenkodingReady: Boolean(tk.value),
    webhookConfigured: Boolean(wh.value),
  };
}

function buildAdminConfig(req: Request, url: URL, env?: Env): VpsShopAdminConfig {
  const cfg = memoryState.config;
  const tk = getEffectiveTokenKodingKey(env);
  const pq = getEffectivePayqrisKey(env);
  const wh = resolveSecret(cfg.payqrisWebhookSecretEnc, 'PAYQRIS_WEBHOOK_SECRET', env);
  const origin = resolveCallbackOrigin(req, url, env) || url.origin;
  return {
    enabled: cfg.enabled,
    title: cfg.title,
    subtitle: cfg.subtitle,
    supportNote: cfg.supportNote,
    markupPercent: cfg.markupPercent,
    markupFlatIdr: cfg.markupFlatIdr,
    allowedPeriods: cfg.allowedPeriods,
    autoProvision: cfg.autoProvision,
    allowCustomTemplate: cfg.allowCustomTemplate,
    defaultLocation: cfg.defaultLocation,
    defaultOs: cfg.defaultOs,
    defaultTemplate: cfg.defaultTemplate,
    planOverrides: cfg.planOverrides,
    hasTokenkodingApiKey: Boolean(tk.value),
    hasPayqrisApiKey: Boolean(pq.value),
    hasPayqrisWebhookSecret: Boolean(wh.value),
    webhookUrlHint: `${origin}/api/payqris/webhook`,
    updatedAt: cfg.updatedAt,
  };
}

function serializeOrderForClient(order: StoredVpsShopOrder, env?: Env): VpsShopOrder {
  const { passwordEnc, merchantReferenceId: _m, ...publicOrder } = order;
  const needsPasswordReset =
    (order.status === 'PAID' || order.status === 'PROVISION_FAILED') &&
    !order.vps?.vpsId &&
    !decryptSecret(passwordEnc, env);
  return {
    ...publicOrder,
    hasSavedPassword: Boolean(passwordEnc),
    needsPasswordReset,
  };
}

function mapTokenKodingVpsObject(raw: any): VpsConnectionDetails | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const ports: number[] = Array.isArray(raw.ports)
    ? raw.ports.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
    : [];
  const dedicatedIpv4: string[] = Array.isArray(raw.ipv4?.addresses)
    ? raw.ipv4.addresses
        .map((a: any) => (typeof a === 'string' ? a : typeof a?.ip === 'string' ? a.ip : ''))
        .filter((ip: string) => Boolean(ip))
    : [];
  // Intentionally omit wholesale `price_idr`, reseller balance, and billing details.
  return {
    vpsId: String(raw.id),
    vpsStatus: String(raw.status || 'preparing'),
    pausedReason: typeof raw.paused_reason === 'string' ? raw.paused_reason : null,
    publicIp: typeof raw.public_ip === 'string' ? raw.public_ip : null,
    publicIpv6: typeof raw.public_ipv6 === 'string' ? raw.public_ipv6 : null,
    location: typeof raw.location === 'string' ? raw.location : null,
    region: typeof raw.region === 'string' ? raw.region : null,
    sshPort: Number.isFinite(Number(raw.ssh_port)) ? Number(raw.ssh_port) : null,
    ports,
    sharedPorts:
      typeof raw.shared_ports === 'boolean'
        ? raw.shared_ports
        : dedicatedIpv4.length > 0
          ? false
          : undefined,
    dedicatedIpv4: dedicatedIpv4.length > 0 ? dedicatedIpv4 : undefined,
    sshCommand: typeof raw.ssh_command === 'string' ? raw.ssh_command : null,
    sshCommandIpv6: typeof raw.ssh_command_ipv6 === 'string' ? raw.ssh_command_ipv6 : null,
    loginUser: typeof raw.login_user === 'string' ? raw.login_user : null,
    panelUrl: sanitizeUrl(raw.panel_url) || null,
    setupStatus: typeof raw.setup_status === 'string' ? raw.setup_status : null,
    lastError: typeof raw.last_error === 'string' ? raw.last_error : null,
    readyAt: typeof raw.ready_at === 'string' ? raw.ready_at : null,
    currentPeriodEnd:
      typeof raw.subscription?.current_period_end === 'string'
        ? raw.subscription.current_period_end
        : null,
    privateNetwork: typeof raw.private_network === 'boolean' ? raw.private_network : undefined,
    privateIp: typeof raw.private_ip === 'string' ? raw.private_ip : null,
    extraDiskGb: Number.isFinite(Number(raw.extra_disk_gb)) ? Number(raw.extra_disk_gb) : undefined,
    totalDiskGb: Number.isFinite(Number(raw.total_disk_gb)) ? Number(raw.total_disk_gb) : undefined,
    template: typeof raw.template === 'string' ? raw.template : null,
    deleteAfter: typeof raw.delete_after === 'string' ? raw.delete_after : null,
    osFamily: typeof raw.os_family === 'string' ? raw.os_family : null,
  };
}

async function fetchTokenKodingCatalog(forceRefresh = false): Promise<{
  data: RawTokenKodingCatalog;
  warning: string | null;
}> {
  if (
    !forceRefresh &&
    catalogCache &&
    Date.now() - catalogCache.fetchedAtMs < CATALOG_CACHE_TTL_MS
  ) {
    return { data: catalogCache.data, warning: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOKENKODING_TIMEOUT_MS);
  try {
    const res = await fetch(`${TOKENKODING_API_BASE}/public`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MasterFX-VPS-Shop/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as RawTokenKodingCatalog;
    if (!json || typeof json !== 'object' || !Array.isArray(json.plans)) {
      throw new Error('Respons katalog tidak valid.');
    }
    catalogCache = { data: json, fetchedAtMs: Date.now() };
    return { data: json, warning: null };
  } catch (err: any) {
    if (catalogCache) {
      return {
        data: catalogCache.data,
        warning: 'Menampilkan katalog tersimpan sementara karena server provider lambat merespons.',
      };
    }
    throw new Error(`Gagal memuat katalog VPS: ${err?.message || 'Koneksi gagal'}`);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPayqrisJson(
  endpointUrl: string,
  options: { method: 'GET' | 'POST'; apiKey: string; idempotencyKey?: string; body?: unknown }
): Promise<{ status: number; json: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PAYQRIS_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${options.apiKey}`,
      'X-API-Key': options.apiKey,
      'User-Agent': 'MasterFX-VPS-Shop/1.0',
    };
    if (options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }
    let bodyStr: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(options.body);
    }
    const res = await fetch(endpointUrl, {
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
      json = null;
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

function normalizePayqrisStatus(raw: unknown): 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED' | 'FAILED' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PAID' || s === 'SETTLED' || s === 'SUCCESS') return 'PAID';
  if (s === 'EXPIRED') return 'EXPIRED';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'CANCELLED';
  if (s === 'FAILED') return 'FAILED';
  return 'PENDING';
}

function validateVpsPassword(password: string): string | null {
  if (!password || typeof password !== 'string') {
    return 'Password VPS wajib diisi.';
  }
  if (password.length > 128) {
    return 'Password VPS maksimal 128 karakter.';
  }
  if (password.length < 8) {
    return 'Password Linux minimal 8 karakter.';
  }
  return null;
}

async function provisionOrderOnTokenKoding(
  order: StoredVpsShopOrder,
  env?: Env,
  overridePassword?: string
): Promise<StoredVpsShopOrder> {
  const existing = inFlightProvision.get(order.id);
  if (existing) return existing;

  const task = (async (): Promise<StoredVpsShopOrder> => {
    if (order.vps?.vpsId && (order.status === 'PREPARING' || order.status === 'RUNNING')) {
      return order;
    }

    const tk = getEffectiveTokenKodingKey(env);
    if (!tk.value) {
      order.status = 'PROVISION_FAILED';
      order.provisionError = 'Layanan penyedia VPS belum dikonfigurasi di server.';
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
      return order;
    }

    let password = '';
    if (typeof overridePassword === 'string' && overridePassword.length > 0) {
      const pwErr = validateVpsPassword(overridePassword);
      if (pwErr) {
        order.status = 'PROVISION_FAILED';
        order.provisionError = pwErr;
        order.updatedAt = new Date().toISOString();
        await persistOrder(order, env).catch(() => {});
        return order;
      }
      await ensurePersistentEncKey(env);
      password = overridePassword;
      order.passwordEnc = encryptSecret(overridePassword, env);
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
    } else {
      password = decryptSecret(order.passwordEnc, env);
    }

    if (!password) {
      order.status = 'PROVISION_FAILED';
      order.provisionError =
        'Password root pesanan perlu diisi ulang agar VPS dapat segera dibuat (tanpa membayar lagi).';
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
      return order;
    }

    order.status = 'PROVISIONING';
    order.provisionAttempts += 1;
    order.provisionError = null;
    order.updatedAt = new Date().toISOString();
    await persistOrder(order, env).catch(() => {});

    const payload: Record<string, unknown> = {
      name: order.vpsName,
      plan: order.planKey,
      os: order.osKey,
      password,
      periods: order.periods,
    };
    if (order.locationKey) {
      payload.location = order.locationKey;
    }
    if (order.templateKey) {
      payload.template = order.templateKey;
      payload.template_agreed = true;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TOKENKODING_CREATE_TIMEOUT_MS);
    try {
      const res = await fetch(TOKENKODING_API_BASE, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tk.value}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Idempotency-Key': `mfx-vps-${order.id}`,
          'User-Agent': 'MasterFX-VPS-Shop/1.0',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }

      if (res.status === 200 || res.status === 201) {
        const vpsObj = mapTokenKodingVpsObject(json?.data || json);
        if (vpsObj) {
          order.vps = vpsObj;
          order.status = vpsObj.vpsStatus === 'running' ? 'RUNNING' : 'PREPARING';
          order.provisionError = null;
        } else {
          order.status = 'PROVISION_FAILED';
          order.provisionError = 'Respons pembuatan VPS dari provider tidak lengkap.';
        }
      } else if (
        res.status === 409 &&
        (json?.error?.code === 'idempotency_in_progress' || json?.code === 'idempotency_in_progress')
      ) {
        order.status = 'PROVISIONING';
        order.provisionError = 'Pembuatan VPS sedang diproses oleh provider. Coba segarkan beberapa saat lagi.';
      } else {
        const errObj = json?.error && typeof json.error === 'object' ? json.error : null;
        const code = String(
          errObj?.code || json?.code || (typeof json?.error === 'string' ? json.error : '')
        ).trim();
        const msgMap: Record<string, string> = {
          insufficient_balance: 'Saldo penyedia VPS tidak mencukupi. Hubungi admin untuk memproses ulang.',
          out_of_stock: 'Stok paket VPS sedang habis di provider. Hubungi admin.',
          ipv4_out_of_stock: 'Stok IPv4 dedicated habis di lokasi ini.',
          insufficient_scope: 'Konfigurasi API penyedia VPS tidak memiliki izin yang dibutuhkan.',
          agent_key_mcp_only: 'API Key yang dipakai adalah key MCP, bukan REST API Key.',
          vps_create_failed: 'Pembuatan VM gagal di provider (saldo tidak terpotong). Admin dapat mencoba ulang.',
        };
        const rawCandidate =
          typeof errObj?.message === 'string'
            ? errObj.message
            : typeof json?.message === 'string'
              ? json.message
              : typeof json?.error === 'string'
                ? json.error
                : '';
        order.status = 'PROVISION_FAILED';
        order.provisionError =
          msgMap[code] || sanitizeText(rawCandidate, 240) || `Provider mengembalikan HTTP ${res.status}.`;
      }
    } catch (err: any) {
      order.status = 'PROVISION_FAILED';
      order.provisionError =
        err?.name === 'AbortError'
          ? 'Permintaan pembuatan VPS melebihi batas waktu. Tekan "Coba Buat Ulang" (aman dengan Idempotency-Key).'
          : `Gagal menghubungi penyedia VPS: ${sanitizeText(err?.message, 160)}`;
    } finally {
      clearTimeout(timer);
    }

    order.updatedAt = new Date().toISOString();
    await persistOrder(order, env).catch(() => {});
    return order;
  })().finally(() => {
    inFlightProvision.delete(order.id);
  });

  inFlightProvision.set(order.id, task);
  return task;
}

async function refreshTokenKodingVpsDetails(
  order: StoredVpsShopOrder,
  env?: Env
): Promise<StoredVpsShopOrder> {
  if (!order.vps?.vpsId) return order;
  const tk = getEffectiveTokenKodingKey(env);
  if (!tk.value) return order;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOKENKODING_TIMEOUT_MS);
  try {
    const res = await fetch(`${TOKENKODING_API_BASE}/${encodeURIComponent(order.vps.vpsId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tk.value}`,
        Accept: 'application/json',
        'User-Agent': 'MasterFX-VPS-Shop/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) return order;
    const json = await res.json().catch(() => null);
    const vpsObj = mapTokenKodingVpsObject(json?.data || json);
    if (vpsObj) {
      order.vps = vpsObj;
      if (vpsObj.vpsStatus === 'running') {
        order.status = 'RUNNING';
      } else if (vpsObj.vpsStatus === 'preparing' || vpsObj.vpsStatus === 'creating') {
        order.status = 'PREPARING';
      } else if (vpsObj.vpsStatus === 'error') {
        order.status = 'PROVISION_FAILED';
        order.provisionError = vpsObj.lastError || 'VPS mengalami error di provider.';
      }
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
    }
  } catch {
    // keep existing details on transient error
  } finally {
    clearTimeout(timer);
  }
  return order;
}

async function syncOrderPaymentStatus(
  order: StoredVpsShopOrder,
  env?: Env
): Promise<StoredVpsShopOrder> {
  if (order.status !== 'AWAITING_PAYMENT' || !order.payqrisInvoiceId) {
    return order;
  }
  const pq = getEffectivePayqrisKey(env);
  if (!pq.value) return order;

  try {
    const { status, json } = await fetchPayqrisJson(
      `${PAYQRIS_API_BASE}/invoices/${encodeURIComponent(order.payqrisInvoiceId)}`,
      { method: 'GET', apiKey: pq.value }
    );
    if (status < 200 || status >= 300 || !json?.success || !json?.data) {
      return order;
    }
    const nextPayStatus = normalizePayqrisStatus(json.data.status);
    if (nextPayStatus === 'PAID') {
      order.status = 'PAID';
      order.paidAt = typeof json.data.paid_at === 'string' ? json.data.paid_at : new Date().toISOString();
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
      if (memoryState.config.autoProvision) {
        await provisionOrderOnTokenKoding(order, env);
      }
    } else if (nextPayStatus === 'EXPIRED') {
      order.status = 'EXPIRED';
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
    } else if (nextPayStatus === 'CANCELLED') {
      order.status = 'CANCELLED';
      order.cancelledAt =
        typeof json.data.cancelled_at === 'string' ? json.data.cancelled_at : new Date().toISOString();
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
    } else if (nextPayStatus === 'FAILED') {
      order.status = 'FAILED';
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
    }
  } catch {
    // ignore transient upstream failure
  }
  return order;
}

/**
 * Called by payqris webhook handler whenever PayQRIS sends a verified event.
 */
export async function handleVpsShopPaymentWebhookUpdate(
  invoiceId: string,
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED' | 'FAILED',
  env?: Env
): Promise<boolean> {
  if (!invoiceId) return false;
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByInvoiceIdFromDb(invoiceId, env);
  } catch {
    return false;
  }
  if (!order) return false;

  if (status === 'PAID' && order.status === 'AWAITING_PAYMENT') {
    order.status = 'PAID';
    order.paidAt = new Date().toISOString();
    order.updatedAt = new Date().toISOString();
    await persistOrder(order, env);
    if (memoryState.config.autoProvision) {
      await provisionOrderOnTokenKoding(order, env);
    }
    return true;
  }
  if (order.status === 'AWAITING_PAYMENT' && (status === 'EXPIRED' || status === 'CANCELLED' || status === 'FAILED')) {
    order.status = status;
    if (status === 'CANCELLED') order.cancelledAt = new Date().toISOString();
    order.updatedAt = new Date().toISOString();
    await persistOrder(order, env);
    return true;
  }
  return false;
}

async function requireAdmin(
  req: Request,
  env: Env | undefined,
  requireFull = false
): Promise<{ user: AuthUser } | Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Akses ditolak. Silakan masuk terlebih dahulu.', 401);
  }
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && !isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  if (!isAdminRole(auth.user.role)) {
    return shopError(req, 'Akses khusus Administrator.', 403);
  }
  if (requireFull && !isFullAdminRole(auth.user.role)) {
    return shopError(req, 'Aksi ini hanya dapat dilakukan oleh Admin.', 403);
  }
  return { user: auth.user };
}

function buildCatalogResponse(
  raw: RawTokenKodingCatalog,
  env: Env | undefined,
  options: {
    includeDisabledPlans: boolean;
    warning: string | null;
    stockUsedByPlan?: Record<string, number>;
  }
): VpsShopCatalogResponse {
  const cfg = memoryState.config;
  const stockUsedByPlan = options.stockUsedByPlan || {};
  const rawPlans = Array.isArray(raw.plans) ? raw.plans : [];
  const plans: VpsCatalogPlan[] = rawPlans
    .filter((p) => p.os_family !== 'windows')
    .map((p) => {
      const ov = cfg.planOverrides[p.key];
      const enabled = ov ? ov.enabled !== false : true;
      const sellPriceIdr = computeSellPriceIdr(Number(p.price_idr || 0), cfg, ov);
      const stockLimit =
        typeof ov?.stockLimit === 'number' && Number.isFinite(ov.stockLimit) && ov.stockLimit >= 0
          ? Math.floor(ov.stockLimit)
          : null;
      const stockUsed = stockUsedByPlan[String(p.key || '').trim().toLowerCase()] || 0;
      const stockRemaining = stockLimit === null ? null : Math.max(0, stockLimit - stockUsed);
      const providerAvailable = p.available !== false;
      const outOfStock = !providerAvailable || (stockRemaining !== null && stockRemaining <= 0);
      return {
        key: p.key,
        displayName: ov?.displayName || formatPlanDisplayName(p),
        vcpu: Number(p.vcpu || 1),
        ramMb: Number(p.ram_mb || 1024),
        diskGb: Number(p.disk_gb || 10),
        osFamily: 'linux' as const,
        available: !outOfStock,
        ipv4Included: Boolean(p.ipv4_included),
        ipv4Max: Number(p.ipv4_max || 1),
        backupIdr: Number(p.backup_idr || 0),
        basePriceIdr: Number(p.price_idr || 0),
        sellPriceIdr,
        enabled,
        badge: ov?.badge || null,
        recommended: Boolean(ov?.recommended),
        customPriceIdr: ov?.customPriceIdr ?? null,
        stockLimit,
        stockUsed,
        stockRemaining,
        outOfStock,
      };
    })
    .filter((p) => options.includeDisabledPlans || p.enabled);

  const osList: VpsCatalogOs[] = (
    Array.isArray(raw.os_list) && raw.os_list.length > 0
      ? raw.os_list
      : (raw.os || []).map((k) => ({
          key: k,
          family: k.startsWith('windows') ? 'windows' : 'linux',
        }))
  )
    .filter((o) => o.family !== 'windows' && !o.key.startsWith('windows'))
    .map((o) => ({
      key: o.key,
      family: 'linux' as const,
      label: formatOsLabel(o.key),
    }));

  const locations: VpsCatalogLocation[] = (Array.isArray(raw.locations) ? raw.locations : []).map((l) => ({
    key: l.key,
    name: l.name || l.city || l.key.toUpperCase(),
    city: l.city || l.name || l.key.toUpperCase(),
    countryCode: l.country_code || '',
    available: l.available !== false,
    ipv6: Boolean(l.ipv6),
    ipv4Dedicated: Boolean(l.ipv4_dedicated),
  }));

  const templates: VpsCatalogTemplate[] = (Array.isArray(raw.templates) ? raw.templates : [])
    .filter((t) => options.includeDisabledPlans || (cfg.allowCustomTemplate && !t.requires_ipv4))
    .map((t) => ({
      key: t.key,
      label: t.label || t.key,
      description: t.description || '',
      minRamMb: Number(t.min_ram_mb || 512),
      minDiskGb: Number(t.min_disk_gb || 10),
      os: Array.isArray(t.os) ? t.os : [],
      requiresIpv4: Boolean(t.requires_ipv4),
      requiresAgreementLabel: t.requires_agreement?.label || null,
      requiresAgreementUrl: sanitizeUrl(t.requires_agreement?.url) || null,
    }));

  return {
    config: buildPublicConfig(env),
    catalogEnabled: raw.enabled !== false,
    periodDays: Number(raw.period_days || 30),
    portsPerVps: Number(raw.ports_per_vps || 20),
    graceDays: Number(raw.grace_days || 3),
    endedDeleteDays: Number(raw.ended_delete_days || 3),
    plans,
    osList,
    locations,
    templates,
    fetchedAt: new Date(catalogCache?.fetchedAtMs || Date.now()).toISOString(),
    warning: options.warning,
  };
}

// ==================== PUBLIC / USER HANDLERS ====================

// GET /api/vps-shop/catalog
export async function handleVpsShopCatalog(req: Request, url: URL, env?: Env): Promise<Response> {
  await ensureStateLoaded(env);
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const includeAll = url.searchParams.get('includeAll') === '1';
  let allowIncludeAll = false;
  if (includeAll) {
    const { auth } = await getAuthenticatedUserDetailed(req, env);
    allowIncludeAll = Boolean(auth && isAdminRole(auth.user.role));
  }

  try {
    const [{ data, warning }, stockUsedByPlan] = await Promise.all([
      fetchTokenKodingCatalog(forceRefresh),
      countStockUsedByPlanFromDb(env).catch(() => ({} as Record<string, number>)),
    ]);
    const catalog = buildCatalogResponse(data, env, {
      includeDisabledPlans: allowIncludeAll,
      warning,
      stockUsedByPlan,
    });
    return shopJson(req, { status: 'success', data: catalog });
  } catch (err: any) {
    return shopError(req, err?.message || 'Gagal memuat katalog VPS.', 502);
  }
}

function buildVpsNameSlug(username?: string | null, fallback?: string | null): string {
  const raw = String(username || fallback || '').trim().toLowerCase();
  let slug = raw
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  if (!slug) return 'mfx-vps';
  if (slug.length < 3) {
    slug = `${slug}-vps`.slice(0, 32).replace(/-+$/g, '');
  }
  return slug;
}

function recommendVpsNames(baseSlug: string, usedNames: Set<string>, count = 3): {
  baseName: string;
  suggestedName: string;
  isBaseTaken: boolean;
  suggestions: string[];
} {
  const base = buildVpsNameSlug(baseSlug);
  if (!usedNames.has(base)) {
    return { baseName: base, suggestedName: base, isBaseTaken: false, suggestions: [] };
  }
  const suggestions: string[] = [];
  for (let i = 2; i <= 99 && suggestions.length < count; i += 1) {
    const suffix = `-${i}`;
    const trimmedBase = base.slice(0, Math.max(1, 32 - suffix.length)).replace(/-+$/g, '');
    const candidate = `${trimmedBase}${suffix}`;
    if (VPS_NAME_RE.test(candidate) && !usedNames.has(candidate) && !suggestions.includes(candidate)) {
      suggestions.push(candidate);
    }
  }
  const suggestedName = suggestions[0] || `${base.slice(0, 26).replace(/-+$/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
  return { baseName: base, suggestedName, isBaseTaken: true, suggestions };
}

// GET /api/vps-shop/suggest-name
export async function handleVpsShopSuggestName(req: Request, env?: Env): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  try {
    await ensureStateLoaded(env);
    const usedNames = await fetchActiveVpsNamesFromDb(env);
    const base = buildVpsNameSlug(
      auth.user.username,
      auth.user.fullName || auth.user.email?.split('@')[0]
    );
    const rec = recommendVpsNames(base, usedNames, 3);
    return shopJson(req, { status: 'success', data: rec });
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
}

// GET /api/vps-shop/orders
export async function handleVpsShopListOrders(req: Request, env?: Env): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu untuk melihat pesanan VPS.', 401);
  }
  try {
    await ensureStateLoaded(env);
    const mine = (await listOrdersByUserFromDb(auth.user.id, env)).map((o) =>
      serializeOrderForClient(o, env)
    );
    return shopJson(req, { status: 'success', data: { orders: mine } });
  } catch {
    return shopError(req, 'Gagal memuat pesanan VPS dari database. Silakan coba lagi.', 503);
  }
}

// POST /api/vps-shop/orders
export async function handleVpsShopCreateOrder(req: Request, url: URL, env?: Env): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu untuk membeli VPS.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  await ensureStateLoaded(env);
  const cfg = memoryState.config;

  if (!cfg.enabled) {
    return shopError(req, 'Layanan pembelian VPS sedang dinonaktifkan sementara oleh Admin.', 503);
  }
  const pq = getEffectivePayqrisKey(env);
  if (!pq.value) {
    return shopError(req, 'Pembayaran QRIS belum aktif di server. Silakan hubungi Admin.', 503);
  }
  const tk = getEffectiveTokenKodingKey(env);
  if (!tk.value) {
    return shopError(req, 'Layanan penyedia VPS belum aktif di server. Silakan hubungi Admin.', 503);
  }

  let body: any = null;
  try {
    body = await req.json();
  } catch {
    return shopError(req, 'Format permintaan harus JSON valid.', 400);
  }

  const vpsName = sanitizeText(body?.name, 32).toLowerCase();
  if (!VPS_NAME_RE.test(vpsName)) {
    return shopError(
      req,
      'Nama VPS harus 3–32 karakter, hanya huruf kecil, angka, dan tanda hubung (-).',
      400
    );
  }
  try {
    if (await isVpsNameTakenInDb(vpsName, env)) {
      const usedNames = await fetchActiveVpsNamesFromDb(env);
      const rec = recommendVpsNames(vpsName, usedNames, 3);
      return shopError(
        req,
        `Nama VPS "${vpsName}" sudah dipakai. Gunakan rekomendasi: ${rec.suggestedName}.`,
        409
      );
    }
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }

  const planKey = sanitizeText(body?.plan, 32);
  const osKey = sanitizeText(body?.os, 40).toLowerCase();
  const password = typeof body?.password === 'string' ? body.password : '';
  const periods = Number(body?.periods || 1);
  const locationKey = sanitizeText(body?.location, 20).toLowerCase() || cfg.defaultLocation || '';
  const templateKey = sanitizeText(body?.template, 40).toLowerCase() || '';
  const templateAgreed = Boolean(body?.templateAgreed);

  if (!VALID_PERIODS.includes(periods) || !cfg.allowedPeriods.includes(periods)) {
    return shopError(req, 'Durasi langganan yang dipilih tidak tersedia.', 400);
  }

  let rawCatalog: RawTokenKodingCatalog;
  try {
    rawCatalog = (await fetchTokenKodingCatalog(false)).data;
  } catch (err: any) {
    return shopError(req, err?.message || 'Gagal memvalidasi katalog VPS.', 502);
  }

  const plan = (rawCatalog.plans || []).find((p) => p.key === planKey);
  if (!plan || plan.available === false) {
    return shopError(req, 'Paket VPS tidak ditemukan atau stok sedang habis.', 400);
  }
  const planOverride = cfg.planOverrides[plan.key];
  if (planOverride && planOverride.enabled === false) {
    return shopError(req, 'Paket VPS ini sedang tidak ditawarkan.', 400);
  }
  if (plan.os_family === 'windows') {
    return shopError(req, 'Hanya paket VPS Linux yang tersedia.', 400);
  }

  const osItem = (rawCatalog.os_list || []).find((o) => o.key === osKey);
  const osValid =
    Boolean(osItem) || (Array.isArray(rawCatalog.os) && rawCatalog.os.includes(osKey));
  if (!osValid) {
    return shopError(req, 'Sistem operasi yang dipilih tidak tersedia.', 400);
  }
  if (osItem?.family === 'windows' || osKey.startsWith('windows')) {
    return shopError(req, 'Hanya sistem operasi Linux yang tersedia.', 400);
  }

  const pwdErr = validateVpsPassword(password);
  if (pwdErr) return shopError(req, pwdErr, 400);

  if (locationKey) {
    const loc = (rawCatalog.locations || []).find((l) => l.key === locationKey);
    if (!loc || loc.available === false) {
      return shopError(req, 'Lokasi/wilayah VPS yang dipilih tidak tersedia.', 400);
    }
  }

  if (templateKey) {
    if (!cfg.allowCustomTemplate) {
      return shopError(req, 'Pemilihan template otomatis sedang dinonaktifkan.', 400);
    }
    const tpl = (rawCatalog.templates || []).find((t) => t.key === templateKey);
    if (!tpl) return shopError(req, 'Template yang dipilih tidak ditemukan.', 400);
    if (tpl.requires_ipv4) {
      return shopError(req, 'Template ini membutuhkan IPv4 dedicated.', 400);
    }
    if (Number(plan.ram_mb) < Number(tpl.min_ram_mb || 0)) {
      return shopError(req, `Template ${tpl.label || tpl.key} membutuhkan minimal RAM ${tpl.min_ram_mb} MB.`, 400);
    }
    if (Number(plan.disk_gb) < Number(tpl.min_disk_gb || 0)) {
      return shopError(req, `Template ${tpl.label || tpl.key} membutuhkan minimal Disk ${tpl.min_disk_gb} GB.`, 400);
    }
    if (Array.isArray(tpl.os) && tpl.os.length > 0 && !tpl.os.includes(osKey)) {
      return shopError(req, `Template ${tpl.label || tpl.key} tidak mendukung OS ${osKey}.`, 400);
    }
    if (tpl.requires_agreement && !templateAgreed) {
      return shopError(req, 'Anda wajib menyetujui ketentuan lisensi template terlebih dahulu.', 400);
    }
  }

  // Strictly server-computed price
  const baseMonthlyIdr = Math.round(Number(plan.price_idr || 0));
  const unitMonthlyIdr = computeSellPriceIdr(baseMonthlyIdr, cfg, planOverride);
  const totalAmountIdr = unitMonthlyIdr * periods;
  const normalizedPlanKey = String(plan.key || '').trim().toLowerCase();

  return withPlanOrderLock(normalizedPlanKey, async () => {
    // Re-read latest config so admin stock changes take effect immediately
    await ensureStateLoaded(env, { force: true });
    const latestOverride = memoryState.config.planOverrides[plan.key];
    if (latestOverride && latestOverride.enabled === false) {
      return shopError(req, 'Paket VPS ini sedang tidak ditawarkan.', 400);
    }
    const stockLimit =
      typeof latestOverride?.stockLimit === 'number' &&
      Number.isFinite(latestOverride.stockLimit) &&
      latestOverride.stockLimit >= 0
        ? Math.floor(latestOverride.stockLimit)
        : null;

    if (stockLimit !== null) {
      let stockUsedMap: Record<string, number>;
      try {
        stockUsedMap = await countStockUsedByPlanFromDb(env);
      } catch {
        return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
      }
      const used = stockUsedMap[normalizedPlanKey] || 0;
      if (used >= stockLimit) {
        return shopError(
          req,
          `Stok paket ${plan.key.toUpperCase()} sedang habis. Silakan pilih paket lain.`,
          409
        );
      }
    }

    const orderId = `vps_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const merchantReferenceId = `MFXVPS-${orderId.toUpperCase()}`;
    const callbackOrigin = resolveCallbackOrigin(req, url, env);

    const invoicePayload: Record<string, unknown> = {
      amount: totalAmountIdr,
      reference_id: merchantReferenceId,
    };
    if (callbackOrigin) {
      invoicePayload.callback_url = `${callbackOrigin}/api/payqris/webhook`;
    }

    try {
      const { status, json } = await fetchPayqrisJson(`${PAYQRIS_API_BASE}/invoices`, {
        method: 'POST',
        apiKey: pq.value,
        idempotencyKey: merchantReferenceId,
        body: invoicePayload,
      });
      if (status < 200 || status >= 300 || !json?.success || !json?.data) {
        return shopError(
          req,
          sanitizeText(json?.error || json?.message, 200) || `Gagal membuat invoice QRIS (HTTP ${status}).`,
          502
        );
      }

      const inv = json.data;
      const invoiceId = typeof inv.invoice_id === 'string' ? inv.invoice_id : null;

      // Double-check DB stock right before persisting (guards multi-instance races during PayQRIS call)
      if (stockLimit !== null) {
        try {
          const latestUsedMap = await countStockUsedByPlanFromDb(env);
          const latestUsed = latestUsedMap[normalizedPlanKey] || 0;
          if (latestUsed >= stockLimit) {
            if (invoiceId) {
              await fetchPayqrisJson(
                `${PAYQRIS_API_BASE}/invoices/${encodeURIComponent(invoiceId)}/cancel`,
                { method: 'POST', apiKey: pq.value }
              ).catch(() => {});
            }
            return shopError(
              req,
              `Stok paket ${plan.key.toUpperCase()} baru saja habis. Silakan pilih paket lain.`,
              409
            );
          }
        } catch {
          if (invoiceId) {
            await fetchPayqrisJson(
              `${PAYQRIS_API_BASE}/invoices/${encodeURIComponent(invoiceId)}/cancel`,
              { method: 'POST', apiKey: pq.value }
            ).catch(() => {});
          }
          return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
        }
      }

      const refId = typeof inv.reference_id === 'string' ? inv.reference_id : null;
      const qrProxyUrl = refId && /^REF-/i.test(refId) ? `/api/payqris/qr/${encodeURIComponent(refId)}` : null;
      const nowIso = new Date().toISOString();

      const newOrder: StoredVpsShopOrder = {
        id: orderId,
        userId: auth.user.id,
        userEmail: auth.user.email,
        userName: auth.user.fullName || auth.user.username,
        status: 'AWAITING_PAYMENT',
        vpsName,
        planKey: plan.key,
        planDisplayName: planOverride?.displayName || formatPlanDisplayName(plan),
        osKey,
        osFamily: 'linux',
        locationKey: locationKey || null,
        templateKey: templateKey || null,
        periods,
        vcpu: Number(plan.vcpu || 1),
        ramMb: Number(plan.ram_mb || 1024),
        diskGb: Number(plan.disk_gb || 10),
        baseMonthlyIdr,
        unitMonthlyIdr,
        totalAmountIdr,
        payAmountIdr: Math.round(Number(inv.pay_amount ?? inv.total_amount ?? totalAmountIdr)),
        uniqueCode: Math.round(Number(inv.unique_code || 0)),
        payqrisInvoiceId: invoiceId,
        payqrisReferenceId: refId,
        qrisImageUrl: sanitizeUrl(inv.qris_image_url, 'payqris.id') || null,
        qrProxyUrl,
        qrisString: typeof inv.qris_string === 'string' ? inv.qris_string : null,
        paymentExpiredAt: typeof inv.expired_at === 'string' ? inv.expired_at : null,
        paidAt: null,
        cancelledAt: null,
        vps: null,
        provisionAttempts: 0,
        provisionError: null,
        passwordEnc: encryptSecret(password, env),
        merchantReferenceId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      try {
        await persistOrder(newOrder, env);
      } catch {
        return shopError(
          req,
          'Pesanan belum dapat disimpan ke database server. Silakan coba lagi sebentar.',
          503
        );
      }

      return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(newOrder, env) } }, 201);
    } catch (err: any) {
      return shopError(
        req,
        err?.name === 'AbortError'
          ? 'Koneksi ke gateway QRIS melebihi batas waktu.'
          : 'Gagal menghubungi gateway pembayaran QRIS.',
        502
      );
    }
  });
}

// GET /api/vps-shop/orders/:id
export async function handleVpsShopGetOrder(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) {
    return shopError(req, 'Pesanan VPS tidak ditemukan.', 404);
  }
  if (order.userId !== auth.user.id && !isAdminRole(auth.user.role)) {
    return shopError(req, 'Akses ditolak.', 403);
  }

  if (order.status === 'AWAITING_PAYMENT') {
    await syncOrderPaymentStatus(order, env);
  } else if (order.status === 'PAID' && memoryState.config.autoProvision) {
    await provisionOrderOnTokenKoding(order, env);
  } else if (order.status === 'PREPARING' && order.vps?.vpsId) {
    await refreshTokenKodingVpsDetails(order, env);
  }

  return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(order, env) } });
}

// POST /api/vps-shop/orders/:id/cancel
export async function handleVpsShopCancelOrder(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan tidak ditemukan.', 404);
  if (order.userId !== auth.user.id && !isAdminRole(auth.user.role)) {
    return shopError(req, 'Akses ditolak.', 403);
  }
  if (order.status !== 'AWAITING_PAYMENT') {
    return shopError(req, 'Pesanan ini tidak dapat dibatalkan lagi.', 409);
  }

  const pq = getEffectivePayqrisKey(env);
  if (pq.value && order.payqrisInvoiceId) {
    await fetchPayqrisJson(
      `${PAYQRIS_API_BASE}/invoices/${encodeURIComponent(order.payqrisInvoiceId)}/cancel`,
      { method: 'POST', apiKey: pq.value }
    ).catch(() => {});
  }
  order.status = 'CANCELLED';
  order.cancelledAt = new Date().toISOString();
  order.passwordEnc = null;
  order.updatedAt = new Date().toISOString();
  await persistOrder(order, env);

  return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(order, env) } });
}

// POST /api/vps-shop/orders/:id/provision
export async function handleVpsShopUserProvision(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan tidak ditemukan.', 404);
  if (order.userId !== auth.user.id && !isAdminRole(auth.user.role)) {
    return shopError(req, 'Akses ditolak.', 403);
  }
  if (order.status !== 'PAID' && order.status !== 'PROVISION_FAILED') {
    return shopError(req, 'Pesanan belum berstatus Lunas atau sudah berjalan.', 409);
  }
  await ensurePersistentEncKey(env);
  let passwordOverride = '';
  try {
    const contentType = req.headers.get('Content-Type') || '';
    if (contentType.toLowerCase().includes('application/json')) {
      const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
      if (body && typeof body.password === 'string' && body.password.length > 0) {
        if (order.vps?.vpsId) {
          return shopError(req, 'VPS sudah dibuat dan tidak dapat mengubah password pesanan.', 409);
        }
        const pwErr = validateVpsPassword(body.password);
        if (pwErr) return shopError(req, pwErr, 400);
        passwordOverride = body.password;
      }
    }
  } catch {
    // ignore empty body
  }
  if (!passwordOverride && !decryptSecret(order.passwordEnc, env)) {
    return shopJson(
      req,
      {
        status: 'error',
        code: 'PASSWORD_REQUIRED',
        message:
          'Password root pesanan perlu diisi ulang agar VPS dapat segera dibuat (tanpa membayar lagi).',
      },
      422
    );
  }
  await provisionOrderOnTokenKoding(order, env, passwordOverride || undefined);
  return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(order, env) } });
}

// POST /api/vps-shop/orders/:id/refresh-vps
export async function handleVpsShopRefreshVps(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan tidak ditemukan.', 404);
  if (order.userId !== auth.user.id && !isAdminRole(auth.user.role)) {
    return shopError(req, 'Akses ditolak.', 403);
  }
  if (order.status === 'AWAITING_PAYMENT') {
    await syncOrderPaymentStatus(order, env);
  } else if (order.vps?.vpsId) {
    await refreshTokenKodingVpsDetails(order, env);
  }
  return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(order, env) } });
}

function pickBestAgentPort(
  sshPort: number,
  ports: number[] | undefined,
  requested?: unknown,
  sharedPorts?: boolean
): number {
  const reqPort = Number(requested);
  if (Number.isInteger(reqPort) && reqPort >= 1024 && reqPort <= 65535 && reqPort !== sshPort) {
    return reqPort;
  }
  if (sharedPorts !== false && Array.isArray(ports) && ports.length > 0) {
    const valid = ports
      .map((p) => Math.round(Number(p)))
      .filter((p) => Number.isInteger(p) && p >= 1024 && p <= 65535);
    // TokenKoding returns `ports` as [start, end] inclusive range when shared_ports is true.
    if (valid.length === 2 && valid[0] < valid[1] && valid[1] - valid[0] <= 500) {
      for (let p = valid[0]; p <= valid[1]; p++) {
        if (p !== sshPort) return p;
      }
    }
    const candidate = valid.find((p) => p !== sshPort);
    if (candidate) return candidate;
  }
  return 3847;
}

function stripAnsiForSerial(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

async function decodeWsDataToText(data: unknown): Promise<string> {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(new Uint8Array(data));
  }
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return await data.text();
  }
  return '';
}

function extractSubdomainHost(payload: any): string | null {
  const candidate = String(payload?.data?.subdomain || payload?.subdomain || '').trim().toLowerCase();
  if (!candidate) return null;
  const cleaned = candidate.replace(/^https?:\/\//, '').split('/')[0] || '';
  return DOMAIN_NAME_RE.test(cleaned) ? cleaned : null;
}

async function ensureTokenKodingHttpsSubdomain(
  tkApiKey: string,
  vpsId: string,
  targetPort: number
): Promise<string | null> {
  const safePort = Math.round(Number(targetPort));
  if (!Number.isInteger(safePort) || safePort < 80 || safePort > 65535) return null;

  const base = `/${encodeURIComponent(vpsId)}/subdomain`;
  // Set destination port first (supported by TokenKoding both before & after activation)
  await callTokenKodingVpsApi(tkApiKey, base, {
    method: 'PATCH',
    body: { port: safePort },
    timeoutMs: 15_000,
  }).catch(() => null);

  const enableRes = await callTokenKodingVpsApi(tkApiKey, base, {
    method: 'POST',
    timeoutMs: 20_000,
  }).catch(() => null);

  let host = enableRes?.ok ? extractSubdomainHost(enableRes.json) : null;
  if (!host) {
    const domainsRes = await callTokenKodingVpsApi(
      tkApiKey,
      `/${encodeURIComponent(vpsId)}/domains`,
      { method: 'GET', timeoutMs: 12_000 }
    ).catch(() => null);
    if (domainsRes?.ok) {
      host = extractSubdomainHost(domainsRes.json);
    }
  }
  return host;
}

async function waitForVpsAgentStatus(params: {
  host: string;
  port: number;
  userId: string;
  agentToken: string;
  attempts?: number;
  delayMs?: number;
  timeoutMs?: number;
}): Promise<{ ok: boolean; status: any; latencyMs: number | null }> {
  const attempts = Math.max(1, params.attempts ?? 4);
  const delayMs = params.delayMs ?? 1200;
  const timeoutMs = params.timeoutMs ?? 5000;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    try {
      const t0 = Date.now();
      const res = await vpsAgentHttpRequest({
        host: params.host,
        port: params.port,
        path: `/api/vps/status?userId=${encodeURIComponent(params.userId)}`,
        method: 'GET',
        agentToken: params.agentToken,
        timeoutMs,
      });
      const latencyMs = Math.max(1, Date.now() - t0);
      if (res.ok) {
        const parsed = JSON.parse(res.text);
        if (parsed && parsed.ok !== false) {
          return { ok: true, status: parsed, latencyMs };
        }
      }
    } catch {
      // retry next attempt
    }
  }
  return { ok: false, status: null, latencyMs: null };
}

async function provisionViaTokenKodingSerialConsole(params: {
  tkApiKey: string;
  vpsId: string;
  username: string;
  password: string;
  agentPort: number;
  installUrl: string;
}): Promise<
  | { ok: true; agentToken: string; loginUser: string }
  | { ok: false; code?: 'VPS_AUTH_FAILED' | 'CONSOLE_FAILED'; error: string }
> {
  const safeUsername = String(params.username || '').replace(/[\r\n\0]/g, '').trim();
  const safePassword = String(params.password || '').replace(/[\r\n\0]/g, '');
  if (!/^[a-z_][a-z0-9_-]{0,31}$/i.test(safeUsername) || !safePassword) {
    return {
      ok: false,
      code: 'VPS_AUTH_FAILED',
      error: 'Kredensial VPS untuk Serial Console tidak valid.',
    };
  }

  const candidateUsers =
    safeUsername.toLowerCase() === 'root' ? [safeUsername] : [safeUsername, 'root'];

  // 1. Request one-time serial console ticket from TokenKoding API (HTTPS)
  const ticketRes = await callTokenKodingVpsApi(
    params.tkApiKey,
    `/${encodeURIComponent(params.vpsId)}/console-ticket`,
    { method: 'POST', timeoutMs: 15_000 }
  );
  if (!ticketRes.ok) {
    return {
      ok: false,
      code: 'CONSOLE_FAILED',
      error: mapTokenKodingErrorMessage(
        ticketRes.status,
        ticketRes.json,
        'Gagal meminta tiket Serial Console dari provider VPS.'
      ),
    };
  }
  const ticketData = ticketRes.json?.data || ticketRes.json || {};
  const ticketPath =
    typeof ticketData.path === 'string' && ticketData.path.startsWith('/api/vps/console?ticket=')
      ? ticketData.path
      : typeof ticketData.ticket === 'string' && ticketData.ticket
        ? `/api/vps/console?ticket=${encodeURIComponent(ticketData.ticket)}`
        : '';
  if (!ticketPath) {
    return {
      ok: false,
      code: 'CONSOLE_FAILED',
      error: 'Tiket Serial Console VPS tidak valid.',
    };
  }
  if (ticketData.mode && String(ticketData.mode).toLowerCase() !== 'serial') {
    return {
      ok: false,
      code: 'CONSOLE_FAILED',
      error: 'Mode konsol VPS bukan Linux serial console.',
    };
  }

  const httpsWsUrl = `https://api.tokenkoding.id${ticketPath}`;
  const wssUrl = `wss://api.tokenkoding.id${ticketPath}`;
  const nonce = crypto.randomBytes(6).toString('hex');
  const doneRe = new RegExp(`__MFX_DONE_${nonce}_(\\d+)__`);
  const tokenRe = /TOKEN_AGEN=([0-9a-f]{32,128})/i;

  let ws: any = null;
  let wakeTimer: ReturnType<typeof setInterval> | null = null;
  let openWakeTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSendTimer: ReturnType<typeof setTimeout> | null = null;
  let overallTimer: ReturnType<typeof setTimeout> | null = null;

  try {
    if (!isNodeRuntime()) {
      const upRes = await fetch(httpsWsUrl, {
        headers: { Upgrade: 'websocket' },
      });
      ws = (upRes as any)?.webSocket;
      if (!ws) {
        return {
          ok: false,
          code: 'CONSOLE_FAILED',
          error: `Gagal membuka koneksi Serial Console WebSocket (HTTP ${upRes.status}).`,
        };
      }
      ws.accept();
    } else {
      const WsCtor =
        typeof (globalThis as any).WebSocket === 'function'
          ? (globalThis as any).WebSocket
          : await import(/* @vite-ignore */ ['w', 's'].join('')).then(
              (m: any) => m.WebSocket || m.default
            );
      ws = new WsCtor(wssUrl);
    }

    const result = await new Promise<
      | { ok: true; agentToken: string; loginUser: string }
      | { ok: false; code?: 'VPS_AUTH_FAILED' | 'CONSOLE_FAILED'; error: string }
    >((resolve) => {
      let settled = false;
      let phase: 'init' | 'sent_user' | 'sent_password' | 'installing' | 'done' = 'init';
      let cleanBuf = '';
      let lastOutputAtMs = Date.now();
      let lastActionAtMs = 0;
      let wakeCount = 0;
      let userWakeRetries = 0;
      let userIndex = 0;
      let attemptsForCurrentUser = 0;
      let stalePasswordAborts = 0;
      let activeUser = candidateUsers[0];
      const startedAtMs = Date.now();
      let commandSent = false;
      let msgQueue: Promise<void> = Promise.resolve();

      const clearTimers = () => {
        if (wakeTimer) {
          clearInterval(wakeTimer);
          wakeTimer = null;
        }
        if (openWakeTimer) {
          clearTimeout(openWakeTimer);
          openWakeTimer = null;
        }
        if (pendingSendTimer) {
          clearTimeout(pendingSendTimer);
          pendingSendTimer = null;
        }
        if (overallTimer) {
          clearTimeout(overallTimer);
          overallTimer = null;
        }
      };

      const sanitizeDiagnosticSnippet = (raw: string): string => {
        let s = raw.replace(/\s+/g, ' ').trim();
        if (safePassword && s.includes(safePassword)) {
          s = s.split(safePassword).join('***');
        }
        return s.slice(-110);
      };

      const finish = (
        res:
          | { ok: true; agentToken: string; loginUser: string }
          | { ok: false; code?: 'VPS_AUTH_FAILED' | 'CONSOLE_FAILED'; error: string }
      ) => {
        if (settled) return;
        settled = true;
        clearTimers();
        resolve(res);
      };

      const safeSend = (text: string) => {
        if (settled || !ws) return;
        try {
          ws.send(text);
        } catch {
          // ignore closed socket
        }
      };

      const scheduleSend = (delayMs: number, fn: () => void) => {
        if (pendingSendTimer) {
          clearTimeout(pendingSendTimer);
          pendingSendTimer = null;
        }
        pendingSendTimer = setTimeout(() => {
          pendingSendTimer = null;
          if (!settled) fn();
        }, delayMs);
      };

      const sendInstallerCommand = () => {
        if (commandSent || settled) return;
        commandSent = true;
        phase = 'installing';
        lastActionAtMs = Date.now();
        if (pendingSendTimer) {
          clearTimeout(pendingSendTimer);
          pendingSendTimer = null;
        }
        const safeUrl = params.installUrl;
        // Widen virtual UART first so TOKEN_AGEN (75 chars) never wraps at 80 cols.
        const cmd =
          `stty cols 200 rows 50 2>/dev/null || true; unset HISTFILE; ` +
          `command -v curl >/dev/null 2>&1 || (DEBIAN_FRONTEND=noninteractive apt-get update -y && apt-get install -y curl ca-certificates); ` +
          `if [ "$(id -u)" -eq 0 ]; then curl -fsSL "${safeUrl}" | bash; else curl -fsSL "${safeUrl}" | sudo -n bash; fi; ` +
          `printf "\\n__MFX_DONE_${nonce}_%s__\\n" "$?"\r`;
        scheduleSend(250, () => safeSend(cmd));
      };

      const handleAuthRejection = () => {
        if (Date.now() - lastActionAtMs < 600) return;
        if (attemptsForCurrentUser < 2) {
          // First failure may be UART flush race or stale ttyS0 buffer: wait for fresh login prompt cleanly.
          phase = 'init';
          lastActionAtMs = Date.now();
          scheduleSend(350, () => safeSend('\r'));
          return;
        }
        if (userIndex + 1 < candidateUsers.length) {
          userIndex += 1;
          activeUser = candidateUsers[userIndex];
          attemptsForCurrentUser = 0;
          phase = 'init';
          lastActionAtMs = Date.now();
          scheduleSend(350, () => safeSend('\r'));
          return;
        }
        finish({
          ok: false,
          code: 'VPS_AUTH_FAILED',
          error:
            'Password VPS ditolak saat masuk otomatis via Serial Console. Periksa kembali password root VPS Anda atau gunakan Reset Password Otomatis.',
        });
      };

      const unwrapSerialText = (raw: string): string => {
        const trimmed = raw.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const obj = JSON.parse(trimmed);
            if (typeof obj?.data === 'string') return obj.data;
            if (typeof obj?.output === 'string') return obj.output;
            if (typeof obj?.text === 'string') return obj.text;
            if (typeof obj?.error === 'string') return `ERROR: ${obj.error}`;
            if (typeof obj?.message === 'string') return obj.message;
            if (obj?.type === 'ping' || obj?.type === 'pong' || obj?.type === 'ready') return '';
          } catch {
            // not JSON control frame, treat as raw serial text
          }
        }
        return raw;
      };

      const processChunk = (rawChunk: string) => {
        if (settled || !rawChunk) return;
        const chunk = unwrapSerialText(rawChunk);
        if (!chunk) return;
        const cleaned = stripAnsiForSerial(chunk);
        if (!cleaned) return;
        lastOutputAtMs = Date.now();
        cleanBuf += cleaned;
        if (cleanBuf.length > 64_000) {
          cleanBuf = cleanBuf.slice(-48_000);
        }

        if (phase === 'installing') {
          const doneMatch = doneRe.exec(cleanBuf);
          if (doneMatch) {
            phase = 'done';
            const exitCode = Number(doneMatch[1]);
            const tokMatch = tokenRe.exec(cleanBuf);
            if (exitCode === 0 && tokMatch?.[1]) {
              safeSend('exit\r');
              finish({ ok: true, agentToken: tokMatch[1].trim(), loginUser: activeUser });
            } else {
              const errLine = cleanBuf
                .split('\n')
                .map((l) => l.trim())
                .filter((l) => /ERROR:|curl:|failed|gagal|permission denied|sudo:/i.test(l))
                .slice(-1)[0];
              finish({
                ok: false,
                code: 'CONSOLE_FAILED',
                error: errLine
                  ? `Pemasangan agen via konsol VPS gagal: ${errLine.slice(0, 180)}`
                  : `Pemasangan agen via konsol VPS selesai dengan kode ${exitCode}.`,
              });
            }
          }
          return;
        }

        const tail = cleanBuf.slice(-700);
        const lastLine =
          tail
            .split('\n')
            .map((l) => l.replace(/\s+$/, ''))
            .filter((l) => l.length > 0)
            .slice(-1)[0] || '';

        // Immediately wake banners that explicitly wait for Enter/key press.
        if (
          phase === 'init' &&
          /escape character is|press enter|hit enter|press any key|connected to/i.test(lastLine) &&
          Date.now() - lastActionAtMs > 1200
        ) {
          lastActionAtMs = Date.now();
          scheduleSend(300, () => safeSend('\r'));
          return;
        }

        if (
          phase === 'sent_password' &&
          /login incorrect|authentication failure|incorrect password|invalid password/i.test(tail.slice(-240))
        ) {
          handleAuthRejection();
          return;
        }

        const isPasswordPrompt = /(?:password|passphrase)(?:\s+for\s+[^:\n]+)?\s*:\s*$/i.test(lastLine);
        if (isPasswordPrompt) {
          if (phase === 'init' && stalePasswordAborts < 1) {
            // Persistent ttyS0 may have a stale Password: prompt; send a single CR (never Ctrl+C) to trigger a clean login: prompt.
            stalePasswordAborts += 1;
            lastActionAtMs = Date.now();
            cleanBuf = cleanBuf.slice(-120) + '\n';
            scheduleSend(250, () => safeSend('\r'));
            return;
          }
          if (phase === 'sent_user' || phase === 'init') {
            phase = 'sent_password';
            lastActionAtMs = Date.now();
            // Short delay avoids racing /bin/login echo-off + tcflush(TCIFLUSH) on virtual UART.
            scheduleSend(420, () => safeSend(`${safePassword}\r`));
            return;
          }
        }

        const isLoginPrompt =
          /(?:\blogin|\busername):\s*$/i.test(lastLine) && !/\blast login:/i.test(lastLine);
        if (isLoginPrompt) {
          if (phase === 'sent_password') {
            handleAuthRejection();
            return;
          }
          if (
            phase === 'init' ||
            (phase === 'sent_user' && Date.now() - lastActionAtMs > 4500)
          ) {
            attemptsForCurrentUser += 1;
            phase = 'sent_user';
            lastActionAtMs = Date.now();
            const userToSend = activeUser;
            scheduleSend(220, () => safeSend(`${userToSend}\r`));
          }
          return;
        }

        const trimmedLast = lastLine.trim();
        const isShellPrompt =
          /[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+[:\s][^\n]*[$#]\s*$/.test(trimmedLast) ||
          /^\[[^\]]+@[^\]]+\][^\n]*[$#]\s*$/.test(trimmedLast) ||
          /^(?:root|ubuntu|debian|admin|bash-[0-9.]+|sh-[0-9.]+)[#$]\s*$/i.test(trimmedLast) ||
          /^[#$]\s*$/.test(trimmedLast);
        if (isShellPrompt && (phase === 'init' || phase === 'sent_password' || phase === 'sent_user')) {
          sendInstallerCommand();
        }
      };

      // Guarantee strict wire order even when Blob decoding resolves asynchronously.
      const enqueueData = (data: unknown) => {
        if (settled) return;
        msgQueue = msgQueue
          .then(() => decodeWsDataToText(data))
          .then(processChunk)
          .catch(() => {});
      };

      const onMessage = (ev: any) => enqueueData(ev?.data);

      const onClose = (ev?: any) => {
        if (!settled) {
          const code = typeof ev?.code === 'number' ? ev.code : 0;
          const reason =
            typeof ev?.reason === 'string' && ev.reason.trim()
              ? ev.reason.trim().slice(0, 100)
              : '';
          const lastSnippet = sanitizeDiagnosticSnippet(cleanBuf);
          const details: string[] = [];
          if (code) details.push(`kode ${code}`);
          if (reason) details.push(reason);
          if (lastSnippet) details.push(`"${lastSnippet}"`);
          finish({
            ok: false,
            code: 'CONSOLE_FAILED',
            error:
              details.length > 0
                ? `Koneksi konsol VPS tertutup sebelum selesai (${details.join(' · ')}).`
                : 'Koneksi konsol VPS tertutup sebelum pemasangan selesai.',
          });
        }
      };

      const onError = () => {
        if (!settled) {
          finish({
            ok: false,
            code: 'CONSOLE_FAILED',
            error: 'Terjadi gangguan pada koneksi konsol VPS.',
          });
        }
      };

      const onOpen = () => {
        openWakeTimer = setTimeout(() => {
          openWakeTimer = null;
          if (!settled && phase === 'init' && Date.now() - lastOutputAtMs >= 900) {
            safeSend('\r');
          }
        }, 1000);
      };

      if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('message', onMessage);
        ws.addEventListener('close', onClose);
        ws.addEventListener('error', onError);
        if (ws.readyState === 1) {
          onOpen();
        } else {
          ws.addEventListener('open', onOpen);
        }
      } else {
        ws.on?.('message', enqueueData);
        ws.on?.('close', onClose);
        ws.on?.('error', onError);
        if (ws.readyState === 1) {
          onOpen();
        } else {
          ws.on?.('open', onOpen);
        }
      }

      // Periodically wake idle ttyS0 whenever no output arrived recently (even after a banner/MOTD).
      wakeTimer = setInterval(() => {
        if (settled) return;
        const silentMs = Date.now() - lastOutputAtMs;
        if (phase === 'init' && silentMs >= 2800 && wakeCount < 6) {
          wakeCount += 1;
          safeSend(wakeCount % 2 === 0 ? '\r' : '\x15\r');
        } else if (phase === 'sent_user' && silentMs >= 6000 && userWakeRetries < 2) {
          userWakeRetries += 1;
          safeSend('\r');
        }
        if (phase !== 'installing' && phase !== 'done' && Date.now() - startedAtMs > 50_000) {
          const snippet = sanitizeDiagnosticSnippet(cleanBuf);
          finish({
            ok: false,
            code: 'CONSOLE_FAILED',
            error: snippet
              ? `Serial Console VPS tidak menampilkan prompt login/shell tepat waktu (terakhir: "${snippet}").`:
                'Serial Console VPS tidak menampilkan prompt login/shell tepat waktu (belum ada output dari konsol).',
          });
        }
      }, 2500);

      overallTimer = setTimeout(() => {
        const snippet = sanitizeDiagnosticSnippet(cleanBuf);
        finish({
          ok: false,
          code: 'CONSOLE_FAILED',
          error:
            phase === 'installing'
              ? 'Pemasangan agen via konsol VPS melebihi batas waktu.'
              : snippet
                ? `Serial Console VPS tidak menampilkan prompt login/shell tepat waktu (terakhir: "${snippet}").`:
                  'Serial Console VPS tidak menampilkan prompt login/shell tepat waktu (belum ada output dari konsol).',
        });
      }, 120_000);
    });

    return result;
  } catch (err: any) {
    return {
      ok: false,
      code: 'CONSOLE_FAILED',
      error: `Gagal menghubungkan Serial Console VPS: ${sanitizeText(err?.message, 160)}`,
    };
  } finally {
    if (wakeTimer) clearInterval(wakeTimer);
    if (openWakeTimer) clearTimeout(openWakeTimer);
    if (pendingSendTimer) clearTimeout(pendingSendTimer);
    if (overallTimer) clearTimeout(overallTimer);
    if (ws) {
      try {
        ws.close(1000, 'done');
      } catch {
        // ignore
      }
    }
  }
}

// POST /api/vps-shop/orders/:id/connect
export async function handleVpsShopConnectOrder(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan VPS tidak ditemukan.', 404);
  if (order.userId !== auth.user.id && !isAdminRole(auth.user.role)) {
    return shopError(req, 'Akses ditolak.', 403);
  }
  if (order.status !== 'RUNNING' || !order.vps?.publicIp) {
    return shopError(req, 'Server VPS belum aktif atau IP publik belum tersedia.', 409);
  }

  let body: Record<string, any> = {};
  try {
    body = (await req.json()) as Record<string, any>;
  } catch {
    body = {};
  }

  const providedPassword = typeof body.password === 'string' ? body.password : '';
  const savedPassword = order.passwordEnc ? decryptSecret(order.passwordEnc, env) : '';
  const sshPassword = providedPassword || savedPassword;

  if (!sshPassword) {
    return shopJson(
      req,
      {
        status: 'error',
        code: 'PASSWORD_REQUIRED',
        message: 'Masukkan Password SSH VPS untuk memasang agen Auto-Trade.',
      },
      422
    );
  }

  const sshPort = Number(order.vps.sshPort || 22);
  const username = String(order.vps.loginUser || 'root').trim() || 'root';
  if (body.agentPort !== undefined && body.agentPort !== null && String(body.agentPort).trim() !== '') {
    const requestedPort = Number(body.agentPort);
    if (!Number.isInteger(requestedPort) || requestedPort < 1024 || requestedPort > 65535) {
      return shopError(req, 'Port Agen VPS harus antara 1024 sampai 65535.', 400);
    }
    if (requestedPort === sshPort) {
      return shopError(
        req,
        `Port Agen (${requestedPort}) tidak boleh sama dengan Port SSH (${sshPort}). Pilih port NAT terbuka lainnya.`,
        400
      );
    }
  }
  const agentPort = pickBestAgentPort(sshPort, order.vps.ports, body.agentPort, order.vps.sharedPorts);

  const rawPeriodEndMs = order.vps.currentPeriodEnd ? Date.parse(order.vps.currentPeriodEnd) : NaN;
  const derivedExpiresAtMs = Number.isFinite(rawPeriodEndMs) && rawPeriodEndMs > Date.now()
    ? Math.round(rawPeriodEndMs)
    : null;
  const derivedBillingDays = derivedExpiresAtMs
    ? Math.max(1, Math.min(3650, Math.ceil((derivedExpiresAtMs - Date.now()) / 86_400_000)))
    : Math.max(1, Math.round(Number(order.periods || 1) * 30));

  const incomingSync = body.syncPayload && typeof body.syncPayload === 'object'
    ? (body.syncPayload as Record<string, any>)
    : {};

  // Preserve the client's VPS userId (used by browser polling/WebSocket) when valid
  // so provisioned worker state and live UI status stay in the exact same bucket.
  const incomingUserId =
    typeof incomingSync.userId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(incomingSync.userId.trim())
      ? incomingSync.userId.trim()
      : '';
  const effectiveUserId = incomingUserId || auth.user.id;
  const mergedSyncPayload = {
    ...incomingSync,
    userId: effectiveUserId,
    expiresAtMs:
      incomingSync.expiresAtMs !== undefined ? incomingSync.expiresAtMs : derivedExpiresAtMs,
    billingCycleDays:
      incomingSync.billingCycleDays !== undefined ? incomingSync.billingCycleDays : derivedBillingDays,
  };

  const forwardPayload = {
    host: order.vps.publicIp.trim(),
    sshPort,
    ...(order.vps.publicIpv6 ? { fallbackHost: order.vps.publicIpv6.trim(), fallbackPort: 22 } : {}),
    username,
    password: sshPassword,
    agentPort,
    syncPayload: mergedSyncPayload,
  };

  const tk = getEffectiveTokenKodingKey(env);
  const isLinuxVps = Boolean(order.vps.vpsId) && String(order.vps.osFamily || '').toLowerCase() !== 'windows';
  const publicIp = order.vps.publicIp.trim();
  const isRawIpv4Target = /^\d{1,3}(\.\d{1,3}){3}$/.test(publicIp);
  const reqUrlObj = new URL(req.url);
  const publicOrigin = resolveCallbackOrigin(req, reqUrlObj, env);
  const canUseSerialConsole = Boolean(isLinuxVps && tk.value && order.vps.vpsId && publicOrigin);
  // Cloudflare Workers blocks outbound raw TCP to IPv4 non-HTTP ports, so skip doomed SSH
  // and bundle fetch and provision directly via outbound WSS/443 Serial Console + HTTPS subdomain.
  const preferDirectSerialOnWorker = !isNodeRuntime() && canUseSerialConsole && isRawIpv4Target;

  const activateViaSerialConsole = async (): Promise<Response> => {
    // Release idle Worker MySQL connection (mantahost.com wait_timeout / max_user_connections) before long WS session.
    await releaseWorkerMysqlConnection(env).catch(() => {});
    const installUrl = `${publicOrigin}/api/vps/install.sh?port=${agentPort}`;
    const consoleRes = await provisionViaTokenKodingSerialConsole({
      tkApiKey: tk.value,
      vpsId: order.vps!.vpsId!,
      username,
      password: sshPassword,
      agentPort,
      installUrl,
    });

    if (consoleRes.ok) {
      const agentToken = consoleRes.agentToken;
      const connectedUser = consoleRes.loginUser || username;
      let targetHost = publicIp;
      let targetPort = agentPort;
      let reachable = false;
      let extStatus: any = null;
      let extLatencyMs: number | null = null;

      // On Cloudflare Workers with raw IPv4, enable TokenKoding HTTPS temporary subdomain (port 443) first
      // so status checks, sync, and live WebSockets run over HTTPS/443 without raw TCP failures.
      const trySubdomainFirst = async () => {
        const subdomainHost = await ensureTokenKodingHttpsSubdomain(
          tk.value,
          order.vps!.vpsId!,
          agentPort
        );
        if (!subdomainHost) return false;
        const subProbe = await waitForVpsAgentStatus({
          host: subdomainHost,
          port: 443,
          userId: effectiveUserId,
          agentToken,
          attempts: 8,
          delayMs: 1200,
          timeoutMs: 5000,
        });
        if (subProbe.ok) {
          targetHost = subdomainHost;
          targetPort = 443;
          reachable = true;
          extStatus = subProbe.status;
          extLatencyMs = subProbe.latencyMs;
          return true;
        }
        return false;
      };

      const tryDirectIp = async () => {
        const directProbe = await waitForVpsAgentStatus({
          host: publicIp,
          port: agentPort,
          userId: effectiveUserId,
          agentToken,
          attempts: 2,
          delayMs: 800,
          timeoutMs: 4000,
        });
        if (directProbe.ok) {
          reachable = true;
          extStatus = directProbe.status;
          extLatencyMs = directProbe.latencyMs;
          return true;
        }
        return false;
      };

      if (!isNodeRuntime() && isRawIpv4Target) {
        const subOk = await trySubdomainFirst();
        if (!subOk) await tryDirectIp();
      } else {
        const directOk = await tryDirectIp();
        if (!directOk) await trySubdomainFirst();
      }

      // Push initial MT credentials & Auto-Trade config to the worker immediately if reachable
      if (reachable) {
        try {
          const syncRes = await vpsAgentHttpRequest({
            host: targetHost,
            port: targetPort,
            path: `/api/vps/sync?userId=${encodeURIComponent(effectiveUserId)}`,
            method: 'POST',
            agentToken,
            body: JSON.stringify(mergedSyncPayload),
            timeoutMs: 9000,
          });
          if (syncRes.ok) {
            const parsedSync = JSON.parse(syncRes.text);
            if (parsedSync && parsedSync.ok !== false) {
              extStatus = parsedSync;
            }
          }
        } catch {
          // client will also sync after activation
        }
      }

      const hostInfo = await resolveVpsHostNetworkInfo(publicIp).catch(() => null);
      const profile = {
        host: targetHost,
        sshPort,
        username: connectedUser,
        agentPort: targetPort,
        agentToken,
        label: `${connectedUser}@${targetHost}`,
        provisionedAtMs: Date.now(),
        lastSyncedAtMs: Date.now(),
        expiresAtMs: mergedSyncPayload.expiresAtMs ?? null,
        billingCycleDays: mergedSyncPayload.billingCycleDays ?? null,
        hostInfo: hostInfo
          ? { ...hostInfo, ...(extLatencyMs !== null ? { latencyMs: extLatencyMs } : {}) }
          : null,
      };

      if (order.passwordEnc) {
        order.passwordEnc = null;
        order.updatedAt = new Date().toISOString();
        await persistOrder(order, env).catch(() => {});
      }

      return shopJson(req, {
        status: 'success',
        success: true,
        data: {
          profile,
          status: extStatus,
          reachableExternally: reachable,
          viaConsole: true,
          order: serializeOrderForClient(order, env),
        },
      });
    }

    const consoleError = 'error' in consoleRes ? consoleRes.error : 'tidak diketahui';
    const consoleCode = 'code' in consoleRes ? consoleRes.code : 'CONSOLE_FAILED';
    return shopJson(
      req,
      {
        status: 'error',
        code: consoleCode,
        message: consoleError,
      },
      consoleCode === 'VPS_AUTH_FAILED' ? 401 : 502
    );
  };

  if (preferDirectSerialOnWorker) {
    return await activateViaSerialConsole();
  }

  const forwardHeaders = new Headers();
  forwardHeaders.set('Content-Type', 'application/json');
  // Fast-fail direct SSH when we have a Serial Console fallback available so users never wait 25-50s
  if (canUseSerialConsole) {
    forwardHeaders.set('X-MFX-Fast-Fail', '1');
  }
  const authHeader = req.headers.get('Authorization');
  if (authHeader) forwardHeaders.set('Authorization', authHeader);
  const cookieHeader = req.headers.get('Cookie');
  if (cookieHeader) forwardHeaders.set('Cookie', cookieHeader);

  const provisionReq = new Request(req.url, {
    method: 'POST',
    headers: forwardHeaders,
    body: JSON.stringify(forwardPayload),
  });

  await releaseWorkerMysqlConnection(env).catch(() => {});
  const provisionRes = await handleVpsProvision(provisionReq, env);
  const provisionData = (await provisionRes.json().catch(() => ({}))) as Record<string, any>;

  // Case 1: SSH succeeded — if direct IP:port is unreachable from Cloudflare Workers,
  // auto-enable TokenKoding's HTTPS temporary subdomain so HTTP/WS work over port 443.
  if (provisionRes.ok && provisionData?.success && provisionData?.profile) {
    let finalProfile = provisionData.profile;
    let finalStatus = provisionData.status || null;
    let finalReachable = provisionData.reachableExternally !== false;

    if (!finalReachable && isLinuxVps && tk.value && order.vps.vpsId && finalProfile.agentToken) {
      const subdomainHost = await ensureTokenKodingHttpsSubdomain(tk.value, order.vps.vpsId, agentPort);
      if (subdomainHost) {
        const probe = await waitForVpsAgentStatus({
          host: subdomainHost,
          port: 443,
          userId: effectiveUserId,
          agentToken: finalProfile.agentToken,
          attempts: 6,
          delayMs: 1200,
          timeoutMs: 5000,
        });
        if (probe.ok) {
          finalProfile = {
            ...finalProfile,
            host: subdomainHost,
            agentPort: 443,
            label: `${username}@${subdomainHost}`,
            ...(finalProfile.hostInfo && probe.latencyMs !== null
              ? { hostInfo: { ...finalProfile.hostInfo, latencyMs: probe.latencyMs } }
              : {}),
          };
          finalStatus = probe.status || finalStatus;
          finalReachable = true;
        }
      }
    }

    if (order.passwordEnc) {
      order.passwordEnc = null;
      order.updatedAt = new Date().toISOString();
      await persistOrder(order, env).catch(() => {});
    }

    return shopJson(req, {
      status: 'success',
      success: true,
      data: {
        profile: finalProfile,
        status: finalStatus,
        reachableExternally: finalReachable,
        order: serializeOrderForClient(order, env),
      },
    });
  }

  // Case 2: SSH failed due to Cloudflare Workers raw TCP block / proxy request failed / timeout —
  // automatically fall back to TokenKoding Serial Console WebSocket (pure outbound WSS/443).
  const sshErrorMsg = String(provisionData?.error || '');
  const isNetworkSshError =
    /tidak dapat dijangkau|proxy request failed|HTTP-based service|melebihi batas waktu|ETIMEDOUT|ECONNREFUSED|ditolak oleh VPS|timed out|no answer within/i.test(
      sshErrorMsg
    );

  if (isNetworkSshError && canUseSerialConsole) {
    return await activateViaSerialConsole();
  }

  return shopJson(
    req,
    {
      status: 'error',
      message: provisionData?.error || 'Gagal memasang agen Auto-Trade di VPS.',
    },
    provisionRes.status >= 400 && provisionRes.status < 600 ? provisionRes.status : 500
  );
}

// ==================== VPS INTERACTIVE CONSOLE PROXY ====================

export interface ConsoleProxyTicketPayload {
  orderId: string;
  userId: string;
  upstreamPath: string;
  mode: string;
  exp: number;
}

export function verifyVpsShopConsoleTicket(
  ticket: string,
  expectedOrderId: string,
  env?: Env
): ConsoleProxyTicketPayload | null {
  const clean = String(ticket || '').trim();
  if (!clean) return null;
  const raw = decryptSecret(clean, env);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ConsoleProxyTicketPayload;
    if (
      !parsed ||
      parsed.orderId !== expectedOrderId ||
      typeof parsed.upstreamPath !== 'string' ||
      !parsed.upstreamPath.startsWith('/api/vps/console?ticket=') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// POST /api/vps-shop/orders/:id/console-ticket
export async function handleVpsShopCreateConsoleTicket(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const ticketRes = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/console-ticket`,
    { method: 'POST', timeoutMs: 12_000 }
  );
  if (!ticketRes.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(
        ticketRes.status,
        ticketRes.json,
        'Gagal membuka sesi konsol VPS. Pastikan VPS dalam kondisi menyala.'
      ),
      ticketRes.status >= 400 && ticketRes.status < 600 ? ticketRes.status : 502
    );
  }

  const ticketData = ticketRes.json?.data || ticketRes.json || {};
  const ticketPath =
    typeof ticketData.path === 'string' && ticketData.path.startsWith('/api/vps/console?ticket=')
      ? ticketData.path
      : typeof ticketData.ticket === 'string' && ticketData.ticket
        ? `/api/vps/console?ticket=${encodeURIComponent(ticketData.ticket)}`
        : '';

  if (!ticketPath) {
    return shopError(req, 'Sesi konsol VPS tidak valid dari server penyedia.', 502);
  }

  const mode = String(ticketData.mode || 'serial').toLowerCase();
  const payload: ConsoleProxyTicketPayload = {
    orderId: ctx.order.id,
    userId: ctx.user.id,
    upstreamPath: ticketPath,
    mode,
    exp: Date.now() + 120_000,
  };
  const localTicket = encryptSecret(JSON.stringify(payload), env);
  const wsPath = `/api/vps-shop/orders/${encodeURIComponent(ctx.order.id)}/console?ticket=${encodeURIComponent(localTicket)}`;

  return shopJson(req, {
    status: 'success',
    data: {
      ok: true,
      mode,
      wsPath,
      expiresInSec: 120,
    },
  });
}

// GET /api/vps-shop/orders/:id/console?ticket=... (Cloudflare Workers WebSocketPair upgrade)
export async function handleVpsShopConsoleWsUpgrade(
  req: Request,
  orderId: string,
  url: URL,
  env?: Env
): Promise<Response> {
  const upgradeHeader = (req.headers.get('upgrade') || '').trim().toLowerCase();
  if (upgradeHeader !== 'websocket') {
    return shopError(req, 'Koneksi WebSocket diperlukan untuk konsol VPS.', 426);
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
        return shopError(req, 'Origin konsol WebSocket tidak diizinkan.', 403);
      }
    } catch {
      return shopError(req, 'Origin konsol WebSocket tidak valid.', 403);
    }
  }

  const ticket = url.searchParams.get('ticket') || '';
  const payload = verifyVpsShopConsoleTicket(ticket, orderId, env);
  if (!payload) {
    return shopError(req, 'Tiket konsol VPS tidak valid atau sudah kedaluwarsa.', 401);
  }

  try {
    const upstreamRes = await fetch(`https://api.tokenkoding.id${payload.upstreamPath}`, {
      headers: { Upgrade: 'websocket' },
    });
    const upstreamWs = (upstreamRes as any)?.webSocket;
    const WsPairCtor = (globalThis as any).WebSocketPair;
    if (!upstreamWs || typeof WsPairCtor !== 'function') {
      return shopError(req, 'Gagal menyambungkan WebSocket konsol VPS.', 502);
    }

    const pair = new WsPairCtor();
    const clientWs = pair[0];
    const serverWs = pair[1];
    upstreamWs.accept();
    serverWs.accept();

    let closed = false;
    const closeBoth = (code = 1000, reason = '') => {
      if (closed) return;
      closed = true;
      const safeCode =
        code >= 1000 && code <= 4999 && code !== 1004 && code !== 1005 && code !== 1006 && code !== 1015
          ? code
          : 1000;
      try {
        serverWs.close(safeCode, reason);
      } catch {
        // ignore
      }
      try {
        upstreamWs.close(safeCode, reason);
      } catch {
        // ignore
      }
    };

    upstreamWs.addEventListener('message', (ev: any) => {
      if (!closed) {
        try {
          serverWs.send(ev.data);
        } catch {
          closeBoth(1011, 'send error');
        }
      }
    });
    serverWs.addEventListener('message', (ev: any) => {
      if (!closed) {
        try {
          upstreamWs.send(ev.data);
        } catch {
          closeBoth(1011, 'upstream send error');
        }
      }
    });
    upstreamWs.addEventListener('close', (ev: any) =>
      closeBoth(ev?.code || 1000, ev?.reason || '')
    );
    serverWs.addEventListener('close', (ev: any) =>
      closeBoth(ev?.code || 1000, ev?.reason || '')
    );
    upstreamWs.addEventListener('error', () => closeBoth(1011, 'upstream error'));
    serverWs.addEventListener('error', () => closeBoth(1011, 'client error'));

    return new Response(null, { status: 101, webSocket: clientWs } as any);
  } catch (err: any) {
    return shopError(
      req,
      err?.message || 'Gagal membuka koneksi konsol VPS.',
      502
    );
  }
}

// POST /api/vps-shop/orders/:id/bind-agent-token
// Checks direct IP:port first, and if blocked, automatically enables HTTPS fallback on port 443.
export async function handleVpsShopBindAgentToken(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => ({}))) as Record<string, any>;
  const agentToken = String(body.agentToken || '').trim();
  if (!/^[0-9a-f]{32,128}$/i.test(agentToken)) {
    return shopError(req, 'Format Token Agen tidak valid.', 400);
  }
  const publicIp = String(ctx.order.vps?.publicIp || '').trim();
  if (!publicIp) {
    return shopError(req, 'IP Publik VPS belum tersedia.', 409);
  }
  const sshPort = Number(ctx.order.vps?.sshPort || 22);
  const username = String(ctx.order.vps?.loginUser || 'root').trim() || 'root';
  const agentPort = pickBestAgentPort(
    sshPort,
    ctx.order.vps?.ports,
    body.agentPort,
    ctx.order.vps?.sharedPorts
  );

  let targetHost = publicIp;
  let targetPort = agentPort;
  let reachable = false;

  const directProbe = await waitForVpsAgentStatus({
    host: publicIp,
    port: agentPort,
    userId: ctx.user.id,
    agentToken,
    attempts: 2,
    delayMs: 600,
    timeoutMs: 3000,
  });
  if (directProbe.ok) {
    reachable = true;
  } else if (ctx.tkApiKey && ctx.vpsId) {
    const subdomainHost = await ensureTokenKodingHttpsSubdomain(
      ctx.tkApiKey,
      ctx.vpsId,
      agentPort
    );
    if (subdomainHost) {
      const subProbe = await waitForVpsAgentStatus({
        host: subdomainHost,
        port: 443,
        userId: ctx.user.id,
        agentToken,
        attempts: 5,
        delayMs: 1000,
        timeoutMs: 4000,
      });
      if (subProbe.ok) {
        targetHost = subdomainHost;
        targetPort = 443;
        reachable = true;
      }
    }
  }

  const rawPeriodEndMs = ctx.order.vps?.currentPeriodEnd
    ? Date.parse(ctx.order.vps.currentPeriodEnd)
    : NaN;
  const expiresAtMs =
    Number.isFinite(rawPeriodEndMs) && rawPeriodEndMs > Date.now()
      ? Math.round(rawPeriodEndMs)
      : null;
  const billingCycleDays = expiresAtMs
    ? Math.max(1, Math.min(3650, Math.ceil((expiresAtMs - Date.now()) / 86_400_000)))
    : Math.max(1, Math.round(Number(ctx.order.periods || 1) * 30));

  return shopJson(req, {
    status: 'success',
    data: {
      profile: {
        host: targetHost,
        agentPort: targetPort,
        agentToken,
        sshPort,
        username,
        expiresAtMs,
        billingCycleDays,
      },
      reachableExternally: reachable,
    },
  });
}

// ==================== VPS LIFECYCLE MANAGEMENT HANDLERS ====================

const DOMAIN_NAME_RE =
  /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const SAFE_SSH_KEY_RE = /^(?:ssh-(?:rsa|ed25519|dss)|ecdsa-sha2-nistp(?:256|384|521)|sk-(?:ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)\s+[A-Za-z0-9+/=]{20,}(?:\s+[^\r\n]*)?$/;
const VALID_POWER_ACTIONS = new Set<VpsPowerAction>(['start', 'stop', 'reboot', 'poweroff']);
const VALID_RESOURCE_RANGES = new Set<VpsResourceRange>(['1h', '24h', '7d', '30d']);
const VALID_SMTP_KINDS = new Set(['transaksional', 'newsletter', 'server_email']);

interface OwnedVpsContext {
  user: AuthUser;
  isAdmin: boolean;
  order: StoredVpsShopOrder;
  vpsId: string;
  tkApiKey: string;
}

async function loadOwnedVpsOrder(
  req: Request,
  orderId: string,
  env: Env | undefined,
  options: { requireMutationTrust: boolean }
): Promise<OwnedVpsContext | Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return shopError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (options.requireMutationTrust && !isTrustedMutationRequest(req, auth.source)) {
    return shopError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan VPS tidak ditemukan.', 404);
  const admin = isAdminRole(auth.user.role);
  if (order.userId !== auth.user.id && !admin) {
    return shopError(req, 'Akses ditolak.', 403);
  }
  if (!order.vps?.vpsId) {
    return shopError(req, 'Server VPS belum tersedia untuk dikelola.', 409);
  }
  const tk = getEffectiveTokenKodingKey(env);
  if (!tk.value) {
    return shopError(req, 'Layanan penyedia VPS belum dikonfigurasi di server.', 503);
  }
  return {
    user: auth.user,
    isAdmin: admin,
    order,
    vpsId: order.vps.vpsId,
    tkApiKey: tk.value,
  };
}

function mapTokenKodingErrorMessage(status: number, json: any, fallback: string): string {
  // TokenKoding uses OpenAI-compatible errors: { error: { message, type, code, param } }
  const errObj = json?.error && typeof json.error === 'object' ? json.error : null;
  const code = String(
    errObj?.code || json?.code || (typeof json?.error === 'string' ? json.error : '')
  ).trim();
  const map: Record<string, string> = {
    insufficient_scope: 'API Key penyedia belum memiliki izin kelola VPS.',
    agent_key_mcp_only: 'API Key penyedia tidak valid untuk REST API.',
    not_found: 'Server VPS atau domain tidak ditemukan di provider.',
    invalid_state: 'Aksi tidak dapat dijalankan pada status VPS saat ini.',
    vps_paused: 'VPS sedang dijeda. Hubungi admin untuk informasi lebih lanjut.',
    vps_preparing: 'VPS masih dalam persiapan awal. Tunggu hingga status Menyala.',
    vps_not_ready: 'VPS belum siap atau sedang tidak dapat diubah.',
    vps_not_running: 'Aksi ini membutuhkan VPS dalam kondisi menyala.',
    account_suspended: 'Akses VPS ditangguhkan oleh provider.',
    dns_not_ready: 'A record domain belum mengarah ke IP publik VPS. Tunggu propagasi DNS atau aktifkan antrean DNS otomatis.',
    txt_not_ready: 'Record TXT verifikasi (_domain-verify) belum terdeteksi atau nilainya belum sesuai.',
    domain_limit_reached: 'Batas jumlah domain untuk VPS ini sudah tercapai.',
    domain_exists: 'Domain sudah terdaftar pada VPS.',
    domain_taken: 'Domain sudah dipakai layanan lain.',
    pending_limit: 'Antrean domain menunggu DNS sudah penuh (maks. 500 per VPS).',
    platform_domain: 'Domain milik platform tidak dapat digunakan.',
    invalid_domain: 'Format domain tidak valid.',
    invalid_port: 'Port tujuan domain harus antara 80 sampai 65535.',
    no_panel: 'Tujuan "panel" hanya untuk VPS dengan template berpanel.',
    panel_port_locked: 'Port domain panel terkunci otomatis ke port panel.',
    slug_exhausted: 'Alamat subdomain sementara belum tersedia. Silakan coba lagi.',
    smtp_not_eligible: 'Port 25 / SMTP hanya bisa diajukan oleh VPS dengan IPv4 Dedicated aktif.',
    smtp_request_exists: 'Pengajuan pembukaan port 25 / SMTP masih menunggu peninjauan.',
    invalid_mail_kind: 'Jenis email harus transaksional, newsletter, atau server_email.',
    invalid_volume: 'Perkiraan volume email per hari harus antara 1–1.000.000.',
    agreement_required: 'Centang persetujuan aturan anti-spam terlebih dahulu.',
    invalid_name: 'Nama VPS tidak valid (1–40 karakter huruf, angka, spasi, titik, garis bawah/hubung).',
    name_taken: 'Nama VPS sudah dipakai. Gunakan nama lain.',
    edge_failed: 'Pintu masuk domain mengalami gangguan. Coba lagi beberapa menit lagi.',
    edge_unavailable: 'Layanan domain sementara tidak tersedia.',
    vps_unreachable: 'Server VPS tidak dapat dihubungi. Coba lagi beberapa saat.',
    vps_agent_error: 'Perintah ke server VPS gagal dijalankan. Coba lagi.',
    vps_unavailable: 'Layanan VPS sementara tidak tersedia.',
    rate_limited: 'Terlalu banyak permintaan. Coba kembali beberapa saat lagi.',
  };
  if (code && map[code]) return map[code];
  const rawCandidate =
    typeof errObj?.message === 'string'
      ? errObj.message
      : typeof json?.message === 'string'
        ? json.message
        : typeof json?.error === 'string'
          ? json.error
          : '';
  const rawMsg = sanitizeText(rawCandidate, 240);
  if (rawMsg && !/sk_|tk_|bearer|api.?key|saldo|balance/i.test(rawMsg)) {
    return rawMsg;
  }
  if (status === 404) return 'Data tidak ditemukan di provider.';
  if (status === 409) return 'Status VPS saat ini belum mendukung aksi tersebut.';
  if (status === 429) return 'Terlalu banyak permintaan. Silakan tunggu sebentar.';
  return fallback;
}

async function callTokenKodingVpsApi(
  tkApiKey: string,
  subPath: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    timeoutMs?: number;
  }
): Promise<{ ok: boolean; status: number; json: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || TOKENKODING_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${tkApiKey}`,
      Accept: 'application/json',
      'User-Agent': 'MasterFX-VPS-Shop/1.0',
    };
    let bodyStr: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      bodyStr = JSON.stringify(options.body);
    }
    const res = await fetch(`${TOKENKODING_API_BASE}${subPath}`, {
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
      json = null;
    }
    return { ok: res.ok, status: res.status, json };
  } catch (err: any) {
    return {
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      json: {
        message:
          err?.name === 'AbortError'
            ? 'Koneksi ke server provider melebihi batas waktu.'
            : 'Gagal menghubungi server provider VPS.',
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function applyVpsDetailToOrder(
  order: StoredVpsShopOrder,
  raw: any,
  env?: Env
): Promise<boolean> {
  const vpsObj = mapTokenKodingVpsObject(raw);
  if (!vpsObj) return false;
  order.vps = vpsObj;
  if (typeof raw?.name === 'string' && VPS_NAME_RE.test(raw.name)) {
    order.vpsName = raw.name;
  }
  if (typeof raw?.os === 'string' && raw.os.trim()) {
    order.osKey = raw.os.trim();
  }
  if (vpsObj.vpsStatus === 'running' || vpsObj.vpsStatus === 'stopped' || vpsObj.vpsStatus === 'paused') {
    order.status = 'RUNNING';
  } else if (vpsObj.vpsStatus === 'preparing' || vpsObj.vpsStatus === 'creating') {
    order.status = 'PREPARING';
  } else if (vpsObj.vpsStatus === 'error') {
    order.status = 'PROVISION_FAILED';
    order.provisionError = vpsObj.lastError || 'VPS mengalami error di provider.';
  }
  order.updatedAt = new Date().toISOString();
  await persistOrder(order, env).catch(() => {});
  return true;
}

function parseValidatedDomainParam(raw: string): string | null {
  const d = String(raw || '').trim().toLowerCase().replace(/\.$/, '');
  if (!DOMAIN_NAME_RE.test(d)) return null;
  return d;
}

function parseValidatedWebPort(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 80 || n > 65535) return null;
  return n;
}

// POST /api/vps-shop/orders/:id/power
export async function handleVpsShopPowerAction(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = String(body?.action || '').trim().toLowerCase() as VpsPowerAction;
  if (!VALID_POWER_ACTIONS.has(action)) {
    return shopError(req, 'Aksi daya tidak valid. Gunakan start, stop, reboot, atau poweroff.', 400);
  }

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/${action}`,
    { method: 'POST', timeoutMs: 35_000 }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal menjalankan aksi daya VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const updated = await applyVpsDetailToOrder(ctx.order, upstream.json?.data || upstream.json, env);
  if (!updated) {
    await refreshTokenKodingVpsDetails(ctx.order, env);
  }

  await logAudit(env, {
    actorUserId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: `vps_shop.vps.power.${action}`,
    targetType: 'vps_order',
    targetId: ctx.order.id,
    details: { vpsId: ctx.vpsId, vpsStatus: ctx.order.vps?.vpsStatus || null },
    ipAddress: getClientIp(req),
  });

  return shopJson(req, {
    status: 'success',
    data: { action, order: serializeOrderForClient(ctx.order, env) },
  });
}

// PATCH /api/vps-shop/orders/:id/rename
export async function handleVpsShopRenameVps(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const nextName = String(body?.name || '').trim().toLowerCase();
  if (!VPS_NAME_RE.test(nextName)) {
    return shopError(
      req,
      'Nama VPS harus 3–32 karakter (huruf kecil, angka, tanda hubung -).',
      400
    );
  }

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}`,
    { method: 'PATCH', body: { name: nextName } }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal mengubah nama VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  ctx.order.vpsName = nextName;
  const updated = await applyVpsDetailToOrder(ctx.order, upstream.json?.data || upstream.json, env);
  if (!updated) {
    ctx.order.updatedAt = new Date().toISOString();
    await persistOrder(ctx.order, env).catch(() => {});
  }

  return shopJson(req, {
    status: 'success',
    data: { order: serializeOrderForClient(ctx.order, env) },
  });
}

// POST /api/vps-shop/orders/:id/password
export async function handleVpsShopResetPassword(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === 'string' ? body.password : '';
  const pwErr = validateVpsPassword(password);
  if (pwErr) return shopError(req, pwErr, 400);

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/password`,
    { method: 'POST', body: { password }, timeoutMs: 30_000 }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal mengganti password root VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  // Never keep old saved password once rotated
  if (ctx.order.passwordEnc) {
    ctx.order.passwordEnc = null;
    ctx.order.updatedAt = new Date().toISOString();
    await persistOrder(ctx.order, env).catch(() => {});
  }

  await logAudit(env, {
    actorUserId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: 'vps_shop.vps.password_reset',
    targetType: 'vps_order',
    targetId: ctx.order.id,
    details: { vpsId: ctx.vpsId },
    ipAddress: getClientIp(req),
  });

  return shopJson(req, {
    status: 'success',
    data: { ok: true, message: 'Password root VPS berhasil diperbarui.' },
  });
}

// POST /api/vps-shop/orders/:id/reinstall
export async function handleVpsShopReinstallVps(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as Record<string, any> | null;
  if (!body || body.confirmWipe !== true) {
    return shopError(
      req,
      'Centang konfirmasi penghapusan seluruh data disk sebelum install ulang OS.',
      400
    );
  }

  const os = String(body.os || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,40}$/i.test(os)) {
    return shopError(req, 'Pilihan sistem operasi tidak valid.', 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const sshKey = typeof body.sshKey === 'string' ? body.sshKey.trim() : '';
  if (!password && !sshKey) {
    return shopError(req, 'Isi password root baru atau SSH public key untuk install ulang OS.', 400);
  }
  if (password) {
    const pwErr = validateVpsPassword(password);
    if (pwErr) return shopError(req, pwErr, 400);
  }
  if (sshKey) {
    if (sshKey.length > 2000 || !SAFE_SSH_KEY_RE.test(sshKey)) {
      return shopError(req, 'Format SSH public key tidak valid.', 400);
    }
  }

  const payload: Record<string, unknown> = { os };
  if (password) payload.password = password;
  if (sshKey) payload.ssh_key = sshKey;
  if (typeof body.template === 'string' && body.template.trim()) {
    const tpl = body.template.trim();
    if (!/^[a-z0-9][a-z0-9._-]{1,29}$/i.test(tpl)) {
      return shopError(req, 'Template aplikasi tidak valid.', 400);
    }
    payload.template = tpl;
    payload.template_agreed = Boolean(body.templateAgreed);
  }

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/reinstall`,
    { method: 'POST', body: payload, timeoutMs: 60_000 }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal menjalankan install ulang OS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  ctx.order.passwordEnc = null;
  ctx.order.osKey = os;
  ctx.order.templateKey = typeof payload.template === 'string' ? payload.template : null;
  const updated = await applyVpsDetailToOrder(ctx.order, upstream.json?.data || upstream.json, env);
  if (!updated) {
    ctx.order.status = 'PREPARING';
    ctx.order.updatedAt = new Date().toISOString();
    await persistOrder(ctx.order, env).catch(() => {});
  }

  await logAudit(env, {
    actorUserId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: 'vps_shop.vps.reinstall',
    targetType: 'vps_order',
    targetId: ctx.order.id,
    details: { vpsId: ctx.vpsId, os, template: payload.template || null },
    ipAddress: getClientIp(req),
  });

  return shopJson(req, {
    status: 'success',
    data: { order: serializeOrderForClient(ctx.order, env) },
  });
}

// GET /api/vps-shop/orders/:id/panel-login
export async function handleVpsShopGetPanelLogin(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/panel-login`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Info login panel belum tersedia.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const data = upstream.json?.data || upstream.json || {};
  return shopJson(req, {
    status: 'success',
    data: {
      file: typeof data.file === 'string' ? data.file : '',
      text: typeof data.text === 'string' ? data.text : '',
    },
  });
}

// GET /api/vps-shop/orders/:id/resources?range=1h|24h|7d|30d
export async function handleVpsShopGetResources(
  req: Request,
  orderId: string,
  url: URL,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const rawRange = String(url.searchParams.get('range') || '24h').trim();
  const range = VALID_RESOURCE_RANGES.has(rawRange as VpsResourceRange)
    ? (rawRange as VpsResourceRange)
    : '24h';

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/resources?range=${encodeURIComponent(range)}`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memuat metrik pemakaian VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const data = upstream.json?.data || upstream.json || {};
  return shopJson(req, { status: 'success', data });
}

// GET /api/vps-shop/orders/:id/events
export async function handleVpsShopGetEvents(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/events`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memuat riwayat aktivitas VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const rawEvents = Array.isArray(upstream.json?.data) ? upstream.json.data : [];
  const events = rawEvents.slice(0, 100).map((ev: any) => ({
    type: String(ev?.type || 'unknown'),
    actor: String(ev?.actor || 'system'),
    detail: ev?.detail && typeof ev.detail === 'object' ? ev.detail : undefined,
    at: String(ev?.at || ''),
  }));

  return shopJson(req, { status: 'success', data: { events } });
}

// GET /api/vps-shop/orders/:id/alerts
export async function handleVpsShopGetAlerts(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/alerts`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memuat pengaturan peringatan VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const data = upstream.json?.data || upstream.json || {};
  return shopJson(req, { status: 'success', data });
}

// PUT /api/vps-shop/orders/:id/alerts
export async function handleVpsShopUpdateAlerts(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as Record<string, any> | null;
  if (!body || typeof body !== 'object') {
    return shopError(req, 'Format JSON peringatan tidak valid.', 400);
  }

  const payload = {
    enabled: Boolean(body.enabled),
    on_down: Boolean(body.on_down),
    on_disk: Boolean(body.on_disk),
    on_cpu: Boolean(body.on_cpu),
    on_ram: Boolean(body.on_ram),
    via_email: Boolean(body.via_email),
    via_telegram: Boolean(body.via_telegram),
  };

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/alerts`,
    { method: 'PUT', body: payload }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal menyimpan pengaturan peringatan VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const data = upstream.json?.data || upstream.json || payload;
  return shopJson(req, { status: 'success', data });
}

// GET /api/vps-shop/orders/:id/domains
export async function handleVpsShopGetDomains(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/domains`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memuat daftar domain VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// POST /api/vps-shop/orders/:id/domains
export async function handleVpsShopAddDomain(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as Record<string, any> | null;
  const domain = parseValidatedDomainParam(String(body?.domain || ''));
  if (!domain) {
    return shopError(req, 'Format nama domain tidak valid (contoh: app.domainku.com).', 400);
  }
  const port = body?.port !== undefined ? parseValidatedWebPort(body.port) : 80;
  if (!port) {
    return shopError(req, 'Port target domain harus antara 80 sampai 65535.', 400);
  }
  const tujuan = body?.tujuan === 'panel' ? 'panel' : 'situs';
  const tunggu_dns = Boolean(body?.tunggu_dns);

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/domains`,
    { method: 'POST', body: { domain, port, tujuan, tunggu_dns }, timeoutMs: 45_000 }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal menambahkan domain VPS.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const responseStatus = upstream.status === 202 ? 202 : 200;
  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} }, responseStatus);
}

// PATCH /api/vps-shop/orders/:id/domains/:domain
export async function handleVpsShopUpdateDomainPort(
  req: Request,
  orderId: string,
  rawDomain: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const domain = parseValidatedDomainParam(rawDomain);
  if (!domain) return shopError(req, 'Format domain tidak valid.', 400);

  const body = (await req.json().catch(() => null)) as { port?: unknown } | null;
  const port = parseValidatedWebPort(body?.port);
  if (!port) return shopError(req, 'Port harus antara 80 sampai 65535.', 400);

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/domains/${encodeURIComponent(domain)}`,
    { method: 'PATCH', body: { port } }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal mengubah port domain.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// DELETE /api/vps-shop/orders/:id/domains/:domain
export async function handleVpsShopDeleteDomain(
  req: Request,
  orderId: string,
  rawDomain: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const domain = parseValidatedDomainParam(rawDomain);
  if (!domain) return shopError(req, 'Format domain tidak valid.', 400);

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/domains/${encodeURIComponent(domain)}`,
    { method: 'DELETE' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal menghapus domain.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// POST /api/vps-shop/orders/:id/subdomain
export async function handleVpsShopEnableSubdomain(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/subdomain`,
    { method: 'POST' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal mengaktifkan subdomain sementara.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// PATCH /api/vps-shop/orders/:id/subdomain
export async function handleVpsShopUpdateSubdomainPort(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as { port?: unknown } | null;
  const port = parseValidatedWebPort(body?.port);
  if (!port) return shopError(req, 'Port subdomain harus antara 80 sampai 65535.', 400);

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/subdomain`,
    { method: 'PATCH', body: { port } }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal mengubah port subdomain.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// DELETE /api/vps-shop/orders/:id/subdomain
export async function handleVpsShopDisableSubdomain(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/subdomain`,
    { method: 'DELETE' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal menonaktifkan subdomain sementara.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

function sanitizePrivateNetworkResponse(raw: any, isAdmin: boolean) {
  const data = raw?.data || raw || {};
  const result: Record<string, any> = {
    enabled: Boolean(data.enabled),
    private_ip: typeof data.private_ip === 'string' ? data.private_ip : null,
  };
  // Never expose reseller-wide `peers` (other users' VPS names/IPs) to regular users.
  if (isAdmin && Array.isArray(data.peers)) {
    result.peers = data.peers;
  }
  return result;
}

// GET /api/vps-shop/orders/:id/private-network
export async function handleVpsShopGetPrivateNetwork(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/private-network`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memuat status jaringan privat.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, {
    status: 'success',
    data: sanitizePrivateNetworkResponse(upstream.json, ctx.isAdmin),
  });
}

// PUT /api/vps-shop/orders/:id/private-network
export async function handleVpsShopUpdatePrivateNetwork(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
  if (!body || typeof body.enabled !== 'boolean') {
    return shopError(req, 'Parameter enabled harus berupa boolean.', 400);
  }

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/private-network`,
    { method: 'PUT', body: { enabled: body.enabled } }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memperbarui jaringan privat.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const clean = sanitizePrivateNetworkResponse(upstream.json, ctx.isAdmin);
  if (ctx.order.vps) {
    ctx.order.vps.privateNetwork = clean.enabled;
    ctx.order.vps.privateIp = clean.private_ip;
    ctx.order.updatedAt = new Date().toISOString();
    await persistOrder(ctx.order, env).catch(() => {});
  }

  return shopJson(req, { status: 'success', data: clean });
}

// GET /api/vps-shop/orders/:id/smtp
export async function handleVpsShopGetSmtp(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: false });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/smtp`,
    { method: 'GET' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal memuat status port 25 / SMTP.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// POST /api/vps-shop/orders/:id/smtp
export async function handleVpsShopRequestSmtp(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const body = (await req.json().catch(() => null)) as Record<string, any> | null;
  const senderDomain = parseValidatedDomainParam(String(body?.sender_domain || ''));
  if (!senderDomain) {
    return shopError(req, 'Domain pengirim email tidak valid.', 400);
  }
  const mailKind = String(body?.mail_kind || '').trim();
  if (!VALID_SMTP_KINDS.has(mailKind)) {
    return shopError(req, 'Jenis email tidak valid.', 400);
  }
  const volumePerDay = Math.round(Number(body?.volume_per_day));
  if (!Number.isInteger(volumePerDay) || volumePerDay < 1 || volumePerDay > 1_000_000) {
    return shopError(req, 'Perkiraan volume email per hari harus 1–1.000.000.', 400);
  }
  if (body?.agree !== true) {
    return shopError(req, 'Centang persetujuan aturan anti-spam terlebih dahulu.', 400);
  }
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 1000) : '';

  const payload: Record<string, unknown> = {
    sender_domain: senderDomain,
    mail_kind: mailKind,
    volume_per_day: volumePerDay,
    agree: true,
  };
  if (note) payload.note = note;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/smtp`,
    { method: 'POST', body: payload }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal mengajukan pembukaan port 25 / SMTP.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// DELETE /api/vps-shop/orders/:id/smtp
export async function handleVpsShopCancelSmtp(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const ctx = await loadOwnedVpsOrder(req, orderId, env, { requireMutationTrust: true });
  if (ctx instanceof Response) return ctx;

  const upstream = await callTokenKodingVpsApi(
    ctx.tkApiKey,
    `/${encodeURIComponent(ctx.vpsId)}/smtp`,
    { method: 'DELETE' }
  );
  if (!upstream.ok) {
    return shopError(
      req,
      mapTokenKodingErrorMessage(upstream.status, upstream.json, 'Gagal membatalkan pengajuan SMTP.'),
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  return shopJson(req, { status: 'success', data: upstream.json?.data || upstream.json || {} });
}

// ==================== ADMIN HANDLERS ====================

// GET /api/admin/vps-shop/config
export async function handleAdminVpsShopGetConfig(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  await ensureStateLoaded(env);
  return shopJson(req, {
    status: 'success',
    data: { config: buildAdminConfig(req, url, env) },
  });
}

// PUT /api/admin/vps-shop/config
export async function handleAdminVpsShopUpdateConfig(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  await ensureStateLoaded(env);

  let body: UpdateVpsShopAdminConfigInput;
  try {
    body = (await req.json()) as UpdateVpsShopAdminConfigInput;
  } catch {
    return shopError(req, 'Format JSON tidak valid.', 400);
  }

  const prev = memoryState.config;
  const next = normalizeConfig({
    ...prev,
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : prev.enabled,
    title: body.title !== undefined ? body.title : prev.title,
    subtitle: body.subtitle !== undefined ? body.subtitle : prev.subtitle,
    supportNote: body.supportNote !== undefined ? body.supportNote : prev.supportNote,
    markupPercent: body.markupPercent !== undefined ? body.markupPercent : prev.markupPercent,
    markupFlatIdr: body.markupFlatIdr !== undefined ? body.markupFlatIdr : prev.markupFlatIdr,
    allowedPeriods: body.allowedPeriods !== undefined ? body.allowedPeriods : prev.allowedPeriods,
    autoProvision: body.autoProvision !== undefined ? Boolean(body.autoProvision) : prev.autoProvision,
    allowCustomTemplate:
      body.allowCustomTemplate !== undefined ? Boolean(body.allowCustomTemplate) : prev.allowCustomTemplate,
    defaultLocation: body.defaultLocation !== undefined ? body.defaultLocation : prev.defaultLocation,
    defaultOs: body.defaultOs !== undefined ? body.defaultOs : prev.defaultOs,
    defaultTemplate: body.defaultTemplate !== undefined ? body.defaultTemplate : prev.defaultTemplate,
    planOverrides: body.planOverrides !== undefined ? body.planOverrides : prev.planOverrides,
    updatedAt: new Date().toISOString(),
  });
  try {
    await saveConfigToStore(env, next, gate.user.id);
  } catch {
    return shopError(req, 'Gagal menyimpan pengaturan ke database. Silakan coba lagi.', 503);
  }
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'vps_shop.config.update',
    targetType: 'settings',
    targetId: 'vps_shop',
    details: {
      enabled: next.enabled,
      markupPercent: next.markupPercent,
      markupFlatIdr: next.markupFlatIdr,
      autoProvision: next.autoProvision,
      allowCustomTemplate: next.allowCustomTemplate,
    },
    ipAddress: getClientIp(req),
  });

  return shopJson(req, {
    status: 'success',
    data: { config: buildAdminConfig(req, url, env) },
  });
}

// POST /api/admin/vps-shop/test-tokenkoding
export async function handleAdminVpsShopTestTokenKoding(
  req: Request,
  env?: Env
): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  await ensureStateLoaded(env);

  const effectiveKey = getEffectiveTokenKodingKey(env).value;
  if (!effectiveKey) {
    return shopError(req, 'Koneksi penyedia VPS belum dikonfigurasi di server.', 400);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOKENKODING_TIMEOUT_MS);
  try {
    const res = await fetch(TOKENKODING_API_BASE, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${effectiveKey}`,
        Accept: 'application/json',
        'User-Agent': 'MasterFX-VPS-Shop/1.0',
      },
      signal: controller.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const errObj = json?.error && typeof json.error === 'object' ? json.error : null;
      const code = String(
        errObj?.code || json?.code || (typeof json?.error === 'string' ? json.error : '')
      ).trim();
      const rawCandidate =
        typeof errObj?.message === 'string'
          ? errObj.message
          : typeof json?.message === 'string'
            ? json.message
            : typeof json?.error === 'string'
              ? json.error
              : '';
      const hint =
        code === 'insufficient_scope'
          ? 'API Key harus memiliki scope infra:manage.'
          : code === 'agent_key_mcp_only'
            ? 'Gunakan REST API Key biasa, bukan MCP Agent Key.'
            : sanitizeText(rawCandidate, 200) || `HTTP ${res.status}`;
      return shopError(req, `Koneksi penyedia VPS gagal: ${hint}`, 400);
    }
    const vpsList = Array.isArray(json?.data) ? json.data : [];
    return shopJson(req, {
      status: 'success',
      data: {
        ok: true,
        activeVpsCount: vpsList.length,
        message: `Terhubung ke API penyedia VPS (${vpsList.length} VPS aktif).`,
      },
    });
  } catch (err: any) {
    return shopError(req, `Gagal menghubungi API penyedia VPS: ${err?.message || 'timeout'}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

// POST /api/admin/vps-shop/test-payqris
export async function handleAdminVpsShopTestPayqris(
  req: Request,
  env?: Env
): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  await ensureStateLoaded(env);

  const effectiveKey = getEffectivePayqrisKey(env).value;
  if (!effectiveKey) {
    return shopError(req, 'Gateway PayQRIS belum dikonfigurasi di server.', 400);
  }

  try {
    const { status, json } = await fetchPayqrisJson(`${PAYQRIS_API_BASE}/invoices?limit=1&page=1`, {
      method: 'GET',
      apiKey: effectiveKey,
    });
    if (status < 200 || status >= 300 || !json?.success) {
      return shopError(
        req,
        `Koneksi PayQRIS gagal: ${sanitizeText(json?.error || json?.message, 200) || `HTTP ${status}`}`,
        400
      );
    }
    return shopJson(req, {
      status: 'success',
      data: {
        ok: true,
        message: 'Terhubung ke PayQRIS API. Pembayaran QRIS siap digunakan.',
      },
    });
  } catch (err: any) {
    return shopError(req, `Gagal menghubungi PayQRIS: ${err?.message || 'timeout'}`, 502);
  }
}

// GET /api/admin/vps-shop/orders
export async function handleAdminVpsShopListOrders(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  try {
    await ensureStateLoaded(env);
    const orders = (await listAllOrdersFromDb(env)).map((o) => serializeOrderForClient(o, env));
    return shopJson(req, { status: 'success', data: { orders } });
  } catch {
    return shopError(req, 'Gagal memuat pesanan VPS dari database.', 503);
  }
}

// POST /api/admin/vps-shop/orders/:id/sync
export async function handleAdminVpsShopSyncOrder(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan tidak ditemukan.', 404);

  if (order.status === 'AWAITING_PAYMENT') {
    await syncOrderPaymentStatus(order, env);
  } else if (order.vps?.vpsId) {
    await refreshTokenKodingVpsDetails(order, env);
  }
  return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(order, env) } });
}

// POST /api/admin/vps-shop/orders/:id/provision
export async function handleAdminVpsShopProvisionOrder(
  req: Request,
  orderId: string,
  env?: Env
): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;
  await ensureStateLoaded(env);
  let order: StoredVpsShopOrder | null = null;
  try {
    order = await findOrderByIdFromDb(orderId, env);
  } catch {
    return shopError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
  if (!order) return shopError(req, 'Pesanan tidak ditemukan.', 404);
  if (order.status !== 'PAID' && order.status !== 'PROVISION_FAILED') {
    return shopError(req, 'Hanya pesanan berstatus Lunas atau Gagal yang dapat diproses.', 409);
  }
  await ensurePersistentEncKey(env);
  let passwordOverride = '';
  try {
    const contentType = req.headers.get('Content-Type') || '';
    if (contentType.toLowerCase().includes('application/json')) {
      const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
      if (body && typeof body.password === 'string' && body.password.length > 0) {
        if (order.vps?.vpsId) {
          return shopError(req, 'VPS sudah dibuat dan tidak dapat mengubah password pesanan.', 409);
        }
        const pwErr = validateVpsPassword(body.password);
        if (pwErr) return shopError(req, pwErr, 400);
        passwordOverride = body.password;
      }
    }
  } catch {
    // ignore empty body
  }
  if (!passwordOverride && !decryptSecret(order.passwordEnc, env)) {
    return shopJson(
      req,
      {
        status: 'error',
        code: 'PASSWORD_REQUIRED',
        message:
          'Password root pesanan perlu diisi ulang sebelum VPS dapat dibuat. Masukkan password baru (minimal 8 karakter).',
      },
      422
    );
  }
  await provisionOrderOnTokenKoding(order, env, passwordOverride || undefined);
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'vps_shop.order.provision',
    targetType: 'vps_order',
    targetId: order.id,
    details: {
      status: order.status,
      vpsId: order.vps?.vpsId || null,
      passwordReset: Boolean(passwordOverride),
    },
    ipAddress: getClientIp(req),
  });
  return shopJson(req, { status: 'success', data: { order: serializeOrderForClient(order, env) } });
}
