import crypto from 'node:crypto';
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
    phone VARCHAR(40) NULL,
    country VARCHAR(80) NULL,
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
  phone: string | null;
  country: string | null;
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

export interface LocalFallbackState {
  users: LocalUserRecord[];
  sessions: LocalSessionRecord[];
  settings: AppPlatformSettings;
  announcements: AppAnnouncement[];
  auditLogs: AuditLogEntry[];
}

interface ResolvedMysqlConfig {
  configured: boolean;
  parseError: string | null;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: 'preferred' | 'required' | 'disabled';
  caCert: string;
  source: 'hyperdrive' | 'url' | 'env' | 'none';
}

let mysqlPool: any = null;
let mysqlConfigKey = '';
let mysqlSchemaReady = false;
let mysqlInitPromise: Promise<any | null> | null = null;
let mysqlInitKey = '';
let workerPreferPlain = false;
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

function normalizeHostAndPort(rawHost: string, rawPort: number): { host: string; port: number } {
  let host = rawHost.trim();
  let port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? Math.floor(rawPort) : 3306;
  // Strip accidental scheme prefix if someone pasted mysql:// or https:// into MYSQL_HOST
  host = host.replace(/^mysql2?:\/\//i, '').replace(/\/.*$/, '');
  // Handle host:port syntax (skip IPv6 literals wrapped in brackets)
  const ipv6Match = host.match(/^\[([^\]]+)\]:(\d+)$/);
  if (ipv6Match) {
    host = ipv6Match[1];
    const p = Number(ipv6Match[2]);
    if (p > 0 && p <= 65535) port = p;
  } else if (host.indexOf(':') !== -1 && host.indexOf(':') === host.lastIndexOf(':')) {
    const [h, pStr] = host.split(':');
    const p = Number(pStr);
    if (h && p > 0 && p <= 65535) {
      host = h.trim();
      port = p;
    }
  }
  return { host, port };
}

function buildConfigKey(cfg: ResolvedMysqlConfig): string {
  const secretFingerprint = cfg.password
    ? crypto.createHash('sha256').update(cfg.password, 'utf8').digest('hex').slice(0, 12)
    : 'none';
  return `${cfg.source}:${cfg.host}:${cfg.port}/${cfg.database}:${cfg.user}:${cfg.sslMode}:${secretFingerprint}`;
}

export function resolveMysqlConfig(env?: Env): ResolvedMysqlConfig {
  const sslEnv = (readEnvVal('MYSQL_SSL', env) || 'preferred').toLowerCase();
  const sslMode: 'preferred' | 'required' | 'disabled' =
    sslEnv === 'true' || sslEnv === '1' || sslEnv === 'required' || sslEnv === 'require'
      ? 'required'
      : sslEnv === 'false' || sslEnv === '0' || sslEnv === 'none' || sslEnv === 'disabled'
        ? 'disabled'
        : 'preferred';
  const caCert = readEnvVal('MYSQL_CA_CERT', env);

  // Support optional Cloudflare Hyperdrive binding when configured
  const hd = env && (env as any).HYPERDRIVE;
  if (hd && typeof hd.host === 'string' && hd.host && typeof hd.database === 'string' && hd.database) {
    return {
      configured: true,
      parseError: null,
      host: hd.host,
      port: Number(hd.port || 3306) || 3306,
      database: hd.database,
      user: String(hd.user || ''),
      password: String(hd.password || ''),
      sslMode: 'disabled',
      caCert: '',
      source: 'hyperdrive',
    };
  }

  const rawUrl = readEnvVal('MYSQL_URL', env) || readEnvVal('DATABASE_URL', env);
  let urlParseError: string | null = null;

  if (rawUrl) {
    if (/^mysql2?:\/\//i.test(rawUrl)) {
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
          return {
            configured: true,
            parseError: null,
            host,
            port,
            database,
            user,
            password,
            sslMode: effectiveSsl,
            caCert,
            source: 'url',
          };
        }
        urlParseError = 'Format MYSQL_URL/DATABASE_URL tidak lengkap (wajib host, user, dan nama database).';
      } catch {
        urlParseError = 'Format MYSQL_URL/DATABASE_URL tidak valid. Jika password memiliki karakter khusus (@, #, ?), encode URL atau gunakan MYSQL_HOST/MYSQL_USER/MYSQL_PASSWORD/MYSQL_DATABASE.';
      }
    } else {
      urlParseError = 'MYSQL_URL/DATABASE_URL harus diawali mysql://';
    }
  }

  const rawHost = readEnvVal('MYSQL_HOST', env);
  const rawPort = Number(readEnvVal('MYSQL_PORT', env) || '3306') || 3306;
  const { host, port } = normalizeHostAndPort(rawHost, rawPort);
  const database = readEnvVal('MYSQL_DATABASE', env);
  const user = readEnvVal('MYSQL_USER', env);
  const password = readEnvVal('MYSQL_PASSWORD', env);
  const envConfigured = Boolean(host && database && user);

  return {
    configured: envConfigured,
    parseError: envConfigured ? null : urlParseError,
    host,
    port,
    database,
    user,
    password,
    sslMode,
    caCert,
    source: envConfigured ? 'env' : 'none',
  };
}

