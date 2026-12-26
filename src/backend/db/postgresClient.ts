import { AsyncLocalStorage } from 'node:async_hooks';
import type { Env } from '../types';
import { getNodeBuiltin, isNodeRuntime } from '../utils';
import type {
  AppAnnouncement,
  AppPlatformSettings,
  AuditLogEntry,
  DatabaseStatusInfo,
} from '../../types/auth';
import { DEFAULT_APP_SETTINGS } from '../../types/auth';

export const POSTGRES_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS mfx_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    username VARCHAR(40) NOT NULL UNIQUE,
    email VARCHAR(191) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','banned')),
    avatar_url TEXT NULL,
    bio VARCHAR(500) NULL,
    email_verified SMALLINT NOT NULL DEFAULT 0,
    last_login_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_users_role ON mfx_users (role);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_users_status ON mfx_users (status);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_users_created_at ON mfx_users (created_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_sessions (
    token_hash CHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES mfx_users(id) ON DELETE CASCADE,
    ip_address VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMPTZ NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_sessions_user_id ON mfx_sessions (user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_sessions_expires_at ON mfx_sessions (expires_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_app_settings (
    setting_key VARCHAR(120) NOT NULL PRIMARY KEY,
    setting_value JSONB NOT NULL,
    updated_by VARCHAR(64) NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,

  `CREATE TABLE IF NOT EXISTS mfx_announcements (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    body TEXT NOT NULL,
    level VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (level IN ('info','warning','critical','promo')),
    target_role VARCHAR(32) NOT NULL DEFAULT 'all',
    is_active SMALLINT NOT NULL DEFAULT 1,
    created_by VARCHAR(64) NULL,
    starts_at TIMESTAMPTZ NULL,
    ends_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_announcements_active ON mfx_announcements (is_active, created_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_audit_logs (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    actor_user_id VARCHAR(64) NULL,
    actor_email VARCHAR(191) NULL,
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(60) NULL,
    target_id VARCHAR(120) NULL,
    details_json JSONB NULL,
    ip_address VARCHAR(64) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_audit_created ON mfx_audit_logs (created_at);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_audit_action ON mfx_audit_logs (action);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_audit_actor ON mfx_audit_logs (actor_user_id);`,

  `CREATE TABLE IF NOT EXISTS mfx_chat_messages (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    room VARCHAR(64) NOT NULL,
    sender_id VARCHAR(80) NOT NULL,
    sender_name VARCHAR(60) NOT NULL,
    is_admin SMALLINT NOT NULL DEFAULT 0,
    text_content TEXT NOT NULL,
    image_data_url TEXT NULL,
    signal_json JSONB NULL,
    signal_state_json JSONB NULL,
    client_msg_id VARCHAR(80) NULL,
    reply_to_json JSONB NULL,
    thread_root_id VARCHAR(80) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_chat_room_created ON mfx_chat_messages (room, created_at);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_chat_room_client ON mfx_chat_messages (room, client_msg_id);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_chat_sender ON mfx_chat_messages (sender_id);`,

  `CREATE TABLE IF NOT EXISTS mfx_chat_signal_states (
    room VARCHAR(64) NOT NULL,
    signal_key VARCHAR(120) NOT NULL,
    state_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room, signal_key)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_chat_sig_updated ON mfx_chat_signal_states (room, updated_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_chat_deleted_keys (
    room VARCHAR(64) NOT NULL,
    msg_key VARCHAR(120) NOT NULL,
    deleted_by VARCHAR(80) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room, msg_key)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_chat_del_created ON mfx_chat_deleted_keys (room, created_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_user_state (
    user_id VARCHAR(64) NOT NULL PRIMARY KEY REFERENCES mfx_users(id) ON DELETE CASCADE,
    state_ciphertext TEXT NOT NULL,
    state_version INTEGER NOT NULL DEFAULT 1,
    schema_version SMALLINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_user_state_updated ON mfx_user_state (updated_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_metatrader_accounts (
    id VARCHAR(120) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES mfx_users(id) ON DELETE CASCADE,
    platform VARCHAR(8) NOT NULL DEFAULT 'mt5' CHECK (platform IN ('mt4','mt5')),
    account_number VARCHAR(64) NOT NULL,
    credentials_ciphertext TEXT NOT NULL,
    broker_name VARCHAR(160) NOT NULL DEFAULT '',
    server_name VARCHAR(191) NOT NULL DEFAULT '',
    host VARCHAR(191) NOT NULL,
    port INTEGER NOT NULL DEFAULT 443,
    access_list_json JSONB NULL,
    is_investor SMALLINT NULL,
    is_active SMALLINT NOT NULL DEFAULT 0,
    last_balance NUMERIC(20,4) NULL,
    last_equity NUMERIC(20,4) NULL,
    last_currency VARCHAR(16) NULL,
    last_connected_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, platform, account_number)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_mt_user_active ON mfx_metatrader_accounts (user_id, is_active, last_connected_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_vps_accounts (
    id VARCHAR(128) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES mfx_users(id) ON DELETE CASCADE,
    profile_id VARCHAR(120) NOT NULL,
    label VARCHAR(191) NOT NULL DEFAULT '',
    host VARCHAR(191) NOT NULL,
    ssh_port INTEGER NOT NULL DEFAULT 22,
    username VARCHAR(120) NOT NULL DEFAULT 'root',
    agent_port INTEGER NOT NULL DEFAULT 3847,
    credentials_ciphertext TEXT NOT NULL,
    is_active SMALLINT NOT NULL DEFAULT 0,
    last_mt_account_number VARCHAR(64) NULL,
    reachable_externally SMALLINT NULL,
    meta_json JSONB NULL,
    last_connected_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, profile_id)
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_vps_user_active ON mfx_vps_accounts (user_id, is_active, last_connected_at);`,

  `CREATE TABLE IF NOT EXISTS mfx_social_links (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    platform VARCHAR(40) NOT NULL DEFAULT 'website',
    title VARCHAR(120) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    url VARCHAR(500) NOT NULL,
    is_enabled SMALLINT NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    badge VARCHAR(40) NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_social_links_order ON mfx_social_links (sort_order, is_enabled);`,

  `CREATE TABLE IF NOT EXISTS mfx_vps_shop_orders (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    user_email VARCHAR(191) NOT NULL DEFAULT '',
    user_name VARCHAR(120) NOT NULL DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'AWAITING_PAYMENT',
    vps_name VARCHAR(64) NOT NULL,
    plan_key VARCHAR(40) NOT NULL,
    payqris_invoice_id VARCHAR(128) NULL,
    order_json TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_vps_orders_user_created ON mfx_vps_shop_orders (user_id, created_at);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_vps_orders_status ON mfx_vps_shop_orders (status);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_vps_orders_vps_name ON mfx_vps_shop_orders (vps_name);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_vps_orders_invoice ON mfx_vps_shop_orders (payqris_invoice_id);`,
];

const CORE_TABLE_NAMES = [
  'mfx_users',
  'mfx_sessions',
  'mfx_app_settings',
  'mfx_announcements',
  'mfx_audit_logs',
  'mfx_chat_messages',
  'mfx_chat_signal_states',
  'mfx_chat_deleted_keys',
  'mfx_user_state',
  'mfx_metatrader_accounts',
  'mfx_vps_accounts',
  'mfx_social_links',
  'mfx_vps_shop_orders',
] as const;

export const POSTGRES_SCHEMA_SQL = `-- MasterFX Platform Schema for PostgreSQL (VPSMurah)\n-- Encoding: UTF-8\n\n${POSTGRES_SCHEMA_STATEMENTS.join('\n\n')}\n`;

export interface LocalUserRecord {
  id: string;
  username: string;
  email: string;
  full_name: string;
  password_hash: string;
  role: 'admin' | 'user';
  status: 'active' | 'suspended' | 'banned';
  avatar_url: string | null;
  bio: string | null;
  email_verified: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LocalSessionRecord {
  token_hash: string;
  user_id: string;
  ip_address: string | null;
  user_agent: string | null;
  expires_at: string;
  created_at: string;
  revoked_at: string | null;
}

export interface LocalUserStateRecord {
  user_id: string;
  state_ciphertext: string;
  state_version: number;
  schema_version: number;
  updated_at: string;
}

export interface LocalFallbackState {
  users: LocalUserRecord[];
  sessions: LocalSessionRecord[];
  settings: AppPlatformSettings;
  announcements: AppAnnouncement[];
  auditLogs: AuditLogEntry[];
  userStates: Record<string, LocalUserStateRecord>;
}

export interface ResolvedPostgresConfig {
  configured: boolean;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: 'preferred' | 'required' | 'disabled';
  caCert: string;
}

export interface PgQueryMeta {
  affectedRows: number;
  rowCount: number;
}

export interface PgExecutor {
  query: (sql: string, params?: any[]) => Promise<[any, PgQueryMeta]>;
  execute: (sql: string, params?: any[]) => Promise<[any, PgQueryMeta]>;
  getConnection?: () => Promise<PgClientExecutor>;
  end?: () => Promise<void>;
}

export interface PgClientExecutor extends PgExecutor {
  beginTransaction: () => Promise<void>;
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
  release: () => void;
}

function wrapRawPgQuery(rawTarget: { query: (sql: string, params?: any[]) => Promise<any> }) {
  return async (sql: string, params?: any[]): Promise<[any, PgQueryMeta]> => {
    const res = params && params.length > 0
      ? await rawTarget.query(sql, params)
      : await rawTarget.query(sql);
    const rowCount = typeof res?.rowCount === 'number' ? res.rowCount : Array.isArray(res?.rows) ? res.rows.length : 0;
    const meta: PgQueryMeta = { affectedRows: rowCount, rowCount };
    const command = String(res?.command || '').toUpperCase();
    if (command === 'SELECT' || command === 'SHOW' || (Array.isArray(res?.rows) && res.rows.length > 0)) {
      return [res.rows || [], meta];
    }
    return [meta, meta];
  };
}

function wrapPgClient(client: any): PgClientExecutor {
  const q = wrapRawPgQuery(client);
  return {
    query: q,
    execute: q,
    beginTransaction: async () => {
      await client.query('BEGIN');
    },
    commit: async () => {
      await client.query('COMMIT');
    },
    rollback: async () => {
      await client.query('ROLLBACK');
    },
    release: () => {
      client.release?.();
    },
  };
}

function wrapPgPool(pool: any): PgExecutor {
  const q = wrapRawPgQuery(pool);
  return {
    query: q,
    execute: q,
    getConnection: async () => {
      const client = await pool.connect();
      return wrapPgClient(client);
    },
    end: () => pool.end?.(),
  };
}

interface RequestPostgresScope {
  client: any | null;
  wrappedExecutor: PgExecutor | null;
  configKey: string;
  closed: boolean;
  queryChain: Promise<unknown>;
  initPromise: Promise<PgExecutor | null> | null;
}

const pgRequestAls = new AsyncLocalStorage<RequestPostgresScope>();

function wrapSerializedWorkerClient(client: any, scope: RequestPostgresScope): PgExecutor {
  const rawQuery = wrapRawPgQuery(client);
  const runSerial = <T>(op: () => Promise<T>): Promise<T> => {
    const next = scope.queryChain.then(op, op);
    scope.queryChain = next.catch(() => {});
    return next;
  };
  const q = (sql: string, params?: any[]) => runSerial(() => rawQuery(sql, params));
  return {
    query: q,
    execute: q,
    getConnection: async () => ({
      query: q,
      execute: q,
      beginTransaction: async () => {
        await runSerial(() => client.query('BEGIN'));
      },
      commit: async () => {
        await runSerial(() => client.query('COMMIT'));
      },
      rollback: async () => {
        await runSerial(() => client.query('ROLLBACK'));
      },
      release: () => {},
    }),
    end: () => client.end?.(),
  };
}

export async function runWithPostgresRequestScope<T>(
  ctx: { waitUntil?: (promise: Promise<any>) => void } | undefined,
  fn: () => Promise<T>
): Promise<T> {
  if (isNodeRuntime()) {
    return fn();
  }
  const scope: RequestPostgresScope = {
    client: null,
    wrappedExecutor: null,
    configKey: '',
    closed: false,
    queryChain: Promise.resolve(),
    initPromise: null,
  };
  return pgRequestAls.run(scope, async () => {
    try {
      return await fn();
    } finally {
      scope.closed = true;
      scope.initPromise = null;
      const activeClient = scope.client;
      scope.client = null;
      scope.wrappedExecutor = null;
      if (activeClient && typeof activeClient.end === 'function') {
        const closeTask = scope.queryChain
          .catch(() => {})
          .then(() => safelyCloseHandle(activeClient, 900));
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(closeTask);
        } else {
          await closeTask;
        }
      }
    }
  });
}

let pgRawPool: any = null;
let pgWrappedPool: PgExecutor | null = null;
let nodeInitPoolPromise: Promise<PgExecutor | null> | null = null;
let nodeKeepaliveTimer: ReturnType<typeof setInterval> | null = null;
let pgConfigKey = '';
let pgSchemaReady = false;
let pgSchemaReadyKey = '';
let lastPgError: string | null = null;
let lastPgServerVersion: string | null = null;
let lastPgLatencyMs: number | null = null;
let lastPgCheckedAt = new Date().toISOString();
let pgAvailable = false;
let retryBlockedUntil = 0;
let consecutiveFailures = 0;

// Remember the last working transport (TLS vs plain TCP) per configKey so reconnects stay fast
const preferredPlainByKey = new Map<string, boolean>();

const TABLE_COUNTS_CACHE_TTL_MS = 15_000;
let cachedTableCounts: { key: string; at: number; tables: Array<{ name: string; rowCount: number }> } | null = null;

let fallbackState: LocalFallbackState | null = null;
let fallbackLoaded = false;

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'ENOTFOUND',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  '53300', // too_many_connections
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '55P03', // lock_not_available
]);

export function isTransientPostgresError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || '').toUpperCase();
  if (code && TRANSIENT_PG_CODES.has(code)) return true;
  const msg = String(e.message || err).toLowerCase();
  return (
    msg.includes('connection terminated') ||
    msg.includes('connection reset') ||
    msg.includes('client has encountered a connection error') ||
    msg.includes('socket hang up') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('too many clients') ||
    msg.includes('remaining connection slots are reserved') ||
    msg.includes('connection refused') ||
    msg.includes('timeout expired') ||
    msg.includes('network connection lost')
  );
}

