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

export const MYSQL_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS mfx_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    username VARCHAR(40) NOT NULL,
    email VARCHAR(191) NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin','user') NOT NULL DEFAULT 'user',
    status ENUM('active','suspended','banned') NOT NULL DEFAULT 'active',
    avatar_url VARCHAR(512) NULL,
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

  `CREATE TABLE IF NOT EXISTS mfx_community_messages (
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
    KEY idx_mfx_comm_room_created (room, created_at),
    KEY idx_mfx_comm_room_client (room, client_msg_id),
    KEY idx_mfx_comm_sender (sender_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_community_signal_states (
    room VARCHAR(64) NOT NULL,
    signal_key VARCHAR(120) NOT NULL,
    state_json JSON NOT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (room, signal_key),
    KEY idx_mfx_comm_sig_updated (room, updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS mfx_community_deleted_keys (
    room VARCHAR(64) NOT NULL,
    msg_key VARCHAR(120) NOT NULL,
    deleted_by VARCHAR(80) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (room, msg_key),
    KEY idx_mfx_comm_del_created (room, created_at)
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

  `CREATE TABLE IF NOT EXISTS mfx_server_status (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
];

export const MYSQL_SCHEMA_SQL = `-- MasterFX Platform Schema for Mantahost MySQL 8.0\n-- Karakter set: utf8mb4 / InnoDB\n\n${MYSQL_SCHEMA_STATEMENTS.join('\n\n')}\n`;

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
  serverStatuses?: Record<string, any>;
}

interface ResolvedMysqlConfig {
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
  configKey: string;
  closed: boolean;
}

const mysqlRequestAls = new AsyncLocalStorage<RequestMysqlScope>();

