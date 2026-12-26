// PostgreSQL compatibility adapter for MasterFX backend SQL layer.
// Allows all existing backend services written with MySQL-style placeholders (?)
// and upsert syntax to run seamlessly against PostgreSQL (e.g. my.vpsmurah.co.id)
// without duplicating business logic across engines.

export const POSTGRES_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS mfx_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    username VARCHAR(40) NOT NULL,
    email VARCHAR(191) NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','banned')),
    avatar_url TEXT NULL,
    bio VARCHAR(500) NULL,
    email_verified SMALLINT NOT NULL DEFAULT 0,
    last_login_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uniq_mfx_users_username UNIQUE (username),
    CONSTRAINT uniq_mfx_users_email UNIQUE (email)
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
  `CREATE INDEX IF NOT EXISTS idx_mfx_sessions_user ON mfx_sessions (user_id);`,
  `CREATE INDEX IF NOT EXISTS idx_mfx_sessions_expires ON mfx_sessions (expires_at);`,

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
    CONSTRAINT uniq_mfx_mt_user_plat_acc UNIQUE (user_id, platform, account_number)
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
    CONSTRAINT uniq_mfx_vps_user_profile UNIQUE (user_id, profile_id)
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

export const POSTGRES_SCHEMA_SQL = `-- MasterFX Platform Schema for PostgreSQL (my.vpsmurah.co.id)\n-- Encoding: UTF-8\n\n${POSTGRES_SCHEMA_STATEMENTS.join("\n\n")}\n`;

const UPSERT_CONFLICT_TARGETS: Record<string, string> = {
  mfx_users: "id",
  mfx_sessions: "token_hash",
  mfx_app_settings: "setting_key",
  mfx_announcements: "id",
  mfx_audit_logs: "id",
  mfx_chat_messages: "id",
  mfx_chat_signal_states: "room, signal_key",
  mfx_chat_deleted_keys: "room, msg_key",
  mfx_user_state: "user_id",
  mfx_metatrader_accounts: "user_id, platform, account_number",
  mfx_vps_accounts: "user_id, profile_id",
  mfx_social_links: "id",
  mfx_vps_shop_orders: "id",
};

const PG_TRANSIENT_CODES = new Set([
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "08007",
  "08P01",
  "40001",
  "40P01",
  "53300",
  "57P01",
  "57P02",
  "57P03",
]);

const PG_CONNECTION_LIMIT_CODES = new Set(["53300", "53400"]);

export function isPostgresTransientCode(code: string): boolean {
  return PG_TRANSIENT_CODES.has(code.toUpperCase());
}

export function isPostgresConnectionLimitCode(code: string): boolean {
  return PG_CONNECTION_LIMIT_CODES.has(code.toUpperCase());
}

export function isPostgresNoSuchTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as any).code || "").toUpperCase();
  const msg = String((err as any).message || "");
  return code === "42P01" || /relation\s+"[^"]+"\s+does not exist/i.test(msg);
}

export function isPostgresAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as any).code || "").toUpperCase();
  return code === "28P01" || code === "28000";
}

function normalizePgTimestampString(raw: string): string {
  if (!raw) return raw;
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 23).replace("T", " ");
  }
  return raw;
}

export function configurePgTimestampParsers(pgModule: any): void {
  try {
    const types = pgModule?.types;
    if (!types || typeof types.setTypeParser !== "function") return;
    // OID 1114 = TIMESTAMP WITHOUT TIME ZONE, OID 1184 = TIMESTAMPTZ
    types.setTypeParser(1114, (val: string) => normalizePgTimestampString(val));
    types.setTypeParser(1184, (val: string) => normalizePgTimestampString(val));
  } catch {
    // Non-fatal; callers still parse ISO strings/Dates safely
  }
}

function stripBackticksOutsideQuotes(sql: string): string {
  let out = "";
  let inSingle = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "\x27") {
      out += ch;
      if (inSingle && sql[i + 1] === "\x27") {
        out += "\x27";
        i += 1;
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (ch === "\\" && inSingle && i + 1 < sql.length) {
      out += ch + sql[i + 1];
      i += 1;
      continue;
    }
    if (ch === "`" && !inSingle) {
      continue;
    }
    out += ch;
  }
  return out;
}