function isConnectionLimitError(err: unknown): boolean {
  if (!err) return false;
  const code = String((err as any)?.code || '').toUpperCase();
  const msg = String((err as any)?.message || err).toLowerCase();
  return (
    code === '53300' ||
    msg.includes('too many clients') ||
    msg.includes('remaining connection slots')
  );
}

function isNoSuchTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as any).code || '').toUpperCase();
  const msg = String((err as any).message || '').toLowerCase();
  return code === '42P01' || /relation\s+"[^"]+"\s+does not exist/i.test(msg);
}

function computeBackoffMs(): number {
  const step = Math.min(consecutiveFailures, 3);
  return Math.min(350, 100 * step);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readEnvVal(key: string, env?: Env): string {
  const fromEnvObj = env && typeof env[key] === 'string' ? (env[key] as string) : '';
  const fromProc =
    typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string'
      ? (process.env[key] as string)
      : '';
  return (fromEnvObj || fromProc || '').trim();
}

export function resolvePostgresConfig(env?: Env): ResolvedPostgresConfig {
  const hyperdrive = env?.HYPERDRIVE;
  const sslEnv = (readEnvVal('POSTGRES_SSL', env) || 'preferred').toLowerCase();
  const sslMode: 'preferred' | 'required' | 'disabled' =
    sslEnv === 'true' || sslEnv === '1' || sslEnv === 'required' || sslEnv === 'require'
      ? 'required'
      : sslEnv === 'false' || sslEnv === '0' || sslEnv === 'none' || sslEnv === 'disabled'
        ? 'disabled'
        : 'preferred';
  const caCert = readEnvVal('POSTGRES_CA_CERT', env);

  if (hyperdrive && hyperdrive.host && hyperdrive.database && hyperdrive.user) {
    return {
      configured: true,
      host: String(hyperdrive.host).trim(),
      port: Number(hyperdrive.port) || 5432,
      database: String(hyperdrive.database).trim(),
      user: String(hyperdrive.user).trim(),
      password: String(hyperdrive.password || ''),
      sslMode: sslMode === 'required' ? 'required' : 'disabled',
      caCert,
    };
  }

  const rawUrl = readEnvVal('POSTGRES_URL', env) || readEnvVal('DATABASE_URL', env);

  if (rawUrl && /^postgres(?:ql)?:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname;
      const port = Number(parsed.port || '5432') || 5432;
      const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
      const user = decodeURIComponent(parsed.username || '');
      const password = decodeURIComponent(parsed.password || '');
      if (host && database && user) {
        const urlSsl = (parsed.searchParams.get('sslmode') || parsed.searchParams.get('ssl-mode') || '').toLowerCase();
        const effectiveSsl: 'preferred' | 'required' | 'disabled' =
          urlSsl === 'require' || urlSsl === 'required' || urlSsl === 'verify-ca' || urlSsl === 'verify-full'
            ? 'required'
            : urlSsl === 'disable' || urlSsl === 'disabled' || urlSsl === 'false'
              ? 'disabled'
              : sslMode;
        return { configured: true, host, port, database, user, password, sslMode: effectiveSsl, caCert };
      }
    } catch {
      // fall through to individual variables
    }
  }

  const host = readEnvVal('POSTGRES_HOST', env);
  const port = Number(readEnvVal('POSTGRES_PORT', env) || '5432') || 5432;
  const database = readEnvVal('POSTGRES_DATABASE', env);
  const user = readEnvVal('POSTGRES_USER', env);
  const password = readEnvVal('POSTGRES_PASSWORD', env);

  return {
    configured: Boolean(host && database && user),
    host,
    port,
    database,
    user,
    password,
    sslMode,
    caCert,
  };
}