export async function runWithMysqlRequestScope<T>(
  ctx: { waitUntil?: (promise: Promise<any>) => void } | undefined,
  fn: () => Promise<T>
): Promise<T> {
  if (isNodeRuntime()) {
    return fn();
  }
  const scope: RequestMysqlScope = {
    conn: null,
    configKey: '',
    closed: false,
  };
  return mysqlRequestAls.run(scope, async () => {
    try {
      return await fn();
    } finally {
      scope.closed = true;
      const activeConn = scope.conn;
      scope.conn = null;
      if (activeConn && typeof activeConn.end === 'function') {
        const closeTask = Promise.resolve()
          .then(() => activeConn.end())
          .catch(() => {
            try {
              activeConn.destroy?.();
            } catch {
              // ignore
            }
          });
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
let mysqlConfigKey = '';
let mysqlSchemaReady = false;
let mysqlSchemaReadyKey = '';
let lastMysqlError: string | null = null;
let lastMysqlServerVersion: string | null = null;
let lastMysqlLatencyMs: number | null = null;
let lastMysqlCheckedAt = new Date().toISOString();
let mysqlAvailable = false;
let retryBlockedUntil = 0;

let fallbackState: LocalFallbackState | null = null;
let fallbackLoaded = false;

function readEnvVal(key: string, env?: Env): string {
  const fromEnvObj = env && typeof env[key] === 'string' ? (env[key] as string) : '';
  const fromProc =
    typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string'
      ? (process.env[key] as string)
      : '';
  return (fromEnvObj || fromProc || '').trim();
}

export function resolveMysqlConfig(env?: Env): ResolvedMysqlConfig {
  const hyperdrive = env?.HYPERDRIVE;
  const sslEnv = (readEnvVal('MYSQL_SSL', env) || 'preferred').toLowerCase();
  const sslMode: 'preferred' | 'required' | 'disabled' =
    sslEnv === 'true' || sslEnv === '1' || sslEnv === 'required' || sslEnv === 'require'
      ? 'required'
      : sslEnv === 'false' || sslEnv === '0' || sslEnv === 'none' || sslEnv === 'disabled'
        ? 'disabled'
        : 'preferred';
  const caCert = readEnvVal('MYSQL_CA_CERT', env);

  if (hyperdrive && hyperdrive.host && hyperdrive.database && hyperdrive.user) {
    return {
      configured: true,
      host: String(hyperdrive.host).trim(),
      port: Number(hyperdrive.port) || 3306,
      database: String(hyperdrive.database).trim(),
      user: String(hyperdrive.user).trim(),
      password: String(hyperdrive.password || ''),
      sslMode: sslMode === 'disabled' ? 'disabled' : 'preferred',
      caCert,
    };
  }

  const rawUrl = readEnvVal('MYSQL_URL', env) || readEnvVal('DATABASE_URL', env);

  if (rawUrl && /^mysql2?:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname;
      const port = Number(parsed.port || '3306') || 3306;
      const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
      const user = decodeURIComponent(parsed.username || '');
      const password = decodeURIComponent(parsed.password || '');
      if (host && database && user) {
        const urlSsl = (parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('sslmode') || '').toLowerCase();
        const effectiveSsl: 'preferred' | 'required' | 'disabled' =
          urlSsl === 'required' || urlSsl === 'verify_ca' || urlSsl === 'verify_identity'
            ? 'required'
            : urlSsl === 'disabled' || urlSsl === 'none'
              ? 'disabled'
              : sslMode;
        return { configured: true, host, port, database, user, password, sslMode: effectiveSsl, caCert };
      }
    } catch {
      // fall through to individual vars
    }
  }

  const host = readEnvVal('MYSQL_HOST', env);
  const port = Number(readEnvVal('MYSQL_PORT', env) || '3306') || 3306;
  const database = readEnvVal('MYSQL_DATABASE', env);
  const user = readEnvVal('MYSQL_USER', env);
  const password = readEnvVal('MYSQL_PASSWORD', env);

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
    .replace(/mysql2?:\/\/[^\s'"]+/gi, 'mysql://***')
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

async function createAndVerifyPool(cfg: ResolvedMysqlConfig, forcePlain: boolean): Promise<any> {
  const mysql2 = await import(/* @vite-ignore */ 'mysql2/promise');
  const pool = mysql2.createPool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 5,
    idleTimeout: 60_000,
    connectTimeout: 6_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    timezone: 'Z',
    dateStrings: true,
    disableEval: isCloudflareWorkerRuntime(),
    ssl: buildSslOption(cfg, forcePlain),
  });

  const conn = await pool.getConnection();
  try {
    const start = Date.now();
    const [rows] = await conn.query('SELECT VERSION() AS version');
    lastMysqlLatencyMs = Date.now() - start;
    if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
      lastMysqlServerVersion = String((rows[0] as any).version);
    }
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
  const conn = await mysql2.createConnection({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    connectTimeout: 6_000,
    timezone: 'Z',
    dateStrings: true,
    // Cloudflare Workers blocks eval()/new Function() — static parser required
    disableEval: true,
    ssl: buildSslOption(cfg, forcePlain),
  });

  const start = Date.now();
  const [rows] = await conn.query('SELECT VERSION() AS version');
  lastMysqlLatencyMs = Date.now() - start;
  if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
    lastMysqlServerVersion = String((rows[0] as any).version);
  }
  return conn;
}

export async function getMysqlPool(
  env?: Env,
  options: { forceRetry?: boolean } = {}
): Promise<any | null> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    mysqlAvailable = false;
    lastMysqlError =
      'Variabel MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, dan MYSQL_PASSWORD (atau HYPERDRIVE) belum dikonfigurasi di server.';
    lastMysqlCheckedAt = new Date().toISOString();
    return null;
  }

  const key = `${cfg.host}:${cfg.port}/${cfg.database}:${cfg.user}:${cfg.sslMode}`;

  // Cloudflare Workers path: never reuse TCP sockets across requests
  if (!isNodeRuntime()) {
    const scope = mysqlRequestAls.getStore();
    if (scope && !scope.closed && scope.conn && scope.configKey === key && !options.forceRetry) {
      return scope.conn;
    }

    if (!options.forceRetry && Date.now() < retryBlockedUntil && mysqlConfigKey === key) {
      return null;
    }

    if (scope && scope.conn && (scope.configKey !== key || options.forceRetry)) {
      try {
        await scope.conn.end();
      } catch {
        // ignore
      }
      scope.conn = null;
    }

    mysqlConfigKey = key;
    lastMysqlCheckedAt = new Date().toISOString();

    try {
      let conn: any;
      try {
        conn = await createAndVerifyWorkerConnection(cfg, false);
      } catch (sslErr) {
        if (cfg.sslMode === 'preferred') {
          conn = await createAndVerifyWorkerConnection(cfg, true);
        } else {
          throw sslErr;
        }
      }

      mysqlAvailable = true;
      lastMysqlError = null;
      retryBlockedUntil = 0;

      if (mysqlSchemaReadyKey !== key) {
        try {
          await ensureMysqlSchema(conn);
          mysqlSchemaReadyKey = key;
        } catch (ddlErr) {
          console.warn('[MySQL][Worker] Schema sync skipped or partially failed:', sanitizeDbError(ddlErr));
          mysqlSchemaReadyKey = key;
        }
      }

      if (scope && !scope.closed) {
        scope.conn = conn;
        scope.configKey = key;
      }
      return conn;
    } catch (err) {
      mysqlAvailable = false;
      lastMysqlError = sanitizeDbError(err);
      retryBlockedUntil = Date.now() + 10_000;
      return null;
    }
  }

  if (mysqlPool && mysqlAvailable && mysqlConfigKey === key && !options.forceRetry) {
    return mysqlPool;
  }

  if (!options.forceRetry && Date.now() < retryBlockedUntil && mysqlConfigKey === key) {
    return null;
  }

  if (mysqlPool && (mysqlConfigKey !== key || options.forceRetry)) {
    try {
      await mysqlPool.end();
    } catch {
      // ignore
    }
    mysqlPool = null;
    mysqlSchemaReady = false;
    mysqlSchemaReadyKey = '';
  }

  mysqlConfigKey = key;
  lastMysqlCheckedAt = new Date().toISOString();

  try {
    let pool: any;
    try {
      pool = await createAndVerifyPool(cfg, false);
    } catch (sslErr) {
      if (cfg.sslMode === 'preferred') {
        pool = await createAndVerifyPool(cfg, true);
      } else {
        throw sslErr;
      }
    }

    mysqlPool = pool;
    mysqlAvailable = true;
    lastMysqlError = null;
    retryBlockedUntil = 0;

    if (!mysqlSchemaReady || mysqlSchemaReadyKey !== key) {
      await ensureMysqlSchema(pool);
      mysqlSchemaReadyKey = key;
    }
    return mysqlPool;
  } catch (err) {
    mysqlAvailable = false;
    mysqlPool = null;
    lastMysqlError = sanitizeDbError(err);
    retryBlockedUntil = Date.now() + 20_000;
    return null;
  }
}

export async function ensureMysqlSchema(pool: any): Promise<void> {
  for (const stmt of MYSQL_SCHEMA_STATEMENTS) {
    await pool.query(stmt);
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

    const [statusDomainColRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_server_status' AND COLUMN_NAME = 'domain'`
    );
    if (Array.isArray(statusDomainColRows) && Number((statusDomainColRows[0] as any)?.cnt || 0) === 0) {
      await pool.query(`ALTER TABLE mfx_server_status ADD COLUMN domain VARCHAR(120) NULL AFTER server_id`);
    }

    const [statusDownUntilColRows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mfx_server_status' AND COLUMN_NAME = 'down_until'`
    );
    if (Array.isArray(statusDownUntilColRows) && Number((statusDownUntilColRows[0] as any)?.cnt || 0) === 0) {
      await pool.query(`ALTER TABLE mfx_server_status ADD COLUMN down_until DATETIME(3) NULL AFTER latency_ms`);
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
  } catch {
    // Non-fatal if user lacks ALTER privileges; schema DDL above already matches new installs
  }

  mysqlSchemaReady = true;
}

export async function testMysqlConnection(env?: Env): Promise<DatabaseStatusInfo> {
  const pool = await getMysqlPool(env, { forceRetry: true });
  if (pool) {
    try {
      const start = Date.now();
      const [rows] = await pool.query('SELECT VERSION() AS version');
      lastMysqlLatencyMs = Date.now() - start;
      if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
        lastMysqlServerVersion = String((rows[0] as any).version);
      }
      lastMysqlError = null;
    } catch (err) {
      lastMysqlError = sanitizeDbError(err);
      mysqlAvailable = false;
    }
  }
  return getDatabaseStatus(env);
}

export async function syncMysqlSchemaNow(env?: Env): Promise<{ ok: boolean; status: DatabaseStatusInfo; message: string }> {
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
    return {
      ok: true,
      status: await getDatabaseStatus(env),
      message: 'Seluruh tabel MySQL 8.0 berhasil disinkronisasi.',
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
    serverStatuses: {},
  };
}

const CF_AUTH_KV_KEY = 'mfx_auth_platform_state_v1';

function getAuthKv(
  env?: Env
): { get: (k: string, t?: 'text' | 'json') => Promise<any>; put: (k: string, v: string) => Promise<void> } | null {
  if (!env) return null;
  const kv = env.AUTH_KV || env.COMMUNITY_KV || env.TRAKTEER_KV;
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
    serverStatuses:
      parsed?.serverStatuses && typeof parsed.serverStatuses === 'object' && !Array.isArray(parsed.serverStatuses)
        ? parsed.serverStatuses
        : {},
  };
}

let lastKvLoadAt = 0;

export async function loadFallbackState(env?: Env): Promise<LocalFallbackState> {
  const kv = getAuthKv(env);
  if (fallbackLoaded && fallbackState && (!kv || Date.now() - lastKvLoadAt < 4_000)) {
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
      // ignore corrupted file, recreate fresh
    }
  } else if (kv) {
    try {
      const parsed = await kv.get(CF_AUTH_KV_KEY, 'json');
      if (parsed && typeof parsed === 'object') {
        loaded = normalizeParsedFallbackState(parsed);
      }
      lastKvLoadAt = Date.now();
    } catch {
      // keep existing memory state on transient KV error
    }
  }
  fallbackState = loaded || fallbackState || defaultFallbackState();
  fallbackLoaded = true;
  return fallbackState;
}

