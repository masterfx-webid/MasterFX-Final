import { AsyncLocalStorage } from 'node:async_hooks';
import type { Env } from '../types';
import { getNodeBuiltin, isCloudflareWorkerRuntime, isNodeRuntime } from '../utils';
import type {
  AppAnnouncement,
  AppPlatformSettings,
  AuditLogEntry,
  DatabaseStatusInfo,
} from '../../types/auth';
import { DEFAULT_APP_SETTINGS } from '../../types/auth';
import {
  POSTGRES_SCHEMA_SQL,
  configurePgTimestampParsers,
  createPgCompatPool,
  ensurePostgresSchema,
  isPostgresAuthError,
  isPostgresConnectionLimitCode,
  isPostgresNoSuchTableError,
  isPostgresTransientCode,
} from './pgAdapter';

export const MYSQL_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS mfx_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    username VARCHAR(40) NOT NULL,
    email VARCHAR(191) NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin','user') NOT NULL DEFAULT 'user',
    status ENUM('active','suspended','banned') NOT NULL DEFAULT 'active',
    avatar_url MEDIUMTEXT NULL,
    bio VARCHAR(500) NULL,
    email_verified TINYINT(1) NOT NULL DEFAULT 0,
    last_login_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uniq_mfx_users_username (username),
    UNIQUE KEY uniq_mfx_users_email (email),
    KEY idx_mfx_users_role (role),
    KEY idx_mfx_users_status (status),
    KEY idx_mfx_users_created_at (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_sessions (
    token_hash CHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    ip_address VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    revoked_at DATETIME(3) NULL,
    KEY idx_mfx_sessions_user_id (user_id),
    KEY idx_mfx_sessions_expires_at (expires_at),
    CONSTRAINT fk_mfx_sessions_user FOREIGN KEY (user_id) REFERENCES mfx_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_app_settings (
    setting_key VARCHAR(120) NOT NULL PRIMARY KEY,
    setting_value JSON NOT NULL,
    updated_by VARCHAR(64) NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_announcements (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    body TEXT NOT NULL,
    level ENUM('info','warning','critical','promo') NOT NULL DEFAULT 'info',
    target_role VARCHAR(32) NOT NULL DEFAULT 'all',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_by VARCHAR(64) NULL,
    starts_at DATETIME(3) NULL,
    ends_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    KEY idx_mfx_announcements_active (is_active, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_audit_logs (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    actor_user_id VARCHAR(64) NULL,
    actor_email VARCHAR(191) NULL,
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(60) NULL,
    target_id VARCHAR(120) NULL,
    details_json JSON NULL,
    ip_address VARCHAR(64) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY idx_mfx_audit_created (created_at),
    KEY idx_mfx_audit_action (action),
    KEY idx_mfx_audit_actor (actor_user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_chat_messages (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    room VARCHAR(64) NOT NULL,
    sender_id VARCHAR(80) NOT NULL,
    sender_name VARCHAR(60) NOT NULL,
    is_admin TINYINT(1) NOT NULL DEFAULT 0,
    text_content TEXT NOT NULL,
    image_data_url MEDIUMTEXT NULL,
    signal_json JSON NULL,
    signal_state_json JSON NULL,
    client_msg_id VARCHAR(80) NULL,
    reply_to_json JSON NULL,
    thread_root_id VARCHAR(80) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    KEY idx_mfx_chat_room_created (room, created_at),
    KEY idx_mfx_chat_room_client (room, client_msg_id),
    KEY idx_mfx_chat_sender (sender_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_chat_signal_states (
    room VARCHAR(64) NOT NULL,
    signal_key VARCHAR(120) NOT NULL,
    state_json JSON NOT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (room, signal_key),
    KEY idx_mfx_chat_sig_updated (room, updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_chat_deleted_keys (
    room VARCHAR(64) NOT NULL,
    msg_key VARCHAR(120) NOT NULL,
    deleted_by VARCHAR(80) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (room, msg_key),
    KEY idx_mfx_chat_del_created (room, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_user_state (
    user_id VARCHAR(64) NOT NULL PRIMARY KEY,
    state_ciphertext MEDIUMTEXT NOT NULL,
    state_version INT UNSIGNED NOT NULL DEFAULT 1,
    schema_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    KEY idx_mfx_user_state_updated (updated_at),
    CONSTRAINT fk_mfx_user_state_user FOREIGN KEY (user_id) REFERENCES mfx_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_metatrader_accounts (
    id VARCHAR(120) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    platform ENUM('mt4','mt5') NOT NULL DEFAULT 'mt5',
    account_number VARCHAR(64) NOT NULL,
    credentials_ciphertext MEDIUMTEXT NOT NULL,
    broker_name VARCHAR(160) NOT NULL DEFAULT '',
    server_name VARCHAR(191) NOT NULL DEFAULT '',
    host VARCHAR(191) NOT NULL,
    port INT UNSIGNED NOT NULL DEFAULT 443,
    access_list_json JSON NULL,
    is_investor TINYINT(1) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 0,
    last_balance DECIMAL(20,4) NULL,
    last_equity DECIMAL(20,4) NULL,
    last_currency VARCHAR(16) NULL,
    last_connected_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uniq_mfx_mt_user_plat_acc (user_id, platform, account_number),
    KEY idx_mfx_mt_user_active (user_id, is_active, last_connected_at),
    CONSTRAINT fk_mfx_mt_accounts_user FOREIGN KEY (user_id) REFERENCES mfx_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_vps_accounts (
    id VARCHAR(128) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    profile_id VARCHAR(120) NOT NULL,
    label VARCHAR(191) NOT NULL DEFAULT '',
    host VARCHAR(191) NOT NULL,
    ssh_port INT UNSIGNED NOT NULL DEFAULT 22,
    username VARCHAR(120) NOT NULL DEFAULT 'root',
    agent_port INT UNSIGNED NOT NULL DEFAULT 3847,
    credentials_ciphertext MEDIUMTEXT NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 0,
    last_mt_account_number VARCHAR(64) NULL,
    reachable_externally TINYINT(1) NULL,
    meta_json JSON NULL,
    last_connected_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uniq_mfx_vps_user_profile (user_id, profile_id),
    KEY idx_mfx_vps_user_active (user_id, is_active, last_connected_at),
    CONSTRAINT fk_mfx_vps_accounts_user FOREIGN KEY (user_id) REFERENCES mfx_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_social_links (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    platform VARCHAR(40) NOT NULL DEFAULT 'website',
    title VARCHAR(120) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    url VARCHAR(500) NOT NULL,
    is_enabled TINYINT(1) NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    badge VARCHAR(40) NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    KEY idx_mfx_social_links_order (sort_order, is_enabled)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_vps_shop_orders (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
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

export const MYSQL_SCHEMA_SQL = `-- MasterFX Platform Schema for VPSMurah MySQL (my.vpsmurah.co.id)\n-- Karakter set: utf8mb4 / InnoDB\n\n${MYSQL_SCHEMA_STATEMENTS.join('\n\n')}\n`;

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

export type DatabaseEngine = 'mysql' | 'postgres';

interface ResolvedMysqlConfig {
  engine: DatabaseEngine;
  configured: boolean;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: 'preferred' | 'required' | 'disabled';
  caCert: string;
}

interface RequestMysqlScope {
  conn: any | null;
  wrappedConn: any | null;
  configKey: string;
  closed: boolean;
  // Serialize queries over the single Worker TCP socket so Promise.all never
  // pipelines colliding packets or opens extra connections against MySQL limits.
  queryChain: Promise<unknown>;
  // Single-flight promise prevents Promise.all from opening multiple TCP sockets
  // per request against remote MySQL hosting limits (my.vpsmurah.co.id).
  initPromise: Promise<any | null> | null;
}

const mysqlRequestAls = new AsyncLocalStorage<RequestMysqlScope>();

function wrapSerializedWorkerConn(conn: any, scope: RequestMysqlScope): any {
  const runSerial = <T>(op: () => Promise<T>): Promise<T> => {
    const next = scope.queryChain.then(op, op);
    scope.queryChain = next.catch(() => {});
    return next;
  };
  return {
    query: (...args: any[]) => runSerial(() => conn.query(...args)),
    execute: (...args: any[]) => runSerial(() => conn.execute(...args)),
    end: () => conn.end?.(),
    destroy: () => conn.destroy?.(),
    get __raw() {
      return conn;
    },
  };
}

export async function runWithMysqlRequestScope<T>(
  ctx: { waitUntil?: (promise: Promise<any>) => void } | undefined,
  fn: () => Promise<T>
): Promise<T> {
  if (isNodeRuntime()) {
    return fn();
  }
  const scope: RequestMysqlScope = {
    conn: null,
    wrappedConn: null,
    configKey: '',
    closed: false,
    queryChain: Promise.resolve(),
    initPromise: null,
  };
  return mysqlRequestAls.run(scope, async () => {
    try {
      return await fn();
    } finally {
      scope.closed = true;
      scope.initPromise = null;
      const activeConn = scope.conn;
      scope.conn = null;
      scope.wrappedConn = null;
      if (activeConn && typeof activeConn.end === 'function') {
        const closeTask = scope.queryChain
          .catch(() => {})
          .then(() => safelyCloseHandle(activeConn, 900));
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(closeTask);
        } else {
          await closeTask;
        }
      }
    }
  });
}

let mysqlPool: any = null;
let nodeInitPoolPromise: Promise<any | null> | null = null;
let nodeKeepaliveTimer: ReturnType<typeof setInterval> | null = null;
let mysqlConfigKey = '';
let mysqlSchemaReady = false;
let mysqlSchemaReadyKey = '';
let lastMysqlError: string | null = null;
let lastMysqlServerVersion: string | null = null;
let lastMysqlLatencyMs: number | null = null;
let lastMysqlCheckedAt = new Date().toISOString();
let mysqlAvailable = false;
let retryBlockedUntil = 0;
let consecutiveFailures = 0;

// Remember the last working transport per configKey so reconnects skip failed TLS handshakes
const preferredPlainByKey = new Map<string, boolean>();

// Short-TTL cache for table counts to avoid hammering remote MySQL on rapid admin refreshes
const TABLE_COUNTS_CACHE_TTL_MS = 15_000;
let cachedTableCounts: { key: string; at: number; tables: Array<{ name: string; rowCount: number }> } | null = null;

let fallbackState: LocalFallbackState | null = null;
let fallbackLoaded = false;

const TRANSIENT_ERROR_CODES = new Set([
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'PROTOCOL_ENQUEUE_AFTER_QUIT',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ER_SERVER_SHUTDOWN',
  'ER_CON_COUNT_ERROR',
  'ER_USER_LIMIT_REACHED',
  'ER_MAX_USER_CONNECTIONS',
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_LOCK_DEADLOCK',
]);

const CONNECTION_LIMIT_CODES = new Set([
  'ER_CON_COUNT_ERROR',
  'ER_USER_LIMIT_REACHED',
  'ER_MAX_USER_CONNECTIONS',
]);

export function isTransientMysqlError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; errno?: number; message?: string; fatal?: boolean };
  if (e.fatal === true) return true;
  const code = String(e.code || '').toUpperCase();
  if (code && (TRANSIENT_ERROR_CODES.has(code) || isPostgresTransientCode(code))) return true;
  const errno = Number(e.errno || 0);
  // 1040 too many connections, 1203 max_user_connections, 1205 lock wait, 1213 deadlock, 2006 gone away, 2013 lost connection
  if (errno === 1040 || errno === 1203 || errno === 1205 || errno === 1213 || errno === 2006 || errno === 2013) {
    return true;
  }
  const msg = String(e.message || err).toLowerCase();
  return (
    msg.includes('connection lost') ||
    msg.includes('closed state') ||
    msg.includes('server has gone away') ||
    msg.includes('socket hang up') ||
    msg.includes('read econnreset') ||
    msg.includes('write epipe') ||
    msg.includes('etimedout') ||
    msg.includes('too many connections') ||
    msg.includes('max_user_connections') ||
    msg.includes('connection is closed') ||
    msg.includes('can\'t add new command when connection is in closed state') ||
    msg.includes('network connection lost')
  );
}

function isConnectionLimitError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: string; errno?: number; message?: string };
  const code = String(e.code || '').toUpperCase();
  if (code && (CONNECTION_LIMIT_CODES.has(code) || isPostgresConnectionLimitCode(code))) return true;
  const errno = Number(e.errno || 0);
  if (errno === 1040 || errno === 1203) return true;
  const msg = String(e.message || err).toLowerCase();
  return msg.includes('too many connections') || msg.includes('max_user_connections');
}

function computeBackoffMs(): number {
  // Ultra-short cooldown so transient blips reconnect seamlessly without blocking requests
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

function parseSslMode(rawValue: string): 'preferred' | 'required' | 'disabled' {
  const v = (rawValue || 'preferred').toLowerCase();
  if (v === 'true' || v === '1' || v === 'required' || v === 'require' || v === 'verify-ca' || v === 'verify-full') {
    return 'required';
  }
  if (v === 'false' || v === '0' || v === 'none' || v === 'disabled' || v === 'disable') {
    return 'disabled';
  }
  return 'preferred';
}

function parseConnectionUri(
  rawUrl: string,
  expectedEngine: DatabaseEngine,
  defaultPort: number,
  defaultSsl: 'preferred' | 'required' | 'disabled',
  caCert: string
): ResolvedMysqlConfig | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname;
    const port = Number(parsed.port || String(defaultPort)) || defaultPort;
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    const user = decodeURIComponent(parsed.username || '');
    const password = decodeURIComponent(parsed.password || '');
    if (host && database && user) {
      const urlSsl = (parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('sslmode') || '').toLowerCase();
      const effectiveSsl: 'preferred' | 'required' | 'disabled' =
        urlSsl === 'required' || urlSsl === 'require' || urlSsl === 'verify_ca' || urlSsl === 'verify-ca' || urlSsl === 'verify_identity' || urlSsl === 'verify-full'
          ? 'required'
          : urlSsl === 'disabled' || urlSsl === 'disable' || urlSsl === 'none'
            ? 'disabled'
            : defaultSsl;
      return { engine: expectedEngine, configured: true, host, port, database, user, password, sslMode: effectiveSsl, caCert };
    }
  } catch {
    // ignore malformed URL and fall through
  }
  return null;
}

export function resolveMysqlConfig(env?: Env): ResolvedMysqlConfig {
  const hyperdrive = env?.HYPERDRIVE;
  const rawEngineOverride = readEnvVal('DB_ENGINE', env).toLowerCase();
  const explicitEngine: DatabaseEngine | null =
    rawEngineOverride === 'postgres' || rawEngineOverride === 'postgresql' || rawEngineOverride === 'pg'
      ? 'postgres'
      : rawEngineOverride === 'mysql' || rawEngineOverride === 'mariadb'
        ? 'mysql'
        : null;

  const pgSslMode = parseSslMode(readEnvVal('POSTGRES_SSL', env) || readEnvVal('PGSSLMODE', env) || readEnvVal('MYSQL_SSL', env));
  const pgCaCert = readEnvVal('POSTGRES_CA_CERT', env) || readEnvVal('MYSQL_CA_CERT', env);
  const mysqlSslMode = parseSslMode(readEnvVal('MYSQL_SSL', env));
  const mysqlCaCert = readEnvVal('MYSQL_CA_CERT', env);

  const databaseUrl = readEnvVal('DATABASE_URL', env);
  const pgUrl =
    readEnvVal('POSTGRES_URL', env) ||
    readEnvVal('POSTGRESQL_URL', env) ||
    readEnvVal('PG_URL', env) ||
    (/^postgres(ql)?:\/\//i.test(databaseUrl) ? databaseUrl : '');
  const mysqlUrl =
    readEnvVal('MYSQL_URL', env) ||
    (/^mysql2?:\/\//i.test(databaseUrl) ? databaseUrl : '');

  // 1. Check PostgreSQL URI first when explicitly requested or detected
  if (explicitEngine !== 'mysql' && pgUrl && /^postgres(ql)?:\/\//i.test(pgUrl)) {
    const parsedPg = parseConnectionUri(pgUrl, 'postgres', 5432, pgSslMode, pgCaCert);
    if (parsedPg) return parsedPg;
  }

  // 2. Check dedicated PostgreSQL individual env vars
  const pgHost = readEnvVal('POSTGRES_HOST', env) || readEnvVal('PGHOST', env);
  const pgPort = Number(readEnvVal('POSTGRES_PORT', env) || readEnvVal('PGPORT', env) || '5432') || 5432;
  const pgDatabase = readEnvVal('POSTGRES_DATABASE', env) || readEnvVal('POSTGRES_DB', env) || readEnvVal('PGDATABASE', env);
  const pgUser = readEnvVal('POSTGRES_USER', env) || readEnvVal('PGUSER', env);
  const pgPassword = readEnvVal('POSTGRES_PASSWORD', env) || readEnvVal('PGPASSWORD', env);

  if (explicitEngine !== 'mysql' && pgHost && pgDatabase && pgUser) {
    return {
      engine: 'postgres',
      configured: true,
      host: pgHost,
      port: pgPort,
      database: pgDatabase,
      user: pgUser,
      password: pgPassword,
      sslMode: pgSslMode,
      caCert: pgCaCert,
    };
  }

  // 3. If user explicitly set DB_ENGINE=postgres while supplying MYSQL_* vars, reuse them for PostgreSQL
  if (explicitEngine === 'postgres') {
    if (mysqlUrl && /^(postgres(ql)?|mysql2?):\/\//i.test(mysqlUrl)) {
      const parsed = parseConnectionUri(mysqlUrl, 'postgres', 5432, pgSslMode, pgCaCert);
      if (parsed) return parsed;
    }
    const host = pgHost || readEnvVal('MYSQL_HOST', env);
    const port = Number(readEnvVal('POSTGRES_PORT', env) || readEnvVal('PGPORT', env) || readEnvVal('MYSQL_PORT', env) || '5432') || 5432;
    const database = pgDatabase || readEnvVal('MYSQL_DATABASE', env);
    const user = pgUser || readEnvVal('MYSQL_USER', env);
    const password = pgPassword || readEnvVal('MYSQL_PASSWORD', env);
    return {
      engine: 'postgres',
      configured: Boolean(host && database && user),
      host,
      port,
      database,
      user,
      password,
      sslMode: pgSslMode,
      caCert: pgCaCert,
    };
  }

  // 4. Hyperdrive (Cloudflare MySQL binding)
  if (hyperdrive && hyperdrive.host && hyperdrive.database && hyperdrive.user) {
    return {
      engine: 'mysql',
      configured: true,
      host: String(hyperdrive.host).trim(),
      port: Number(hyperdrive.port) || 3306,
      database: String(hyperdrive.database).trim(),
      user: String(hyperdrive.user).trim(),
      password: String(hyperdrive.password || ''),
      sslMode: mysqlSslMode === 'required' ? 'required' : 'disabled',
      caCert: mysqlCaCert,
    };
  }

  // 5. MySQL / MariaDB URI
  if (mysqlUrl && /^mysql2?:\/\//i.test(mysqlUrl)) {
    const parsedMy = parseConnectionUri(mysqlUrl, 'mysql', 3306, mysqlSslMode, mysqlCaCert);
    if (parsedMy) return parsedMy;
  }

  // 6. MySQL / MariaDB individual vars (default engine)
  const host = readEnvVal('MYSQL_HOST', env);
  const port = Number(readEnvVal('MYSQL_PORT', env) || '3306') || 3306;
  const database = readEnvVal('MYSQL_DATABASE', env);
  const user = readEnvVal('MYSQL_USER', env);
  const password = readEnvVal('MYSQL_PASSWORD', env);
  return {
    engine: 'mysql',
    configured: Boolean(host && database && user),
    host,
    port,
    database,
    user,
    password,
    sslMode: mysqlSslMode,
    caCert: mysqlCaCert,
  };
}

export function getActiveSchemaSql(env?: Env): string {
  return resolveMysqlConfig(env).engine === 'postgres' ? POSTGRES_SCHEMA_SQL : MYSQL_SCHEMA_SQL;
}

function buildConfigKey(cfg: ResolvedMysqlConfig): string {
  return `${cfg.engine}://${cfg.host}:${cfg.port}/${cfg.database}:${cfg.user}:${cfg.sslMode}`;
}

function maskHost(host: string): string {
  if (!host) return '';
  if (host.length <= 6) return '***';
  const parts = host.split('.');
  if (parts.length >= 2) {
    return `${parts[0]}.${parts.slice(1).join('.')}`;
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
  // Never leak password or full connection URI in error strings
  return raw
    .replace(/(?:mysql2?|postgres(?:ql)?):\/\/[^\s'"]+/gi, 'db://***')
    .replace(/using password:\s*YES/gi, 'autentikasi ditolak')
    .slice(0, 260);
}

function buildSslOption(cfg: ResolvedMysqlConfig, forcePlain = false): Record<string, unknown> | undefined {
  if (forcePlain || cfg.sslMode === 'disabled') return undefined;
  if (cfg.caCert) {
    return {
      ca: cfg.caCert.replace(/\\n/g, '\n'),
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    };
  }
  return {
    rejectUnauthorized: false,
    minVersion: 'TLSv1.2',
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
  void getMysqlPool(env, { forceRetry: true }).catch(() => {
    // Silent background reconnect; next request or keepalive will retry
  });
}

function startNodeKeepalive(): void {
  if (!isNodeRuntime() || nodeKeepaliveTimer) return;
  nodeKeepaliveTimer = setInterval(() => {
    const active = mysqlPool;
    if (!active) {
      triggerBackgroundReconnect();
      return;
    }
    if (!mysqlAvailable) {
      triggerBackgroundReconnect();
      return;
    }
    const start = Date.now();
    Promise.resolve(active.query('SELECT 1 AS ok'))
      .then(() => {
        lastMysqlLatencyMs = Date.now() - start;
        lastMysqlCheckedAt = new Date().toISOString();
        lastMysqlError = null;
      })
      .catch((err) => {
        if (isTransientMysqlError(err)) {
          lastMysqlError = sanitizeDbError(err);
          mysqlAvailable = false;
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
  const raw = handle.__raw ?? handle;
  try {
    if (typeof raw.end === 'function') {
      await Promise.race([
        Promise.resolve(raw.end()).catch(() => {}),
        sleep(timeoutMs),
      ]);
      return;
    }
  } catch {
    // fall through to destroy
  }
  try {
    raw.destroy?.();
  } catch {
    // ignore
  }
}

async function createAndVerifyPool(cfg: ResolvedMysqlConfig, forcePlain: boolean): Promise<any> {
  const mysql2 = await import(/* @vite-ignore */ 'mysql2/promise');
  // Tuned conservatively for remote shared MySQL hosting; idleTimeout > keepalive interval
  const pool = mysql2.createPool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    waitForConnections: true,
    connectionLimit: 4,
    maxIdle: 2,
    queueLimit: 30,
    idleTimeout: 60_000,
    connectTimeout: 4_500,
    enableKeepAlive: true,
    keepAliveInitialDelay: 4_000,
    timezone: 'Z',
    dateStrings: true,
    disableEval: isCloudflareWorkerRuntime(),
    ssl: buildSslOption(cfg, forcePlain),
    allowPublicKeyRetrieval: forcePlain || cfg.sslMode === 'disabled',
  });

  const onPoolError = (err: unknown) => {
    if (mysqlPool === pool && isTransientMysqlError(err)) {
      lastMysqlError = sanitizeDbError(err);
      mysqlAvailable = false;
      triggerBackgroundReconnect();
    }
  };
  const emitter = (pool as any)?.pool ?? pool;
  if (typeof emitter?.on === 'function') {
    emitter.on('error', onPoolError);
  }
  if (typeof (pool as any)?.on === 'function' && emitter !== pool) {
    (pool as any).on('error', onPoolError);
  }

  const conn = await pool.getConnection();
  try {
    const start = Date.now();
    const [rows] = await conn.query('SELECT VERSION() AS version');
    lastMysqlLatencyMs = Date.now() - start;
    if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
      lastMysqlServerVersion = String((rows[0] as any).version);
    }
  } catch (err) {
    await safelyCloseHandle(pool);
    throw err;
  } finally {
    conn.release();
  }

  return pool;
}

async function createAndVerifyWorkerConnection(
  cfg: ResolvedMysqlConfig,
  forcePlain: boolean
): Promise<any> {
  const mysql2 = await import(/* @vite-ignore */ 'mysql2/promise');
  const start = Date.now();
  const conn = await mysql2.createConnection({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    connectTimeout: 4_500,
    timezone: 'Z',
    dateStrings: true,
    // Cloudflare Workers blocks eval()/new Function() — static parser required
    disableEval: true,
    ssl: buildSslOption(cfg, forcePlain),
    allowPublicKeyRetrieval: forcePlain || cfg.sslMode === 'disabled',
  });
  lastMysqlLatencyMs = Date.now() - start;
  return conn;
}

async function createAndVerifyPgPool(cfg: ResolvedMysqlConfig, forcePlain: boolean): Promise<any> {
  const pgMod: any = await import(/* @vite-ignore */ 'pg');
  const pgLib = pgMod?.default ?? pgMod;
  configurePgTimestampParsers(pgLib);
  const PoolCtor = pgLib?.Pool ?? pgMod?.Pool;
  if (typeof PoolCtor !== 'function') {
    throw new Error('Driver PostgreSQL (pg) tidak tersedia di runtime ini.');
  }
  const pgPool = new PoolCtor({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    max: 4,
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 4_500,
    ssl: buildSslOption(cfg, forcePlain),
  });
  pgPool.on('error', (err: unknown) => {
    if (mysqlPool?.pool === pgPool && isTransientMysqlError(err)) {
      lastMysqlError = sanitizeDbError(err);
      mysqlAvailable = false;
      triggerBackgroundReconnect();
    }
  });
  const compatPool = createPgCompatPool(pgPool);
  const conn = await compatPool.getConnection();
  try {
    const start = Date.now();
    const [rows] = await conn.query('SELECT VERSION() AS version');
    lastMysqlLatencyMs = Date.now() - start;
    if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
      const fullVer = String((rows[0] as any).version);
      const shortMatch = fullVer.match(/PostgreSQL\s+([\d.]+)/i);
      lastMysqlServerVersion = shortMatch ? `PostgreSQL ${shortMatch[1]}` : fullVer.slice(0, 64);
    }
  } catch (err) {
    await safelyCloseHandle(compatPool);
    throw err;
  } finally {
    conn.release();
  }
  return compatPool;
}

async function openWithRememberedSsl(
  cfg: ResolvedMysqlConfig,
  key: string,
  opener: (c: ResolvedMysqlConfig, forcePlain: boolean) => Promise<any>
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
  // preferred mode: try last-known working transport first
  if (rememberPlain) {
    try {
      return await opener(cfg, true);
    } catch (plainErr) {
      // Retry TLS if server insists on secure transport or rejects plain-TCP RSA public key retrieval
      const code = String((plainErr as any)?.code || '').toUpperCase();
      const msg = String((plainErr as any)?.message || plainErr).toLowerCase();
      if (
        code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED' ||
        msg.includes('ssl') ||
        msg.includes('tls') ||
        msg.includes('secure transport') ||
        msg.includes('rsa public key')
      ) {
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
    // Don't retry plain TCP for auth or connection-limit errors
    const code = String((sslErr as any)?.code || '').toUpperCase();
    const errno = Number((sslErr as any)?.errno || 0);
    if (code === 'ER_ACCESS_DENIED_ERROR' || errno === 1045 || isPostgresAuthError(sslErr) || isConnectionLimitError(sslErr)) {
      throw sslErr;
    }
    const handle = await opener(cfg, true);
    preferredPlainByKey.set(key, true);
    return handle;
  }
}

export function isNoSuchTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as any).code || '').toUpperCase();
  const errno = Number((err as any).errno || 0);
  const msg = String((err as any).message || '');
  return (
    code === 'ER_NO_SUCH_TABLE' ||
    errno === 1146 ||
    /table\s+['`][^'`]+['`]\s+doesn't exist/i.test(msg) ||
    isPostgresNoSuchTableError(err)
  );
}

function isForeignKeyDdlError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const errno = Number((err as any).errno || 0);
  const msg = String((err as any).message || '').toLowerCase();
  return (
    errno === 1005 ||
    errno === 1215 ||
    errno === 1822 ||
    errno === 3780 ||
    msg.includes('foreign key constraint is incorrectly formed') ||
    msg.includes('cannot add foreign key constraint') ||
    msg.includes('incompatible') && msg.includes('foreign key')
  );
}

function stripForeignKeyConstraints(ddl: string): string {
  return ddl.replace(/,\s*CONSTRAINT\s+[`a-zA-Z0-9_]+\s+FOREIGN\s+KEY\s*\([^)]+\)\s*REFERENCES\s+[^,)\n]+(?:\s+ON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))*/gi, '');
}

async function verifySchemaFastOrSync(handle: any, key: string): Promise<void> {
  if (mysqlSchemaReady && mysqlSchemaReadyKey === key) return;
  if (handle?.__engine === 'postgres') {
    try {
      const placeholders = CORE_TABLE_NAMES.map(() => '?').join(', ');
      const [checkRows] = await handle.query(
        `SELECT COUNT(*) AS tbl_cnt FROM information_schema.tables
         WHERE table_schema = current_schema()
           AND table_name IN (${placeholders})`,
        [...CORE_TABLE_NAMES]
      );
      const tblCnt = Array.isArray(checkRows) && checkRows[0] ? Number((checkRows[0] as any).tbl_cnt || 0) : 0;
      if (tblCnt === CORE_TABLE_NAMES.length) {
        mysqlSchemaReady = true;
        mysqlSchemaReadyKey = key;
        return;
      }
    } catch {
      // run full PostgreSQL schema sync below
    }
    await ensurePostgresSchema(handle);
    mysqlSchemaReady = true;
    mysqlSchemaReadyKey = key;
    return;
  }
  try {
    // Verify ALL core tables (including newly added mfx_metatrader_accounts, mfx_vps_accounts, mfx_social_links)
    const placeholders = CORE_TABLE_NAMES.map(() => '?').join(', ');
    const [checkRows] = await handle.query(
      `SELECT
         (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME IN (${placeholders})) AS tbl_cnt,
         (SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = 'mfx_users'
            AND COLUMN_NAME = 'avatar_url'
          LIMIT 1) AS avatar_type`,
      [...CORE_TABLE_NAMES]
    );
    const row = Array.isArray(checkRows) ? (checkRows[0] as any) : null;
    const tblCnt = Number(row?.tbl_cnt || 0);
    const avatarType = String(row?.avatar_type || '').toLowerCase();
    if (
      tblCnt === CORE_TABLE_NAMES.length &&
      (avatarType === 'mediumtext' || avatarType === 'longtext')
    ) {
      mysqlSchemaReady = true;
      mysqlSchemaReadyKey = key;
      return;
    }
  } catch {
    // Missing table or schema check failure — run full idempotent schema sync once
  }
  await ensureMysqlSchema(handle);
  mysqlSchemaReadyKey = key;
}

async function resetActiveConnection(env?: Env): Promise<void> {
  if (!isNodeRuntime()) {
    const scope = mysqlRequestAls.getStore();
    if (scope) {
      const old = scope.conn;
      scope.conn = null;
      scope.wrappedConn = null;
      scope.initPromise = null;
      if (old) await safelyCloseHandle(old, 800);
    }
    return;
  }
  const old = mysqlPool;
  mysqlPool = null;
  mysqlAvailable = false;
  if (old) {
    await safelyCloseHandle(old);
  }
  // Keep mysqlSchemaReady if configKey hasn't changed so reconnect is instant
  const cfg = resolveMysqlConfig(env);
  if (cfg.configured && buildConfigKey(cfg) !== mysqlSchemaReadyKey) {
    mysqlSchemaReady = false;
    mysqlSchemaReadyKey = '';
  }
}

export async function getMysqlPool(
  env?: Env,
  options: { forceRetry?: boolean } = {}
): Promise<any | null> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    mysqlAvailable = false;
    stopNodeKeepalive();
    lastMysqlError =
      'Variabel koneksi database (DATABASE_URL / POSTGRES_* atau MYSQL_*) belum dikonfigurasi di server.';
    lastMysqlCheckedAt = new Date().toISOString();
    return null;
  }

  const key = buildConfigKey(cfg);

  // Cloudflare Workers path: single-flight 1 serialized connection per request scope
  if (!isNodeRuntime()) {
    const scope = mysqlRequestAls.getStore();
    if (scope && !scope.closed && scope.wrappedConn && scope.configKey === key && !options.forceRetry) {
      return scope.wrappedConn;
    }
    if (scope && !scope.closed && scope.initPromise && scope.configKey === key && !options.forceRetry) {
      return scope.initPromise;
    }

    if (!options.forceRetry && Date.now() < retryBlockedUntil && mysqlConfigKey === key) {
      return null;
    }

    const doInit = async (): Promise<any | null> => {
      if (scope && scope.conn && (scope.configKey !== key || options.forceRetry)) {
        const prev = scope.conn;
        scope.conn = null;
        scope.wrappedConn = null;
        await safelyCloseHandle(prev, 800);
      }

      mysqlConfigKey = key;
      lastMysqlCheckedAt = new Date().toISOString();

      const maxAttempts = options.forceRetry ? 2 : 1;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const conn = await openWithRememberedSsl(cfg, key, createAndVerifyWorkerConnection);
          mysqlAvailable = true;
          lastMysqlError = null;
          retryBlockedUntil = 0;
          consecutiveFailures = 0;

          if (!mysqlSchemaReady || mysqlSchemaReadyKey !== key) {
            try {
              await verifySchemaFastOrSync(conn, key);
            } catch (ddlErr) {
              console.warn('[MySQL][Worker] Schema check failed, will retry:', sanitizeDbError(ddlErr));
              mysqlSchemaReady = false;
              mysqlSchemaReadyKey = '';
            }
          }

          if (scope && !scope.closed) {
            scope.conn = conn;
            scope.wrappedConn = wrapSerializedWorkerConn(conn, scope);
            scope.configKey = key;
            return scope.wrappedConn;
          }
          return conn;
        } catch (err) {
          lastErr = err;
          if (attempt + 1 < maxAttempts && isTransientMysqlError(err)) {
            await sleep(isConnectionLimitError(err) ? 240 + Math.floor(Math.random() * 200) : 140);
            continue;
          }
          break;
        }
      }

      mysqlAvailable = false;
      consecutiveFailures += 1;
      lastMysqlError = sanitizeDbError(lastErr);
      retryBlockedUntil = Date.now() + computeBackoffMs();
      return null;
    };

    if (scope && !scope.closed) {
      scope.configKey = key;
      const promise = doInit().finally(() => {
        if (scope.initPromise === promise) {
          scope.initPromise = null;
        }
      });
      scope.initPromise = promise;
      return promise;
    }

    return doInit();
  }

  // Node.js runtime path: shared pool + single-flight init mutex + keepalive
  if (mysqlPool && mysqlAvailable && mysqlConfigKey === key && !options.forceRetry) {
    return mysqlPool;
  }

  if (nodeInitPoolPromise && mysqlConfigKey === key && !options.forceRetry) {
    return nodeInitPoolPromise;
  }

  if (!options.forceRetry && Date.now() < retryBlockedUntil && mysqlConfigKey === key) {
    return null;
  }

  mysqlConfigKey = key;

  const initTask = (async (): Promise<any | null> => {
    if (mysqlPool && (mysqlConfigKey !== key || options.forceRetry || !mysqlAvailable)) {
      const old = mysqlPool;
      mysqlPool = null;
      await safelyCloseHandle(old);
      if (mysqlConfigKey !== key) {
        mysqlSchemaReady = false;
        mysqlSchemaReadyKey = '';
      }
    }

    lastMysqlCheckedAt = new Date().toISOString();

    try {
      const opener = cfg.engine === 'postgres' ? createAndVerifyPgPool : createAndVerifyPool;
      const pool = await openWithRememberedSsl(cfg, key, opener);
      mysqlPool = pool;
      mysqlAvailable = true;
      lastMysqlError = null;
      retryBlockedUntil = 0;
      consecutiveFailures = 0;
      startNodeKeepalive();

      if (!mysqlSchemaReady || mysqlSchemaReadyKey !== key) {
        await verifySchemaFastOrSync(pool, key);
      }
      return mysqlPool;
    } catch (err) {
      mysqlAvailable = false;
      mysqlPool = null;
      consecutiveFailures += 1;
      lastMysqlError = sanitizeDbError(err);
      retryBlockedUntil = Date.now() + computeBackoffMs();
      return null;
    }
  })().finally(() => {
    if (nodeInitPoolPromise === initTask) {
      nodeInitPoolPromise = null;
    }
  });

  nodeInitPoolPromise = initTask;
  return initTask;
}

/**
 * Executes a MySQL operation with automatic reconnect and safe retry on transient
 * socket/connection drops (e.g., remote shared MySQL wait_timeout or brief blips).
 * Returns { usedMysql: false } only when MySQL is unconfigured or unavailable after retry.
 */
export async function runMysqlOperation<T>(
  env: Env | undefined,
  fn: (pool: any) => Promise<T>,
  options: { maxRetries?: number } = {}
): Promise<{ usedMysql: true; value: T } | { usedMysql: false }> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    return { usedMysql: false };
  }

  const maxRetries = Math.max(0, Math.min(2, options.maxRetries ?? 2));
  let forceRetry = false;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const pool = await getMysqlPool(env, { forceRetry });
    if (!pool) {
      if (attempt < maxRetries) {
        forceRetry = true;
        await sleep(60 + Math.floor(Math.random() * 50));
        continue;
      }
      return { usedMysql: false };
    }
    try {
      const value = await fn(pool);
      return { usedMysql: true, value };
    } catch (err) {
      lastErr = err;
      if (isTransientMysqlError(err) && attempt < maxRetries) {
        lastMysqlError = sanitizeDbError(err);
        await resetActiveConnection(env);
        retryBlockedUntil = 0;
        forceRetry = true;
        await sleep(isConnectionLimitError(err) ? 150 + Math.floor(Math.random() * 100) : 50 + Math.floor(Math.random() * 40));
        continue;
      }
      if (isTransientMysqlError(err)) {
        lastMysqlError = sanitizeDbError(err);
        mysqlAvailable = false;
        triggerBackgroundReconnect(env);
        throw err;
      }
      throw err;
    }
  }

  if (lastErr) throw lastErr;
  return { usedMysql: false };
}

export class MysqlUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'MYSQL_UNAVAILABLE';
  public readonly configured: boolean;

  constructor(message?: string, configured = false) {
    super(
      message ||
        (configured
          ? 'Permintaan belum dapat diproses. Silakan coba lagi.'
          : 'Layanan belum tersedia.')
    );
    this.name = 'MysqlUnavailableError';
    this.configured = configured;
  }
}

export function isMysqlUnavailableError(err: unknown): err is MysqlUnavailableError {
  return (
    err instanceof MysqlUnavailableError ||
    (Boolean(err) && typeof err === 'object' && (err as any).code === 'MYSQL_UNAVAILABLE')
  );
}

/**
 * Strictly requires an active MySQL VPSMurah pool.
 * Never falls back to local JSON files, SQLite, or KV.
 */
export async function requireMysqlPool(env?: Env): Promise<any> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    throw new MysqlUnavailableError(undefined, false);
  }
  const pool = await getMysqlPool(env);
  if (!pool) {
    throw new MysqlUnavailableError('Permintaan belum dapat diproses. Silakan coba lagi.', true);
  }
  return pool;
}

/**
 * Executes a callback with fast automatic retry on transient socket drops and schema sync.
 */
export async function retryWithMysqlSchema<T>(
  env: Env | undefined,
  fn: (pool: any) => Promise<T>
): Promise<T> {
  let retriedTransient = false;
  let forceRetry = false;
  while (true) {
    let pool = await getMysqlPool(env, { forceRetry });
    if (!pool) {
      const cfg = resolveMysqlConfig(env);
      if (!cfg.configured) throw new MysqlUnavailableError(undefined, false);
      if (!retriedTransient) {
        retriedTransient = true;
        forceRetry = true;
        retryBlockedUntil = 0;
        await sleep(60);
        continue;
      }
      throw new MysqlUnavailableError('Permintaan belum dapat diproses. Silakan coba lagi.', true);
    }
    try {
      return await fn(pool);
    } catch (err) {
      if (isNoSuchTableError(err)) {
        mysqlSchemaReady = false;
        mysqlSchemaReadyKey = '';
        await ensureMysqlSchema(pool);
        const cfg = resolveMysqlConfig(env);
        if (cfg.configured) mysqlSchemaReadyKey = buildConfigKey(cfg);
        return await fn(pool);
      }
      if (!retriedTransient && isTransientMysqlError(err)) {
        retriedTransient = true;
        lastMysqlError = sanitizeDbError(err);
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

export async function runMysqlTransaction<T>(
  env: Env | undefined,
  fn: (conn: any) => Promise<T>
): Promise<T> {
  const runOnce = async (
    pool: any
  ): Promise<{ ok: boolean; value?: T; err?: unknown; beforeCommit?: boolean }> => {
    let conn: any = pool;
    let hasDedicatedConn = false;
    try {
      conn = typeof pool.getConnection === 'function' ? await pool.getConnection() : pool;
      hasDedicatedConn = conn !== pool && typeof conn.release === 'function';
      if (typeof conn.beginTransaction === 'function') {
        await conn.beginTransaction();
      }
    } catch (connectErr) {
      if (hasDedicatedConn) {
        try {
          conn.release();
        } catch {
          // ignore
        }
      }
      return { ok: false, err: connectErr, beforeCommit: true };
    }
    try {
      const result = await fn(conn);
      if (typeof conn.commit === 'function') {
        await conn.commit();
      }
      return { ok: true, value: result };
    } catch (err) {
      if (typeof conn.rollback === 'function') {
        try {
          await conn.rollback();
        } catch {
          // ignore rollback failure
        }
      }
      return { ok: false, err, beforeCommit: false };
    } finally {
      if (hasDedicatedConn) {
        try {
          conn.release();
        } catch {
          // ignore release failure
        }
      }
    }
  };

  let retriedTransient = false;
  let forceRetry = false;
  while (true) {
    const pool = await getMysqlPool(env, { forceRetry });
    if (!pool) {
      const cfg = resolveMysqlConfig(env);
      if (!cfg.configured) throw new MysqlUnavailableError(undefined, false);
      if (!retriedTransient) {
        retriedTransient = true;
        forceRetry = true;
        retryBlockedUntil = 0;
        await sleep(60);
        continue;
      }
      throw new MysqlUnavailableError('Layanan sedang disinkronkan. Silakan coba lagi sebentar.', true);
    }
    const outcome = await runOnce(pool);
    if (outcome.ok) return outcome.value as T;
    if (isNoSuchTableError(outcome.err)) {
      mysqlSchemaReady = false;
      mysqlSchemaReadyKey = '';
      await ensureMysqlSchema(pool);
      const cfg = resolveMysqlConfig(env);
      if (cfg.configured) mysqlSchemaReadyKey = buildConfigKey(cfg);
      const afterSync = await runOnce(pool);
      if (afterSync.ok) return afterSync.value as T;
      throw afterSync.err;
    }
    if (!retriedTransient && outcome.beforeCommit && isTransientMysqlError(outcome.err)) {
      retriedTransient = true;
      lastMysqlError = sanitizeDbError(outcome.err);
      await resetActiveConnection(env);
      retryBlockedUntil = 0;
      forceRetry = true;
      await sleep(60);
      continue;
    }
    throw outcome.err;
  }
}

export async function ensureMysqlSchema(pool: any): Promise<void> {
  if (pool?.__engine === 'postgres') {
    await ensurePostgresSchema(pool);
    mysqlSchemaReady = true;
    return;
  }
  // Zero-data-loss atomic rename of legacy community tables to chat tables before DDL creation
  try {
    const tableRenames: ReadonlyArray<readonly [string, string]> = [
      ['mfx_community_messages', 'mfx_chat_messages'],
      ['mfx_community_signal_states', 'mfx_chat_signal_states'],
      ['mfx_community_deleted_keys', 'mfx_chat_deleted_keys'],
    ];
    for (const [oldTable, newTable] of tableRenames) {
      const [oldRows] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [oldTable]
      );
      const [newRows] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [newTable]
      );
      const oldExists = Array.isArray(oldRows) && Number((oldRows[0] as any)?.cnt || 0) > 0;
      const newExists = Array.isArray(newRows) && Number((newRows[0] as any)?.cnt || 0) > 0;
      if (oldExists && !newExists) {
        await pool.query(`RENAME TABLE \`${oldTable}\` TO \`${newTable}\``);
      }
    }
  } catch {
    // Non-fatal if user lacks RENAME privileges; schema DDL below ensures mfx_chat_* exists
  }

  for (const stmt of MYSQL_SCHEMA_STATEMENTS) {
    try {
      await pool.query(stmt);
    } catch (ddlErr) {
      if (isForeignKeyDdlError(ddlErr) && /FOREIGN\s+KEY/i.test(stmt)) {
        // Legacy shared-hosting tables may have mismatched collation/engine on parent table;
        // retry creation without the FK constraint so app-scoped user_id queries stay operational.
        console.warn('[MySQL] Retrying CREATE TABLE without FK constraint:', sanitizeDbError(ddlErr));
        await pool.query(stripForeignKeyConstraints(stmt));
      } else {
        throw ddlErr;
      }
    }
  }

  // Fallback data copy if legacy tables still exist alongside newly created mfx_chat_* tables
  try {
    const legacyCopyPairs: ReadonlyArray<readonly [string, string]> = [
      ['mfx_community_messages', 'mfx_chat_messages'],
      ['mfx_community_signal_states', 'mfx_chat_signal_states'],
      ['mfx_community_deleted_keys', 'mfx_chat_deleted_keys'],
    ];
    for (const [oldTable, newTable] of legacyCopyPairs) {
      const [oldRows] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [oldTable]
      );
      const oldExists = Array.isArray(oldRows) && Number((oldRows[0] as any)?.cnt || 0) > 0;
      if (!oldExists) continue;
      const [newCntRows] = await pool.query(`SELECT COUNT(*) AS cnt FROM \`${newTable}\``);
      const newCount = Array.isArray(newCntRows) ? Number((newCntRows[0] as any)?.cnt || 0) : 0;
      if (newCount === 0) {
        await pool.query(`INSERT IGNORE INTO \`${newTable}\` SELECT * FROM \`${oldTable}\``);
      }
    }
  } catch {
    // Non-fatal fallback
  }

  // Idempotent migration: remove legacy plan index/column and simplify role ENUM to ('admin','user')
  try {
    const [planIdxRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_users' AND INDEX_NAME = 'idx_mfx_users_plan'`
    );
    if (Array.isArray(planIdxRows) && Number((planIdxRows[0] as any)?.cnt || 0) > 0) {
      await pool.query(`ALTER TABLE mfx_users DROP INDEX idx_mfx_users_plan`);
    }

    const [planColRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_users' AND COLUMN_NAME = 'plan'`
    );
    if (Array.isArray(planColRows) && Number((planColRows[0] as any)?.cnt || 0) > 0) {
      await pool.query(`ALTER TABLE mfx_users DROP COLUMN plan`);
    }

    for (const legacyCol of ['phone', 'country'] as const) {
      const [legacyColRows] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_users' AND COLUMN_NAME = ?`,
        [legacyCol]
      );
      if (Array.isArray(legacyColRows) && Number((legacyColRows[0] as any)?.cnt || 0) > 0) {
        await pool.query(`ALTER TABLE mfx_users DROP COLUMN ${legacyCol}`);
      }
    }

    const [roleColRows] = await pool.query(
      `SELECT COLUMN_TYPE AS col_type FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_users' AND COLUMN_NAME = 'role'`
    );
    const colType = Array.isArray(roleColRows) && roleColRows[0]
      ? String((roleColRows[0] as any).col_type || '').toLowerCase()
      : '';
    if (colType && colType !== "enum('admin','user')") {
      await pool.query(`ALTER TABLE mfx_users MODIFY COLUMN role VARCHAR(32) NOT NULL DEFAULT 'user'`);
      await pool.query(
        `UPDATE mfx_users SET role = 'admin' WHERE role IN ('super_admin', 'admin', 'moderator')`
      );
      await pool.query(`UPDATE mfx_users SET role = 'user' WHERE role IS NULL OR role != 'admin'`);
      await pool.query(`ALTER TABLE mfx_users MODIFY COLUMN role ENUM('admin','user') NOT NULL DEFAULT 'user'`);
    }

    const [avatarColRows] = await pool.query(
      `SELECT DATA_TYPE AS data_type FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_users' AND COLUMN_NAME = 'avatar_url'`
    );
    const avatarDataType =
      Array.isArray(avatarColRows) && avatarColRows[0]
        ? String((avatarColRows[0] as any).data_type || '').toLowerCase()
        : '';
    if (avatarDataType && avatarDataType !== 'mediumtext' && avatarDataType !== 'longtext') {
      await pool.query(`ALTER TABLE mfx_users MODIFY COLUMN avatar_url MEDIUMTEXT NULL`);
    }
  } catch {
    // Non-fatal if user lacks ALTER privileges; schema DDL above already matches new installs
  }

  mysqlSchemaReady = true;
}

export async function testMysqlConnection(env?: Env): Promise<DatabaseStatusInfo> {
  cachedTableCounts = null;
  retryBlockedUntil = 0;
  const pool = await getMysqlPool(env, { forceRetry: true });
  if (pool) {
    try {
      const start = Date.now();
      const [rows] = await pool.query('SELECT VERSION() AS version');
      lastMysqlLatencyMs = Date.now() - start;
      lastMysqlCheckedAt = new Date().toISOString();
      if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
        lastMysqlServerVersion = String((rows[0] as any).version);
      }
      lastMysqlError = null;
      mysqlAvailable = true;
      consecutiveFailures = 0;
    } catch (err) {
      lastMysqlError = sanitizeDbError(err);
      mysqlAvailable = false;
    }
  }
  return getDatabaseStatus(env);
}

export async function syncMysqlSchemaNow(env?: Env): Promise<{ ok: boolean; status: DatabaseStatusInfo; message: string }> {
  cachedTableCounts = null;
  retryBlockedUntil = 0;
  const pool = await getMysqlPool(env, { forceRetry: true });
  if (!pool) {
    return {
      ok: false,
      status: await getDatabaseStatus(env),
      message: lastMysqlError || 'MySQL tidak terhubung. Periksa variabel lingkungan di server.',
    };
  }
  try {
    await ensureMysqlSchema(pool);
    const cfg = resolveMysqlConfig(env);
    if (cfg.configured) mysqlSchemaReadyKey = buildConfigKey(cfg);
    return {
      ok: true,
      status: await getDatabaseStatus(env),
      message: `Seluruh tabel ${resolveMysqlConfig(env).engine === 'postgres' ? 'PostgreSQL' : 'MySQL'} berhasil disinkronisasi.`,
    };
  } catch (err) {
    lastMysqlError = sanitizeDbError(err);
    return {
      ok: false,
      status: await getDatabaseStatus(env),
      message: lastMysqlError,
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

const CF_AUTH_KV_KEY = 'mfx_auth_platform_state_v1';

function getAuthKv(
  env?: Env
): { get: (k: string, t?: 'text' | 'json') => Promise<any>; put: (k: string, v: string) => Promise<void> } | null {
  if (!env) return null;
  const kv = env.AUTH_KV || env.COMMUNITY_KV;
  if (kv && typeof kv.get === 'function' && typeof kv.put === 'function') return kv;
  return null;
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

let lastKvLoadAt = 0;

export async function loadFallbackState(env?: Env): Promise<LocalFallbackState> {
  const cfg = resolveMysqlConfig(env);
  if (cfg.configured) {
    throw new MysqlUnavailableError(
      `Database MySQL VPSMurah tidak dapat dijangkau${lastMysqlError ? ` (${lastMysqlError})` : ''}. Penyimpanan lokal (app-platform-db.json) telah dinonaktifkan.`,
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
  const cfg = resolveMysqlConfig(env);
  if (cfg.configured) {
    throw new MysqlUnavailableError(
      'Permintaan belum dapat diproses. Silakan coba lagi.',
      true
    );
  }
  // In-memory mock mode when MySQL is unconfigured (AI Studio ephemeral runtime)
  fallbackLoaded = true;
}

export async function getDatabaseHealthSummary(env?: Env): Promise<{
  engine: DatabaseEngine;
  configured: boolean;
  connected: boolean;
  error?: string | null;
}> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    return {
      engine: cfg.engine,
      configured: false,
      connected: false,
      error: 'Variabel koneksi database (DATABASE_URL / POSTGRES_* atau MYSQL_*) belum dikonfigurasi.',
    };
  }
  const activePool = await getMysqlPool(env);
  if (activePool && mysqlAvailable) {
    return { engine: cfg.engine, configured: true, connected: true, error: null };
  }
  return {
    engine: cfg.engine,
    configured: true,
    connected: false,
    error: lastMysqlError || `Gagal terhubung ke server ${cfg.engine === 'postgres' ? 'PostgreSQL' : 'MySQL'} VPSMurah.`,
  };
}

async function fetchMysqlTableCounts(
  activePool: any,
  key: string
): Promise<Array<{ name: string; rowCount: number }>> {
  const now = Date.now();
  if (cachedTableCounts && cachedTableCounts.key === key && now - cachedTableCounts.at < TABLE_COUNTS_CACHE_TTL_MS) {
    return cachedTableCounts.tables;
  }

  // Single round-trip query counts all 9 core tables at once
  try {
    const selectExprs = CORE_TABLE_NAMES.map(
      (t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`
    ).join(', ');
    const [rows] = await activePool.query(`SELECT ${selectExprs}`);
    if (Array.isArray(rows) && rows[0]) {
      const row = rows[0] as Record<string, unknown>;
      const tables = CORE_TABLE_NAMES.map((name) => ({
        name,
        rowCount: Number(row[name] || 0),
      }));
      cachedTableCounts = { key, at: now, tables };
      return tables;
    }
  } catch {
    // Fall back to parallel per-table counts if one optional table does not exist yet
  }

  const tables = await Promise.all(
    CORE_TABLE_NAMES.map(async (table) => {
      try {
        const [rows] = await activePool.query(`SELECT COUNT(*) AS cnt FROM ${table}`);
        const cnt = Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
        return { name: table, rowCount: cnt };
      } catch {
        return { name: table, rowCount: 0 };
      }
    })
  );
  cachedTableCounts = { key, at: now, tables };
  return tables;
}

export async function getDatabaseStatus(env?: Env): Promise<DatabaseStatusInfo> {
  const cfg = resolveMysqlConfig(env);
  if (cfg.configured) {
    const key = buildConfigKey(cfg);
    try {
      const res = await runMysqlOperation(
        env,
        async (activePool) => {
          const tables = await fetchMysqlTableCounts(activePool, key);
          return tables;
        },
        { maxRetries: 1 }
      );
      if (res.usedMysql) {
        return {
          engine: cfg.engine,
          configured: true,
          connected: true,
          hostMasked: maskHost(cfg.host),
          port: cfg.port,
          databaseName: cfg.database,
          sslMode: cfg.sslMode,
          serverVersion: lastMysqlServerVersion,
          latencyMs: lastMysqlLatencyMs,
          lastError: null,
          lastCheckedAt: lastMysqlCheckedAt,
          tables: res.value,
        };
      }
    } catch (err) {
      lastMysqlError = sanitizeDbError(err);
    }
  }

  return {
    engine: cfg.engine,
    configured: cfg.configured,
    connected: false,
    hostMasked: cfg.host ? maskHost(cfg.host) : null,
    port: cfg.configured ? cfg.port : null,
    databaseName: cfg.database || null,
    sslMode: cfg.sslMode,
    serverVersion: null,
    latencyMs: null,
    lastError:
      lastMysqlError ||
      (cfg.configured
        ? `Tidak dapat terhubung ke server ${cfg.engine === 'postgres' ? 'PostgreSQL' : 'MySQL'} VPSMurah.`
        : 'Variabel environment database (DATABASE_URL / POSTGRES_* atau MYSQL_*) belum dikonfigurasi.'),
    lastCheckedAt: lastMysqlCheckedAt,
    tables: CORE_TABLE_NAMES.map((name) => ({ name, rowCount: 0 })),
  };
}