function buildConfigKey(cfg: ResolvedPostgresConfig): string {
  return `${cfg.host}:${cfg.port}/${cfg.database}:${cfg.user}:${cfg.sslMode}`;
}

function maskHost(host: string): string {
  if (!host) return '';
  if (host.length <= 6) return '***';
  const parts = host.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    return `${parts[0]}.${parts[1]}.***.${parts[3]}`;
  }
  return host;
}

function sanitizeDbError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Koneksi database gagal';
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://***')
    .replace(/password authentication failed.*/gi, 'autentikasi password ditolak')
    .slice(0, 260);
}

function buildSslOption(cfg: ResolvedPostgresConfig, forcePlain = false): false | Record<string, unknown> {
  if (forcePlain || cfg.sslMode === 'disabled') return false;
  if (cfg.caCert) {
    return {
      ca: cfg.caCert.replace(/\\n/g, '\n'),
      rejectUnauthorized: true,
    };
  }
  return {
    rejectUnauthorized: false,
  };
}

function stopNodeKeepalive(): void {
  if (nodeKeepaliveTimer) {
    clearInterval(nodeKeepaliveTimer);
    nodeKeepaliveTimer = null;
  }
}

function triggerBackgroundReconnect(env?: Env): void {
  if (!isNodeRuntime() || nodeInitPoolPromise) return;
  retryBlockedUntil = 0;
  void getPostgresPool(env, { forceRetry: true }).catch(() => {
    // Silent background reconnect
  });
}