export async function saveFallbackState(env?: Env): Promise<void> {
  if (!fallbackState) return;
  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const dataDir = path.join(process.cwd(), 'data');
        if (!fs.existsSync(dataDir)) {
          fs.mkdirSync(dataDir, { recursive: true });
        }
        const filePath = path.join(dataDir, 'app-platform-db.json');
        const tmpPath = `${filePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(fallbackState, null, 2), 'utf-8');
        fs.renameSync(tmpPath, filePath);
      }
    } catch {
      // ignore fs write error on ephemeral environment
    }
    return;
  }
  const kv = getAuthKv(env);
  if (kv) {
    try {
      await kv.put(CF_AUTH_KV_KEY, JSON.stringify(fallbackState));
      lastKvLoadAt = Date.now();
    } catch {
      // ignore KV write error on ephemeral environment
    }
  }
}

export async function getDatabaseHealthSummary(env?: Env): Promise<{
  engine: 'mysql' | 'local-fallback';
  configured: boolean;
  connected: boolean;
}> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    return { engine: 'local-fallback', configured: false, connected: false };
  }
  const activePool =
    mysqlPool && mysqlAvailable
      ? mysqlPool
      : !isNodeRuntime()
        ? await getMysqlPool(env)
        : null;
  if (activePool && mysqlAvailable) {
    return { engine: 'mysql', configured: true, connected: true };
  }
  return { engine: 'local-fallback', configured: true, connected: false };
}

export async function getDatabaseStatus(env?: Env): Promise<DatabaseStatusInfo> {
  const cfg = resolveMysqlConfig(env);
  const activePool =
    mysqlPool && mysqlAvailable
      ? mysqlPool
      : !isNodeRuntime() && cfg.configured
        ? await getMysqlPool(env)
        : null;
  if (activePool && mysqlAvailable) {
    const tableNames = [
      'mfx_users',
      'mfx_sessions',
      'mfx_app_settings',
      'mfx_announcements',
      'mfx_audit_logs',
      'mfx_community_messages',
      'mfx_community_signal_states',
      'mfx_community_deleted_keys',
      'mfx_user_state',
      'mfx_server_status',
    ];
    const tables: Array<{ name: string; rowCount: number }> = [];
    for (const table of tableNames) {
      try {
        const [rows] = await activePool.query(`SELECT COUNT(*) AS cnt FROM ${table}`);
        const cnt = Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
        tables.push({ name: table, rowCount: cnt });
      } catch {
        tables.push({ name: table, rowCount: 0 });
      }
    }
    return {
      engine: 'mysql',
      configured: cfg.configured,
      connected: true,
      hostMasked: maskHost(cfg.host),
      port: cfg.port,
      databaseName: cfg.database,
      sslMode: cfg.sslMode,
      serverVersion: lastMysqlServerVersion,
      latencyMs: lastMysqlLatencyMs,
      lastError: null,
      lastCheckedAt: lastMysqlCheckedAt,
      tables,
    };
  }

  const state = await loadFallbackState(env);
  return {
    engine: 'local-fallback',
    configured: cfg.configured,
    connected: false,
    hostMasked: cfg.host ? maskHost(cfg.host) : null,
    port: cfg.configured ? cfg.port : null,
    databaseName: cfg.database || null,
    sslMode: cfg.sslMode,
    serverVersion: null,
    latencyMs: null,
    lastError: lastMysqlError,
    lastCheckedAt: lastMysqlCheckedAt,
    tables: [
      { name: 'mfx_users', rowCount: state.users.length },
      { name: 'mfx_sessions', rowCount: state.sessions.length },
      { name: 'mfx_app_settings', rowCount: 1 },
      { name: 'mfx_announcements', rowCount: state.announcements.length },
      { name: 'mfx_audit_logs', rowCount: state.auditLogs.length },
      { name: 'mfx_user_state', rowCount: Object.keys(state.userStates || {}).length },
      { name: 'mfx_server_status', rowCount: Object.keys(state.serverStatuses || {}).length },
    ],
  };
}