export function isMysqlConfigured(env?: Env): boolean {
  return resolveMysqlConfig(env).configured;
}

export function getLastMysqlError(): string | null {
  return lastMysqlError;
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
  const cleaned = raw
    .replace(/mysql2?:\/\/[^\s'"]+/gi, 'mysql://***')
    .replace(/using password:\s*YES/gi, 'autentikasi ditolak');
  return cleaned.slice(0, 260);
}

function isMissingTableError(err: unknown): boolean {
  const anyErr = err as { code?: string; errno?: number; message?: string } | null;
  if (!anyErr) return false;
  return (
    anyErr.code === 'ER_NO_SUCH_TABLE' ||
    anyErr.errno === 1146 ||
    /doesn't exist/i.test(String(anyErr.message || ''))
  );
}

function isConnectionError(err: unknown): boolean {
  const anyErr = err as { code?: string; message?: string } | null;
  if (!anyErr) return false;
  const code = String(anyErr.code || '');
  if (
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH' ||
    code === 'PROTOCOL_CONNECTION_LOST' ||
    code === 'ER_ACCESS_DENIED_ERROR' ||
    code === 'ER_BAD_DB_ERROR' ||
    code === 'HANDSHAKE_NO_SSL_SUPPORT' ||
    code === 'HANDSHAKE_SSL_ERROR'
  ) {
    return true;
  }
  return /access denied|not allowed to connect|ssl|tls|timed out|refused|handshake|cannot perform i\/o/i.test(
    String(anyErr.message || '')
  );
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

async function openWorkerConnection(cfg: ResolvedMysqlConfig, forcePlain: boolean): Promise<any> {
  const mysql2 = await import('mysql2/promise');
  return mysql2.createConnection({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    connectTimeout: 8_000,
    timezone: 'Z',
    dateStrings: true,
    disableEval: true,
    ssl: buildSslOption(cfg, forcePlain),
  });
}

async function withWorkerConnection<T>(
  cfg: ResolvedMysqlConfig,
  fn: (conn: any) => Promise<T>,
  options: { allowSchemaRetry?: boolean } = {}
): Promise<T> {
  const preferPlain = workerPreferPlain || cfg.sslMode === 'disabled';
  let conn: any = null;
  try {
    try {
      conn = await openWorkerConnection(cfg, preferPlain);
    } catch (sslErr) {
      if (!preferPlain && cfg.sslMode === 'preferred') {
        conn = await openWorkerConnection(cfg, true);
        workerPreferPlain = true;
      } else {
        throw sslErr;
      }
    }

    try {
      return await fn(conn);
    } catch (queryErr) {
      if (options.allowSchemaRetry !== false && isMissingTableError(queryErr)) {
        await ensureMysqlSchema(conn);
        return await fn(conn);
      }
      throw queryErr;
    }
  } catch (err) {
    if (isConnectionError(err)) {
      lastMysqlError = sanitizeDbError(err);
      mysqlAvailable = false;
      console.error(`[MySQL Worker] Connection/query error (${cfg.host}:${cfg.port}): ${lastMysqlError}`);
    }
    throw err;
  } finally {
    if (conn) {
      await conn.end().catch(() => {});
    }
  }
}

function createWorkerMysqlRunner(cfg: ResolvedMysqlConfig): any {
  return {
    __isWorkerRunner: true,
    async query(sql: string, values?: any) {
      return withWorkerConnection(cfg, (conn) =>
        values !== undefined ? conn.query(sql, values) : conn.query(sql)
      );
    },
    async execute(sql: string, values?: any) {
      return withWorkerConnection(cfg, (conn) =>
        values !== undefined ? conn.execute(sql, values) : conn.execute(sql)
      );
    },
    async getConnection() {
      const preferPlain = workerPreferPlain || cfg.sslMode === 'disabled';
      let conn: any;
      try {
        conn = await openWorkerConnection(cfg, preferPlain);
      } catch (sslErr) {
        if (!preferPlain && cfg.sslMode === 'preferred') {
          conn = await openWorkerConnection(cfg, true);
          workerPreferPlain = true;
        } else {
          throw sslErr;
        }
      }
      conn.release = () => {
        void conn.end().catch(() => {});
      };
      return conn;
    },
    async end() {
      // Connections are closed per operation in Cloudflare Workers.
    },
  };
}

async function createAndVerifyPool(cfg: ResolvedMysqlConfig, forcePlain: boolean): Promise<any> {
  const mysql2 = await import('mysql2/promise');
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
    connectTimeout: 8_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    timezone: 'Z',
    dateStrings: true,
    disableEval: true,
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
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  return pool;
}

export async function getMysqlPool(
  env?: Env,
  options: { forceRetry?: boolean } = {}
): Promise<any | null> {
  const cfg = resolveMysqlConfig(env);
  if (!cfg.configured) {
    mysqlAvailable = false;
    mysqlPool = null;
    lastMysqlError =
      cfg.parseError ||
      'Variabel MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, dan MYSQL_PASSWORD belum dikonfigurasi di server.';
    lastMysqlCheckedAt = new Date().toISOString();
    return null;
  }

  const key = buildConfigKey(cfg);
  const inWorker = isCloudflareWorkerRuntime();

  if (mysqlPool && mysqlAvailable && mysqlConfigKey === key && !options.forceRetry) {
    return mysqlPool;
  }

  if (!options.forceRetry && Date.now() < retryBlockedUntil && mysqlConfigKey === key) {
    return null;
  }

  if (mysqlInitPromise && mysqlInitKey === key && !options.forceRetry) {
    return mysqlInitPromise;
  }

  const initTask = (async () => {
    if (mysqlPool && (mysqlConfigKey !== key || options.forceRetry)) {
      if (!mysqlPool.__isWorkerRunner) {
        try {
          await mysqlPool.end();
        } catch {
          // ignore
        }
      }
      mysqlPool = null;
      if (mysqlConfigKey !== key) {
        mysqlSchemaReady = false;
        workerPreferPlain = false;
      }
    }

    mysqlConfigKey = key;
    lastMysqlCheckedAt = new Date().toISOString();

    try {
      if (inWorker) {
        // Verify connectivity & bootstrap schema using a single short-lived connection per isolate boot
        await withWorkerConnection(
          cfg,
          async (conn) => {
            const start = Date.now();
            const [rows] = await conn.query('SELECT VERSION() AS version');
            lastMysqlLatencyMs = Date.now() - start;
            if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
              lastMysqlServerVersion = String((rows[0] as any).version);
            }
            if (!mysqlSchemaReady || options.forceRetry) {
              await ensureMysqlSchema(conn);
            }
          },
          { allowSchemaRetry: false }
        );
        const runner = createWorkerMysqlRunner(cfg);
        mysqlPool = runner;
        mysqlAvailable = true;
        lastMysqlError = null;
        retryBlockedUntil = 0;
        return runner;
      }

      let pool: any;
      try {
        pool = await createAndVerifyPool(cfg, cfg.sslMode === 'disabled');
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

      if (!mysqlSchemaReady || options.forceRetry) {
        await ensureMysqlSchema(pool);
      }
      return mysqlPool;
    } catch (err) {
      mysqlAvailable = false;
      mysqlPool = null;
      lastMysqlError = sanitizeDbError(err);
      retryBlockedUntil = Date.now() + 10_000;
      console.error(`[MySQL] Failed connecting to ${cfg.host}:${cfg.port}/${cfg.database}: ${lastMysqlError}`);
      return null;
    }
  })();

  mysqlInitKey = key;
  mysqlInitPromise = initTask;
  try {
    return await initTask;
  } finally {
    if (mysqlInitPromise === initTask) {
      mysqlInitPromise = null;
    }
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
  const cfg = resolveMysqlConfig(env);
  const pool = await getMysqlPool(env, { forceRetry: true });
  if (pool) {
    try {
      if (pool.__isWorkerRunner && cfg.configured) {
        await withWorkerConnection(cfg, async (conn) => {
          const start = Date.now();
          const [rows] = await conn.query('SELECT VERSION() AS version');
          lastMysqlLatencyMs = Date.now() - start;
          if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
            lastMysqlServerVersion = String((rows[0] as any).version);
          }
        });
      } else {
        const start = Date.now();
        const [rows] = await pool.query('SELECT VERSION() AS version');
        lastMysqlLatencyMs = Date.now() - start;
        if (Array.isArray(rows) && rows[0] && (rows[0] as any).version) {
          lastMysqlServerVersion = String((rows[0] as any).version);
        }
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
  const cfg = resolveMysqlConfig(env);
  const pool = await getMysqlPool(env, { forceRetry: true });
  if (!pool) {
    return {
      ok: false,
      status: await getDatabaseStatus(env),
      message: lastMysqlError || 'MySQL tidak terhubung. Periksa variabel lingkungan di server.',
    };
  }
  try {
    if (pool.__isWorkerRunner && cfg.configured) {
      await withWorkerConnection(
        cfg,
        async (conn) => {
          await ensureMysqlSchema(conn);
        },
        { allowSchemaRetry: false }
      );
    } else {
      await ensureMysqlSchema(pool);
    }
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
          const { plan: _removedPlan, ...rest } = u || {};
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

export async function getDatabaseStatus(env?: Env): Promise<DatabaseStatusInfo> {
  const cfg = resolveMysqlConfig(env);
  if (cfg.configured && (!mysqlPool || !mysqlAvailable)) {
    await getMysqlPool(env);
  }
  if (mysqlPool && mysqlAvailable) {
    const tableNames = ['mfx_users', 'mfx_sessions', 'mfx_app_settings', 'mfx_announcements', 'mfx_audit_logs'];
    const tables: Array<{ name: string; rowCount: number }> = [];
    if (mysqlPool.__isWorkerRunner && cfg.configured) {
      try {
        await withWorkerConnection(cfg, async (conn) => {
          for (const table of tableNames) {
            try {
              const [rows] = await conn.query(`SELECT COUNT(*) AS cnt FROM ${table}`);
              const cnt = Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
              tables.push({ name: table, rowCount: cnt });
            } catch {
              tables.push({ name: table, rowCount: 0 });
            }
          }
        });
      } catch {
        // leave partial/empty counts; lastMysqlError already recorded if connection dropped
      }
    } else {
      for (const table of tableNames) {
        try {
          const [rows] = await mysqlPool.query(`SELECT COUNT(*) AS cnt FROM ${table}`);
          const cnt = Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
          tables.push({ name: table, rowCount: cnt });
        } catch {
          tables.push({ name: table, rowCount: 0 });
        }
      }
    }
    return {
      engine: 'mysql',
      configured: cfg.configured,
      connected: mysqlAvailable,
      hostMasked: maskHost(cfg.host),
      port: cfg.port,
      databaseName: cfg.database,
      sslMode: cfg.sslMode,
      serverVersion: lastMysqlServerVersion,
      latencyMs: lastMysqlLatencyMs,
      lastError: mysqlAvailable ? null : lastMysqlError,
      lastCheckedAt: lastMysqlCheckedAt,
      tables:
        tables.length === tableNames.length
          ? tables
          : tableNames.map((name) => tables.find((t) => t.name === name) || { name, rowCount: 0 }),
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
    ],
  };
}