function startNodeKeepalive(): void {
  if (!isNodeRuntime() || nodeKeepaliveTimer) return;
  nodeKeepaliveTimer = setInterval(() => {
    const active = pgRawPool;
    if (!active || !pgAvailable) {
      triggerBackgroundReconnect();
      return;
    }
    const start = Date.now();
    Promise.resolve(active.query('SELECT 1 AS ok'))
      .then(() => {
        lastPgLatencyMs = Date.now() - start;
        lastPgCheckedAt = new Date().toISOString();
        lastPgError = null;
      })
      .catch((err) => {
        if (isTransientPostgresError(err)) {
          lastPgError = sanitizeDbError(err);
          pgAvailable = false;
          triggerBackgroundReconnect();
        }
      });
  }, 15_000);
  if (typeof (nodeKeepaliveTimer as any).unref === 'function') {
    (nodeKeepaliveTimer as any).unref();
  }
}

async function safelyCloseHandle(handle: any, timeoutMs = 1_200): Promise<void> {
  if (!handle) return;
  try {
    if (typeof handle.end === 'function') {
      await Promise.race([
        Promise.resolve(handle.end()).catch(() => {}),
        sleep(timeoutMs),
      ]);
    }
  } catch {
    // ignore close error
  }
}

async function loadPgModule(): Promise<any> {
  const mod = await import(/* @vite-ignore */ 'pg');
  return mod.default || mod;
}

async function createAndVerifyPool(cfg: ResolvedPostgresConfig, forcePlain: boolean): Promise<any> {
  const pg = await loadPgModule();
  const pool = new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    max: 6,
    min: 0,
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
    ssl: buildSslOption(cfg, forcePlain),
    application_name: 'masterfx-server',
  });

  pool.on('error', (err: unknown) => {
    if (pgRawPool === pool && isTransientPostgresError(err)) {
      lastPgError = sanitizeDbError(err);
      pgAvailable = false;
      triggerBackgroundReconnect();
    }
  });

  const client = await pool.connect();
  try {
    const start = Date.now();
    const res = await client.query('SELECT version() AS version');
    lastPgLatencyMs = Date.now() - start;
    const rawVer = res?.rows?.[0]?.version ? String(res.rows[0].version) : '';
    const match = rawVer.match(/PostgreSQL\s+[\d.]+/i);
    lastPgServerVersion = match ? match[0] : rawVer.slice(0, 60) || null;
  } catch (err) {
    client.release();
    await safelyCloseHandle(pool);
    throw err;
  }
  client.release();
  return pool;
}

async function createAndVerifyWorkerClient(
  cfg: ResolvedPostgresConfig,
  forcePlain: boolean
): Promise<any> {
  const pg = await loadPgModule();
  const client = new pg.Client({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    connectionTimeoutMillis: 5_000,
    ssl: buildSslOption(cfg, forcePlain),
    application_name: 'masterfx-worker',
  });
  const start = Date.now();
  await client.connect();
  lastPgLatencyMs = Date.now() - start;
  return client;
}

function shouldRetryWithoutSsl(err: unknown): boolean {
  const msg = String((err as any)?.message || err).toLowerCase();
  return (
    msg.includes('does not support ssl') ||
    msg.includes('server does not support ssl') ||
    msg.includes('ssl connection') ||
    msg.includes('tls') ||
    msg.includes('wrong version number') ||
    msg.includes('no pg_hba.conf entry')
  );
}