function replaceQuestionPlaceholders(sql: string): string {
  let out = "";
  let inSingle = false;
  let paramIdx = 0;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "\x27") {
      out += ch;
      if (inSingle && sql[i + 1] === "\x27") {
        out += "\x27";
        i += 1;
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (ch === "\\" && inSingle && i + 1 < sql.length) {
      out += ch + sql[i + 1];
      i += 1;
      continue;
    }
    if (ch === "?" && !inSingle) {
      paramIdx += 1;
      out += `$${paramIdx}`;
      continue;
    }
    out += ch;
  }
  return out;
}

export function translateMysqlToPostgres(sql: string): string {
  let s = stripBackticksOutsideQuotes(sql.trim());

  // Normalize common MySQL timestamp/date/null functions to PostgreSQL
  s = s.replace(/\bUTC_TIMESTAMP\s*\(\s*\d*\s*\)/gi, "CURRENT_TIMESTAMP");
  s = s.replace(/\bCURRENT_TIMESTAMP\s*\(\s*\d+\s*\)/gi, "CURRENT_TIMESTAMP");
  s = s.replace(/\bNOW\s*\(\s*\d+\s*\)/gi, "CURRENT_TIMESTAMP");
  s = s.replace(
    /\bDATE_SUB\s*\(\s*([^,]+?)\s*,\s*INTERVAL\s+(\d+)\s+(SECOND|MINUTE|HOUR|DAY|WEEK|MONTH|YEAR)\s*\)/gi,
    "($1 - INTERVAL '$2 $3')"
  );
  s = s.replace(
    /\bDATE_ADD\s*\(\s*([^,]+?)\s*,\s*INTERVAL\s+(\d+)\s+(SECOND|MINUTE|HOUR|DAY|WEEK|MONTH|YEAR)\s*\)/gi,
    "($1 + INTERVAL '$2 $3')"
  );
  s = s.replace(/\bIFNULL\s*\(/gi, "COALESCE(");

  // Translate INSERT IGNORE INTO ... -> INSERT INTO ... ON CONFLICT DO NOTHING
  if (/^INSERT\s+IGNORE\s+INTO\s+/i.test(s)) {
    s = s.replace(/^INSERT\s+IGNORE\s+INTO\s+/i, "INSERT INTO ");
    s = s.replace(/;\s*$/, "");
    s = `${s} ON CONFLICT DO NOTHING`;
  }

  // Translate INSERT INTO <table> (...) VALUES (...) ON DUPLICATE KEY UPDATE ...
  const dupMatch = s.match(/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i);
  if (dupMatch && dupMatch.index !== undefined) {
    const beforeDup = s.slice(0, dupMatch.index).trim();
    let afterDup = s.slice(dupMatch.index + dupMatch[0].length).trim().replace(/;\s*$/, "");
    const tableMatch = beforeDup.match(/^INSERT\s+INTO\s+([a-zA-Z0-9_]+)/i);
    const tableName = tableMatch ? tableMatch[1].toLowerCase() : "";
    const conflictTarget = UPSERT_CONFLICT_TARGETS[tableName];

    // Replace MySQL VALUES(col) -> EXCLUDED.col and qualify bare column refs on RHS
    // so PostgreSQL never throws "column reference is ambiguous" in DO UPDATE SET.
    const insertColsMatch = beforeDup.match(/^INSERT\s+INTO\s+[a-zA-Z0-9_]+\s*\(([^)]+)\)/i);
    const insertCols = insertColsMatch
      ? insertColsMatch[1].split(",").map((c) => c.trim().toLowerCase()).filter(Boolean)
      : [];
    const colSet = new Set(insertCols);
    // Split top-level assignments by comma outside parentheses
    const assignments: string[] = [];
    let cur = "";
    let depth = 0;
    let inSingle = false;
    for (let i = 0; i < afterDup.length; i += 1) {
      const ch = afterDup[i];
      if (ch === "\x27") {
        cur += ch;
        if (inSingle && afterDup[i + 1] === "\x27") {
          cur += "\x27";
          i += 1;
        } else {
          inSingle = !inSingle;
        }
        continue;
      }
      if (!inSingle) {
        if (ch === "(") depth += 1;
        else if (ch === ")") depth = Math.max(0, depth - 1);
        else if (ch === "," && depth === 0) {
          if (cur.trim()) assignments.push(cur.trim());
          cur = "";
          continue;
        }
      }
      cur += ch;
    }
    if (cur.trim()) assignments.push(cur.trim());

    const rewritten = assignments.map((assign) => {
      const eqIdx = assign.indexOf("=");
      if (eqIdx === -1) return assign;
      const lhs = assign.slice(0, eqIdx).trim();
      let rhs = assign.slice(eqIdx + 1).trim();
      rhs = rhs.replace(/\bVALUES\s*\(\s*([a-zA-Z0-9_]+)\s*\)/gi, "EXCLUDED.$1");
      if (tableName && colSet.size > 0) {
        rhs = rhs.replace(/('(?:''|[^'])*')|(\bEXCLUDED\.[a-zA-Z0-9_]+\b)|(\b[a-zA-Z_][a-zA-Z0-9_]*\b)/gi, (full, strLit, excl, ident) => {
          if (strLit || excl) return full;
          if (ident && colSet.has(ident.toLowerCase())) {
            return `${tableName}.${ident}`;
          }
          return full;
        });
      }
      return `${lhs} = ${rhs}`;
    });

    if (conflictTarget) {
      s = `${beforeDup} ON CONFLICT (${conflictTarget}) DO UPDATE SET ${rewritten.join(", ")}`;
    } else {
      s = `${beforeDup} ON CONFLICT DO NOTHING`;
    }
  }

  // Convert ? placeholders to $1, $2, ...
  s = replaceQuestionPlaceholders(s);
  return s;
}