async function openWithRememberedSsl(
  cfg: ResolvedPostgresConfig,
  key: string,
  opener: (c: ResolvedPostgresConfig, forcePlain: boolean) => Promise<any>
): Promise<any> {
  const rememberPlain = preferredPlainByKey.get(key) === true;
  if (cfg.sslMode === 'disabled') {
    preferredPlainByKey.set(key, true);
    return opener(cfg, true);
  }
  if (cfg.sslMode === 'required') {
    preferredPlainByKey.set(key, false);
    return opener(cfg, false);
  }
  if (rememberPlain) {
    try {
      return await opener(cfg, true);
    } catch (plainErr) {
      const msg = String((plainErr as any)?.message || plainErr).toLowerCase();
      if (msg.includes('ssl') || msg.includes('tls') || msg.includes('pg_hba')) {
        const handle = await opener(cfg, false);
        preferredPlainByKey.set(key, false);
        return handle;
      }
      throw plainErr;
    }
  }
  try {
    const handle = await opener(cfg, false);
    preferredPlainByKey.set(key, false);
    return handle;
  } catch (sslErr) {
    const code = String((sslErr as any)?.code || '').toUpperCase();
    if (code === '28P01' || isConnectionLimitError(sslErr) || !shouldRetryWithoutSsl(sslErr)) {
      throw sslErr;
    }
    const handle = await opener(cfg, true);
    preferredPlainByKey.set(key, true);
    return handle;
  }
}

async function verifySchemaFastOrSync(executor: PgExecutor, key: string): Promise<void> {
  if (pgSchemaReady && pgSchemaReadyKey === key) return;
  try {
    const placeholders = CORE_TABLE_NAMES.map((_, i) => `$${i + 1}`).join(', ');
    const [checkRows] = await executor.query(
      `SELECT COUNT(*)::int AS tbl_cnt
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_name IN (${placeholders})`,
      [...CORE_TABLE_NAMES]
    );
    const tblCnt = Number((checkRows?.[0] as any)?.tbl_cnt || 0);
    if (tblCnt === CORE_TABLE_NAMES.length) {
      pgSchemaReady = true;
      pgSchemaReadyKey = key;
      return;
    }
  } catch {
    // Missing table or check error — run idempotent DDL sync
  }
  await ensurePostgresSchema(executor);
  pgSchemaReadyKey = key;
}

async function resetActiveConnection(env?: Env): Promise<void> {
  if (!isNodeRuntime()) {
    const scope = pgRequestAls.getStore();
    if (scope) {
      const old = scope.client;
      scope.client = null;
      scope.wrappedExecutor = null;
      scope.initPromise = null;
      if (old) await safelyCloseHandle(old, 800);
    }
    return;
  }
  const old = pgRawPool;
  pgRawPool = null;
  pgWrappedPool = null;
  pgAvailable = false;
  if (old) {
    await safelyCloseHandle(old);
  }
  const cfg = resolvePostgresConfig(env);
  if (cfg.configured && buildConfigKey(cfg) !== pgSchemaReadyKey) {
    pgSchemaReady = false;
    pgSchemaReadyKey = '';
  }
}

export async function getPostgresPool(
  env?: Env,
  options: { forceRetry?: boolean } = {}
): Promise<PgExecutor | null> {
  const cfg = resolvePostgresConfig(env);
  if (!cfg.configured) {
    pgAvailable = false;
    stopNodeKeepalive();
    lastPgError =
      'Variabel POSTGRES_HOST, POSTGRES_DATABASE, POSTGRES_USER, dan POSTGRES_PASSWORD (atau DATABASE_URL) belum dikonfigurasi di server.';
    lastPgCheckedAt = new Date().toISOString();
    return null;
  }

  const key = buildConfigKey(cfg);

  // Worker / non-Node request-scoped serialized client
  if (!isNodeRuntime()) {
    const scope = pgRequestAls.getStore();
    if (scope && !scope.closed && scope.wrappedExecutor && scope.configKey === key && !options.forceRetry) {
      return scope.wrappedExecutor;
    }
    if (scope && !scope.closed && scope.initPromise && scope.configKey === key && !options.forceRetry) {
      return scope.initPromise;
    }
    if (!options.forceRetry && Date.now() < retryBlockedUntil && pgConfigKey === key) {
      return null;
    }

    const doInit = async (): Promise<PgExecutor | null> => {
      if (scope && scope.client && (scope.configKey !== key || options.forceRetry)) {
        const prev = scope.client;
        scope.client = null;
        scope.wrappedExecutor = null;
        await safelyCloseHandle(prev, 800);
      }

      pgConfigKey = key;
      lastPgCheckedAt = new Date().toISOString();

      try {
        const client = await openWithRememberedSsl(cfg, key, createAndVerifyWorkerClient);
        pgAvailable = true;
        lastPgError = null;
        retryBlockedUntil = 0;
        consecutiveFailures = 0;

        const executor = scope && !scope.closed
          ? wrapSerializedWorkerClient(client, scope)
          : wrapPgPool({ query: (s: string, p?: any[]) => client.query(s, p), connect: async () => client, end: () => client.end() });

        if (!pgSchemaReady || pgSchemaReadyKey !== key) {
          try {
            await verifySchemaFastOrSync(executor, key);
          } catch (ddlErr) {
            console.warn('[PostgreSQL][Worker] Schema check failed:', sanitizeDbError(ddlErr));
            pgSchemaReady = false;
            pgSchemaReadyKey = '';
          }
        }

        if (scope && !scope.closed) {
          scope.client = client;
          scope.wrappedExecutor = executor;
          scope.configKey = key;
        }
        return executor;
      } catch (err) {
        pgAvailable = false;
        consecutiveFailures += 1;
        lastPgError = sanitizeDbError(err);
        retryBlockedUntil = Date.now() + computeBackoffMs();
        return null;
      }
    };

    if (scope && !scope.closed) {
      scope.configKey = key;
      const promise = doInit().finally(() => {
        if (scope.initPromise === promise) scope.initPromise = null;
      });
      scope.initPromise = promise;
      return promise;
    }
    return doInit();
  }

  // Node.js runtime path: shared pool + single-flight init mutex + keepalive
  if (pgWrappedPool && pgAvailable && pgConfigKey === key && !options.forceRetry) {
    return pgWrappedPool;
  }
  if (nodeInitPoolPromise && pgConfigKey === key && !options.forceRetry) {
    return nodeInitPoolPromise;
  }
  if (!options.forceRetry && Date.now() < retryBlockedUntil && pgConfigKey === key) {
    return null;
  }

  pgConfigKey = key;

  const initTask = (async (): Promise<PgExecutor | null> => {
    if (pgRawPool && (pgConfigKey !== key || options.forceRetry || !pgAvailable)) {
      const old = pgRawPool;
      pgRawPool = null;
      pgWrappedPool = null;
      await safelyCloseHandle(old);
      if (pgConfigKey !== key) {
        pgSchemaReady = false;
        pgSchemaReadyKey = '';
      }
    }

    lastPgCheckedAt = new Date().toISOString();

    try {
      const pool = await openWithRememberedSsl(cfg, key, createAndVerifyPool);
      const wrapped = wrapPgPool(pool);
      pgRawPool = pool;
      pgWrappedPool = wrapped;
      pgAvailable = true;
      lastPgError = null;
      retryBlockedUntil = 0;
      consecutiveFailures = 0;
      startNodeKeepalive();

      if (!pgSchemaReady || pgSchemaReadyKey !== key) {
        await verifySchemaFastOrSync(wrapped, key);
      }
      return wrapped;
    } catch (err) {
      pgAvailable = false;
      pgRawPool = null;
      pgWrappedPool = null;
      consecutiveFailures += 1;
      lastPgError = sanitizeDbError(err);
      retryBlockedUntil = Date.now() + computeBackoffMs();
      return null;
    }
  })().finally(() => {
    if (nodeInitPoolPromise === initTask) nodeInitPoolPromise = null;
  });

  nodeInitPoolPromise = initTask;
  return initTask;
}

export async function runPostgresOperation<T>(
  env: Env | undefined,
  fn: (pool: PgExecutor) => Promise<T>,
  options: { maxRetries?: number } = {}
): Promise<{ usedPostgres: true; value: T } | { usedPostgres: false }> {
  const cfg = resolvePostgresConfig(env);
  if (!cfg.configured) {
    return { usedPostgres: false };
  }

  const maxRetries = Math.max(0, Math.min(2, options.maxRetries ?? 2));
  let forceRetry = false;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const pool = await getPostgresPool(env, { forceRetry });
    if (!pool) {
      if (attempt < maxRetries) {
        forceRetry = true;
        await sleep(60 + Math.floor(Math.random() * 50));
        continue;
      }
      return { usedPostgres: false };
    }
    try {
      const value = await fn(pool);
      return { usedPostgres: true, value };
    } catch (err) {
      lastErr = err;
      if (isTransientPostgresError(err) && attempt < maxRetries) {
        lastPgError = sanitizeDbError(err);
        await resetActiveConnection(env);
        retryBlockedUntil = 0;
        forceRetry = true;
        await sleep(isConnectionLimitError(err) ? 150 + Math.floor(Math.random() * 100) : 50 + Math.floor(Math.random() * 40));
        continue;
      }
      if (isTransientPostgresError(err)) {
        lastPgError = sanitizeDbError(err);
        pgAvailable = false;
        triggerBackgroundReconnect(env);
        throw err;
      }
      throw err;
    }
  }

  if (lastErr) throw lastErr;
  return { usedPostgres: false };
}

export class PostgresUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'POSTGRES_UNAVAILABLE';
  public readonly configured: boolean;

  constructor(message?: string, configured = false) {
    super(
      message ||
        (configured
          ? 'Permintaan belum dapat diproses. Silakan coba lagi.'
          : 'Layanan database belum tersedia.')
    );
    this.name = 'PostgresUnavailableError';
    this.configured = configured;
  }
}

export function isPostgresUnavailableError(err: unknown): err is PostgresUnavailableError {
  return (
    err instanceof PostgresUnavailableError ||
    (Boolean(err) && typeof err === 'object' && (err as any).code === 'POSTGRES_UNAVAILABLE')
  );
}

export async function requirePostgresPool(env?: Env): Promise<PgExecutor> {
  const cfg = resolvePostgresConfig(env);
  if (!cfg.configured) {
    throw new PostgresUnavailableError(undefined, false);
  }
  const pool = await getPostgresPool(env);
  if (!pool) {
    throw new PostgresUnavailableError('Permintaan belum dapat diproses. Silakan coba lagi.', true);
  }
  return pool;
}

export async function retryWithPostgresSchema<T>(
  env: Env | undefined,
  fn: (pool: PgExecutor) => Promise<T>
): Promise<T> {
  let retriedTransient = false;
  let forceRetry = false;
  while (true) {
    const pool = await getPostgresPool(env, { forceRetry });
    if (!pool) {
      const cfg = resolvePostgresConfig(env);
      if (!cfg.configured) throw new PostgresUnavailableError(undefined, false);
      if (!retriedTransient) {
        retriedTransient = true;
        forceRetry = true;
        retryBlockedUntil = 0;
        await sleep(60);
        continue;
      }
      throw new PostgresUnavailableError('Permintaan belum dapat diproses. Silakan coba lagi.', true);
    }
    try {
      return await fn(pool);
    } catch (err) {
      if (isNoSuchTableError(err)) {
        pgSchemaReady = false;
        pgSchemaReadyKey = '';
        await ensurePostgresSchema(pool);
        const cfg = resolvePostgresConfig(env);
        if (cfg.configured) pgSchemaReadyKey = buildConfigKey(cfg);
        return await fn(pool);
      }
      if (!retriedTransient && isTransientPostgresError(err)) {
        retriedTransient = true;
        lastPgError = sanitizeDbError(err);
        await resetActiveConnection(env);
        retryBlockedUntil = 0;
        forceRetry = true;
        await sleep(60);
        continue;
      }
      throw err;
    }
  }
}