function isMysqlOnlyDdl(sql: string): boolean {
  const upper = sql.toUpperCase();
  return (
    (upper.includes("CREATE TABLE") && upper.includes("ENGINE=INNODB")) ||
    upper.includes("INFORMATION_SCHEMA.STATISTICS") ||
    upper.includes("MODIFY COLUMN")
  );
}

function normalizePgParams(params?: unknown[]): unknown[] | undefined {
  if (!Array.isArray(params)) return undefined;
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    return p;
  });
}

function wrapPgResult(res: any): [any[], { affectedRows: number; rowCount: number; insertId: number }] {
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  const count = typeof res?.rowCount === "number" ? res.rowCount : 0;
  return [rows, { affectedRows: count, rowCount: count, insertId: 0 }];
}

function wrapPgExecutor(executor: any) {
  const runQuery = async (sql: string, params?: unknown[]) => {
    if (isMysqlOnlyDdl(sql)) {
      return [[], { affectedRows: 0, rowCount: 0, insertId: 0 }] as const;
    }
    const translated = translateMysqlToPostgres(sql);
    const normalizedParams = normalizePgParams(params);
    const res =
      normalizedParams && normalizedParams.length > 0
        ? await executor.query(translated, normalizedParams)
        : await executor.query(translated);
    return wrapPgResult(res);
  };

  return {
    __engine: "postgres" as const,
    __raw: executor,
    query: runQuery,
    execute: runQuery,
  };
}

export function createPgCompatPool(pgPool: any) {
  const base = wrapPgExecutor(pgPool);
  return {
    ...base,
    pool: pgPool,
    on: (event: string, listener: (...args: any[]) => void) => {
      if (typeof pgPool?.on === "function") pgPool.on(event, listener);
    },
    end: () => pgPool.end?.(),
    getConnection: async () => {
      const client = await pgPool.connect();
      const clientBase = wrapPgExecutor(client);
      return {
        ...clientBase,
        beginTransaction: () => client.query("BEGIN"),
        commit: () => client.query("COMMIT"),
        rollback: () => client.query("ROLLBACK"),
        release: () => client.release(),
      };
    },
  };
}

export async function ensurePostgresSchema(compatPool: any): Promise<void> {
  const raw = compatPool?.__raw ?? compatPool;
  for (const stmt of POSTGRES_SCHEMA_STATEMENTS) {
    await raw.query(stmt);
  }
}