export async function runPostgresTransaction<T>(
  env: Env | undefined,
  fn: (conn: PgExecutor) => Promise<T>
): Promise<T> {
  const runOnce = async (
    pool: PgExecutor
  ): Promise<{ ok: boolean; value?: T; err?: unknown; beforeCommit?: boolean }> => {
    let client: PgClientExecutor | null = null;
    try {
      if (typeof pool.getConnection === 'function') {
        client = await pool.getConnection();
        await client.beginTransaction();
      }
    } catch (connectErr) {
      if (client) {
        try {
          client.release();
        } catch {
          // ignore
        }
      }
      return { ok: false, err: connectErr, beforeCommit: true };
    }
    const exec = client || pool;
    try {
      const result = await fn(exec);
      if (client) await client.commit();
      return { ok: true, value: result };
    } catch (err) {
      if (client) {
        try {
          await client.rollback();
        } catch {
          // ignore rollback error
        }
      }
      return { ok: false, err, beforeCommit: false };
    } finally {
      if (client) {
        try {
          client.release();
        } catch {
          // ignore release error
        }
      }
    }
  };

  let retriedTransient = false;
  let forceRetry = false;
  while (true) {
    const pool = await getPostgresPool(env, { forceRetry });
    if (!pool) {
      const cfg = resolvePostgresConfig(env);
      if (!cfg.configured) throw new PostgresUnavailableError(undefined, false);
      if (!retriedTransient) {
        retriedTransient = true;
        forceRetry = true;
        retryBlockedUntil = 0;
        await sleep(60);
        continue;
      }
      throw new PostgresUnavailableError('Layanan sedang disinkronkan. Silakan coba lagi sebentar.', true);
    }
    const outcome = await runOnce(pool);
    if (outcome.ok) return outcome.value as T;
    if (isNoSuchTableError(outcome.err)) {
      pgSchemaReady = false;
      pgSchemaReadyKey = '';
      await ensurePostgresSchema(pool);
      const cfg = resolvePostgresConfig(env);
      if (cfg.configured) pgSchemaReadyKey = buildConfigKey(cfg);
      const afterSync = await runOnce(pool);
      if (afterSync.ok) return afterSync.value as T;
      throw afterSync.err;
    }
    if (!retriedTransient && outcome.beforeCommit && isTransientPostgresError(outcome.err)) {
      retriedTransient = true;
      lastPgError = sanitizeDbError(outcome.err);
      await resetActiveConnection(env);
      retryBlockedUntil = 0;
      forceRetry = true;
      await sleep(60);
      continue;
    }
    throw outcome.err;
  }
}

export async function ensurePostgresSchema(executor: PgExecutor): Promise<void> {
  for (const stmt of POSTGRES_SCHEMA_STATEMENTS) {
    await executor.query(stmt);
  }
  pgSchemaReady = true;
}

export async function testPostgresConnection(env?: Env): Promise<DatabaseStatusInfo> {
  cachedTableCounts = null;
  retryBlockedUntil = 0;
  const pool = await getPostgresPool(env, { forceRetry: true });
  if (pool) {
    try {
      const start = Date.now();
      const [rows] = await pool.query('SELECT version() AS version');
      lastPgLatencyMs = Date.now() - start;
      lastPgCheckedAt = new Date().toISOString();
      const rawVer = Array.isArray(rows) && rows[0]?.version ? String(rows[0].version) : '';
      const match = rawVer.match(/PostgreSQL\s+[\d.]+/i);
      lastPgServerVersion = match ? match[0] : rawVer.slice(0, 60) || lastPgServerVersion;
      lastPgError = null;
      pgAvailable = true;
      consecutiveFailures = 0;
    } catch (err) {
      lastPgError = sanitizeDbError(err);
      pgAvailable = false;
    }
  }
  return getDatabaseStatus(env);
}

export async function syncPostgresSchemaNow(
  env?: Env
): Promise<{ ok: boolean; status: DatabaseStatusInfo; message: string }> {
  cachedTableCounts = null;
  retryBlockedUntil = 0;
  const pool = await getPostgresPool(env, { forceRetry: true });
  if (!pool) {
    return {
      ok: false,
      status: await getDatabaseStatus(env),
      message: lastPgError || 'PostgreSQL tidak terhubung. Periksa variabel lingkungan di server.',
    };
  }
  try {
    await ensurePostgresSchema(pool);
    const cfg = resolvePostgresConfig(env);
    if (cfg.configured) pgSchemaReadyKey = buildConfigKey(cfg);
    return {
      ok: true,
      status: await getDatabaseStatus(env),
      message: 'Seluruh tabel PostgreSQL berhasil disinkronisasi.',
    };
  } catch (err) {
    lastPgError = sanitizeDbError(err);
    return {
      ok: false,
      status: await getDatabaseStatus(env),
      message: lastPgError,
    };
  }
}

function defaultFallbackState(): LocalFallbackState {
  return {
    users: [],
    sessions: [],
    settings: JSON.parse(JSON.stringify(DEFAULT_APP_SETTINGS)),
    announcements: [
      {
        id: 'ann_welcome_mfx',
        title: 'Selamat Datang di MasterFX Portal',
        body: 'Platform charting Smart Money Concepts, jurnal trading, dan komunitas trader kini dilengkapi sistem akun & panel admin terpusat.',
        level: 'info',
        targetRole: 'all',
        isActive: false,
        createdBy: 'system',
        startsAt: null,
        endsAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    auditLogs: [],
    userStates: {},
  };
}

function normalizeParsedFallbackState(parsed: any): LocalFallbackState {
  return {
    users: Array.isArray(parsed?.users)
      ? parsed.users.map((u: any) => {
          const { plan: _removedPlan, phone: _removedPhone, country: _removedCountry, ...rest } = u || {};
          const rawRole = String(rest.role || '').toLowerCase();
          return {
            ...rest,
            role:
              rawRole === 'admin' || rawRole === 'super_admin' || rawRole === 'moderator'
                ? 'admin'
                : 'user',
          };
        })
      : [],
    sessions: Array.isArray(parsed?.sessions) ? parsed.sessions : [],
    settings: parsed?.settings
      ? {
          brand: { ...DEFAULT_APP_SETTINGS.brand, ...(parsed.settings.brand || {}) },
          maintenance: { ...DEFAULT_APP_SETTINGS.maintenance, ...(parsed.settings.maintenance || {}) },
          authPolicy: { ...DEFAULT_APP_SETTINGS.authPolicy, ...(parsed.settings.authPolicy || {}) },
          menus: { ...DEFAULT_APP_SETTINGS.menus, ...(parsed.settings.menus || {}) },
        }
      : JSON.parse(JSON.stringify(DEFAULT_APP_SETTINGS)),
    announcements: Array.isArray(parsed?.announcements) ? parsed.announcements : [],
    auditLogs: Array.isArray(parsed?.auditLogs) ? parsed.auditLogs : [],
    userStates:
      parsed?.userStates && typeof parsed.userStates === 'object' && !Array.isArray(parsed.userStates)
        ? parsed.userStates
        : {},
  };
}

export async function loadFallbackState(env?: Env): Promise<LocalFallbackState> {
  const cfg = resolvePostgresConfig(env);
  if (cfg.configured) {
    throw new PostgresUnavailableError(
      `Database PostgreSQL (VPSMurah) tidak dapat dijangkau${lastPgError ? ` (${lastPgError})` : ''}. Penyimpanan lokal telah dinonaktifkan.`,
      true
    );
  }
  if (fallbackLoaded && fallbackState) {
    return fallbackState;
  }
  let loaded: LocalFallbackState | null = null;
  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const filePath = path.join(process.cwd(), 'data', 'app-platform-db.json');
        if (fs.existsSync(filePath)) {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            loaded = normalizeParsedFallbackState(parsed);
          }
        }
      }
    } catch {
      // ignore corrupted file, start fresh in memory
    }
  }
  fallbackState = loaded || fallbackState || defaultFallbackState();
  fallbackLoaded = true;
  return fallbackState;
}

export async function saveFallbackState(env?: Env): Promise<void> {
  const cfg = resolvePostgresConfig(env);
  if (cfg.configured) {
    throw new PostgresUnavailableError(
      'Permintaan belum dapat diproses. Silakan coba lagi.',
      true
    );
  }
  // In-memory mock mode when PostgreSQL is unconfigured
  fallbackLoaded = true;
}

export async function getDatabaseHealthSummary(env?: Env): Promise<{
  engine: 'postgres';
  configured: boolean;
  connected: boolean;
  error?: string | null;
}> {
  const cfg = resolvePostgresConfig(env);
  if (!cfg.configured) {
    return {
      engine: 'postgres',
      configured: false,
      connected: false,
      error: 'POSTGRES_HOST, POSTGRES_DATABASE, POSTGRES_USER, dan POSTGRES_PASSWORD (atau DATABASE_URL) belum dikonfigurasi.',
    };
  }
  const activePool = await getPostgresPool(env);
  if (activePool && pgAvailable) {
    return { engine: 'postgres', configured: true, connected: true, error: null };
  }
  return {
    engine: 'postgres',
    configured: true,
    connected: false,
    error: lastPgError || 'Gagal terhubung ke server PostgreSQL (VPSMurah).',
  };
}

async function fetchPostgresTableCounts(
  activePool: PgExecutor,
  key: string
): Promise<Array<{ name: string; rowCount: number }>> {
  const now = Date.now();
  if (cachedTableCounts && cachedTableCounts.key === key && now - cachedTableCounts.at < TABLE_COUNTS_CACHE_TTL_MS) {
    return cachedTableCounts.tables;
  }

  try {
    const selectExprs = CORE_TABLE_NAMES.map(
      (t) => `(SELECT COUNT(*)::int FROM ${t}) AS ${t}`
    ).join(', ');
    const [rows] = await activePool.query(`SELECT ${selectExprs}`);
    const row = Array.isArray(rows) ? (rows[0] as Record<string, any>) : null;
    if (row) {
      const tables = CORE_TABLE_NAMES.map((name) => ({
        name,
        rowCount: Number(row[name] || 0),
      }));
      cachedTableCounts = { key, at: now, tables };
      return tables;
    }
  } catch {
    // Fall back to per-table counts if any table is missing
  }

  const tables: Array<{ name: string; rowCount: number }> = [];
  for (const name of CORE_TABLE_NAMES) {
    try {
      const [rows] = await activePool.query(`SELECT COUNT(*)::int AS cnt FROM ${name}`);
      const cnt = Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
      tables.push({ name, rowCount: cnt });
    } catch {
      tables.push({ name, rowCount: 0 });
    }
  }
  cachedTableCounts = { key, at: now, tables };
  return tables;
}

export async function getDatabaseStatus(env?: Env): Promise<DatabaseStatusInfo> {
  const cfg = resolvePostgresConfig(env);
  const key = buildConfigKey(cfg);
  const activePool = cfg.configured ? await getPostgresPool(env) : null;

  if (activePool && pgAvailable) {
    const tables = await fetchPostgresTableCounts(activePool, key);
    return {
      engine: 'postgres',
      configured: true,
      connected: true,
      hostMasked: maskHost(cfg.host),
      port: cfg.port,
      databaseName: cfg.database,
      sslMode: cfg.sslMode,
      serverVersion: lastPgServerVersion,
      latencyMs: lastPgLatencyMs,
      lastError: null,
      lastCheckedAt: lastPgCheckedAt,
      tables,
    };
  }

  return {
    engine: 'postgres',
    configured: cfg.configured,
    connected: false,
    hostMasked: cfg.configured ? maskHost(cfg.host) : null,
    port: cfg.configured ? cfg.port : null,
    databaseName: cfg.configured ? cfg.database : null,
    sslMode: cfg.sslMode,
    serverVersion: lastPgServerVersion,
    latencyMs: lastPgLatencyMs,
    lastError: lastPgError,
    lastCheckedAt: lastPgCheckedAt,
    tables: [],
  };
}
