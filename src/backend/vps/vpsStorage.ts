import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import {
  AutoSignalIndicatorKey,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  Candle,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  DEFAULT_MT_AUTOTRADE_CONFIG,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SMC_MTF_SETTINGS,
  MetaTraderPlatform,
  MtAutoTradeConfig,
  MtAutoTradeRecord,
  NotificationCategory,
  NotificationDeliveryLog,
  NotificationDeliveryStatus,
  NotificationItem,
  NotificationPreferences,
  NotificationPriority,
  NotificationQueueItem,
  ProtectionExecutionHistoryEntry,
  PushSubscriptionPublic,
  PushSubscriptionRecord,
  ReconciledPosition,
  SmcCalculatedOutput,
  SmcMtfSettings,
  TicketMappingRecord,
  VpsActiveChartConfig,
  VpsMarketSource,
  VpsMtCredentialsPayload,
  VpsOrderIntent,
} from '../../types';
import {
  closeSignalByExternalReason,
  collectStrategySymbolIds,
  getDefaultSlTpConfigForSymbols,
  getStrategySlTpConfig,
  isExternalCloseReason,
  isSignalMatchingUserConfig,
  isSignalTrulyActive,
  isStaleUnfilledPendingSignal,
  mergePreservedSignalActivation,
  normalizeIndicatorSettings,
  normalizeSlTpConfig,
  recomputeSignalForRiskReward,
  reconcileOppositeSignalsList,
  reconcileOppositeSignalsWithCandles,
  trimSignalsBalanced,
} from '../../services/autoSignalEngine';
import { isSignalPriceContaminated } from '../../utils/cache';
import {
  normalizeSymbolCodeForSource,
  normalizeVpsSource,
  sanitizeVpsUserId,
  VpsTerminalAuditEvent,
} from './vpsProtocol';

export interface EncryptedBlob {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

export interface PersistedUserState {
  userId: string;
  autoTradeConfig: MtAutoTradeConfig;
  signalScope: {
    symbolIds: string[];
  };
  slTpConfig: AutoSignalSlTpConfig;
  indicatorConfig: AutoSignalIndicatorSettings;
  smcSettings: SmcMtfSettings;
  activeChart?: VpsActiveChartConfig | null;
  mtCredentials: VpsMtCredentialsPayload | null;
  expiresAtMs?: number | null;
  billingCycleDays?: number | null;
  records: MtAutoTradeRecord[];
  updatedAtMs: number;
  configUpdatedAtMs?: number;
  lastClientConfigSeq?: number;
  hasUserConfig?: boolean;
  lastSignalAtMs?: number | null;
  lastOrderAtMs?: number | null;
  lastExecutionError?: string | null;
}

export interface VpsLogEntry {
  ts: number;
  userId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

function isLegacyInstitutionalHoldLogMessage(message: unknown): boolean {
  const text = String(message || '');
  return text.includes('[Filter Institusi]') && text.includes('ditahan');
}

function isLegacyInstitutionalHoldRecord(rec: MtAutoTradeRecord | null | undefined): boolean {
  if (!rec) return false;
  return rec.status === 'skipped' && String(rec.note || '').startsWith('[Filter Institusi]');
}

export interface CachedCandleSeriesRecord {
  cacheKey: string;
  source: VpsMarketSource;
  symbolCode: string;
  granularity: number;
  candles: Candle[];
  updatedAtMs: number;
}

export interface PersistedIndicatorEntry {
  cacheKey: string;
  seriesKey: string;
  userId: string;
  output: SmcCalculatedOutput;
  computedAtMs: number;
  updatedAtMs: number;
}

const MAX_RECORDS_PER_USER = 120;
const MAX_LOGS_TOTAL = 80;
const MAX_PERSISTED_INDICATORS = 150;

export function getMaxBarsForTimeframe(_granularitySec: number): number {
  return Number.MAX_SAFE_INTEGER;
}

interface SqliteStatementLike {
  run(...params: any[]): any;
  get(...params: any[]): any;
  all(...params: any[]): any[];
}

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

const SQLITE_CORRUPT_PATTERN =
  /malformed|sqlite_corrupt|sqlite_notadb|not a database|btreeinitpage|disk image/i;

function isSqliteCorruptError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' && SQLITE_CORRUPT_PATTERN.test(err);
  }
  const anyErr = err as { message?: unknown; errstr?: unknown; code?: unknown };
  const combined = `${String(anyErr.message ?? '')} ${String(anyErr.errstr ?? '')} ${String(anyErr.code ?? '')}`;
  return SQLITE_CORRUPT_PATTERN.test(combined);
}

function getNodeSqliteDatabaseSync(): (new (dbPath: string, options?: Record<string, unknown>) => SqliteDbLike) | null {
  try {
    const req =
      typeof require === 'function'
        ? require
        : createRequire(import.meta.url);
    const mod = req('node:sqlite');
    if (mod && typeof mod.DatabaseSync === 'function') {
      return mod.DatabaseSync;
    }
  } catch {
    // ignore
  }
  return null;
}

function configureSqlitePragmas(db: SqliteDbLike) {
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA temp_store = MEMORY;');
}

function ensureSqliteSchema(db: SqliteDbLike) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta_kv (
      k TEXT PRIMARY KEY,
      v TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_configs (
      user_id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      encrypted_creds TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_signals (
      user_id TEXT NOT NULL,
      signal_id TEXT NOT NULL,
      symbol_id TEXT NOT NULL,
      timeframe_sec INTEGER NOT NULL,
      data_source TEXT NOT NULL,
      is_closed INTEGER NOT NULL,
      created_at_sec INTEGER NOT NULL,
      signal_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, signal_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_signals_user_created
      ON user_signals (user_id, created_at_sec DESC);
    CREATE TABLE IF NOT EXISTS user_trade_records (
      user_id TEXT NOT NULL,
      signal_id TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (user_id, signal_id)
    );
    CREATE TABLE IF NOT EXISTS candle_cache (
      cache_key TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      symbol_code TEXT NOT NULL,
      granularity INTEGER NOT NULL,
      candles_json TEXT NOT NULL,
      first_time INTEGER NOT NULL,
      last_time INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS indicator_cache (
      cache_key TEXT PRIMARY KEY,
      series_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      output_json TEXT NOT NULL,
      computed_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_indicator_cache_updated
      ON indicator_cache (updated_at DESC);
    CREATE TABLE IF NOT EXISTS worker_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      ts INTEGER NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      subscription_json TEXT NOT NULL,
      device_name TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      platform TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      failure_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      last_success_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, endpoint)
    );
    CREATE INDEX IF NOT EXISTS idx_push_subs_user_active
      ON push_subscriptions (user_id, active);
    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY,
      prefs_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      sub_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      deep_link TEXT NOT NULL,
      data_json TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      delivery_status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (user_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user_ts
      ON notifications (user_id, timestamp_ms DESC);
    CREATE TABLE IF NOT EXISTS notification_queue (
      id TEXT PRIMARY KEY,
      notification_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      subscription_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      next_attempt_at INTEGER NOT NULL,
      status TEXT NOT NULL,
      last_error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notification_queue_due
      ON notification_queue (status, next_attempt_at ASC);
    CREATE TABLE IF NOT EXISTS notification_delivery_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notification_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      subscription_id TEXT,
      channel TEXT NOT NULL,
      status TEXT NOT NULL,
      attempt_count INTEGER NOT NULL,
      status_code INTEGER,
      error_message TEXT,
      timestamp_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notification_logs_user_ts
      ON notification_delivery_logs (user_id, timestamp_ms DESC);
    CREATE TABLE IF NOT EXISTS notification_scheduler_state (
      state_key TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_intents (
      intent_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      signal_id TEXT NOT NULL,
      setup_key TEXT NOT NULL,
      comment TEXT NOT NULL,
      broker_symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      lots REAL NOT NULL,
      status TEXT NOT NULL,
      ticket TEXT,
      error_message TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, signal_id),
      UNIQUE (user_id, setup_key)
    );
    CREATE INDEX IF NOT EXISTS idx_order_intents_user_status
      ON order_intents (user_id, status, created_at DESC);
    CREATE TABLE IF NOT EXISTS terminal_audit_logs (
      id TEXT PRIMARY KEY,
      ts INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      terminal_id TEXT NOT NULL,
      event TEXT NOT NULL,
      username TEXT NOT NULL,
      remote_ip TEXT NOT NULL,
      detail TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_terminal_audit_user_ts
      ON terminal_audit_logs (user_id, ts DESC);
    CREATE TABLE IF NOT EXISTS reconciled_positions (
      user_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      broker TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL,
      position_ticket TEXT NOT NULL,
      order_ticket TEXT,
      deal_ticket TEXT,
      strategy_id TEXT,
      indicator_key TEXT,
      signal_id TEXT,
      symbol TEXT NOT NULL,
      direction TEXT NOT NULL,
      lot REAL NOT NULL,
      entry_price REAL NOT NULL,
      current_price REAL NOT NULL DEFAULT 0,
      sl REAL NOT NULL DEFAULT 0,
      tp REAL NOT NULL DEFAULT 0,
      floating_profit REAL NOT NULL DEFAULT 0,
      commission REAL NOT NULL DEFAULT 0,
      swap REAL NOT NULL DEFAULT 0,
      net_profit REAL NOT NULL DEFAULT 0,
      position_status TEXT NOT NULL,
      ownership TEXT NOT NULL,
      ownership_source TEXT NOT NULL,
      vps_ownership INTEGER NOT NULL DEFAULT 0,
      comment TEXT NOT NULL DEFAULT '',
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      open_time TEXT DEFAULT '',
      close_time TEXT DEFAULT '',
      last_sync_at_ms INTEGER NOT NULL,
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL,
      UNIQUE (user_id, account_id, platform, position_ticket)
    );
    CREATE INDEX IF NOT EXISTS idx_reconciled_pos_user_status
      ON reconciled_positions (user_id, account_id, platform, position_status, updated_at_ms DESC);
    CREATE TABLE IF NOT EXISTS ticket_mappings (
      user_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      order_ticket TEXT NOT NULL,
      position_ticket TEXT NOT NULL,
      deal_ticket TEXT,
      signal_id TEXT,
      strategy_id TEXT,
      indicator_key TEXT,
      comment TEXT DEFAULT '',
      updated_at_ms INTEGER NOT NULL,
      UNIQUE (user_id, account_id, platform, order_ticket)
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_mappings_pos
      ON ticket_mappings (user_id, account_id, platform, position_ticket);
    CREATE TABLE IF NOT EXISTS execution_locks (
      lock_key TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      scope TEXT NOT NULL,
      owner_kind TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      heartbeat_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      fencing_token INTEGER NOT NULL DEFAULT 1,
      reconciled_after_reconnect INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS protection_executions (
      idempotency_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      protection_type TEXT NOT NULL,
      strategy_key TEXT,
      symbol TEXT,
      ticket_list_json TEXT NOT NULL,
      status TEXT NOT NULL,
      verified_closed_json TEXT NOT NULL DEFAULT '[]',
      failed_tickets_json TEXT NOT NULL DEFAULT '[]',
      total_pips REAL,
      total_money REAL,
      note TEXT,
      created_at_ms INTEGER NOT NULL,
      verified_at_ms INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_protection_exec_acc_ts
      ON protection_executions (account_id, created_at_ms DESC);
  `);
}

function checkSqliteIntegrity(db: SqliteDbLike): boolean {
  try {
    const rows = db.prepare('PRAGMA integrity_check(1)').all();
    return (
      Array.isArray(rows) &&
      rows.length === 1 &&
      String(rows[0]?.integrity_check || '').toLowerCase() === 'ok'
    );
  } catch {
    return false;
  }
}

function removeSqliteSidecarFiles(dbPath: string) {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try {
      const p = `${dbPath}${suffix}`;
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    } catch {
      // ignore
    }
  }
}

function salvageTableRows(db: SqliteDbLike, tableName: string): any[] {
  try {
    return db.prepare(`SELECT * FROM ${tableName}`).all();
  } catch {
    // Fall back to row-by-row salvage by rowid when specific btree pages are damaged
  }
  const salvaged: any[] = [];
  try {
    const rowids = db.prepare(`SELECT rowid FROM ${tableName}`).all();
    const stmt = db.prepare(`SELECT * FROM ${tableName} WHERE rowid = ?`);
    for (const entry of rowids) {
      try {
        const row = stmt.get(entry.rowid);
        if (row) salvaged.push(row);
      } catch {
        // skip unreadable row
      }
    }
  } catch {
    // table tree unreadable
  }
  return salvaged;
}

function rebuildCorruptSqliteFile(
  DatabaseSync: new (dbPath: string, options?: Record<string, unknown>) => SqliteDbLike,
  dbPath: string,
  existingDb: SqliteDbLike | null
): SqliteDbLike | null {
  const salvaged = {
    meta_kv: [] as any[],
    user_configs: [] as any[],
    user_trade_records: [] as any[],
    user_signals: [] as any[],
    candle_cache: [] as any[],
    indicator_cache: [] as any[],
    worker_logs: [] as any[],
    push_subscriptions: [] as any[],
    notification_preferences: [] as any[],
    notifications: [] as any[],
    notification_queue: [] as any[],
    notification_delivery_logs: [] as any[],
    notification_scheduler_state: [] as any[],
    order_intents: [] as any[],
    terminal_audit_logs: [] as any[],
  };

  let readerDb = existingDb;
  let openedReader = false;
  try {
    if (!readerDb && fs.existsSync(dbPath)) {
      readerDb = new DatabaseSync(dbPath, { readOnly: true });
      openedReader = true;
    }
    if (readerDb) {
      salvaged.meta_kv = salvageTableRows(readerDb, 'meta_kv');
      salvaged.user_configs = salvageTableRows(readerDb, 'user_configs');
      salvaged.user_trade_records = salvageTableRows(readerDb, 'user_trade_records');
      salvaged.user_signals = salvageTableRows(readerDb, 'user_signals');
      salvaged.candle_cache = salvageTableRows(readerDb, 'candle_cache');
      salvaged.indicator_cache = salvageTableRows(readerDb, 'indicator_cache');
      salvaged.worker_logs = salvageTableRows(readerDb, 'worker_logs');
      salvaged.push_subscriptions = salvageTableRows(readerDb, 'push_subscriptions');
      salvaged.notification_preferences = salvageTableRows(readerDb, 'notification_preferences');
      salvaged.notifications = salvageTableRows(readerDb, 'notifications');
      salvaged.notification_queue = salvageTableRows(readerDb, 'notification_queue');
      salvaged.notification_delivery_logs = salvageTableRows(readerDb, 'notification_delivery_logs');
      salvaged.notification_scheduler_state = salvageTableRows(readerDb, 'notification_scheduler_state');
      salvaged.order_intents = salvageTableRows(readerDb, 'order_intents');
      salvaged.terminal_audit_logs = salvageTableRows(readerDb, 'terminal_audit_logs');
    }
  } catch {
    // ignore partial salvage failure
  } finally {
    if (readerDb) {
      try {
        readerDb.close();
      } catch {
        // ignore
      }
    } else if (openedReader) {
      // nothing to close
    }
  }

  const tempPath = `${dbPath}.rebuild.${process.pid}.${Date.now()}`;
  const backupPath = `${dbPath}.corrupt.${process.pid}.${Date.now()}`;

  try {
    removeSqliteSidecarFiles(tempPath);
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);

    const rebuilt = new DatabaseSync(tempPath);
    rebuilt.exec('PRAGMA busy_timeout = 5000;');
    rebuilt.exec('PRAGMA synchronous = NORMAL;');
    rebuilt.exec('PRAGMA temp_store = MEMORY;');
    ensureSqliteSchema(rebuilt);

    rebuilt.exec('BEGIN IMMEDIATE;');
    try {
      const insertMeta = rebuilt.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)');
      for (const r of salvaged.meta_kv) {
        if (r?.k != null && r?.v != null) insertMeta.run(String(r.k), String(r.v));
      }

      const insertUser = rebuilt.prepare(
        'INSERT OR REPLACE INTO user_configs (user_id, config_json, encrypted_creds, updated_at) VALUES (?, ?, ?, ?)'
      );
      for (const r of salvaged.user_configs) {
        if (r?.user_id && r?.config_json) {
          insertUser.run(
            String(r.user_id),
            String(r.config_json),
            r.encrypted_creds ?? null,
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertRec = rebuilt.prepare(
        'INSERT OR REPLACE INTO user_trade_records (user_id, signal_id, created_at_ms, record_json) VALUES (?, ?, ?, ?)'
      );
      for (const r of salvaged.user_trade_records) {
        if (r?.user_id && r?.signal_id && r?.record_json) {
          insertRec.run(
            String(r.user_id),
            String(r.signal_id),
            Number(r.created_at_ms) || Date.now(),
            String(r.record_json)
          );
        }
      }

      const insertSig = rebuilt.prepare(
        `INSERT OR REPLACE INTO user_signals
         (user_id, signal_id, symbol_id, timeframe_sec, data_source, is_closed, created_at_sec, signal_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.user_signals) {
        if (r?.user_id && r?.signal_id && r?.signal_json) {
          insertSig.run(
            String(r.user_id),
            String(r.signal_id),
            String(r.symbol_id || ''),
            Number(r.timeframe_sec) || 300,
            String(r.data_source || 'tradingview'),
            Number(r.is_closed) ? 1 : 0,
            Number(r.created_at_sec) || 0,
            String(r.signal_json),
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertCandle = rebuilt.prepare(
        `INSERT OR REPLACE INTO candle_cache
         (cache_key, source, symbol_code, granularity, candles_json, first_time, last_time, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.candle_cache) {
        if (r?.cache_key && r?.candles_json) {
          insertCandle.run(
            String(r.cache_key),
            String(r.source || 'tradingview'),
            String(r.symbol_code || ''),
            Number(r.granularity) || 300,
            String(r.candles_json),
            Number(r.first_time) || 0,
            Number(r.last_time) || 0,
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertInd = rebuilt.prepare(
        `INSERT OR REPLACE INTO indicator_cache
         (cache_key, series_key, user_id, output_json, computed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.indicator_cache) {
        if (r?.cache_key && r?.output_json) {
          insertInd.run(
            String(r.cache_key),
            String(r.series_key || ''),
            String(r.user_id || 'system'),
            String(r.output_json),
            Number(r.computed_at) || Date.now(),
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertLog = rebuilt.prepare(
        'INSERT INTO worker_logs (user_id, ts, level, message) VALUES (?, ?, ?, ?)'
      );
      const sortedLogs = [...salvaged.worker_logs]
        .sort((a, b) => (Number(a?.id) || 0) - (Number(b?.id) || 0))
        .slice(-MAX_LOGS_TOTAL);
      for (const r of sortedLogs) {
        if (r?.message != null) {
          insertLog.run(
            String(r.user_id || 'system'),
            Number(r.ts) || Date.now(),
            String(r.level || 'info'),
            String(r.message)
          );
        }
      }

      const insertPush = rebuilt.prepare(
        `INSERT OR REPLACE INTO push_subscriptions
         (id, user_id, endpoint, subscription_json, device_name, user_agent, platform, active, failure_count, last_error, last_success_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.push_subscriptions) {
        if (r?.id && r?.user_id && r?.endpoint && r?.subscription_json) {
          insertPush.run(
            String(r.id),
            String(r.user_id),
            String(r.endpoint),
            String(r.subscription_json),
            String(r.device_name || 'Android PWA'),
            String(r.user_agent || ''),
            String(r.platform || 'android'),
            Number(r.active) ? 1 : 0,
            Number(r.failure_count) || 0,
            r.last_error ?? null,
            r.last_success_at ?? null,
            Number(r.created_at) || Date.now(),
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertPrefs = rebuilt.prepare(
        'INSERT OR REPLACE INTO notification_preferences (user_id, prefs_json, updated_at) VALUES (?, ?, ?)'
      );
      for (const r of salvaged.notification_preferences) {
        if (r?.user_id && r?.prefs_json) {
          insertPrefs.run(String(r.user_id), String(r.prefs_json), Number(r.updated_at) || Date.now());
        }
      }

      const insertNotif = rebuilt.prepare(
        `INSERT OR IGNORE INTO notifications
         (id, event_id, user_id, category, sub_type, title, body, deep_link, data_json, timestamp_ms, read, delivery_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.notifications) {
        if (r?.id && r?.event_id && r?.user_id) {
          insertNotif.run(
            String(r.id),
            String(r.event_id),
            String(r.user_id),
            String(r.category || 'signal'),
            String(r.sub_type || 'update'),
            String(r.title || ''),
            String(r.body || ''),
            String(r.deep_link || '/'),
            String(r.data_json || '{}'),
            Number(r.timestamp_ms) || Date.now(),
            Number(r.read) ? 1 : 0,
            String(r.delivery_status || 'sent'),
            Number(r.created_at) || Date.now()
          );
        }
      }

      const insertQueue = rebuilt.prepare(
        `INSERT OR REPLACE INTO notification_queue
         (id, notification_id, event_id, user_id, subscription_id, payload_json, attempts, max_attempts, next_attempt_at, status, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.notification_queue) {
        if (r?.id && r?.notification_id && r?.subscription_id) {
          insertQueue.run(
            String(r.id),
            String(r.notification_id),
            String(r.event_id || ''),
            String(r.user_id || 'default'),
            String(r.subscription_id),
            String(r.payload_json || '{}'),
            Number(r.attempts) || 0,
            Number(r.max_attempts) || 5,
            Number(r.next_attempt_at) || Date.now(),
            String(r.status || 'queued'),
            r.last_error ?? null,
            Number(r.created_at) || Date.now(),
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertDLog = rebuilt.prepare(
        `INSERT INTO notification_delivery_logs
         (notification_id, event_id, user_id, subscription_id, channel, status, attempt_count, status_code, error_message, timestamp_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.notification_delivery_logs.slice(-500)) {
        if (r?.notification_id && r?.user_id) {
          insertDLog.run(
            String(r.notification_id),
            String(r.event_id || ''),
            String(r.user_id),
            r.subscription_id ?? null,
            String(r.channel || 'push'),
            String(r.status || 'sent'),
            Number(r.attempt_count) || 1,
            r.status_code ?? null,
            r.error_message ?? null,
            Number(r.timestamp_ms) || Date.now()
          );
        }
      }

      const insertSched = rebuilt.prepare(
        'INSERT OR REPLACE INTO notification_scheduler_state (state_key, state_json, updated_at) VALUES (?, ?, ?)'
      );
      for (const r of salvaged.notification_scheduler_state) {
        if (r?.state_key && r?.state_json) {
          insertSched.run(String(r.state_key), String(r.state_json), Number(r.updated_at) || Date.now());
        }
      }

      const insertIntent = rebuilt.prepare(
        `INSERT OR IGNORE INTO order_intents
         (intent_id, user_id, signal_id, setup_key, comment, broker_symbol, side, lots, status, ticket, error_message, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.order_intents) {
        if (r?.intent_id && r?.user_id && r?.signal_id && r?.setup_key) {
          insertIntent.run(
            String(r.intent_id),
            String(r.user_id),
            String(r.signal_id),
            String(r.setup_key),
            String(r.comment || ''),
            String(r.broker_symbol || ''),
            String(r.side || 'BUY'),
            Number(r.lots) || 0.01,
            String(r.status || 'pending_send'),
            r.ticket ?? null,
            r.error_message ?? null,
            Number(r.created_at) || Date.now(),
            Number(r.updated_at) || Date.now()
          );
        }
      }

      const insertTermAudit = rebuilt.prepare(
        `INSERT OR IGNORE INTO terminal_audit_logs
         (id, ts, user_id, terminal_id, event, username, remote_ip, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of salvaged.terminal_audit_logs.slice(-300)) {
        if (r?.id && r?.user_id) {
          insertTermAudit.run(
            String(r.id),
            Number(r.ts) || Date.now(),
            String(r.user_id),
            String(r.terminal_id || ''),
            String(r.event || 'session_closed'),
            String(r.username || 'root'),
            String(r.remote_ip || ''),
            String(r.detail || '')
          );
        }
      }

      rebuilt.exec('COMMIT;');
    } catch (txErr) {
      try {
        rebuilt.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw txErr;
    }

    if (!checkSqliteIntegrity(rebuilt)) {
      rebuilt.close();
      throw new Error('Rebuilt SQLite database failed integrity check');
    }
    rebuilt.close();
    removeSqliteSidecarFiles(tempPath);

    removeSqliteSidecarFiles(dbPath);
    if (fs.existsSync(dbPath)) {
      fs.renameSync(dbPath, backupPath);
    }
    fs.renameSync(tempPath, dbPath);
    try {
      if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
    } catch {
      // ignore backup cleanup error
    }

    const freshDb = new DatabaseSync(dbPath);
    configureSqlitePragmas(freshDb);
    ensureSqliteSchema(freshDb);
    console.warn(
      `[VPS-Storage] Rebuilt corrupted SQLite database cleanly (salvaged users=${salvaged.user_configs.length}, signals=${salvaged.user_signals.length}, candles=${salvaged.candle_cache.length})`
    );
    return freshDb;
  } catch (rebuildErr: any) {
    console.error('[VPS-Storage] SQLite rebuild failed:', rebuildErr?.message);
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      removeSqliteSidecarFiles(tempPath);
      if (!fs.existsSync(dbPath) && fs.existsSync(backupPath)) {
        fs.renameSync(backupPath, dbPath);
      }
    } catch {
      // ignore
    }
    return null;
  }
}

function tryOpenNodeSqlite(dbPath: string): SqliteDbLike | null {
  const DatabaseSync = getNodeSqliteDatabaseSync();
  if (!DatabaseSync) {
    console.warn('[VPS-Storage] node:sqlite unavailable, using JSON-WAL fallback');
    return null;
  }

  let db: SqliteDbLike | null = null;
  try {
    const existed = fs.existsSync(dbPath);
    db = new DatabaseSync(dbPath);
    configureSqlitePragmas(db);

    if (existed && !checkSqliteIntegrity(db)) {
      console.warn('[VPS-Storage] Detected malformed SQLite database on startup; repairing...');
      const rebuilt = rebuildCorruptSqliteFile(DatabaseSync, dbPath, db);
      db = null;
      return rebuilt;
    }

    ensureSqliteSchema(db);
    return db;
  } catch (err: any) {
    console.warn('[VPS-Storage] SQLite startup open error:', err?.message);
    if (isSqliteCorruptError(err) || fs.existsSync(dbPath)) {
      const rebuilt = rebuildCorruptSqliteFile(DatabaseSync, dbPath, db);
      if (rebuilt) return rebuilt;
    }
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
  return null;
}

export class VpsStorage {
  private readonly stateFilePath: string;
  private readonly dataDir: string;
  private readonly keyFilePath: string;
  private readonly sqliteDbPath: string;
  private readonly jsonFallbackDir: string;
  private readonly masterKey: Buffer;
  private db: SqliteDbLike | null;
  public dbEngine: 'sqlite' | 'json-wal';
  private isRecoveringDb = false;
  private lastRecoveryAtMs = 0;

  private agentToken: string = process.env.VPS_AGENT_TOKEN || '';
  private firstStartedAtMs: number | null = null;
  private bbmaPresetDefaultMigrated = false;
  private users = new Map<string, PersistedUserState>();
  private userSignals = new Map<string, Map<string, AutoSignalItem>>();
  private userSignalsSortedCache = new Map<string, AutoSignalItem[]>();
  private encryptedCredsCache = new Map<string, { plainSig: string; blob: EncryptedBlob }>();
  private orderIntents = new Map<string, Map<string, VpsOrderIntent>>();
  private logs: VpsLogEntry[] = [];
  private candleMemSnapshot = new Map<string, CachedCandleSeriesRecord>();
  private dirtyCandleKeys = new Set<string>();
  private candleFlushTimer: NodeJS.Timeout | null = null;
  private indicatorMemSnapshot = new Map<string, PersistedIndicatorEntry>();
  private dirtyIndicatorKeys = new Set<string>();
  private deletedIndicatorKeys = new Set<string>();
  private indicatorFlushTimer: NodeJS.Timeout | null = null;
  private stateFlushTimer: NodeJS.Timeout | null = null;

  // Notification subsystem in-memory mirrors (persisted to SQLite & JSON-WAL fallback)
  private pushSubscriptions = new Map<string, PushSubscriptionRecord>();
  private notificationPrefs = new Map<string, NotificationPreferences>();
  private userNotifications = new Map<string, NotificationItem[]>();
  private notificationQueue = new Map<string, NotificationQueueItem>();
  private notificationDeliveryLogs: NotificationDeliveryLog[] = [];
  private notificationSchedulerState = new Map<string, any>();
  private notifFallbackFlushTimer: NodeJS.Timeout | null = null;
  private terminalAuditLogs: VpsTerminalAuditEvent[] = [];
  private reconciledPositionsMem = new Map<string, ReconciledPosition>();
  private ticketMappingsMem = new Map<string, TicketMappingRecord>();
  private executionLocksMem = new Map<
    string,
    {
      lockKey: string;
      accountId: string;
      platform: MetaTraderPlatform;
      scope: string;
      ownerKind: 'vps' | 'browser';
      ownerId: string;
      heartbeatAtMs: number;
      expiresAtMs: number;
      fencingToken: number;
      reconciledAfterReconnect: boolean;
    }
  >();
  private protectionExecutionsMem = new Map<string, ProtectionExecutionHistoryEntry>();

  constructor(options?: { stateFilePath?: string; dataDir?: string }) {
    this.stateFilePath = path.resolve(
      options?.stateFilePath || process.env.VPS_STATE_FILE || '/opt/masterfx-autotrade/state.json'
    );
    const defaultDataDir = path.join(path.dirname(this.stateFilePath), 'data');
    this.dataDir = path.resolve(options?.dataDir || process.env.VPS_DATA_DIR || defaultDataDir);
    this.keyFilePath = path.join(this.dataDir, '.master.key');
    this.sqliteDbPath = path.join(this.dataDir, 'masterfx-vps.sqlite');
    this.jsonFallbackDir = path.join(this.dataDir, 'candles');

    this.ensureDirSecure(path.dirname(this.stateFilePath));
    this.ensureDirSecure(this.dataDir);
    this.ensureDirSecure(this.jsonFallbackDir);

    this.masterKey = this.loadOrCreateMasterKey();
    this.db = tryOpenNodeSqlite(this.sqliteDbPath);
    this.dbEngine = this.db ? 'sqlite' : 'json-wal';

    this.hydrateAll();
  }

  private runSqliteWrite(opName: string, fn: (db: SqliteDbLike) => void): boolean {
    if (!this.db) return false;
    try {
      fn(this.db);
      return true;
    } catch (err: any) {
      if (!this.isRecoveringDb && isSqliteCorruptError(err)) {
        const recovered = this.recoverCorruptDatabase(`${opName}: ${err?.message || 'corrupt'}`);
        if (recovered && this.db) {
          try {
            fn(this.db);
            return true;
          } catch (retryErr: any) {
            console.error(`[VPS-Storage] Failed ${opName} after SQLite recovery:`, retryErr?.message);
            return false;
          }
        }
      }
      console.error(`[VPS-Storage] Failed ${opName}:`, err?.message || err);
      return false;
    }
  }

  private recoverCorruptDatabase(reason: string): boolean {
    if (this.isRecoveringDb) return false;
    const now = Date.now();
    if (now - this.lastRecoveryAtMs < 5000) return false;

    this.isRecoveringDb = true;
    this.lastRecoveryAtMs = now;
    console.warn(`[VPS-Storage] Recovering corrupted SQLite database (${reason})...`);

    const DatabaseSync = getNodeSqliteDatabaseSync();
    if (!DatabaseSync) {
      this.db = null;
      this.dbEngine = 'json-wal';
      this.isRecoveringDb = false;
      return false;
    }

    const oldDb = this.db;
    this.db = null;
    try {
      oldDb?.close();
    } catch {
      // ignore
    }

    const backupPath = `${this.sqliteDbPath}.corrupt.${process.pid}.${now}`;
    try {
      removeSqliteSidecarFiles(this.sqliteDbPath);
      if (fs.existsSync(this.sqliteDbPath)) {
        fs.renameSync(this.sqliteDbPath, backupPath);
      }

      const freshDb = new DatabaseSync(this.sqliteDbPath);
      configureSqlitePragmas(freshDb);
      ensureSqliteSchema(freshDb);

      freshDb.exec('BEGIN IMMEDIATE;');
      try {
        if (this.agentToken) {
          freshDb
            .prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)')
            .run('agentToken', this.agentToken);
        }

        if (this.firstStartedAtMs) {
          freshDb
            .prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)')
            .run('firstStartedAtMs', String(this.firstStartedAtMs));
        }

        const insertUser = freshDb.prepare(
          'INSERT OR REPLACE INTO user_configs (user_id, config_json, encrypted_creds, updated_at) VALUES (?, ?, ?, ?)'
        );
        const insertRec = freshDb.prepare(
          'INSERT OR REPLACE INTO user_trade_records (user_id, signal_id, created_at_ms, record_json) VALUES (?, ?, ?, ?)'
        );
        for (const user of this.users.values()) {
          const configOnly = {
            userId: user.userId,
            autoTradeConfig: user.autoTradeConfig,
            signalScope: user.signalScope,
            slTpConfig: user.slTpConfig,
            indicatorConfig: user.indicatorConfig,
            smcSettings: user.smcSettings,
            activeChart: user.activeChart ?? null,
            expiresAtMs: user.expiresAtMs ?? null,
            billingCycleDays: user.billingCycleDays ?? null,
            updatedAtMs: user.updatedAtMs,
          };
          const encryptedCred = this.getEncryptedCredentialsCached(user.userId, user.mtCredentials);
          const encryptedCreds = encryptedCred ? JSON.stringify(encryptedCred) : null;
          insertUser.run(user.userId, JSON.stringify(configOnly), encryptedCreds, Date.now());
          for (const rec of user.records.slice(0, MAX_RECORDS_PER_USER)) {
            insertRec.run(user.userId, rec.signalId, rec.createdAtMs, JSON.stringify(rec));
          }
        }

        const insertSig = freshDb.prepare(
          `INSERT OR REPLACE INTO user_signals
           (user_id, signal_id, symbol_id, timeframe_sec, data_source, is_closed, created_at_sec, signal_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const [uid, map] of this.userSignals.entries()) {
          for (const sig of map.values()) {
            const src = normalizeVpsSource(undefined, sig.symbolId);
            insertSig.run(
              uid,
              sig.id,
              sig.symbolId,
              sig.timeframeSec,
              src,
              sig.isClosed ? 1 : 0,
              sig.createdAtSec,
              JSON.stringify(sig),
              Date.now()
            );
          }
        }

        const insertLog = freshDb.prepare(
          'INSERT INTO worker_logs (user_id, ts, level, message) VALUES (?, ?, ?, ?)'
        );
        for (const entry of [...this.logs].reverse()) {
          insertLog.run(entry.userId, entry.ts, entry.level, entry.message);
        }

        const insertCandle = freshDb.prepare(
          `INSERT OR REPLACE INTO candle_cache
           (cache_key, source, symbol_code, granularity, candles_json, first_time, last_time, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const rec of this.candleMemSnapshot.values()) {
          if (rec.candles.length === 0) continue;
          insertCandle.run(
            rec.cacheKey,
            rec.source,
            rec.symbolCode,
            rec.granularity,
            JSON.stringify(rec.candles),
            rec.candles[0].time,
            rec.candles[rec.candles.length - 1].time,
            rec.updatedAtMs
          );
        }

        const insertInd = freshDb.prepare(
          `INSERT OR REPLACE INTO indicator_cache
           (cache_key, series_key, user_id, output_json, computed_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        );
        for (const rec of this.indicatorMemSnapshot.values()) {
          insertInd.run(
            rec.cacheKey,
            rec.seriesKey,
            rec.userId,
            JSON.stringify(rec.output),
            rec.computedAtMs,
            rec.updatedAtMs
          );
        }

        const insertPush = freshDb.prepare(
          `INSERT OR REPLACE INTO push_subscriptions
           (id, user_id, endpoint, subscription_json, device_name, user_agent, platform, active, failure_count, last_error, last_success_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const sub of this.pushSubscriptions.values()) {
          insertPush.run(
            sub.id,
            sub.userId,
            sub.endpoint,
            JSON.stringify(sub.subscription),
            sub.deviceName,
            sub.userAgent,
            sub.platform,
            sub.active ? 1 : 0,
            sub.failureCount,
            sub.lastError,
            sub.lastSuccessAtMs,
            sub.createdAtMs,
            sub.updatedAtMs
          );
        }

        const insertPrefs = freshDb.prepare(
          'INSERT OR REPLACE INTO notification_preferences (user_id, prefs_json, updated_at) VALUES (?, ?, ?)'
        );
        for (const p of this.notificationPrefs.values()) {
          insertPrefs.run(p.userId, JSON.stringify(p), p.updatedAtMs);
        }

        const insertNotif = freshDb.prepare(
          `INSERT OR IGNORE INTO notifications
           (id, event_id, user_id, category, sub_type, title, body, deep_link, data_json, timestamp_ms, read, delivery_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const list of this.userNotifications.values()) {
          for (const n of list) {
            insertNotif.run(
              n.id,
              n.eventId,
              n.userId,
              n.category,
              n.subType,
              n.title,
              n.body,
              n.deepLink,
              JSON.stringify(n.data || {}),
              n.timestampMs,
              n.read ? 1 : 0,
              n.deliveryStatus,
              n.createdAtMs
            );
          }
        }

        const insertQueue = freshDb.prepare(
          `INSERT OR REPLACE INTO notification_queue
           (id, notification_id, event_id, user_id, subscription_id, payload_json, attempts, max_attempts, next_attempt_at, status, last_error, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const q of this.notificationQueue.values()) {
          insertQueue.run(
            q.id,
            q.notificationId,
            q.eventId,
            q.userId,
            q.subscriptionId,
            q.payloadJson,
            q.attempts,
            q.maxAttempts,
            q.nextAttemptAtMs,
            q.status,
            q.lastError,
            q.createdAtMs,
            q.updatedAtMs
          );
        }

        const insertDLog = freshDb.prepare(
          `INSERT INTO notification_delivery_logs
           (notification_id, event_id, user_id, subscription_id, channel, status, attempt_count, status_code, error_message, timestamp_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const l of this.notificationDeliveryLogs.slice(0, 400).reverse()) {
          insertDLog.run(
            l.notificationId,
            l.eventId,
            l.userId,
            l.subscriptionId,
            l.channel,
            l.status,
            l.attemptCount,
            l.statusCode ?? null,
            l.errorMessage ?? null,
            l.timestampMs
          );
        }

        const insertSched = freshDb.prepare(
          'INSERT OR REPLACE INTO notification_scheduler_state (state_key, state_json, updated_at) VALUES (?, ?, ?)'
        );
        for (const [k, v] of this.notificationSchedulerState.entries()) {
          insertSched.run(k, JSON.stringify(v), Date.now());
        }

        const insertTermAudit = freshDb.prepare(
          `INSERT OR IGNORE INTO terminal_audit_logs
           (id, ts, user_id, terminal_id, event, username, remote_ip, detail)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const a of this.terminalAuditLogs.slice(0, 300).reverse()) {
          insertTermAudit.run(a.id, a.ts, a.userId, a.terminalId, a.event, a.username, a.remoteIp, a.detail);
        }

        freshDb.exec('COMMIT;');
      } catch (txErr) {
        try {
          freshDb.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        throw txErr;
      }

      this.db = freshDb;
      this.dbEngine = 'sqlite';
      try {
        if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
      } catch {
        // ignore backup cleanup error
      }
      this.scheduleStateJsonFlush();
      console.warn('[VPS-Storage] SQLite database recovered cleanly from in-memory state');
      return true;
    } catch (recErr: any) {
      console.error('[VPS-Storage] SQLite runtime recovery failed, switching to JSON-WAL fallback:', recErr?.message);
      this.db = null;
      this.dbEngine = 'json-wal';
      this.flushStateJsonSync();
      this.flushJsonFallbackSignals();
      return false;
    } finally {
      this.isRecoveringDb = false;
    }
  }

  private ensureDirSecure(dir: string) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
    } catch {
      // ignore
    }
  }

  private loadOrCreateMasterKey(): Buffer {
    const envSecret = (process.env.VPS_CREDENTIAL_SECRET || '').trim();
    if (envSecret.length >= 16) {
      return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
    }
    try {
      if (fs.existsSync(this.keyFilePath)) {
        const hex = fs.readFileSync(this.keyFilePath, 'utf8').trim();
        if (/^[0-9a-f]{64}$/i.test(hex)) {
          return Buffer.from(hex, 'hex');
        }
      }
    } catch {
      // fall through and generate
    }
    const generated = crypto.randomBytes(32);
    try {
      const tmp = `${this.keyFilePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, generated.toString('hex'), { mode: 0o600 });
      fs.renameSync(tmp, this.keyFilePath);
    } catch {
      // keep in memory if disk read-only
    }
    return generated;
  }

  public encryptJson(value: unknown): EncryptedBlob {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv);
    const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    };
  }

  public decryptJson<T = any>(blob: EncryptedBlob | string | null | undefined): T | null {
    if (!blob) return null;
    try {
      const parsed: EncryptedBlob = typeof blob === 'string' ? JSON.parse(blob) : blob;
      if (!parsed || parsed.v !== 1 || !parsed.iv || !parsed.tag || !parsed.data) {
        return null;
      }
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.masterKey,
        Buffer.from(parsed.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(parsed.data, 'base64')),
        decipher.final(),
      ]);
      return JSON.parse(decrypted.toString('utf8')) as T;
    } catch {
      return null;
    }
  }

  private getEncryptedCredentialsCached(
    uid: string,
    creds: VpsMtCredentialsPayload | null | undefined
  ): EncryptedBlob | null {
    if (!creds) {
      this.encryptedCredsCache.delete(uid);
      return null;
    }
    const plainSig = JSON.stringify(creds);
    const cached = this.encryptedCredsCache.get(uid);
    if (cached && cached.plainSig === plainSig) {
      return cached.blob;
    }
    const blob = this.encryptJson(creds);
    this.encryptedCredsCache.set(uid, { plainSig, blob });
    return blob;
  }

  private createDefaultUserState(userId: string): PersistedUserState {
    return {
      userId,
      autoTradeConfig: { ...DEFAULT_MT_AUTOTRADE_CONFIG },
      signalScope: { symbolIds: ['bq_XAUUSD'] },
      slTpConfig: normalizeSlTpConfig(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG),
      indicatorConfig: normalizeIndicatorSettings(DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS),
      smcSettings: { ...DEFAULT_SMC_MTF_SETTINGS },
      activeChart: null,
      mtCredentials: null,
      expiresAtMs: null,
      billingCycleDays: null,
      records: [],
      updatedAtMs: Date.now(),
      configUpdatedAtMs: 0,
      lastClientConfigSeq: 0,
      hasUserConfig: false,
      lastSignalAtMs: null,
      lastOrderAtMs: null,
      lastExecutionError: null,
    };
  }

  private normalizeUserState(userId: string, raw: Partial<PersistedUserState>): PersistedUserState {
    const def = this.createDefaultUserState(userId);
    const symbolIds =
      raw.signalScope && Array.isArray(raw.signalScope.symbolIds) && raw.signalScope.symbolIds.length > 0
        ? Array.from(new Set(raw.signalScope.symbolIds.filter((s) => typeof s === 'string' && s.trim())))
        : def.signalScope.symbolIds;
    const hasPersisted =
      typeof raw.hasUserConfig === 'boolean'
        ? raw.hasUserConfig
        : Boolean(raw.mtCredentials?.accountNumber || raw.autoTradeConfig?.enabled || (raw.configUpdatedAtMs && raw.configUpdatedAtMs > 0));
    const normalizedSlTp = raw.slTpConfig
      ? hasPersisted
        ? normalizeSlTpConfig(raw.slTpConfig)
        : getDefaultSlTpConfigForSymbols(symbolIds)
      : getDefaultSlTpConfigForSymbols(symbolIds);
    const normalizedAutoTrade = raw.autoTradeConfig
      ? { ...DEFAULT_MT_AUTOTRADE_CONFIG, ...raw.autoTradeConfig }
      : def.autoTradeConfig;
    const fallbackSymId = symbolIds[0] || 'bq_XAUUSD';
    const normalizedInd = raw.indicatorConfig && hasPersisted
      ? normalizeIndicatorSettings(raw.indicatorConfig, {
          symbolId: fallbackSymId,
          slTpConfig: normalizedSlTp,
          botRules: normalizedAutoTrade,
        })
      : normalizeIndicatorSettings(def.indicatorConfig, {
          symbolId: fallbackSymId,
          slTpConfig: normalizedSlTp,
          botRules: normalizedAutoTrade,
        });
    const resolvedSymbolIds = collectStrategySymbolIds(normalizedInd, {
      enabledOnly: true,
      fallbackSymbolIds: symbolIds.length > 0 ? symbolIds : ['bq_XAUUSD'],
    });
    const normalizedSmc: SmcMtfSettings = (() => {
      const rawSmc = raw.smcSettings;
      if (!rawSmc || typeof rawSmc !== 'object') return def.smcSettings;
      const merged: SmcMtfSettings = { ...DEFAULT_SMC_MTF_SETTINGS, ...rawSmc };
      if (!rawSmc._version || Number(rawSmc._version) < 85) {
        if (!rawSmc.srMode) {
          merged.srMode = 'msnr';
        }
        if (rawSmc.srPivotLength === undefined || rawSmc.srPivotLength === 10) {
          merged.srPivotLength = DEFAULT_SMC_MTF_SETTINGS.srPivotLength;
        }
        if (rawSmc.srOverlapAtrMul === undefined || rawSmc.srOverlapAtrMul === 4.0) {
          merged.srOverlapAtrMul = DEFAULT_SMC_MTF_SETTINGS.srOverlapAtrMul;
        }
        if (rawSmc.srMaxZones === undefined || rawSmc.srMaxZones === 3) {
          merged.srMaxZones = DEFAULT_SMC_MTF_SETTINGS.srMaxZones;
        }
        if (rawSmc.srUseVolFilter === true && rawSmc.srMode === undefined) {
          merged.srUseVolFilter = false;
        }
        merged._version = 85;
      }
      if (!rawSmc._version || Number(rawSmc._version) < 87) {
        if (!Array.isArray(rawSmc.rallyTargetTimeframes)) {
          merged.rallyTargetTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyTargetTimeframes || ['CHART'])];
        }
        if (!Array.isArray(rawSmc.rallyObTimeframes)) {
          merged.rallyObTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyObTimeframes || ['CHART'])];
        }
        if (!Array.isArray(rawSmc.rallyFiboTimeframes)) {
          merged.rallyFiboTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyFiboTimeframes || ['CHART'])];
        }
        if (!Array.isArray(rawSmc.rallyEmaTimeframes)) {
          merged.rallyEmaTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyEmaTimeframes || ['CHART'])];
        }
        if (!Array.isArray(rawSmc.rallyStochTimeframes)) {
          merged.rallyStochTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyStochTimeframes || ['CHART'])];
        }
        merged._version = 87;
      }
      return merged;
    })();
    return {
      userId,
      autoTradeConfig: normalizedAutoTrade,
      signalScope: {
        symbolIds: resolvedSymbolIds.length > 0 ? resolvedSymbolIds : ['bq_XAUUSD'],
      },
      slTpConfig: normalizedSlTp,
      indicatorConfig: normalizedInd,
      smcSettings: normalizedSmc,
      activeChart: raw.activeChart ?? null,
      mtCredentials: raw.mtCredentials ?? null,
      expiresAtMs:
        typeof raw.expiresAtMs === 'number' && Number.isFinite(raw.expiresAtMs) && raw.expiresAtMs > 0
          ? Math.round(raw.expiresAtMs)
          : null,
      billingCycleDays:
        typeof raw.billingCycleDays === 'number' && Number.isFinite(raw.billingCycleDays) && raw.billingCycleDays > 0
          ? Math.max(1, Math.min(3650, Math.round(raw.billingCycleDays)))
          : null,
      records: Array.isArray(raw.records)
        ? raw.records.filter((r) => !isLegacyInstitutionalHoldRecord(r)).slice(0, MAX_RECORDS_PER_USER)
        : [],
      updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : Date.now(),
      configUpdatedAtMs:
        typeof raw.configUpdatedAtMs === 'number' && Number.isFinite(raw.configUpdatedAtMs)
          ? raw.configUpdatedAtMs
          : hasPersisted
            ? (typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : Date.now())
            : 0,
      lastClientConfigSeq:
        typeof raw.lastClientConfigSeq === 'number' && Number.isFinite(raw.lastClientConfigSeq)
          ? Math.max(0, Math.round(raw.lastClientConfigSeq))
          : 0,
      hasUserConfig: hasPersisted,
      lastSignalAtMs:
        typeof raw.lastSignalAtMs === 'number' && Number.isFinite(raw.lastSignalAtMs)
          ? raw.lastSignalAtMs
          : null,
      lastOrderAtMs:
        typeof raw.lastOrderAtMs === 'number' && Number.isFinite(raw.lastOrderAtMs)
          ? raw.lastOrderAtMs
          : null,
      lastExecutionError:
        typeof raw.lastExecutionError === 'string' && raw.lastExecutionError.trim()
          ? raw.lastExecutionError
          : null,
    };
  }

  private hydrateAll() {
    let loadedFromDb = false;

    if (this.db) {
      try {
        const tokenRow = this.db.prepare('SELECT v FROM meta_kv WHERE k = ?').get('agentToken');
        if (tokenRow && typeof tokenRow.v === 'string' && tokenRow.v) {
          this.agentToken = tokenRow.v;
        }
        const startedRow = this.db.prepare('SELECT v FROM meta_kv WHERE k = ?').get('firstStartedAtMs');
        if (startedRow && startedRow.v) {
          const parsedTs = Number(startedRow.v);
          if (Number.isFinite(parsedTs) && parsedTs > 0) {
            this.firstStartedAtMs = Math.round(parsedTs);
          }
        }
        const bbmaPresetRow = this.db
          .prepare('SELECT v FROM meta_kv WHERE k = ?')
          .get('bbma_preset_default_migrated_v1');
        if (bbmaPresetRow && String(bbmaPresetRow.v) === '1') {
          this.bbmaPresetDefaultMigrated = true;
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite meta_kv read error:', err?.message);
      }

      try {
        const userRows = this.db.prepare('SELECT user_id, config_json, encrypted_creds FROM user_configs').all();
        for (const row of userRows) {
          try {
            const uid = sanitizeVpsUserId(row.user_id);
            const cfg = JSON.parse(row.config_json || '{}');
            const creds = this.decryptJson<VpsMtCredentialsPayload>(row.encrypted_creds);
            let records: MtAutoTradeRecord[] = [];
            try {
              const recRows = this.db
                .prepare('SELECT record_json FROM user_trade_records WHERE user_id = ? ORDER BY created_at_ms DESC LIMIT ?')
                .all(uid, MAX_RECORDS_PER_USER);
              records = recRows
                .map((r) => {
                  try {
                    return JSON.parse(r.record_json);
                  } catch {
                    return null;
                  }
                })
                .filter((r): r is MtAutoTradeRecord => Boolean(r) && !isLegacyInstitutionalHoldRecord(r));
            } catch {
              records = [];
            }

            this.users.set(
              uid,
              this.normalizeUserState(uid, {
                ...cfg,
                mtCredentials: creds,
                records,
              })
            );
            loadedFromDb = true;
          } catch {
            // ignore corrupted user row
          }
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite user_configs read error:', err?.message);
      }

      try {
        const sigRows = this.db.prepare('SELECT user_id, signal_id, signal_json FROM user_signals').all();
        for (const row of sigRows) {
          try {
            const uid = sanitizeVpsUserId(row.user_id);
            const sig = JSON.parse(row.signal_json) as AutoSignalItem;
            if (!sig || !sig.id) continue;
            const validInds = (Array.isArray(sig.indicators) ? sig.indicators : [sig.primaryIndicator]).filter(
              (k): k is 'bbma' | 'grid' => k === 'bbma' || k === 'grid'
            );
            if (validInds.length === 0) continue;
            if (sig.primaryIndicator !== 'bbma' && sig.primaryIndicator !== 'grid') {
              sig.primaryIndicator = validInds[0];
            }
            sig.indicators = validInds;
            let map = this.userSignals.get(uid);
            if (!map) {
              map = new Map();
              this.userSignals.set(uid, map);
            }
            map.set(sig.id, sig);
          } catch {
            // ignore corrupted row
          }
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite user_signals read error:', err?.message);
      }

      try {
        const candleRows = this.db
          .prepare('SELECT cache_key, source, symbol_code, granularity, candles_json, updated_at FROM candle_cache')
          .all();
        for (const row of candleRows) {
          try {
            const parsedCandles = JSON.parse(row.candles_json) as Candle[];
            if (Array.isArray(parsedCandles) && parsedCandles.length > 0) {
              const gran = Number(row.granularity) || 300;
              const maxBars = getMaxBarsForTimeframe(gran);
              const candles = parsedCandles.length > maxBars ? parsedCandles.slice(-maxBars) : parsedCandles;
              this.candleMemSnapshot.set(row.cache_key, {
                cacheKey: row.cache_key,
                source: row.source === 'broker' ? 'broker' : 'tradingview',
                symbolCode: row.symbol_code,
                granularity: gran,
                candles,
                updatedAtMs: Number(row.updated_at) || Date.now(),
              });
            }
          } catch {
            // ignore corrupted row
          }
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite candle_cache read error:', err?.message);
      }

      try {
        try {
          this.db
            .prepare("DELETE FROM worker_logs WHERE message LIKE '%[Filter Institusi]%' AND message LIKE '%ditahan%'")
            .run();
          this.db
            .prepare("DELETE FROM user_trade_records WHERE record_json LIKE '%\"status\":\"skipped\"%' AND record_json LIKE '%[Filter Institusi]%'")
            .run();
        } catch {
          // ignore cleanup failures on read-only handles
        }
        const logRows = this.db
          .prepare('SELECT user_id, ts, level, message FROM worker_logs ORDER BY id DESC LIMIT ?')
          .all(MAX_LOGS_TOTAL);
        this.logs = logRows
          .map((r) => ({
            userId: sanitizeVpsUserId(r.user_id),
            ts: Number(r.ts) || Date.now(),
            level: (r.level === 'error' || r.level === 'warn' ? r.level : 'info') as VpsLogEntry['level'],
            message: String(r.message || ''),
          }))
          .filter((l) => !isLegacyInstitutionalHoldLogMessage(l.message));
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite worker_logs read error:', err?.message);
      }

      try {
        const indRows = this.db
          .prepare(
            'SELECT cache_key, series_key, user_id, output_json, computed_at, updated_at FROM indicator_cache ORDER BY updated_at DESC LIMIT ?'
          )
          .all(MAX_PERSISTED_INDICATORS);
        for (const row of indRows) {
          try {
            const output = JSON.parse(row.output_json) as SmcCalculatedOutput;
            if (output && typeof output === 'object') {
              this.indicatorMemSnapshot.set(row.cache_key, {
                cacheKey: row.cache_key,
                seriesKey: row.series_key,
                userId: sanitizeVpsUserId(row.user_id),
                output,
                computedAtMs: Number(row.computed_at) || Date.now(),
                updatedAtMs: Number(row.updated_at) || Date.now(),
              });
            }
          } catch {
            // ignore corrupted row
          }
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite indicator_cache read error:', err?.message);
      }
      try {
        const pushRows = this.db.prepare('SELECT * FROM push_subscriptions').all();
        for (const r of pushRows) {
          try {
            const subObj = JSON.parse(r.subscription_json);
            if (!subObj?.endpoint) continue;
            const uid = sanitizeVpsUserId(r.user_id);
            const active = Number(r.active) === 1;
            if (active && !this.users.has(uid)) {
              this.getUserState(uid);
            }
            this.pushSubscriptions.set(String(r.id), {
              id: String(r.id),
              userId: uid,
              endpoint: String(r.endpoint),
              subscription: subObj,
              deviceName: String(r.device_name || 'Android PWA'),
              userAgent: String(r.user_agent || ''),
              platform: String(r.platform || 'android'),
              active,
              failureCount: Number(r.failure_count) || 0,
              lastError: r.last_error ? String(r.last_error) : null,
              lastSuccessAtMs: r.last_success_at ? Number(r.last_success_at) : null,
              createdAtMs: Number(r.created_at) || Date.now(),
              updatedAtMs: Number(r.updated_at) || Date.now(),
            });
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite push_subscriptions read error:', err?.message);
      }

      try {
        const prefRows = this.db.prepare('SELECT user_id, prefs_json, updated_at FROM notification_preferences').all();
        for (const r of prefRows) {
          try {
            const uid = sanitizeVpsUserId(r.user_id);
            const parsed = JSON.parse(r.prefs_json || '{}');
            this.notificationPrefs.set(uid, this.normalizeNotificationPrefs(uid, parsed));
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite notification_preferences read error:', err?.message);
      }

      try {
        const notifRows = this.db
          .prepare('SELECT * FROM notifications ORDER BY timestamp_ms DESC LIMIT 2000')
          .all();
        for (const r of notifRows) {
          try {
            const uid = sanitizeVpsUserId(r.user_id);
            const item: NotificationItem = {
              id: String(r.id),
              eventId: String(r.event_id),
              userId: uid,
              category: (r.category || 'signal') as NotificationCategory,
              subType: String(r.sub_type || 'update'),
              title: String(r.title || ''),
              body: String(r.body || ''),
              deepLink: String(r.deep_link || '/'),
              data: JSON.parse(r.data_json || '{}'),
              timestampMs: Number(r.timestamp_ms) || Date.now(),
              read: Number(r.read) === 1,
              deliveryStatus: (r.delivery_status || 'sent') as NotificationDeliveryStatus,
              createdAtMs: Number(r.created_at) || Date.now(),
            };
            const list = this.userNotifications.get(uid) || [];
            if (list.length < 250) {
              list.push(item);
              this.userNotifications.set(uid, list);
            }
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite notifications read error:', err?.message);
      }

      try {
        const qRows = this.db
          .prepare("SELECT * FROM notification_queue WHERE status IN ('queued', 'retrying') ORDER BY next_attempt_at ASC LIMIT 500")
          .all();
        for (const r of qRows) {
          try {
            const item: NotificationQueueItem = {
              id: String(r.id),
              notificationId: String(r.notification_id),
              eventId: String(r.event_id),
              userId: sanitizeVpsUserId(r.user_id),
              subscriptionId: String(r.subscription_id),
              payloadJson: String(r.payload_json),
              attempts: Number(r.attempts) || 0,
              maxAttempts: Number(r.max_attempts) || 5,
              nextAttemptAtMs: Number(r.next_attempt_at) || Date.now(),
              status: (r.status || 'queued') as NotificationQueueItem['status'],
              lastError: r.last_error ? String(r.last_error) : null,
              createdAtMs: Number(r.created_at) || Date.now(),
              updatedAtMs: Number(r.updated_at) || Date.now(),
            };
            this.notificationQueue.set(item.id, item);
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite notification_queue read error:', err?.message);
      }

      try {
        const dLogRows = this.db
          .prepare('SELECT * FROM notification_delivery_logs ORDER BY id DESC LIMIT 400')
          .all();
        this.notificationDeliveryLogs = dLogRows.map((r) => ({
          id: Number(r.id),
          notificationId: String(r.notification_id),
          eventId: String(r.event_id),
          userId: sanitizeVpsUserId(r.user_id),
          subscriptionId: r.subscription_id ? String(r.subscription_id) : null,
          channel: r.channel === 'ws' ? 'ws' : 'push',
          status: (r.status || 'sent') as NotificationDeliveryLog['status'],
          attemptCount: Number(r.attempt_count) || 1,
          statusCode: r.status_code !== null && r.status_code !== undefined ? Number(r.status_code) : null,
          errorMessage: r.error_message ? String(r.error_message) : null,
          timestampMs: Number(r.timestamp_ms) || Date.now(),
        }));
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite notification_delivery_logs read error:', err?.message);
      }

      try {
        const schedRows = this.db.prepare('SELECT state_key, state_json FROM notification_scheduler_state').all();
        for (const r of schedRows) {
          try {
            this.notificationSchedulerState.set(String(r.state_key), JSON.parse(r.state_json));
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite notification_scheduler_state read error:', err?.message);
      }

      try {
        const intentRows = this.db.prepare('SELECT * FROM order_intents ORDER BY created_at DESC LIMIT 2000').all();
        for (const r of intentRows) {
          try {
            const uid = sanitizeVpsUserId(r.user_id);
            const intent: VpsOrderIntent = {
              intentId: String(r.intent_id),
              userId: uid,
              signalId: String(r.signal_id),
              setupKey: String(r.setup_key),
              comment: String(r.comment || ''),
              brokerSymbol: String(r.broker_symbol || ''),
              side: r.side === 'SELL' ? 'SELL' : 'BUY',
              lots: Number(r.lots) || 0.01,
              status:
                r.status === 'sent' || r.status === 'failed'
                  ? r.status
                  : 'pending_send',
              ticket: r.ticket ? String(r.ticket) : null,
              errorMessage: r.error_message ? String(r.error_message) : null,
              createdAtMs: Number(r.created_at) || Date.now(),
              updatedAtMs: Number(r.updated_at) || Date.now(),
            };
            let map = this.orderIntents.get(uid);
            if (!map) {
              map = new Map();
              this.orderIntents.set(uid, map);
            }
            map.set(intent.signalId, intent);
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite order_intents read error:', err?.message);
      }

      try {
        const auditRows = this.db
          .prepare('SELECT * FROM terminal_audit_logs ORDER BY ts DESC LIMIT 300')
          .all();
        this.terminalAuditLogs = auditRows.map((r) => ({
          id: String(r.id),
          ts: Number(r.ts) || Date.now(),
          userId: sanitizeVpsUserId(r.user_id),
          terminalId: String(r.terminal_id || ''),
          event: (r.event || 'session_closed') as VpsTerminalAuditEvent['event'],
          username: String(r.username || 'root'),
          remoteIp: String(r.remote_ip || ''),
          detail: String(r.detail || ''),
        }));
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite terminal_audit_logs read error:', err?.message);
      }

      try {
        const rpRows = this.db
          .prepare('SELECT * FROM reconciled_positions ORDER BY updated_at_ms DESC LIMIT 1000')
          .all();
        for (const r of rpRows) {
          try {
            const uid = sanitizeVpsUserId(r.user_id);
            const acc = String(r.account_id || '').trim();
            const plat = (r.platform === 'mt4' ? 'mt4' : 'mt5') as MetaTraderPlatform;
            const posTicket = String(r.position_ticket || '').trim();
            if (!posTicket) continue;
            const memKey = `${uid}|${acc}|${plat}|${posTicket}`;
            this.reconciledPositionsMem.set(memKey, {
              positionTicket: posTicket,
              orderTicket: r.order_ticket ? String(r.order_ticket) : undefined,
              dealTicket: r.deal_ticket ? String(r.deal_ticket) : undefined,
              ticket: posTicket,
              accountId: acc,
              broker: String(r.broker || ''),
              platform: plat,
              symbol: String(r.symbol || ''),
              direction: r.direction === 'SELL' ? 'SELL' : 'BUY',
              lot: Number(r.lot) || 0,
              entryPrice: Number(r.entry_price) || 0,
              currentPrice: Number(r.current_price) || 0,
              sl: Number(r.sl) || 0,
              tp: Number(r.tp) || 0,
              floatingProfit: Number(r.floating_profit) || 0,
              commission: Number(r.commission) || 0,
              swap: Number(r.swap) || 0,
              netProfit: Number(r.net_profit) || 0,
              positionStatus: r.position_status === 'closed' ? 'closed' : 'open',
              ownership:
                r.ownership === 'manual' || r.ownership === 'unidentified' ? r.ownership : 'robot',
              ownershipSource: (r.ownership_source || 'db_record') as ReconciledPosition['ownershipSource'],
              strategyId: r.strategy_id ? String(r.strategy_id) : undefined,
              indicatorKey:
                r.indicator_key === 'bbma' || r.indicator_key === 'grid'
                  ? (r.indicator_key as AutoSignalIndicatorKey)
                  : undefined,
              signalId: r.signal_id ? String(r.signal_id) : undefined,
              comment: String(r.comment || ''),
              vpsOwnership: Number(r.vps_ownership) === 1,
              isDuplicate: Number(r.is_duplicate) === 1,
              openTime: r.open_time ? String(r.open_time) : undefined,
              closeTime: r.close_time ? String(r.close_time) : undefined,
              lastSyncAtMs: Number(r.last_sync_at_ms) || Date.now(),
            });
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite reconciled_positions read error:', err?.message);
      }

      try {
        const tmRows = this.db
          .prepare('SELECT * FROM ticket_mappings ORDER BY updated_at_ms DESC LIMIT 2000')
          .all();
        for (const r of tmRows) {
          try {
            const uid = sanitizeVpsUserId(r.user_id);
            const acc = String(r.account_id || '').trim();
            const plat = (r.platform === 'mt4' ? 'mt4' : 'mt5') as MetaTraderPlatform;
            const orderTicket = String(r.order_ticket || '').trim();
            const positionTicket = String(r.position_ticket || '').trim();
            if (!orderTicket || !positionTicket) continue;
            const memKey = `${uid}|${acc}|${plat}|${orderTicket}`;
            this.ticketMappingsMem.set(memKey, {
              accountId: acc,
              platform: plat,
              orderTicket,
              positionTicket,
              dealTicket: r.deal_ticket ? String(r.deal_ticket) : undefined,
              signalId: r.signal_id ? String(r.signal_id) : undefined,
              strategyId: r.strategy_id ? String(r.strategy_id) : undefined,
              indicatorKey:
                r.indicator_key === 'bbma' || r.indicator_key === 'grid'
                  ? (r.indicator_key as AutoSignalIndicatorKey)
                  : undefined,
              comment: r.comment ? String(r.comment) : undefined,
              updatedAtMs: Number(r.updated_at_ms) || Date.now(),
            });
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite ticket_mappings read error:', err?.message);
      }

      try {
        const lockRows = this.db.prepare('SELECT * FROM execution_locks').all();
        for (const r of lockRows) {
          try {
            const lockKey = String(r.lock_key || '').trim();
            if (!lockKey) continue;
            this.executionLocksMem.set(lockKey, {
              lockKey,
              accountId: String(r.account_id || ''),
              platform: (r.platform === 'mt4' ? 'mt4' : 'mt5') as MetaTraderPlatform,
              scope: String(r.scope || 'auto_protection'),
              ownerKind: r.owner_kind === 'browser' ? 'browser' : 'vps',
              ownerId: String(r.owner_id || ''),
              heartbeatAtMs: Number(r.heartbeat_at_ms) || Date.now(),
              expiresAtMs: Number(r.expires_at_ms) || Date.now(),
              fencingToken: Number(r.fencing_token) || 1,
              reconciledAfterReconnect: Number(r.reconciled_after_reconnect) === 1,
            });
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite execution_locks read error:', err?.message);
      }

      try {
        const peRows = this.db
          .prepare('SELECT * FROM protection_executions ORDER BY created_at_ms DESC LIMIT 300')
          .all();
        for (const r of peRows) {
          try {
            const key = String(r.idempotency_key || '').trim();
            if (!key) continue;
            this.protectionExecutionsMem.set(key, {
              idempotencyKey: key,
              accountId: String(r.account_id || ''),
              protectionType: (r.protection_type || 'basket_tp') as ProtectionExecutionHistoryEntry['protectionType'],
              strategyKey: r.strategy_key ? String(r.strategy_key) : undefined,
              symbol: r.symbol ? String(r.symbol) : undefined,
              ticketList: JSON.parse(r.ticket_list_json || '[]'),
              status: (r.status || 'pending') as ProtectionExecutionHistoryEntry['status'],
              verifiedClosedTickets: JSON.parse(r.verified_closed_json || '[]'),
              failedTickets: JSON.parse(r.failed_tickets_json || '[]'),
              totalPips: typeof r.total_pips === 'number' ? r.total_pips : undefined,
              totalMoney: typeof r.total_money === 'number' ? r.total_money : undefined,
              note: r.note ? String(r.note) : undefined,
              createdAtMs: Number(r.created_at_ms) || Date.now(),
              verifiedAtMs: r.verified_at_ms ? Number(r.verified_at_ms) : null,
            });
          } catch {}
        }
      } catch (err: any) {
        console.warn('[VPS-Storage] SQLite protection_executions read error:', err?.message);
      }
    }

    // Hydrate / migrate legacy or SSH-deployed state.json
    this.hydrateFromStateJson(loadedFromDb);

    // Ensure at least default user exists so 24/7 analysis runs even before first browser visit
    if (!this.users.has('default')) {
      this.users.set('default', this.createDefaultUserState('default'));
    }

    // One-time migration: apply default BBMA M1 + 50/100 + BE 20% Entry + Zero Loss preset for unconfigured users
    if (!this.bbmaPresetDefaultMigrated) {
      let migratedAnyUser = false;
      for (const [uid, u] of this.users.entries()) {
        if (!u.hasUserConfig) {
          const defUser = this.createDefaultUserState(uid);
          const nextUser: PersistedUserState = {
            ...u,
            signalScope: defUser.signalScope,
            slTpConfig: defUser.slTpConfig,
            indicatorConfig: defUser.indicatorConfig,
          };
          this.users.set(uid, nextUser);
          this.persistUserToSqlite(nextUser);
          migratedAnyUser = true;
        }
      }
      this.bbmaPresetDefaultMigrated = true;
      this.runSqliteWrite('persistBbmaPresetDefaultMigrationFlag', (db) => {
        db.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run(
          'bbma_preset_default_migrated_v1',
          '1'
        );
      });
      if (migratedAnyUser) {
        this.flushStateJsonSync();
      }
    }

    // Ensure at most one armed user owns any given MT platform + accountNumber (prefer latest updated non-default user)
    this.dedupeArmedMtAccounts();

    // Load JSON fallback candles & signals if not using SQLite
    if (!this.db) {
      this.loadJsonFallbackCandles();
      this.loadJsonFallbackSignals();
      this.loadJsonFallbackIndicators();
      this.loadJsonFallbackNotifications();
      this.loadJsonFallbackOrderIntents();
    }

    // Reconcile any previously persisted open opposite-direction signals on startup
    for (const uid of this.userSignals.keys()) {
      this.reconcileUserOppositeSignals(uid);
    }

    if (!this.firstStartedAtMs) {
      let fallbackTs = Date.now();
      try {
        if (fs.existsSync(this.stateFilePath)) {
          const st = fs.statSync(this.stateFilePath);
          const candidate = st.birthtimeMs && st.birthtimeMs > 1_500_000_000_000 ? st.birthtimeMs : st.mtimeMs;
          if (candidate > 1_500_000_000_000 && candidate < fallbackTs) {
            fallbackTs = Math.round(candidate);
          }
        }
      } catch {
        // ignore
      }
      this.firstStartedAtMs = fallbackTs;
      this.runSqliteWrite('persistFirstStartedAtMs', (db) => {
        db.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run(
          'firstStartedAtMs',
          String(this.firstStartedAtMs)
        );
      });
    }
  }

  private dedupeArmedMtAccounts() {
    const byAccount = new Map<string, PersistedUserState[]>();
    for (const u of this.users.values()) {
      const acc = u.mtCredentials?.accountNumber?.trim();
      if (!acc || !u.autoTradeConfig.enabled) continue;
      const plat = u.mtCredentials?.platform === 'mt5' ? 'mt5' : 'mt4';
      const key = `${plat}:${acc}`;
      const list = byAccount.get(key) || [];
      list.push(u);
      byAccount.set(key, list);
    }
    for (const list of byAccount.values()) {
      if (list.length <= 1) continue;
      list.sort((a, b) => {
        const aIsDefault = a.userId === 'default' ? 1 : 0;
        const bIsDefault = b.userId === 'default' ? 1 : 0;
        if (aIsDefault !== bIsDefault) return aIsDefault - bIsDefault;
        return b.updatedAtMs - a.updatedAtMs;
      });
      const winner = list[0];
      this.disarmOtherUsersSharingAccount(
        winner.userId,
        winner.mtCredentials?.platform === 'mt5' ? 'mt5' : 'mt4',
        winner.mtCredentials?.accountNumber || ''
      );
    }
  }

  private hydrateFromStateJson(alreadyHadSqliteUsers: boolean) {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, any>;
      if (!parsed || typeof parsed !== 'object') return;

      if (Number(parsed.schemaVersion) >= 5) {
        this.bbmaPresetDefaultMigrated = true;
      }

      if (typeof parsed.agentToken === 'string' && parsed.agentToken && !this.agentToken) {
        this.agentToken = parsed.agentToken;
        this.runSqliteWrite('hydrateAgentToken', (db) => {
          db.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run('agentToken', this.agentToken);
        });
      }

      if (
        typeof parsed.firstStartedAtMs === 'number' &&
        Number.isFinite(parsed.firstStartedAtMs) &&
        parsed.firstStartedAtMs > 1_500_000_000_000 &&
        (!this.firstStartedAtMs || parsed.firstStartedAtMs < this.firstStartedAtMs)
      ) {
        this.firstStartedAtMs = Math.round(parsed.firstStartedAtMs);
        this.runSqliteWrite('hydrateFirstStartedAtMs', (db) => {
          db.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run(
            'firstStartedAtMs',
            String(this.firstStartedAtMs)
          );
        });
      }

      // Multi-user state object if present
      if (parsed.users && typeof parsed.users === 'object') {
        for (const [rawUid, rawUser] of Object.entries(parsed.users)) {
          const uid = sanitizeVpsUserId(rawUid);
          if (alreadyHadSqliteUsers && this.users.has(uid)) continue;
          const uObj = rawUser as any;
          const decryptedCreds = uObj.mtCredentialsEncrypted
            ? this.decryptJson<VpsMtCredentialsPayload>(uObj.mtCredentialsEncrypted)
            : uObj.mtCredentials ?? null;
          const norm = this.normalizeUserState(uid, {
            ...uObj,
            mtCredentials: decryptedCreds,
          });
          this.users.set(uid, norm);
          this.persistUserToSqlite(norm);
        }
      }

      // Legacy single-user root fields in state.json (from SSH provision or v1 worker)
      const hasLegacyFields =
        parsed.autoTradeConfig ||
        parsed.signalScope ||
        parsed.mtCredentials ||
        parsed.mtCredentialsEncrypted;

      if (hasLegacyFields && (!alreadyHadSqliteUsers || parsed._provisionedSyncAtMs)) {
        const targetUid = sanitizeVpsUserId(parsed.userId || 'default');
        const existing = this.users.get(targetUid) || this.createDefaultUserState(targetUid);
        const decryptedCreds = parsed.mtCredentialsEncrypted
          ? this.decryptJson<VpsMtCredentialsPayload>(parsed.mtCredentialsEncrypted)
          : parsed.mtCredentials ?? existing.mtCredentials;

        const merged = this.normalizeUserState(targetUid, {
          ...existing,
          autoTradeConfig: parsed.autoTradeConfig ?? existing.autoTradeConfig,
          signalScope: parsed.signalScope ?? existing.signalScope,
          slTpConfig: parsed.slTpConfig ?? existing.slTpConfig,
          indicatorConfig: parsed.indicatorConfig ?? existing.indicatorConfig,
          smcSettings: parsed.smcSettings ?? existing.smcSettings,
          activeChart: parsed.activeChart ?? existing.activeChart,
          mtCredentials: decryptedCreds ?? null,
          expiresAtMs: parsed.expiresAtMs !== undefined ? parsed.expiresAtMs : existing.expiresAtMs,
          records:
            Array.isArray(parsed.records) && parsed.records.length > 0
              ? parsed.records
              : existing.records,
        });
        this.users.set(targetUid, merged);
        this.persistUserToSqlite(merged);
      }

      if (Array.isArray(parsed.logs) && this.logs.length === 0) {
        this.logs = parsed.logs
          .slice(0, MAX_LOGS_TOTAL)
          .map((l: any) => ({
            ts: Number(l.ts) || Date.now(),
            userId: sanitizeVpsUserId(l.userId || 'default'),
            level: (l.level === 'error' || l.level === 'warn' ? l.level : 'info') as VpsLogEntry['level'],
            message: String(l.message || ''),
          }))
          .filter((l) => !isLegacyInstitutionalHoldLogMessage(l.message));
      }

      // Re-write state.json immediately if plaintext mtCredentials was found so it's encrypted at rest
      if (parsed.mtCredentials) {
        this.flushStateJsonSync();
      }
    } catch (err: any) {
      console.error('[VPS-Storage] Failed to hydrate state.json:', err?.message);
    }
  }

  private loadJsonFallbackCandles() {
    try {
      const files = fs.readdirSync(this.jsonFallbackDir);
      for (const f of files) {
        if (!f.endsWith('.json')) continue;
        try {
          const full = path.join(this.jsonFallbackDir, f);
          const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as CachedCandleSeriesRecord;
          if (parsed && parsed.cacheKey && Array.isArray(parsed.candles) && parsed.candles.length > 0) {
            const maxBars = getMaxBarsForTimeframe(Number(parsed.granularity) || 300);
            if (parsed.candles.length > maxBars) {
              parsed.candles = parsed.candles.slice(-maxBars);
            }
            this.candleMemSnapshot.set(parsed.cacheKey, parsed);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  private loadJsonFallbackSignals() {
    try {
      const sigFile = path.join(this.dataDir, 'signals.json');
      if (!fs.existsSync(sigFile)) return;
      const parsed = JSON.parse(fs.readFileSync(sigFile, 'utf8')) as Record<string, AutoSignalItem[]>;
      for (const [uid, arr] of Object.entries(parsed || {})) {
        if (!Array.isArray(arr)) continue;
        const m = new Map<string, AutoSignalItem>();
        for (const s of arr) {
          if (!s || !s.id) continue;
          const validInds = (Array.isArray(s.indicators) ? s.indicators : [s.primaryIndicator]).filter(
            (k): k is 'bbma' | 'grid' => k === 'bbma' || k === 'grid'
          );
          if (validInds.length > 0) {
            if (s.primaryIndicator !== 'bbma' && s.primaryIndicator !== 'grid') {
              s.primaryIndicator = validInds[0];
            }
            s.indicators = validInds;
            m.set(s.id, s);
          }
        }
        this.userSignals.set(sanitizeVpsUserId(uid), m);
      }
    } catch {
      // ignore
    }
  }

  private loadJsonFallbackIndicators() {
    try {
      const indFile = path.join(this.dataDir, 'indicators.json');
      if (!fs.existsSync(indFile)) return;
      const parsed = JSON.parse(fs.readFileSync(indFile, 'utf8')) as PersistedIndicatorEntry[];
      if (!Array.isArray(parsed)) return;
      for (const entry of parsed.slice(0, MAX_PERSISTED_INDICATORS)) {
        if (entry && entry.cacheKey && entry.output) {
          this.indicatorMemSnapshot.set(entry.cacheKey, entry);
        }
      }
    } catch {
      // ignore
    }
  }

  public getAgentToken(): string {
    return (process.env.VPS_AGENT_TOKEN || this.agentToken || '').trim();
  }

  public setAgentToken(token: string) {
    this.agentToken = token.trim();
    this.runSqliteWrite('setAgentToken', (db) => {
      db.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run('agentToken', this.agentToken);
    });
    this.scheduleStateJsonFlush();
  }

  public getFirstStartedAtMs(): number {
    return this.firstStartedAtMs || Date.now();
  }

  public getDataDir(): string {
    return this.dataDir;
  }

  public getStorageFootprintBytes(): number {
    let total = 0;
    const candidates = [
      this.stateFilePath,
      this.sqliteDbPath,
      `${this.sqliteDbPath}-wal`,
      `${this.sqliteDbPath}-shm`,
      `${this.sqliteDbPath}-journal`,
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          total += fs.statSync(p).size;
        }
      } catch {
        // ignore
      }
    }
    return total;
  }

  public getUserIds(): string[] {
    return Array.from(this.users.keys());
  }

  public getUserIdsByMtAccount(accountNumber: string, server?: string): string[] {
    const targetAcc = String(accountNumber || '').replace(/[^a-zA-Z0-9]/g, '').trim().toLowerCase();
    if (!targetAcc) return [];
    const targetServer = String(server || '').trim().toLowerCase();
    const out: string[] = [];
    for (const [uid, u] of this.users.entries()) {
      const creds = u.mtCredentials;
      if (!creds?.accountNumber) continue;
      const acc = String(creds.accountNumber).replace(/[^a-zA-Z0-9]/g, '').trim().toLowerCase();
      if (acc !== targetAcc) continue;
      if (targetServer && creds.serverName && String(creds.serverName).trim().toLowerCase() !== targetServer) {
        continue;
      }
      out.push(uid);
    }
    return out;
  }

  public getUserState(rawUserId?: string): PersistedUserState {
    const uid = sanitizeVpsUserId(rawUserId);
    let user = this.users.get(uid);
    if (!user) {
      user = this.createDefaultUserState(uid);
      this.users.set(uid, user);
      this.persistUserToSqlite(user);
      this.scheduleStateJsonFlush();
    }
    return user;
  }

  public updateUserState(
    rawUserId: string,
    updater: (cur: PersistedUserState) => PersistedUserState,
    options?: { markUserConfigured?: boolean }
  ): PersistedUserState {
    const uid = sanitizeVpsUserId(rawUserId);
    const current = this.getUserState(uid);
    const draft = updater(current);
    const now = Date.now();
    const prepared =
      options?.markUserConfigured !== false
        ? { ...draft, hasUserConfig: true, configUpdatedAtMs: now }
        : draft;
    const next = this.normalizeUserState(uid, prepared);
    next.updatedAtMs = now;
    this.users.set(uid, next);
    this.persistUserToSqlite(next);
    this.scheduleStateJsonFlush();
    return next;
  }

  public setUserExecutionMeta(
    rawUserId: string,
    patch: {
      lastSignalAtMs?: number | null;
      lastOrderAtMs?: number | null;
      lastExecutionError?: string | null;
    }
  ): PersistedUserState {
    const uid = sanitizeVpsUserId(rawUserId);
    const current = this.getUserState(uid);
    const next: PersistedUserState = {
      ...current,
      ...(patch.lastSignalAtMs !== undefined ? { lastSignalAtMs: patch.lastSignalAtMs } : {}),
      ...(patch.lastOrderAtMs !== undefined ? { lastOrderAtMs: patch.lastOrderAtMs } : {}),
      ...(patch.lastExecutionError !== undefined ? { lastExecutionError: patch.lastExecutionError } : {}),
    };
    this.users.set(uid, next);
    this.persistUserToSqlite(next);
    this.scheduleStateJsonFlush();
    return next;
  }

  public disarmOtherUsersSharingAccount(
    activeUserId: string,
    platform: 'mt4' | 'mt5',
    accountNumber: string
  ): string[] {
    const activeUid = sanitizeVpsUserId(activeUserId);
    const cleanAccount = String(accountNumber || '').trim();
    if (!cleanAccount) return [];
    const disarmedUids: string[] = [];

    for (const [otherUid, otherState] of this.users.entries()) {
      if (otherUid === activeUid) continue;
      const otherAcc = String(otherState.mtCredentials?.accountNumber || '').trim();
      const otherPlat = otherState.mtCredentials?.platform === 'mt5' ? 'mt5' : 'mt4';
      if (otherAcc !== cleanAccount || otherPlat !== platform) continue;
      if (!otherState.autoTradeConfig.enabled) continue;

      const updatedOther = this.normalizeUserState(otherUid, {
        ...otherState,
        autoTradeConfig: {
          ...otherState.autoTradeConfig,
          enabled: false,
          armedAtSec: null,
        },
        updatedAtMs: Date.now(),
      });
      this.users.set(otherUid, updatedOther);
      this.persistUserToSqlite(updatedOther);
      disarmedUids.push(otherUid);
    }

    if (disarmedUids.length > 0) {
      this.scheduleStateJsonFlush();
    }
    return disarmedUids;
  }

  private persistUserToSqlite(user: PersistedUserState) {
    const configOnly = {
      userId: user.userId,
      autoTradeConfig: user.autoTradeConfig,
      signalScope: user.signalScope,
      slTpConfig: user.slTpConfig,
      indicatorConfig: user.indicatorConfig,
      smcSettings: user.smcSettings,
      activeChart: user.activeChart ?? null,
      expiresAtMs: user.expiresAtMs ?? null,
      billingCycleDays: user.billingCycleDays ?? null,
      updatedAtMs: user.updatedAtMs,
      configUpdatedAtMs: user.configUpdatedAtMs ?? 0,
      lastClientConfigSeq: user.lastClientConfigSeq ?? 0,
      hasUserConfig: Boolean(user.hasUserConfig),
      lastSignalAtMs: user.lastSignalAtMs ?? null,
      lastOrderAtMs: user.lastOrderAtMs ?? null,
      lastExecutionError: user.lastExecutionError ?? null,
    };
    const encryptedCred = this.getEncryptedCredentialsCached(user.userId, user.mtCredentials);
    const encryptedCreds = encryptedCred ? JSON.stringify(encryptedCred) : null;
    const configJson = JSON.stringify(configOnly);
    this.runSqliteWrite('persistUserToSqlite', (db) => {
      db.prepare(
        'INSERT OR REPLACE INTO user_configs (user_id, config_json, encrypted_creds, updated_at) VALUES (?, ?, ?, ?)'
      ).run(user.userId, configJson, encryptedCreds, Date.now());
    });
  }

  public getOrderIntentsForUser(rawUserId: string): VpsOrderIntent[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.orderIntents.get(uid);
    if (!map) return [];
    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  public getPendingOrderIntents(rawUserId: string): VpsOrderIntent[] {
    return this.getOrderIntentsForUser(rawUserId).filter((i) => i.status === 'pending_send');
  }

  private orderIntentAttempts = new Map<string, number>();

  private isPermanentOrderFailureReason(msg?: string | null): boolean {
    const low = String(msg || '').toLowerCase();
    if (!low) return false;
    // Pre-send stale quote cancellations never reached MT; allow automatic retry once live quotes resume.
    if (
      low.includes('data harga pasar stale') ||
      low.includes('tidak valid — eksekusi order dibatalkan')
    ) {
      return false;
    }
    return (
      low.includes('melewati sl') ||
      low.includes('melewati target tp') ||
      low.includes('investor') ||
      low.includes('read-only') ||
      low.includes('dibatalkan secara manual') ||
      low.includes('dilewati:') ||
      low.includes('terhenti saat restart') ||
      low.includes('timeout') ||
      low.includes('timed out') ||
      low.includes('network error') ||
      low.includes('fetch failed') ||
      low.includes('tidak pasti')
    );
  }

  public canRetryOrderIntent(
    rawUserId: string,
    signalId: string,
    setupKey: string,
    nowMs = Date.now()
  ): boolean {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.orderIntents.get(uid);
    if (!map) return true;
    const bySig = map.get(signalId);
    if (bySig) {
      if (bySig.status !== 'failed') return false;
      if (this.isPermanentOrderFailureReason(bySig.errorMessage)) return false;
      const attempts = this.orderIntentAttempts.get(`${uid}::${bySig.signalId}`) ?? 1;
      if (attempts >= 3) return false;
      return nowMs - bySig.updatedAtMs >= 20_000;
    }
    for (const existing of map.values()) {
      if (existing.setupKey === setupKey) {
        if (existing.status !== 'failed') return false;
        if (this.isPermanentOrderFailureReason(existing.errorMessage)) return false;
        const attempts = this.orderIntentAttempts.get(`${uid}::${existing.signalId}`) ?? 1;
        if (attempts >= 3) return false;
        return nowMs - existing.updatedAtMs >= 20_000;
      }
    }
    return true;
  }

  public acquireOrderIntentLock(params: {
    userId: string;
    signalId: string;
    setupKey: string;
    comment: string;
    brokerSymbol: string;
    side: 'BUY' | 'SELL';
    lots: number;
  }): { acquired: boolean; existing?: VpsOrderIntent; intent?: VpsOrderIntent } {
    const uid = sanitizeVpsUserId(params.userId);
    let map = this.orderIntents.get(uid);
    if (!map) {
      map = new Map();
      this.orderIntents.set(uid, map);
    }

    const now = Date.now();
    let existingMatch = map.get(params.signalId);
    if (!existingMatch) {
      for (const existing of map.values()) {
        if (existing.setupKey === params.setupKey) {
          existingMatch = existing;
          break;
        }
      }
    }

    if (existingMatch) {
      const attemptKey = `${uid}::${existingMatch.signalId}`;
      const attempts = this.orderIntentAttempts.get(attemptKey) ?? 1;
      const canRetryFailed =
        existingMatch.signalId === params.signalId &&
        existingMatch.status === 'failed' &&
        !this.isPermanentOrderFailureReason(existingMatch.errorMessage) &&
        attempts < 3 &&
        now - existingMatch.updatedAtMs >= 20_000;

      if (!canRetryFailed) {
        return { acquired: false, existing: existingMatch };
      }

      if (this.db) {
        let updated = false;
        const ok = this.runSqliteWrite('acquireOrderIntentRetry', (db) => {
          const res = db
            .prepare(
              `UPDATE order_intents
               SET status = 'pending_send', error_message = NULL, comment = ?, broker_symbol = ?, lots = ?, updated_at = ?
               WHERE user_id = ? AND intent_id = ? AND status = 'failed'`
            )
            .run(
              params.comment,
              params.brokerSymbol,
              params.lots,
              now,
              uid,
              existingMatch!.intentId
            );
          updated = Number(res?.changes || 0) > 0;
        });
        if (!ok || !updated) {
          return { acquired: false, existing: existingMatch };
        }
      }

      existingMatch.status = 'pending_send';
      existingMatch.errorMessage = null;
      existingMatch.comment = params.comment;
      existingMatch.brokerSymbol = params.brokerSymbol;
      existingMatch.lots = params.lots;
      existingMatch.updatedAtMs = now;
      this.orderIntentAttempts.set(attemptKey, attempts + 1);
      if (!this.db) {
        this.flushJsonFallbackOrderIntentsSync();
      }
      return { acquired: true, intent: existingMatch };
    }

    const intent: VpsOrderIntent = {
      intentId: `intent_${uid}_${params.signalId}_${now}`,
      userId: uid,
      signalId: params.signalId,
      setupKey: params.setupKey,
      comment: params.comment,
      brokerSymbol: params.brokerSymbol,
      side: params.side,
      lots: params.lots,
      status: 'pending_send',
      ticket: null,
      errorMessage: null,
      createdAtMs: now,
      updatedAtMs: now,
    };

    if (this.db) {
      let inserted = false;
      const ok = this.runSqliteWrite('acquireOrderIntentLock', (db) => {
        const res = db
          .prepare(
            `INSERT OR IGNORE INTO order_intents
             (intent_id, user_id, signal_id, setup_key, comment, broker_symbol, side, lots, status, ticket, error_message, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            intent.intentId,
            intent.userId,
            intent.signalId,
            intent.setupKey,
            intent.comment,
            intent.brokerSymbol,
            intent.side,
            intent.lots,
            intent.status,
            null,
            null,
            intent.createdAtMs,
            intent.updatedAtMs
          );
        inserted = Number(res?.changes || 0) > 0;
      });
      if (!ok || !inserted) {
        const row = this.db
          .prepare('SELECT * FROM order_intents WHERE user_id = ? AND (signal_id = ? OR setup_key = ?) LIMIT 1')
          .get(uid, params.signalId, params.setupKey);
        if (row) {
          const existing: VpsOrderIntent = {
            intentId: String(row.intent_id),
            userId: uid,
            signalId: String(row.signal_id),
            setupKey: String(row.setup_key),
            comment: String(row.comment || ''),
            brokerSymbol: String(row.broker_symbol || ''),
            side: row.side === 'SELL' ? 'SELL' : 'BUY',
            lots: Number(row.lots) || params.lots,
            status: row.status === 'sent' || row.status === 'failed' ? row.status : 'pending_send',
            ticket: row.ticket ? String(row.ticket) : null,
            errorMessage: row.error_message ? String(row.error_message) : null,
            createdAtMs: Number(row.created_at) || now,
            updatedAtMs: Number(row.updated_at) || now,
          };
          map.set(existing.signalId, existing);
          return { acquired: false, existing };
        }
        return { acquired: false };
      }
    }

    map.set(intent.signalId, intent);
    this.orderIntentAttempts.set(`${uid}::${intent.signalId}`, 1);
    if (!this.db) {
      this.flushJsonFallbackOrderIntentsSync();
    }
    return { acquired: true, intent };
  }

  public resolveOrderIntent(
    rawUserId: string,
    signalId: string,
    patch: { status: 'sent' | 'failed'; ticket?: string | null; errorMessage?: string | null }
  ): VpsOrderIntent | undefined {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.orderIntents.get(uid);
    const intent = map?.get(signalId);
    const now = Date.now();
    if (intent) {
      intent.status = patch.status;
      if (patch.ticket !== undefined) intent.ticket = patch.ticket;
      if (patch.errorMessage !== undefined) intent.errorMessage = patch.errorMessage;
      intent.updatedAtMs = now;
    }
    this.runSqliteWrite('resolveOrderIntent', (db) => {
      db.prepare(
        'UPDATE order_intents SET status = ?, ticket = COALESCE(?, ticket), error_message = ?, updated_at = ? WHERE user_id = ? AND signal_id = ?'
      ).run(
        patch.status,
        patch.ticket ?? null,
        patch.errorMessage ?? null,
        now,
        uid,
        signalId
      );
    });
    if (!this.db) {
      this.flushJsonFallbackOrderIntentsSync();
    }
    return intent;
  }

  public clearTransientFailedOrderIntents(rawUserId: string): number {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.orderIntents.get(uid);
    let cleared = 0;
    const removedSignalIds: string[] = [];
    if (map && map.size > 0) {
      for (const [sigId, intent] of Array.from(map.entries())) {
        if (intent.status === 'failed' && !this.isPermanentOrderFailureReason(intent.errorMessage)) {
          map.delete(sigId);
          this.orderIntentAttempts.delete(`${uid}::${sigId}`);
          removedSignalIds.push(sigId);
          cleared += 1;
        }
      }
    }
    for (const attemptKey of Array.from(this.orderIntentAttempts.keys())) {
      if (attemptKey.startsWith(`${uid}::`)) {
        const sigId = attemptKey.slice(`${uid}::`.length);
        const existing = map?.get(sigId);
        if (!existing || existing.status === 'failed') {
          this.orderIntentAttempts.delete(attemptKey);
        }
      }
    }
    if (removedSignalIds.length > 0) {
      this.runSqliteWrite('clearTransientFailedOrderIntents', (db) => {
        const stmt = db.prepare(
          "DELETE FROM order_intents WHERE user_id = ? AND signal_id = ? AND status = 'failed'"
        );
        for (const sigId of removedSignalIds) {
          stmt.run(uid, sigId);
        }
      });
      if (!this.db) {
        this.flushJsonFallbackOrderIntentsSync();
      }
    }
    return cleared;
  }

  private flushJsonFallbackOrderIntentsSync() {
    try {
      const f = path.join(this.dataDir, 'order_intents.json');
      const obj: Record<string, VpsOrderIntent[]> = {};
      for (const [uid, m] of this.orderIntents.entries()) {
        obj[uid] = Array.from(m.values()).slice(0, 500);
      }
      const tmp = `${f}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
      fs.renameSync(tmp, f);
    } catch {
      // ignore
    }
  }

  private loadJsonFallbackOrderIntents() {
    try {
      const f = path.join(this.dataDir, 'order_intents.json');
      if (!fs.existsSync(f)) return;
      const parsed = JSON.parse(fs.readFileSync(f, 'utf8')) as Record<string, VpsOrderIntent[]>;
      for (const [uid, arr] of Object.entries(parsed || {})) {
        if (!Array.isArray(arr)) continue;
        const m = new Map<string, VpsOrderIntent>();
        for (const item of arr) {
          if (item?.signalId) m.set(item.signalId, item);
        }
        this.orderIntents.set(sanitizeVpsUserId(uid), m);
      }
    } catch {
      // ignore
    }
  }

  public upsertTradeRecord(rawUserId: string, rec: MtAutoTradeRecord) {
    const uid = sanitizeVpsUserId(rawUserId);
    const user = this.getUserState(uid);
    const enrichedRec: MtAutoTradeRecord = {
      ...rec,
      accountNumber: rec.accountNumber || user.mtCredentials?.accountNumber,
      platform: rec.platform || user.mtCredentials?.platform,
    };
    const next = [...user.records];
    const idx = next.findIndex((r) => r.signalId === enrichedRec.signalId);
    if (idx >= 0) next[idx] = enrichedRec;
    else next.unshift(enrichedRec);
    user.records = next.sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, MAX_RECORDS_PER_USER);

    const recordJson = JSON.stringify(enrichedRec);
    this.runSqliteWrite('upsertTradeRecord', (db) => {
      db.prepare(
        'INSERT OR REPLACE INTO user_trade_records (user_id, signal_id, created_at_ms, record_json) VALUES (?, ?, ?, ?)'
      ).run(uid, enrichedRec.signalId, enrichedRec.createdAtMs, recordJson);
    });
    this.scheduleStateJsonFlush();
  }

  public deleteTradeRecord(rawUserId: string, signalId: string): boolean {
    const uid = sanitizeVpsUserId(rawUserId);
    const user = this.getUserState(uid);
    const prevLen = user.records.length;
    user.records = user.records.filter((r) => r.signalId !== signalId);
    if (user.records.length === prevLen) return false;
    this.runSqliteWrite('deleteTradeRecord', (db) => {
      db.prepare('DELETE FROM user_trade_records WHERE user_id = ? AND signal_id = ?').run(uid, signalId);
    });
    this.scheduleStateJsonFlush();
    return true;
  }

  public clearUserRecordsAndLogs(rawUserId?: string) {
    const uid = sanitizeVpsUserId(rawUserId);
    const user = this.getUserState(uid);
    user.records = [];
    user.lastExecutionError = null;
    this.orderIntents.delete(uid);
    this.logs = this.logs.filter((l) => l.userId !== uid && l.userId !== 'system');
    this.runSqliteWrite('clearUserRecordsAndLogs', (db) => {
      db.prepare('DELETE FROM user_trade_records WHERE user_id = ?').run(uid);
      db.prepare('DELETE FROM worker_logs WHERE user_id = ?').run(uid);
      db.prepare('DELETE FROM order_intents WHERE user_id = ?').run(uid);
    });
    this.persistUserToSqlite(user);
    if (!this.db) {
      this.flushJsonFallbackOrderIntentsSync();
    }
    this.scheduleStateJsonFlush();
  }

  public getUserSignals(rawUserId?: string): AutoSignalItem[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const cached = this.userSignalsSortedCache.get(uid);
    if (cached) return cached;
    const map = this.userSignals.get(uid);
    if (!map || map.size === 0) return [];
    const sorted = Array.from(map.values()).sort((a, b) => b.createdAtSec - a.createdAtSec);
    this.userSignalsSortedCache.set(uid, sorted);
    return sorted;
  }

  public hasOpenUserSignals(rawUserId?: string): boolean {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.userSignals.get(uid);
    if (!map || map.size === 0) return false;
    for (const sig of map.values()) {
      if (!sig.isClosed) return true;
    }
    return false;
  }

  public getUserSignalById(rawUserId: string, signalId: string): AutoSignalItem | undefined {
    const uid = sanitizeVpsUserId(rawUserId);
    return this.userSignals.get(uid)?.get(signalId);
  }

  public deleteUserSignal(rawUserId: string, signalId: string): boolean {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.userSignals.get(uid);
    if (!map || !map.has(signalId)) return false;
    map.delete(signalId);
    this.userSignalsSortedCache.delete(uid);
    this.deleteSignalRow(uid, signalId);
    if (!this.db) {
      this.flushJsonFallbackSignals();
    }
    return true;
  }

  public closeUserSignalExternally(
    rawUserId: string,
    signalId: string,
    opts: {
      closedReason: NonNullable<AutoSignalItem['closedReason']>;
      closedAtSec?: number;
      closedPrice?: number | null;
      closedBySignalId?: string;
    }
  ): AutoSignalItem | null {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.userSignals.get(uid);
    const existing = map?.get(signalId);
    if (!map || !existing || existing.isClosed) {
      return null;
    }
    const nextSig = closeSignalByExternalReason(existing, {
      closedReason: opts.closedReason,
      closedAtSec: opts.closedAtSec ?? Math.floor(Date.now() / 1000),
      closedPrice: opts.closedPrice,
      closedBySignalId: opts.closedBySignalId,
    });
    if (nextSig === existing) return null;
    map.set(signalId, nextSig);
    this.userSignalsSortedCache.delete(uid);
    const src = normalizeVpsSource(undefined, nextSig.symbolId);
    this.persistSignalRow(uid, src, nextSig);
    if (!this.db) {
      this.flushJsonFallbackSignals();
    }
    return nextSig;
  }

  public pruneStaleAndOutOfScopeOpenSignals(
    rawUserId: string,
    resolveLiveMeta?: (sig: AutoSignalItem) => {
      livePrice?: number | null;
      latestBarTime?: number | null;
    },
    options?: {
      pruneMismatchedClosed?: boolean;
    }
  ): { removedIds: string[]; all: AutoSignalItem[] } {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.userSignals.get(uid);
    if (!map || map.size === 0) {
      return { removedIds: [], all: [] };
    }

    const userState = this.getUserState(uid);
    const protectedSignalIds = new Set(
      userState.records.filter((r) => r.status === 'ordered').map((r) => r.signalId)
    );
    const nowSec = Math.floor(Date.now() / 1000);
    const removedIds: string[] = [];

    const deletedIdsForDb: string[] = [];
    for (const [id, existing] of map.entries()) {
      if (existing.isClosed) {
        if (
          options?.pruneMismatchedClosed &&
          !protectedSignalIds.has(id) &&
          !isSignalMatchingUserConfig(existing, userState.signalScope, userState.indicatorConfig, {
            checkClosedConfig: true,
          })
        ) {
          map.delete(id);
          deletedIdsForDb.push(id);
          removedIds.push(id);
        }
        continue;
      }
      if (existing.status !== 'PENDING' && protectedSignalIds.has(id)) continue;

      const meta = resolveLiveMeta ? resolveLiveMeta(existing) : undefined;
      const keepActive = isSignalTrulyActive(existing, {
        signalScope: userState.signalScope,
        indicatorConfig: userState.indicatorConfig,
        livePrice: meta?.livePrice,
        latestBarTime: meta?.latestBarTime,
        nowSec,
      });
      if (!keepActive) {
        map.delete(id);
        deletedIdsForDb.push(id);
        removedIds.push(id);
      }
    }

    if (deletedIdsForDb.length > 0) {
      this.userSignalsSortedCache.delete(uid);
      this.persistSignalBatch(uid, [], deletedIdsForDb);
    }

    if (!this.db && removedIds.length > 0) {
      this.flushJsonFallbackSignals();
    }

    return { removedIds, all: this.getUserSignals(uid) };
  }

  public recomputeOpenSignals(
    rawUserId: string,
    resolveSeriesForSignal: (sig: AutoSignalItem) => {
      tfCandles: Candle[];
      lowerTfCandles?: Candle[];
      livePrice?: number | null;
    }
  ): { changedCount: number; all: AutoSignalItem[] } {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.userSignals.get(uid);
    if (!map || map.size === 0) {
      return { changedCount: 0, all: [] };
    }

    const userState = this.getUserState(uid);
    const nowSec = Math.floor(Date.now() / 1000);
    let changedCount = 0;
    const seriesByGroup = new Map<string, { tfCandles: Candle[]; lowerTfCandles?: Candle[] }>();

    const pendingUpserts: Array<{ dataSource: VpsMarketSource; sig: AutoSignalItem }> = [];
    for (const [id, existing] of map.entries()) {
      const series = resolveSeriesForSignal(existing);
      const groupKey = `${existing.symbolId}_${existing.timeframeSec}`;
      if (!seriesByGroup.has(groupKey)) {
        seriesByGroup.set(groupKey, {
          tfCandles: series.tfCandles,
          lowerTfCandles: series.lowerTfCandles,
        });
      }
      const effectiveSlTp = getStrategySlTpConfig(
        userState.indicatorConfig,
        existing.primaryIndicator,
        userState.slTpConfig,
        existing.symbolCode
      );
      const nextSig = recomputeSignalForRiskReward(
        existing,
        3,
        series.tfCandles,
        series.lowerTfCandles,
        series.livePrice,
        nowSec,
        undefined,
        undefined,
        effectiveSlTp,
        { includeClosed: true }
      );
      const changed =
        nextSig.slPrice !== existing.slPrice ||
        nextSig.tp1Price !== existing.tp1Price ||
        nextSig.tp2Price !== existing.tp2Price ||
        nextSig.tp3Price !== existing.tp3Price ||
        nextSig.slEnabled !== existing.slEnabled ||
        nextSig.tp1Enabled !== existing.tp1Enabled ||
        nextSig.tp2Enabled !== existing.tp2Enabled ||
        nextSig.tp3Enabled !== existing.tp3Enabled ||
        (nextSig.customSlPips ?? null) !== (existing.customSlPips ?? null) ||
        (nextSig.customTp1Pips ?? null) !== (existing.customTp1Pips ?? null) ||
        (nextSig.customTp2Pips ?? null) !== (existing.customTp2Pips ?? null) ||
        (nextSig.customTp3Pips ?? null) !== (existing.customTp3Pips ?? null) ||
        (nextSig.beEnabled ?? false) !== (existing.beEnabled ?? false) ||
        (nextSig.beTriggerPrice ?? 0) !== (existing.beTriggerPrice ?? 0) ||
        (nextSig.beLockPrice ?? 0) !== (existing.beLockPrice ?? 0) ||
        Boolean(nextSig.beTriggered) !== Boolean(existing.beTriggered) ||
        nextSig.beHitAtSec !== existing.beHitAtSec ||
        nextSig.resultPips !== existing.resultPips ||
        nextSig.resultR !== existing.resultR ||
        nextSig.activatedAtSec !== existing.activatedAtSec ||
        nextSig.tp1HitAtSec !== existing.tp1HitAtSec ||
        nextSig.tp2HitAtSec !== existing.tp2HitAtSec ||
        nextSig.tp3HitAtSec !== existing.tp3HitAtSec ||
        nextSig.slHitAtSec !== existing.slHitAtSec ||
        nextSig.closedAtSec !== existing.closedAtSec ||
        nextSig.closedReason !== existing.closedReason ||
        nextSig.closedBySignalId !== existing.closedBySignalId ||
        Boolean(nextSig.slHitAfterTp) !== Boolean(existing.slHitAfterTp) ||
        nextSig.configSnapshot?.configHash !== existing.configSnapshot?.configHash ||
        nextSig.status !== existing.status ||
        nextSig.isClosed !== existing.isClosed;

      if (changed) {
        map.set(id, nextSig);
        const src = normalizeVpsSource(undefined, nextSig.symbolId);
        pendingUpserts.push({ dataSource: src, sig: nextSig });
        changedCount += 1;
      }
    }

    const oppReconciled = reconcileOppositeSignalsWithCandles(
      Array.from(map.values()),
      (symbolId, timeframeSec) => seriesByGroup.get(`${symbolId}_${timeframeSec}`) || {},
      { indicatorConfig: userState.indicatorConfig }
    );
    for (const closedSig of oppReconciled.changed) {
      map.set(closedSig.id, closedSig);
      const src = normalizeVpsSource(undefined, closedSig.symbolId);
      pendingUpserts.push({ dataSource: src, sig: closedSig });
    }
    changedCount += oppReconciled.changed.length;

    if (pendingUpserts.length > 0) {
      this.userSignalsSortedCache.delete(uid);
      this.persistSignalBatch(uid, pendingUpserts, []);
    }

    if (!this.db && changedCount > 0) {
      this.flushJsonFallbackSignals();
    }

    return { changedCount, all: this.getUserSignals(uid) };
  }

  public reconcileUserOppositeSignals(
    rawUserId: string,
    symbolId?: string,
    timeframeSec?: number
  ): AutoSignalItem[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const map = this.userSignals.get(uid);
    if (!map || map.size <= 1) return [];

    const userState = this.getUserState(uid);
    const scopeList: AutoSignalItem[] = [];
    for (const sig of map.values()) {
      if (symbolId !== undefined && sig.symbolId !== symbolId) continue;
      if (timeframeSec !== undefined && sig.timeframeSec !== timeframeSec) continue;
      scopeList.push(sig);
    }
    if (scopeList.length <= 1) return [];

    const { changed } = reconcileOppositeSignalsList(scopeList, {
      indicatorConfig: userState.indicatorConfig,
    });
    if (changed.length === 0) return [];

    const upserts: Array<{ dataSource: VpsMarketSource; sig: AutoSignalItem }> = [];
    for (const closedSig of changed) {
      map.set(closedSig.id, closedSig);
      const src = normalizeVpsSource(undefined, closedSig.symbolId);
      upserts.push({ dataSource: src, sig: closedSig });
    }
    this.userSignalsSortedCache.delete(uid);
    this.persistSignalBatch(uid, upserts, []);
    if (!this.db) {
      this.flushJsonFallbackSignals();
    }
    return changed;
  }

  public replaceUserSignalsForSymbolTf(
    rawUserId: string,
    symbolId: string,
    timeframeSec: number,
    dataSource: VpsMarketSource,
    incoming: AutoSignalItem[],
    options?: {
      protectedSignalIds?: Set<string>;
      livePrice?: number | null;
      latestBarTime?: number | null;
      scannedMinTimeSec?: number;
      indicatorConfig?: AutoSignalIndicatorSettings;
      isDeactivatedTf?: boolean;
    }
  ): { changed: AutoSignalItem[]; removedIds: string[]; all: AutoSignalItem[] } {
    const uid = sanitizeVpsUserId(rawUserId);
    let map = this.userSignals.get(uid);
    if (!map) {
      map = new Map();
      this.userSignals.set(uid, map);
    }

    const changed: AutoSignalItem[] = [];
    const changedIds = new Set<string>();
    const removedIds: string[] = [];
    const incomingIds = new Set(incoming.map((s) => s.id));
    const protectedIds = options?.protectedSignalIds;

    const pendingUpserts: Array<{ dataSource: VpsMarketSource; sig: AutoSignalItem }> = [];
    const pendingDeletes: string[] = [];

    const incomingPrices = incoming
      .map((s) => s?.entryPrice)
      .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0)
      .sort((a, b) => a - b);
    const incomingMedian =
      incomingPrices.length > 0 ? incomingPrices[Math.floor(incomingPrices.length / 2)] : null;
    const anchorPrice =
      typeof options?.livePrice === 'number' && Number.isFinite(options.livePrice) && options.livePrice > 0
        ? options.livePrice
        : incomingMedian;

    const cleanIncoming = anchorPrice
      ? incoming.filter((s) => !isSignalPriceContaminated(s.entryPrice, anchorPrice, 2.5))
      : incoming;
    const cleanIncomingIds = new Set(cleanIncoming.map((s) => s.id));
    incomingIds.clear();
    cleanIncomingIds.forEach((id) => incomingIds.add(id));

    for (const rawSig of cleanIncoming) {
      const prev = map.get(rawSig.id);
      const sig = mergePreservedSignalActivation(prev, rawSig);
      const isProtectedOpenOrder = Boolean(protectedIds?.has(rawSig.id));
      if (!isProtectedOpenOrder && prev && prev.isClosed && isExternalCloseReason(prev.closedReason)) {
        // Never reopen or overwrite a signal closed by a robot protection filter, opposite signal, or broker close
        if (!sig.isClosed || !isExternalCloseReason(sig.closedReason)) {
          continue;
        }
      }
      if (!isProtectedOpenOrder && prev && prev.isClosed && !sig.isClosed) {
        const sameSlTpAndConfig =
          (!prev.configSnapshot?.configHash ||
            !sig.configSnapshot?.configHash ||
            prev.configSnapshot.configHash === sig.configSnapshot.configHash) &&
          prev.slPrice === sig.slPrice &&
          prev.tp1Price === sig.tp1Price &&
          prev.tp2Price === sig.tp2Price &&
          prev.tp3Price === sig.tp3Price &&
          (prev.slEnabled ?? true) === (sig.slEnabled ?? true) &&
          (prev.tp1Enabled ?? true) === (sig.tp1Enabled ?? true) &&
          (prev.tp2Enabled ?? true) === (sig.tp2Enabled ?? true) &&
          (prev.tp3Enabled ?? true) === (sig.tp3Enabled ?? true) &&
          (prev.beEnabled ?? false) === (sig.beEnabled ?? false) &&
          (prev.beTriggerPrice ?? 0) === (sig.beTriggerPrice ?? 0) &&
          (prev.beLockPrice ?? 0) === (sig.beLockPrice ?? 0);
        if (sameSlTpAndConfig) {
          continue;
        }
      }
      const isDifferent =
        !prev ||
        prev.status !== sig.status ||
        prev.isClosed !== sig.isClosed ||
        prev.closedAtSec !== sig.closedAtSec ||
        prev.closedReason !== sig.closedReason ||
        prev.closedBySignalId !== sig.closedBySignalId ||
        Boolean(prev.slHitAfterTp) !== Boolean(sig.slHitAfterTp) ||
        prev.slPrice !== sig.slPrice ||
        prev.tp1Price !== sig.tp1Price ||
        prev.tp2Price !== sig.tp2Price ||
        prev.tp3Price !== sig.tp3Price ||
        prev.slEnabled !== sig.slEnabled ||
        prev.tp1Enabled !== sig.tp1Enabled ||
        prev.tp2Enabled !== sig.tp2Enabled ||
        prev.tp3Enabled !== sig.tp3Enabled ||
        (prev.beEnabled ?? false) !== (sig.beEnabled ?? false) ||
        (prev.beTriggerPrice ?? 0) !== (sig.beTriggerPrice ?? 0) ||
        (prev.beLockPrice ?? 0) !== (sig.beLockPrice ?? 0) ||
        Boolean(prev.beTriggered) !== Boolean(sig.beTriggered) ||
        prev.beHitAtSec !== sig.beHitAtSec ||
        (prev.customSlPips ?? null) !== (sig.customSlPips ?? null) ||
        (prev.customTp1Pips ?? null) !== (sig.customTp1Pips ?? null) ||
        (prev.customTp2Pips ?? null) !== (sig.customTp2Pips ?? null) ||
        (prev.customTp3Pips ?? null) !== (sig.customTp3Pips ?? null) ||
        prev.tp1HitAtSec !== sig.tp1HitAtSec ||
        prev.tp2HitAtSec !== sig.tp2HitAtSec ||
        prev.tp3HitAtSec !== sig.tp3HitAtSec ||
        prev.slHitAtSec !== sig.slHitAtSec ||
        prev.activatedAtSec !== sig.activatedAtSec ||
        prev.verificationMethod !== sig.verificationMethod ||
        prev.configSnapshot?.configHash !== sig.configSnapshot?.configHash ||
        prev.resultPips !== sig.resultPips ||
        prev.resultR !== sig.resultR;

      if (isDifferent) {
        map.set(sig.id, sig);
        changed.push(sig);
        changedIds.add(sig.id);
        pendingUpserts.push({ dataSource, sig });
      }
    }

    // Prune orphaned open signals, expired PENDING signals, and stale/replaced closed signals
    const nowSec = Math.floor(Date.now() / 1000);
    const activeIndCfg = options?.indicatorConfig ?? this.getUserState(uid).indicatorConfig;
    const scannedMinTimeSec = options?.scannedMinTimeSec;
    for (const [id, existing] of map.entries()) {
      if (existing.symbolId !== symbolId || existing.timeframeSec !== timeframeSec) {
        continue;
      }
      const isStalePending =
        existing.status === 'PENDING' &&
        !existing.isClosed &&
        isStaleUnfilledPendingSignal(existing, options?.livePrice, nowSec, options?.latestBarTime);

      const isOrphanedOpen =
        !incomingIds.has(id) &&
        !existing.isClosed &&
        !(existing.status !== 'PENDING' && protectedIds?.has(id));

      const isMismatchedClosedConfig =
        !incomingIds.has(id) &&
        existing.isClosed &&
        !protectedIds?.has(id) &&
        !isSignalMatchingUserConfig(existing, undefined, activeIndCfg, { checkClosedConfig: true });

      const isReplacedClosedInWindow =
        !incomingIds.has(id) &&
        existing.isClosed &&
        !isExternalCloseReason(existing.closedReason) &&
        !protectedIds?.has(id) &&
        scannedMinTimeSec !== undefined &&
        existing.createdAtSec >= scannedMinTimeSec;

      const isDeactivatedClosed =
        !incomingIds.has(id) &&
        existing.isClosed &&
        !protectedIds?.has(id) &&
        Boolean(options?.isDeactivatedTf);

      const isPriceContaminated = Boolean(
        anchorPrice && isSignalPriceContaminated(existing.entryPrice, anchorPrice, 2.5)
      );

      if (
        isStalePending ||
        isOrphanedOpen ||
        isMismatchedClosedConfig ||
        isReplacedClosedInWindow ||
        isDeactivatedClosed ||
        isPriceContaminated
      ) {
        map.delete(id);
        pendingDeletes.push(id);
        removedIds.push(id);
      }
    }

    // Reconcile any remaining open opposite signals across all timeframes of this symbol+strategy
    const oppositeClosed = this.reconcileUserOppositeSignals(uid, symbolId);
    for (const closedSig of oppositeClosed) {
      if (!changedIds.has(closedSig.id)) {
        changed.push(closedSig);
        changedIds.add(closedSig.id);
      }
    }

    // Keep max 1200 signals per user balanced across active (symbol, strategy, timeframe) groups
    if (map.size > 1200) {
      const keep = trimSignalsBalanced(Array.from(map.values()), 1200);
      const keepSet = new Set(keep.map((s) => s.id));
      for (const id of map.keys()) {
        if (!keepSet.has(id)) {
          map.delete(id);
          pendingDeletes.push(id);
        }
      }
    }

    if (pendingUpserts.length > 0 || pendingDeletes.length > 0) {
      this.userSignalsSortedCache.delete(uid);
      this.persistSignalBatch(uid, pendingUpserts, pendingDeletes);
    }

    if (!this.db && (changed.length > 0 || removedIds.length > 0)) {
      this.flushJsonFallbackSignals();
    }

    return { changed, removedIds, all: this.getUserSignals(uid) };
  }

  public upsertUserSignal(rawUserId: string, dataSource: VpsMarketSource, sig: AutoSignalItem) {
    const uid = sanitizeVpsUserId(rawUserId);
    let map = this.userSignals.get(uid);
    if (!map) {
      map = new Map();
      this.userSignals.set(uid, map);
    }
    map.set(sig.id, sig);
    this.userSignalsSortedCache.delete(uid);
    this.persistSignalRow(uid, dataSource, sig);
    if (!this.db) {
      this.flushJsonFallbackSignals();
    }
  }

  private persistSignalBatch(
    uid: string,
    upserts: Array<{ dataSource: VpsMarketSource; sig: AutoSignalItem }>,
    deleteIds: string[]
  ) {
    if (!this.db || (upserts.length === 0 && deleteIds.length === 0)) return;
    if (upserts.length === 1 && deleteIds.length === 0) {
      this.persistSignalRow(uid, upserts[0].dataSource, upserts[0].sig);
      return;
    }
    if (upserts.length === 0 && deleteIds.length === 1) {
      this.deleteSignalRow(uid, deleteIds[0]);
      return;
    }
    const now = Date.now();
    this.runSqliteWrite('persistSignalBatch', (db) => {
      db.exec('BEGIN IMMEDIATE;');
      try {
        if (deleteIds.length > 0) {
          const delStmt = db.prepare('DELETE FROM user_signals WHERE user_id = ? AND signal_id = ?');
          for (const signalId of deleteIds) {
            delStmt.run(uid, signalId);
          }
        }
        if (upserts.length > 0) {
          const upsertStmt = db.prepare(
            `INSERT OR REPLACE INTO user_signals
             (user_id, signal_id, symbol_id, timeframe_sec, data_source, is_closed, created_at_sec, signal_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          for (const { dataSource, sig } of upserts) {
            upsertStmt.run(
              uid,
              sig.id,
              sig.symbolId,
              sig.timeframeSec,
              dataSource,
              sig.isClosed ? 1 : 0,
              sig.createdAtSec,
              JSON.stringify(sig),
              now
            );
          }
        }
        db.exec('COMMIT;');
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        throw err;
      }
    });
  }

  private persistSignalRow(uid: string, dataSource: VpsMarketSource, sig: AutoSignalItem) {
    const signalJson = JSON.stringify(sig);
    this.runSqliteWrite('persistSignalRow', (db) => {
      db.prepare(
        `INSERT OR REPLACE INTO user_signals
         (user_id, signal_id, symbol_id, timeframe_sec, data_source, is_closed, created_at_sec, signal_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uid,
        sig.id,
        sig.symbolId,
        sig.timeframeSec,
        dataSource,
        sig.isClosed ? 1 : 0,
        sig.createdAtSec,
        signalJson,
        Date.now()
      );
    });
  }

  private deleteSignalRow(uid: string, signalId: string) {
    this.runSqliteWrite('deleteSignalRow', (db) => {
      db.prepare('DELETE FROM user_signals WHERE user_id = ? AND signal_id = ?').run(uid, signalId);
    });
  }

  private flushJsonFallbackSignals() {
    try {
      const sigFile = path.join(this.dataDir, 'signals.json');
      const obj: Record<string, AutoSignalItem[]> = {};
      for (const [uid, m] of this.userSignals.entries()) {
        obj[uid] = trimSignalsBalanced(Array.from(m.values()), 1200);
      }
      const tmp = `${sigFile}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
      fs.renameSync(tmp, sigFile);
    } catch {
      // ignore
    }
  }

  public addLog(level: 'info' | 'warn' | 'error', message: string, rawUserId = 'system') {
    if (isLegacyInstitutionalHoldLogMessage(message)) return;
    const uid = sanitizeVpsUserId(rawUserId);
    const entry: VpsLogEntry = {
      ts: Date.now(),
      userId: uid,
      level,
      message: String(message).slice(0, 240),
    };
    this.logs = [entry, ...this.logs].slice(0, MAX_LOGS_TOTAL);
    this.runSqliteWrite('addLog', (db) => {
      db.prepare('INSERT INTO worker_logs (user_id, ts, level, message) VALUES (?, ?, ?, ?)').run(
        uid,
        entry.ts,
        entry.level,
        entry.message
      );
    });
    if (!this.db) {
      this.scheduleStateJsonFlush();
    }
  }

  public getLogsForUser(rawUserId?: string, limit = 30): Array<{ ts: number; level: 'info' | 'warn' | 'error'; message: string }> {
    const uid = sanitizeVpsUserId(rawUserId);
    return this.logs
      .filter(
        (l) =>
          (l.userId === uid || l.userId === 'system') &&
          !isLegacyInstitutionalHoldLogMessage(l.message)
      )
      .slice(0, limit)
      .map(({ ts, level, message }) => ({ ts, level, message }));
  }

  public getCachedCandles(cacheKey: string): CachedCandleSeriesRecord | undefined {
    return this.candleMemSnapshot.get(cacheKey);
  }

  public getAllCachedCandles(): CachedCandleSeriesRecord[] {
    return Array.from(this.candleMemSnapshot.values());
  }

  public saveCachedCandles(record: CachedCandleSeriesRecord) {
    const maxBars = getMaxBarsForTimeframe(record.granularity);
    const trimmed =
      record.candles.length > maxBars
        ? record.candles.slice(-maxBars)
        : record.candles;
    this.candleMemSnapshot.set(record.cacheKey, {
      ...record,
      candles: trimmed,
    });
    this.dirtyCandleKeys.add(record.cacheKey);
    if (!this.candleFlushTimer) {
      this.candleFlushTimer = setTimeout(() => {
        this.candleFlushTimer = null;
        this.flushCandlesSync();
      }, 30_000);
    }
  }

  public getCacheMetrics(): { cachedSeriesCount: number; totalCachedBars: number } {
    let totalBars = 0;
    for (const rec of this.candleMemSnapshot.values()) {
      totalBars += rec.candles.length;
    }
    return {
      cachedSeriesCount: this.candleMemSnapshot.size,
      totalCachedBars: totalBars,
    };
  }

  public flushCandlesSync() {
    if (this.dirtyCandleKeys.size === 0) return;
    const keys = Array.from(this.dirtyCandleKeys);
    this.dirtyCandleKeys.clear();

    if (this.db) {
      const records: CachedCandleSeriesRecord[] = [];
      for (const key of keys) {
        const rec = this.candleMemSnapshot.get(key);
        if (rec && rec.candles.length > 0) {
          records.push(rec);
        }
      }
      if (records.length === 0) return;
      this.runSqliteWrite('flushCandlesSync', (db) => {
        db.exec('BEGIN IMMEDIATE;');
        try {
          const stmt = db.prepare(
            `INSERT OR REPLACE INTO candle_cache
             (cache_key, source, symbol_code, granularity, candles_json, first_time, last_time, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          );
          for (const rec of records) {
            stmt.run(
              rec.cacheKey,
              rec.source,
              rec.symbolCode,
              rec.granularity,
              JSON.stringify(rec.candles),
              rec.candles[0].time,
              rec.candles[rec.candles.length - 1].time,
              rec.updatedAtMs
            );
          }
          db.exec('COMMIT;');
        } catch (err) {
          try {
            db.exec('ROLLBACK;');
          } catch {
            // ignore
          }
          throw err;
        }
      });
      return;
    }

    for (const key of keys) {
      const rec = this.candleMemSnapshot.get(key);
      if (!rec || rec.candles.length === 0) continue;
      try {
        const safeFile = rec.cacheKey.replace(/[^a-zA-Z0-9._-]/g, '_') + '.json';
        const target = path.join(this.jsonFallbackDir, safeFile);
        const tmp = `${target}.tmp.${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
        fs.renameSync(tmp, target);
      } catch {
        // ignore
      }
    }
  }

  private scheduleStateJsonFlush() {
    if (this.stateFlushTimer) return;
    this.stateFlushTimer = setTimeout(() => {
      this.stateFlushTimer = null;
      this.flushStateJsonSync();
    }, 3000);
  }

  public flushStateJsonSync() {
    try {
      const def = this.getUserState('default');
      const usersOut: Record<string, any> = {};
      for (const [uid, u] of this.users.entries()) {
        usersOut[uid] = {
          userId: u.userId,
          autoTradeConfig: u.autoTradeConfig,
          signalScope: u.signalScope,
          slTpConfig: u.slTpConfig,
          indicatorConfig: u.indicatorConfig,
          smcSettings: u.smcSettings,
          activeChart: u.activeChart ?? null,
          mtCredentialsEncrypted: this.getEncryptedCredentialsCached(u.userId, u.mtCredentials),
          expiresAtMs: u.expiresAtMs ?? null,
          billingCycleDays: u.billingCycleDays ?? null,
          records: u.records.slice(0, MAX_RECORDS_PER_USER),
          updatedAtMs: u.updatedAtMs,
          configUpdatedAtMs: u.configUpdatedAtMs ?? 0,
          hasUserConfig: Boolean(u.hasUserConfig),
          lastSignalAtMs: u.lastSignalAtMs ?? null,
          lastOrderAtMs: u.lastOrderAtMs ?? null,
          lastExecutionError: u.lastExecutionError ?? null,
        };
      }

      const payload = {
        schemaVersion: 5,
        agentToken: this.getAgentToken(),
        firstStartedAtMs: this.getFirstStartedAtMs(),
        autoTradeConfig: def.autoTradeConfig,
        signalScope: def.signalScope,
        slTpConfig: def.slTpConfig,
        indicatorConfig: def.indicatorConfig,
        smcSettings: def.smcSettings,
        activeChart: def.activeChart ?? null,
        mtCredentialsEncrypted: this.getEncryptedCredentialsCached(def.userId, def.mtCredentials),
        expiresAtMs: def.expiresAtMs ?? null,
        billingCycleDays: def.billingCycleDays ?? null,
        records: def.records.slice(0, MAX_RECORDS_PER_USER),
        logs: this.logs.slice(0, 40),
        users: usersOut,
      };

      const tmp = `${this.stateFilePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 });
      fs.renameSync(tmp, this.stateFilePath);
    } catch (err: any) {
      console.error('[VPS-Storage] Failed writing state.json:', err?.message);
    }
  }

  public getPersistedIndicator(cacheKey: string): PersistedIndicatorEntry | undefined {
    const existing = this.indicatorMemSnapshot.get(cacheKey);
    if (existing) {
      existing.updatedAtMs = Date.now();
      return existing;
    }
    return undefined;
  }

  public savePersistedIndicator(
    cacheKey: string,
    seriesKey: string,
    userId: string,
    output: SmcCalculatedOutput,
    computedAtMs: number
  ) {
    const uid = sanitizeVpsUserId(userId || 'system');
    const now = Date.now();
    // Keep only latest snapshot per (seriesKey + userId) in addition to exact key LRU cap so DB stays compact
    for (const [k, existing] of this.indicatorMemSnapshot.entries()) {
      if (k !== cacheKey && existing.seriesKey === seriesKey && existing.userId === uid) {
        this.indicatorMemSnapshot.delete(k);
        this.dirtyIndicatorKeys.delete(k);
        this.deletedIndicatorKeys.add(k);
      }
    }

    if (this.indicatorMemSnapshot.size >= MAX_PERSISTED_INDICATORS) {
      const oldestKey = this.indicatorMemSnapshot.keys().next().value;
      if (oldestKey) {
        this.indicatorMemSnapshot.delete(oldestKey);
        this.dirtyIndicatorKeys.delete(oldestKey);
        this.deletedIndicatorKeys.add(oldestKey);
      }
    }

    this.indicatorMemSnapshot.set(cacheKey, {
      cacheKey,
      seriesKey,
      userId: uid,
      output,
      computedAtMs,
      updatedAtMs: now,
    });
    this.deletedIndicatorKeys.delete(cacheKey);
    this.dirtyIndicatorKeys.add(cacheKey);

    if (!this.indicatorFlushTimer) {
      this.indicatorFlushTimer = setTimeout(() => {
        this.indicatorFlushTimer = null;
        this.flushIndicatorsSync();
      }, 15_000);
    }
  }

  public flushIndicatorsSync() {
    if (this.dirtyIndicatorKeys.size === 0 && this.deletedIndicatorKeys.size === 0) return;
    const keys = Array.from(this.dirtyIndicatorKeys);
    const deleteKeys = Array.from(this.deletedIndicatorKeys);
    this.dirtyIndicatorKeys.clear();
    this.deletedIndicatorKeys.clear();

    if (this.db) {
      this.runSqliteWrite('flushIndicatorsSync', (db) => {
        db.exec('BEGIN IMMEDIATE;');
        try {
          if (deleteKeys.length > 0) {
            const delStmt = db.prepare('DELETE FROM indicator_cache WHERE cache_key = ?');
            for (const dk of deleteKeys) {
              delStmt.run(dk);
            }
          }
          if (keys.length > 0) {
            const upsertStmt = db.prepare(
              `INSERT OR REPLACE INTO indicator_cache
               (cache_key, series_key, user_id, output_json, computed_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)`
            );
            for (const key of keys) {
              const rec = this.indicatorMemSnapshot.get(key);
              if (!rec) continue;
              upsertStmt.run(
                rec.cacheKey,
                rec.seriesKey,
                rec.userId,
                JSON.stringify(rec.output),
                rec.computedAtMs,
                rec.updatedAtMs
              );
            }
          }
          db.prepare(
            `DELETE FROM indicator_cache WHERE cache_key NOT IN (
               SELECT cache_key FROM indicator_cache ORDER BY updated_at DESC LIMIT ?
             )`
          ).run(MAX_PERSISTED_INDICATORS);
          db.exec('COMMIT;');
        } catch (err) {
          try {
            db.exec('ROLLBACK;');
          } catch {
            // ignore
          }
          throw err;
        }
      });
    } else {
      try {
        const indFile = path.join(this.dataDir, 'indicators.json');
        const list = Array.from(this.indicatorMemSnapshot.values())
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
          .slice(0, MAX_PERSISTED_INDICATORS);
        const tmp = `${indFile}.tmp.${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 });
        fs.renameSync(tmp, indFile);
      } catch {
        // ignore
      }
    }
  }

  public getMetaValue(key: string): string | null {
    if (!key) return null;
    if (this.db) {
      try {
        const row = this.db.prepare('SELECT v FROM meta_kv WHERE k = ?').get(key);
        if (row && typeof row.v === 'string') return row.v;
      } catch {
        // ignore
      }
    }
    const fallback = this.notificationSchedulerState.get(`meta:${key}`);
    return typeof fallback === 'string' ? fallback : null;
  }

  public setMetaValue(key: string, value: string): void {
    if (!key) return;
    this.notificationSchedulerState.set(`meta:${key}`, value);
    this.runSqliteWrite('setMetaValue', (db) => {
      db.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run(key, value);
    });
    if (!this.db) {
      this.scheduleNotifFallbackFlush();
    }
  }

  private normalizeNotificationPrefs(
    rawUserId: string,
    raw?: Partial<NotificationPreferences> | null
  ): NotificationPreferences {
    const uid = sanitizeVpsUserId(rawUserId);
    const p = raw || {};
    const priority: NotificationPriority = p.priority === 'normal' ? 'normal' : 'high';
    return {
      userId: uid,
      enabled: p.enabled !== false,
      signalNewAndStatus: p.signalNewAndStatus !== false,
      newsArticles: p.newsArticles !== false,
      breakingNews: p.breakingNews !== false,
      economicCalendar: p.economicCalendar !== false,
      communityReplies: p.communityReplies !== false,
      orderEntry: p.orderEntry !== false,
      orderSlTp: p.orderSlTp !== false,
      autoTrade: p.autoTrade !== false,
      vpsStatus: p.vpsStatus !== false,
      sound: p.sound !== false,
      vibration: p.vibration !== false,
      priority,
      ...(typeof p.communitySenderId === 'string' && p.communitySenderId.trim()
        ? { communitySenderId: p.communitySenderId.trim().slice(0, 80) }
        : {}),
      ...(typeof p.communityName === 'string' && p.communityName.trim()
        ? { communityName: p.communityName.trim().slice(0, 64) }
        : {}),
      updatedAtMs: typeof p.updatedAtMs === 'number' ? p.updatedAtMs : Date.now(),
    };
  }

  public getNotificationPreferences(rawUserId?: string): NotificationPreferences {
    const uid = sanitizeVpsUserId(rawUserId);
    const existing = this.notificationPrefs.get(uid);
    if (existing) return existing;
    const def = this.normalizeNotificationPrefs(uid, DEFAULT_NOTIFICATION_PREFERENCES);
    this.notificationPrefs.set(uid, def);
    return def;
  }

  public saveNotificationPreferences(
    rawUserId: string,
    patch: Partial<NotificationPreferences>
  ): NotificationPreferences {
    const uid = sanitizeVpsUserId(rawUserId);
    const current = this.getNotificationPreferences(uid);
    const merged = this.normalizeNotificationPrefs(uid, {
      ...current,
      ...patch,
      userId: uid,
      updatedAtMs: Date.now(),
    });
    this.notificationPrefs.set(uid, merged);
    const prefsJson = JSON.stringify(merged);
    this.runSqliteWrite('saveNotificationPreferences', (db) => {
      db.prepare(
        'INSERT OR REPLACE INTO notification_preferences (user_id, prefs_json, updated_at) VALUES (?, ?, ?)'
      ).run(uid, prefsJson, merged.updatedAtMs);
    });
    if (!this.db) {
      this.scheduleNotifFallbackFlush();
    }
    return merged;
  }

  public getAllNotificationPreferences(): NotificationPreferences[] {
    const out = new Map<string, NotificationPreferences>();
    for (const uid of this.getUserIds()) {
      out.set(uid, this.getNotificationPreferences(uid));
    }
    for (const [uid, pref] of this.notificationPrefs.entries()) {
      out.set(uid, pref);
    }
    for (const sub of this.pushSubscriptions.values()) {
      if (sub.active && !out.has(sub.userId)) {
        out.set(sub.userId, this.getNotificationPreferences(sub.userId));
      }
    }
    return Array.from(out.values());
  }

  public upsertPushSubscription(params: {
    userId: string;
    subscription: PushSubscriptionRecord['subscription'];
    deviceName?: string;
    userAgent?: string;
    platform?: string;
  }): PushSubscriptionRecord {
    const uid = sanitizeVpsUserId(params.userId);
    // Ensure push-subscribed users are always registered in this.users for 24/7 background signal scanning
    this.getUserState(uid);
    const endpoint = String(params.subscription.endpoint).trim();
    const now = Date.now();
    const existing = Array.from(this.pushSubscriptions.values()).find(
      (s) => s.userId === uid && s.endpoint === endpoint
    );
    const id =
      existing?.id ||
      `ps_${crypto.createHash('sha256').update(`${uid}:${endpoint}`).digest('hex').slice(0, 24)}`;

    const record: PushSubscriptionRecord = {
      id,
      userId: uid,
      endpoint,
      subscription: {
        endpoint,
        expirationTime: params.subscription.expirationTime ?? null,
        keys: {
          p256dh: String(params.subscription.keys.p256dh),
          auth: String(params.subscription.keys.auth),
        },
      },
      deviceName: String(params.deviceName || existing?.deviceName || 'Android PWA').slice(0, 80),
      userAgent: String(params.userAgent || existing?.userAgent || '').slice(0, 220),
      platform: String(params.platform || existing?.platform || 'web').slice(0, 32),
      active: true,
      failureCount: 0,
      lastError: null,
      lastSuccessAtMs: existing?.lastSuccessAtMs ?? null,
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now,
    };

    this.pushSubscriptions.set(id, record);
    this.runSqliteWrite('upsertPushSubscription', (db) => {
      db.prepare(
        `INSERT OR REPLACE INTO push_subscriptions
         (id, user_id, endpoint, subscription_json, device_name, user_agent, platform, active, failure_count, last_error, last_success_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        record.id,
        record.userId,
        record.endpoint,
        JSON.stringify(record.subscription),
        record.deviceName,
        record.userAgent,
        record.platform,
        1,
        0,
        null,
        record.lastSuccessAtMs,
        record.createdAtMs,
        record.updatedAtMs
      );
    });
    if (!this.db) {
      this.scheduleNotifFallbackFlush();
    }
    return record;
  }

  public deletePushSubscription(rawUserId: string, endpointOrId: string): boolean {
    const uid = sanitizeVpsUserId(rawUserId);
    const target = String(endpointOrId || '').trim();
    if (!target) return false;
    let removed = false;
    for (const [id, sub] of this.pushSubscriptions.entries()) {
      if (sub.userId === uid && (sub.id === target || sub.endpoint === target)) {
        this.pushSubscriptions.delete(id);
        removed = true;
      }
    }
    this.runSqliteWrite('deletePushSubscription', (db) => {
      db.prepare(
        'DELETE FROM push_subscriptions WHERE user_id = ? AND (id = ? OR endpoint = ?)'
      ).run(uid, target, target);
    });
    if (!this.db && removed) {
      this.scheduleNotifFallbackFlush();
    }
    return removed;
  }

  public getUserPushSubscriptions(rawUserId: string, activeOnly = true): PushSubscriptionRecord[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const out: PushSubscriptionRecord[] = [];
    for (const sub of this.pushSubscriptions.values()) {
      if (sub.userId !== uid) continue;
      if (activeOnly && !sub.active) continue;
      out.push(sub);
    }
    return out.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  public getAllActivePushSubscriptions(): PushSubscriptionRecord[] {
    const out: PushSubscriptionRecord[] = [];
    for (const sub of this.pushSubscriptions.values()) {
      if (!sub.active) continue;
      out.push(sub);
    }
    return out.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  public toPublicSubscription(sub: PushSubscriptionRecord): PushSubscriptionPublic {
    const ep = sub.endpoint || '';
    const preview =
      ep.length > 48 ? `${ep.slice(0, 32)}...${ep.slice(-12)}` : ep;
    const endpointHash = ep ? crypto.createHash('sha256').update(ep).digest('hex') : undefined;
    return {
      id: sub.id,
      userId: sub.userId,
      endpointPreview: preview,
      endpointHash,
      deviceName: sub.deviceName,
      platform: sub.platform,
      active: sub.active,
      failureCount: sub.failureCount,
      lastError: sub.lastError,
      lastSuccessAtMs: sub.lastSuccessAtMs,
      createdAtMs: sub.createdAtMs,
      updatedAtMs: sub.updatedAtMs,
    };
  }

  public markSubscriptionSuccess(subId: string) {
    const sub = this.pushSubscriptions.get(subId);
    if (!sub) return;
    const now = Date.now();
    sub.active = true;
    sub.failureCount = 0;
    sub.lastError = null;
    sub.lastSuccessAtMs = now;
    sub.updatedAtMs = now;
    this.runSqliteWrite('markSubscriptionSuccess', (db) => {
      db.prepare(
        'UPDATE push_subscriptions SET active = 1, failure_count = 0, last_error = NULL, last_success_at = ?, updated_at = ? WHERE id = ?'
      ).run(now, now, subId);
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
  }

  public markSubscriptionFailure(subId: string, errorMessage: string, deactivateExpired = false) {
    const sub = this.pushSubscriptions.get(subId);
    if (!sub) return;
    const now = Date.now();
    sub.failureCount += 1;
    sub.lastError = errorMessage.slice(0, 200);
    sub.updatedAtMs = now;
    if (deactivateExpired || sub.failureCount >= 12) {
      sub.active = false;
    }
    this.runSqliteWrite('markSubscriptionFailure', (db) => {
      db.prepare(
        'UPDATE push_subscriptions SET active = ?, failure_count = ?, last_error = ?, updated_at = ? WHERE id = ?'
      ).run(sub.active ? 1 : 0, sub.failureCount, sub.lastError, now, subId);
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
  }

  public cleanupInactiveExpiredSubscriptions(maxAgeMs = 14 * 86_400_000): number {
    const cutoff = Date.now() - maxAgeMs;
    let removed = 0;
    for (const [id, sub] of this.pushSubscriptions.entries()) {
      if (!sub.active && sub.updatedAtMs < cutoff) {
        this.pushSubscriptions.delete(id);
        removed += 1;
      }
    }
    this.runSqliteWrite('cleanupExpiredSubs', (db) => {
      db.prepare('DELETE FROM push_subscriptions WHERE active = 0 AND updated_at < ?').run(cutoff);
    });
    if (!this.db && removed > 0) this.scheduleNotifFallbackFlush();
    return removed;
  }

  public insertNotificationIdempotent(params: {
    eventId: string;
    userId: string;
    category: NotificationCategory;
    subType: string;
    title: string;
    body: string;
    deepLink: string;
    data?: Record<string, any>;
    timestampMs?: number;
    deliveryStatus?: NotificationDeliveryStatus;
  }): { inserted: boolean; item: NotificationItem } {
    const uid = sanitizeVpsUserId(params.userId);
    const eventId = String(params.eventId).slice(0, 160);
    const list = this.userNotifications.get(uid) || [];
    const existing = list.find((n) => n.eventId === eventId);
    if (existing) {
      return { inserted: false, item: existing };
    }

    const now = Date.now();
    const item: NotificationItem = {
      id: `ntf_${now}_${crypto.randomBytes(5).toString('hex')}`,
      eventId,
      userId: uid,
      category: params.category,
      subType: String(params.subType || 'update').slice(0, 64),
      title: String(params.title || '').slice(0, 140),
      body: String(params.body || '').slice(0, 600),
      deepLink: String(params.deepLink || '/').slice(0, 400),
      data: params.data && typeof params.data === 'object' ? params.data : {},
      timestampMs: typeof params.timestampMs === 'number' ? params.timestampMs : now,
      read: false,
      deliveryStatus: params.deliveryStatus || 'pending',
      createdAtMs: now,
    };

    let insertedInDb = true;
    if (this.db) {
      this.runSqliteWrite('insertNotificationIdempotent', (db) => {
        const res = db
          .prepare(
            `INSERT OR IGNORE INTO notifications
             (id, event_id, user_id, category, sub_type, title, body, deep_link, data_json, timestamp_ms, read, delivery_status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            item.id,
            item.eventId,
            item.userId,
            item.category,
            item.subType,
            item.title,
            item.body,
            item.deepLink,
            JSON.stringify(item.data),
            item.timestampMs,
            0,
            item.deliveryStatus,
            item.createdAtMs
          );
        if (res && Number(res.changes) === 0) {
          insertedInDb = false;
        }
      });
    }

    if (!insertedInDb) {
      if (this.db) {
        try {
          const row = this.db
            .prepare('SELECT * FROM notifications WHERE user_id = ? AND event_id = ?')
            .get(uid, eventId);
          if (row) {
            return {
              inserted: false,
              item: {
                id: String(row.id),
                eventId: String(row.event_id),
                userId: uid,
                category: (row.category || 'signal') as NotificationCategory,
                subType: String(row.sub_type || 'update'),
                title: String(row.title || ''),
                body: String(row.body || ''),
                deepLink: String(row.deep_link || '/'),
                data: JSON.parse(row.data_json || '{}'),
                timestampMs: Number(row.timestamp_ms) || now,
                read: Number(row.read) === 1,
                deliveryStatus: (row.delivery_status || 'sent') as NotificationDeliveryStatus,
                createdAtMs: Number(row.created_at) || now,
              },
            };
          }
        } catch {}
      }
      return { inserted: false, item };
    }

    const updatedList = [item, ...list].slice(0, 250);
    this.userNotifications.set(uid, updatedList);
    if (!this.db) this.scheduleNotifFallbackFlush();
    return { inserted: true, item };
  }

  public updateNotificationDeliveryStatus(
    rawUserId: string,
    notificationId: string,
    status: NotificationDeliveryStatus
  ) {
    const uid = sanitizeVpsUserId(rawUserId);
    const list = this.userNotifications.get(uid);
    if (list) {
      const target = list.find((n) => n.id === notificationId);
      if (target) target.deliveryStatus = status;
    }
    this.runSqliteWrite('updateNotificationStatus', (db) => {
      db.prepare('UPDATE notifications SET delivery_status = ? WHERE id = ? AND user_id = ?').run(
        status,
        notificationId,
        uid
      );
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
  }

  public getNotifications(
    rawUserId: string,
    options?: { category?: string; limit?: number }
  ): NotificationItem[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const list = this.userNotifications.get(uid) || [];
    const cat = options?.category;
    const filtered =
      cat && cat !== 'all' ? list.filter((n) => n.category === cat) : list;
    const limit = Math.max(1, Math.min(250, options?.limit || 100));
    return filtered.slice(0, limit);
  }

  public getUnreadNotificationCount(rawUserId: string): number {
    const uid = sanitizeVpsUserId(rawUserId);
    const list = this.userNotifications.get(uid) || [];
    let count = 0;
    for (const item of list) {
      if (!item.read) count += 1;
    }
    return count;
  }

  public markNotificationsRead(rawUserId: string, ids?: string[], all = false): number {
    const uid = sanitizeVpsUserId(rawUserId);
    const list = this.userNotifications.get(uid) || [];
    const idSet = Array.isArray(ids) ? new Set(ids.map(String)) : null;
    for (const item of list) {
      if (all || (idSet && idSet.has(item.id))) {
        item.read = true;
      }
    }
    this.runSqliteWrite('markNotificationsRead', (db) => {
      if (all) {
        db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(uid);
      } else if (idSet && idSet.size > 0) {
        const stmt = db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?');
        for (const id of idSet) {
          stmt.run(uid, id);
        }
      }
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
    return this.getUnreadNotificationCount(uid);
  }

  public clearNotifications(rawUserId: string, category?: string): number {
    const uid = sanitizeVpsUserId(rawUserId);
    const list = this.userNotifications.get(uid) || [];
    if (!category || category === 'all') {
      this.userNotifications.set(uid, []);
      this.runSqliteWrite('clearAllNotifications', (db) => {
        db.prepare('DELETE FROM notifications WHERE user_id = ?').run(uid);
      });
    } else {
      const kept = list.filter((n) => n.category !== category);
      this.userNotifications.set(uid, kept);
      this.runSqliteWrite('clearCategoryNotifications', (db) => {
        db.prepare('DELETE FROM notifications WHERE user_id = ? AND category = ?').run(uid, category);
      });
    }
    if (!this.db) this.scheduleNotifFallbackFlush();
    return this.getUnreadNotificationCount(uid);
  }

  public enqueuePushDelivery(params: {
    notificationId: string;
    eventId: string;
    userId: string;
    subscriptionId: string;
    payloadJson: string;
    maxAttempts?: number;
    nextAttemptAtMs?: number;
  }): NotificationQueueItem {
    const now = Date.now();
    const scheduledAt =
      typeof params.nextAttemptAtMs === 'number' && Number.isFinite(params.nextAttemptAtMs)
        ? Math.max(now, Math.floor(params.nextAttemptAtMs))
        : now;
    const item: NotificationQueueItem = {
      id: `nq_${now}_${crypto.randomBytes(5).toString('hex')}`,
      notificationId: params.notificationId,
      eventId: params.eventId,
      userId: sanitizeVpsUserId(params.userId),
      subscriptionId: params.subscriptionId,
      payloadJson: params.payloadJson,
      attempts: 0,
      maxAttempts: params.maxAttempts ?? 5,
      nextAttemptAtMs: scheduledAt,
      status: 'queued',
      lastError: null,
      createdAtMs: now,
      updatedAtMs: now,
    };
    this.notificationQueue.set(item.id, item);
    this.runSqliteWrite('enqueuePushDelivery', (db) => {
      db.prepare(
        `INSERT OR REPLACE INTO notification_queue
         (id, notification_id, event_id, user_id, subscription_id, payload_json, attempts, max_attempts, next_attempt_at, status, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        item.id,
        item.notificationId,
        item.eventId,
        item.userId,
        item.subscriptionId,
        item.payloadJson,
        item.attempts,
        item.maxAttempts,
        item.nextAttemptAtMs,
        item.status,
        item.lastError,
        item.createdAtMs,
        item.updatedAtMs
      );
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
    return item;
  }

  public hasPendingQueueItems(): boolean {
    if (this.notificationQueue.size === 0) return false;
    for (const item of this.notificationQueue.values()) {
      if (item.status === 'queued' || item.status === 'retrying') return true;
    }
    return false;
  }

  public getQueueSummary(rawUserId?: string): {
    queued: number;
    retrying: number;
    totalPending: number;
    nextAttemptAtMs: number | null;
  } {
    const filterUid = rawUserId ? sanitizeVpsUserId(rawUserId) : null;
    let queued = 0;
    let retrying = 0;
    let nextAttemptAtMs: number | null = null;
    for (const item of this.notificationQueue.values()) {
      if (filterUid && item.userId !== filterUid) continue;
      if (item.status === 'queued') {
        queued += 1;
      } else if (item.status === 'retrying') {
        retrying += 1;
      } else {
        continue;
      }
      if (nextAttemptAtMs === null || item.nextAttemptAtMs < nextAttemptAtMs) {
        nextAttemptAtMs = item.nextAttemptAtMs;
      }
    }
    return {
      queued,
      retrying,
      totalPending: queued + retrying,
      nextAttemptAtMs,
    };
  }

  public getDueQueueItems(nowMs = Date.now(), limit = 40): NotificationQueueItem[] {
    const due: NotificationQueueItem[] = [];
    for (const item of this.notificationQueue.values()) {
      if ((item.status === 'queued' || item.status === 'retrying') && item.nextAttemptAtMs <= nowMs) {
        due.push(item);
      }
    }
    return due.sort((a, b) => a.nextAttemptAtMs - b.nextAttemptAtMs).slice(0, limit);
  }

  public updateQueueItem(
    id: string,
    patch: Partial<Pick<NotificationQueueItem, 'attempts' | 'nextAttemptAtMs' | 'status' | 'lastError'>>
  ) {
    const item = this.notificationQueue.get(id);
    if (!item) return;
    const now = Date.now();
    Object.assign(item, patch, { updatedAtMs: now });
    if (item.status === 'sent' || item.status === 'failed' || item.status === 'expired') {
      this.notificationQueue.delete(id);
      this.runSqliteWrite('deleteFinishedQueueItem', (db) => {
        db.prepare('DELETE FROM notification_queue WHERE id = ?').run(id);
      });
    } else {
      this.runSqliteWrite('updateQueueItem', (db) => {
        db.prepare(
          'UPDATE notification_queue SET attempts = ?, next_attempt_at = ?, status = ?, last_error = ?, updated_at = ? WHERE id = ?'
        ).run(item.attempts, item.nextAttemptAtMs, item.status, item.lastError, now, id);
      });
    }
    if (!this.db) this.scheduleNotifFallbackFlush();
  }

  public getSubscriptionById(subId: string): PushSubscriptionRecord | undefined {
    return this.pushSubscriptions.get(subId);
  }

  public addDeliveryLog(log: NotificationDeliveryLog) {
    const entry: NotificationDeliveryLog = {
      ...log,
      userId: sanitizeVpsUserId(log.userId),
      errorMessage: log.errorMessage ? String(log.errorMessage).slice(0, 220) : null,
    };
    this.notificationDeliveryLogs = [entry, ...this.notificationDeliveryLogs].slice(0, 400);
    this.runSqliteWrite('addDeliveryLog', (db) => {
      db.prepare(
        `INSERT INTO notification_delivery_logs
         (notification_id, event_id, user_id, subscription_id, channel, status, attempt_count, status_code, error_message, timestamp_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        entry.notificationId,
        entry.eventId,
        entry.userId,
        entry.subscriptionId,
        entry.channel,
        entry.status,
        entry.attemptCount,
        entry.statusCode ?? null,
        entry.errorMessage ?? null,
        entry.timestampMs
      );
      db.prepare(
        `DELETE FROM notification_delivery_logs WHERE id NOT IN (
           SELECT id FROM notification_delivery_logs ORDER BY id DESC LIMIT 400
         )`
      ).run();
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
  }

  public getDeliveryLogs(rawUserId: string, limit = 80): NotificationDeliveryLog[] {
    const uid = sanitizeVpsUserId(rawUserId);
    return this.notificationDeliveryLogs
      .filter((l) => l.userId === uid)
      .slice(0, Math.max(1, Math.min(200, limit)));
  }

  public getSchedulerState<T = any>(stateKey: string): T | undefined {
    return this.notificationSchedulerState.get(stateKey) as T | undefined;
  }

  public setSchedulerState(stateKey: string, value: unknown) {
    this.notificationSchedulerState.set(stateKey, value);
    const json = JSON.stringify(value);
    const now = Date.now();
    this.runSqliteWrite('setSchedulerState', (db) => {
      db.prepare(
        'INSERT OR REPLACE INTO notification_scheduler_state (state_key, state_json, updated_at) VALUES (?, ?, ?)'
      ).run(stateKey, json, now);
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
  }

  private scheduleNotifFallbackFlush() {
    if (this.notifFallbackFlushTimer) return;
    this.notifFallbackFlushTimer = setTimeout(() => {
      this.notifFallbackFlushTimer = null;
      this.flushJsonFallbackNotifications();
    }, 500);
  }

  private flushJsonFallbackNotifications() {
    try {
      const notifFile = path.join(this.dataDir, 'notifications.json');
      const obj = {
        pushSubscriptions: Array.from(this.pushSubscriptions.values()),
        notificationPrefs: Array.from(this.notificationPrefs.values()),
        userNotifications: Object.fromEntries(this.userNotifications.entries()),
        notificationQueue: Array.from(this.notificationQueue.values()),
        notificationDeliveryLogs: this.notificationDeliveryLogs.slice(0, 400),
        notificationSchedulerState: Object.fromEntries(this.notificationSchedulerState.entries()),
        terminalAuditLogs: this.terminalAuditLogs.slice(0, 300),
      };
      const tmp = `${notifFile}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
      fs.renameSync(tmp, notifFile);
    } catch {
      // ignore
    }
  }

  private loadJsonFallbackNotifications() {
    try {
      const notifFile = path.join(this.dataDir, 'notifications.json');
      if (!fs.existsSync(notifFile)) return;
      const raw = fs.readFileSync(notifFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (Array.isArray(parsed.pushSubscriptions)) {
        for (const s of parsed.pushSubscriptions) {
          if (s?.id && s?.endpoint) this.pushSubscriptions.set(s.id, s);
        }
      }
      if (Array.isArray(parsed.notificationPrefs)) {
        for (const p of parsed.notificationPrefs) {
          if (p?.userId) this.notificationPrefs.set(p.userId, this.normalizeNotificationPrefs(p.userId, p));
        }
      }
      if (parsed.userNotifications && typeof parsed.userNotifications === 'object') {
        for (const [uid, list] of Object.entries(parsed.userNotifications)) {
          if (Array.isArray(list)) this.userNotifications.set(uid, list as NotificationItem[]);
        }
      }
      if (Array.isArray(parsed.notificationQueue)) {
        for (const q of parsed.notificationQueue) {
          if (q?.id) this.notificationQueue.set(q.id, q);
        }
      }
      if (Array.isArray(parsed.notificationDeliveryLogs)) {
        this.notificationDeliveryLogs = parsed.notificationDeliveryLogs.slice(0, 400);
      }
      if (parsed.notificationSchedulerState && typeof parsed.notificationSchedulerState === 'object') {
        for (const [k, v] of Object.entries(parsed.notificationSchedulerState)) {
          this.notificationSchedulerState.set(k, v);
        }
      }
      if (Array.isArray(parsed.terminalAuditLogs)) {
        this.terminalAuditLogs = parsed.terminalAuditLogs.slice(0, 300);
      }
    } catch {
      // ignore
    }
  }

  public recordTerminalAudit(entry: Omit<VpsTerminalAuditEvent, 'id' | 'ts'> & { ts?: number }): VpsTerminalAuditEvent {
    const record: VpsTerminalAuditEvent = {
      id: `ta_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      ts: entry.ts ?? Date.now(),
      userId: sanitizeVpsUserId(entry.userId),
      terminalId: String(entry.terminalId || '').slice(0, 64),
      event: entry.event,
      username: String(entry.username || 'root').slice(0, 40),
      remoteIp: String(entry.remoteIp || '').slice(0, 80),
      detail: String(entry.detail || '').slice(0, 240),
    };
    this.terminalAuditLogs.unshift(record);
    if (this.terminalAuditLogs.length > 300) {
      this.terminalAuditLogs.length = 300;
    }
    this.runSqliteWrite('recordTerminalAudit', (db) => {
      db.prepare(
        `INSERT OR REPLACE INTO terminal_audit_logs
         (id, ts, user_id, terminal_id, event, username, remote_ip, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        record.id,
        record.ts,
        record.userId,
        record.terminalId,
        record.event,
        record.username,
        record.remoteIp,
        record.detail
      );
      db.prepare(
        `DELETE FROM terminal_audit_logs WHERE id NOT IN (
           SELECT id FROM terminal_audit_logs ORDER BY ts DESC LIMIT 300
         )`
      ).run();
    });
    if (!this.db) this.scheduleNotifFallbackFlush();
    return record;
  }

  public getTerminalAuditLogs(rawUserId: string, limit = 50): VpsTerminalAuditEvent[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const max = Math.max(1, Math.min(200, limit));
    return this.terminalAuditLogs.filter((l) => l.userId === uid).slice(0, max);
  }

  // =========================================================================
  // UNIFIED RECONCILIATION, TICKET MAPPING, DISTRIBUTED LOCKS & PROTECTIONS
  // =========================================================================

  public upsertTicketMapping(rawUserId: string, mapping: TicketMappingRecord): void {
    const uid = sanitizeVpsUserId(rawUserId);
    const acc = String(mapping.accountId || '').trim();
    const plat: MetaTraderPlatform = mapping.platform === 'mt4' ? 'mt4' : 'mt5';
    const orderTicket = String(mapping.orderTicket || '').trim();
    const positionTicket = String(mapping.positionTicket || '').trim();
    if (!acc || !orderTicket || !positionTicket) return;

    const clean: TicketMappingRecord = {
      ...mapping,
      accountId: acc,
      platform: plat,
      orderTicket,
      positionTicket,
      updatedAtMs: mapping.updatedAtMs || Date.now(),
    };
    this.ticketMappingsMem.set(`${uid}|${acc}|${plat}|${orderTicket}`, clean);
    this.runSqliteWrite('upsertTicketMapping', (db) => {
      db.prepare(
        `INSERT INTO ticket_mappings
         (user_id, account_id, platform, order_ticket, position_ticket, deal_ticket, signal_id, strategy_id, indicator_key, comment, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, account_id, platform, order_ticket) DO UPDATE SET
           position_ticket = excluded.position_ticket,
           deal_ticket = COALESCE(excluded.deal_ticket, ticket_mappings.deal_ticket),
           signal_id = COALESCE(excluded.signal_id, ticket_mappings.signal_id),
           strategy_id = COALESCE(excluded.strategy_id, ticket_mappings.strategy_id),
           indicator_key = COALESCE(excluded.indicator_key, ticket_mappings.indicator_key),
           comment = CASE WHEN excluded.comment <> '' THEN excluded.comment ELSE ticket_mappings.comment END,
           updated_at_ms = excluded.updated_at_ms`
      ).run(
        uid,
        acc,
        plat,
        orderTicket,
        positionTicket,
        clean.dealTicket ?? null,
        clean.signalId ?? null,
        clean.strategyId ?? null,
        clean.indicatorKey ?? null,
        clean.comment ?? '',
        clean.updatedAtMs
      );
    });
  }

  public getTicketMappings(
    rawUserId: string,
    accountId?: string,
    platform?: MetaTraderPlatform
  ): TicketMappingRecord[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const prefix = `${uid}|`;
    const results: TicketMappingRecord[] = [];
    for (const [k, v] of this.ticketMappingsMem.entries()) {
      if (!k.startsWith(prefix)) continue;
      if (accountId && v.accountId !== String(accountId).trim()) continue;
      if (platform && v.platform !== platform) continue;
      results.push(v);
    }
    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  public upsertReconciledPositions(
    rawUserId: string,
    accountId: string,
    platform: MetaTraderPlatform,
    openPositions: ReconciledPosition[],
    syncAtMs: number = Date.now()
  ): { closedCount: number } {
    const uid = sanitizeVpsUserId(rawUserId);
    const acc = String(accountId || '').trim();
    const plat: MetaTraderPlatform = platform === 'mt4' ? 'mt4' : 'mt5';
    if (!acc) return { closedCount: 0 };

    const activeTicketSet = new Set(
      openPositions
        .filter((p) => p.positionStatus === 'open')
        .map((p) => String(p.positionTicket).trim())
        .filter(Boolean)
    );

    let closedCount = 0;
    const prefix = `${uid}|${acc}|${plat}|`;
    const newlyClosed: ReconciledPosition[] = [];

    for (const [k, existing] of this.reconciledPositionsMem.entries()) {
      if (!k.startsWith(prefix)) continue;
      if (existing.positionStatus === 'open' && !activeTicketSet.has(existing.positionTicket)) {
        const closedCopy: ReconciledPosition = {
          ...existing,
          positionStatus: 'closed',
          closeTime: existing.closeTime || new Date(syncAtMs).toISOString(),
          lastSyncAtMs: syncAtMs,
        };
        this.reconciledPositionsMem.set(k, closedCopy);
        newlyClosed.push(closedCopy);
        closedCount += 1;
      }
    }

    for (const pos of openPositions) {
      const posTicket = String(pos.positionTicket || pos.ticket || '').trim();
      if (!posTicket) continue;
      const memKey = `${prefix}${posTicket}`;
      const clean: ReconciledPosition = {
        ...pos,
        positionTicket: posTicket,
        ticket: posTicket,
        accountId: acc,
        platform: plat,
        lastSyncAtMs: syncAtMs,
      };
      this.reconciledPositionsMem.set(memKey, clean);
      if (clean.orderTicket && clean.orderTicket !== posTicket) {
        this.upsertTicketMapping(uid, {
          accountId: acc,
          platform: plat,
          orderTicket: clean.orderTicket,
          positionTicket: posTicket,
          dealTicket: clean.dealTicket,
          signalId: clean.signalId,
          strategyId: clean.strategyId,
          indicatorKey: clean.indicatorKey,
          comment: clean.comment,
          updatedAtMs: syncAtMs,
        });
      }
    }

    this.runSqliteWrite('upsertReconciledPositions', (db) => {
      db.exec('BEGIN IMMEDIATE;');
      try {
        const upsertStmt = db.prepare(
          `INSERT INTO reconciled_positions
           (user_id, account_id, broker, platform, position_ticket, order_ticket, deal_ticket,
            strategy_id, indicator_key, signal_id, symbol, direction, lot, entry_price, current_price,
            sl, tp, floating_profit, commission, swap, net_profit, position_status, ownership,
            ownership_source, vps_ownership, comment, is_duplicate, open_time, close_time,
            last_sync_at_ms, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, account_id, platform, position_ticket) DO UPDATE SET
             broker = CASE WHEN excluded.broker <> '' THEN excluded.broker ELSE reconciled_positions.broker END,
             order_ticket = COALESCE(excluded.order_ticket, reconciled_positions.order_ticket),
             deal_ticket = COALESCE(excluded.deal_ticket, reconciled_positions.deal_ticket),
             strategy_id = COALESCE(excluded.strategy_id, reconciled_positions.strategy_id),
             indicator_key = COALESCE(excluded.indicator_key, reconciled_positions.indicator_key),
             signal_id = COALESCE(excluded.signal_id, reconciled_positions.signal_id),
             symbol = excluded.symbol,
             direction = excluded.direction,
             lot = excluded.lot,
             entry_price = excluded.entry_price,
             current_price = excluded.current_price,
             sl = excluded.sl,
             tp = excluded.tp,
             floating_profit = excluded.floating_profit,
             commission = excluded.commission,
             swap = excluded.swap,
             net_profit = excluded.net_profit,
             position_status = excluded.position_status,
             ownership = excluded.ownership,
             ownership_source = excluded.ownership_source,
             vps_ownership = excluded.vps_ownership,
             comment = CASE WHEN excluded.comment <> '' THEN excluded.comment ELSE reconciled_positions.comment END,
             is_duplicate = excluded.is_duplicate,
             open_time = COALESCE(excluded.open_time, reconciled_positions.open_time),
             close_time = COALESCE(excluded.close_time, reconciled_positions.close_time),
             last_sync_at_ms = excluded.last_sync_at_ms,
             updated_at_ms = excluded.updated_at_ms`
        );

        for (const pos of [...openPositions, ...newlyClosed]) {
          const posTicket = String(pos.positionTicket || pos.ticket || '').trim();
          if (!posTicket) continue;
          upsertStmt.run(
            uid,
            acc,
            pos.broker || '',
            plat,
            posTicket,
            pos.orderTicket ?? null,
            pos.dealTicket ?? null,
            pos.strategyId ?? null,
            pos.indicatorKey ?? null,
            pos.signalId ?? null,
            pos.symbol,
            pos.direction,
            pos.lot,
            pos.entryPrice,
            pos.currentPrice,
            pos.sl,
            pos.tp,
            pos.floatingProfit,
            pos.commission,
            pos.swap,
            pos.netProfit,
            pos.positionStatus,
            pos.ownership,
            pos.ownershipSource,
            pos.vpsOwnership ? 1 : 0,
            pos.comment || '',
            pos.isDuplicate ? 1 : 0,
            pos.openTime || '',
            pos.closeTime || '',
            syncAtMs,
            syncAtMs,
            syncAtMs
          );
        }
        db.exec('COMMIT;');
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {}
        throw err;
      }
    });

    return { closedCount };
  }

  public getReconciledPositions(
    rawUserId: string,
    opts?: { accountId?: string; platform?: MetaTraderPlatform; status?: 'open' | 'closed' | 'all' }
  ): ReconciledPosition[] {
    const uid = sanitizeVpsUserId(rawUserId);
    const prefix = `${uid}|`;
    const statusFilter = opts?.status || 'all';
    const out: ReconciledPosition[] = [];
    for (const [k, pos] of this.reconciledPositionsMem.entries()) {
      if (!k.startsWith(prefix)) continue;
      if (opts?.accountId && pos.accountId !== String(opts.accountId).trim()) continue;
      if (opts?.platform && pos.platform !== opts.platform) continue;
      if (statusFilter !== 'all' && pos.positionStatus !== statusFilter) continue;
      out.push(pos);
    }
    return out.sort((a, b) => b.lastSyncAtMs - a.lastSyncAtMs);
  }

  public acquireExecutionLock(params: {
    accountId: string;
    platform: MetaTraderPlatform;
    scope: string;
    ownerKind: 'vps' | 'browser';
    ownerId: string;
    ttlMs?: number;
    reconciledAfterReconnect?: boolean;
    forceTakeover?: boolean;
  }): {
    acquired: boolean;
    lock: {
      lockKey: string;
      ownerKind: 'vps' | 'browser';
      ownerId: string;
      fencingToken: number;
      heartbeatAtMs: number;
      expiresAtMs: number;
      reconciledAfterReconnect: boolean;
    };
  } {
    const acc = String(params.accountId || '').trim() || 'default';
    const plat: MetaTraderPlatform = params.platform === 'mt4' ? 'mt4' : 'mt5';
    const scope = String(params.scope || 'auto_protection').trim();
    const lockKey = `${acc}|${plat}|${scope}`;
    const now = Date.now();
    const ttlMs = Math.max(5_000, Math.min(120_000, params.ttlMs ?? 30_000));
    const existing = this.executionLocksMem.get(lockKey);

    const isSameOwner = existing && existing.ownerId === params.ownerId && existing.ownerKind === params.ownerKind;
    const isExpired = !existing || existing.expiresAtMs <= now;
    // VPS authority has precedence if forceTakeover OR expired OR already owner
    const canAcquire = Boolean(isSameOwner || isExpired || params.forceTakeover);

    if (!canAcquire && existing) {
      return {
        acquired: false,
        lock: {
          lockKey,
          ownerKind: existing.ownerKind,
          ownerId: existing.ownerId,
          fencingToken: existing.fencingToken,
          heartbeatAtMs: existing.heartbeatAtMs,
          expiresAtMs: existing.expiresAtMs,
          reconciledAfterReconnect: existing.reconciledAfterReconnect,
        },
      };
    }

    const nextToken = (existing?.fencingToken ?? 0) + (isSameOwner ? 0 : 1);
    const nextRec = {
      lockKey,
      accountId: acc,
      platform: plat,
      scope,
      ownerKind: params.ownerKind,
      ownerId: params.ownerId,
      heartbeatAtMs: now,
      expiresAtMs: now + ttlMs,
      fencingToken: nextToken,
      reconciledAfterReconnect:
        params.reconciledAfterReconnect ??
        (isSameOwner ? existing?.reconciledAfterReconnect ?? true : true),
    };
    this.executionLocksMem.set(lockKey, nextRec);

    this.runSqliteWrite('acquireExecutionLock', (db) => {
      db.prepare(
        `INSERT OR REPLACE INTO execution_locks
         (lock_key, account_id, platform, scope, owner_kind, owner_id, heartbeat_at_ms, expires_at_ms, fencing_token, reconciled_after_reconnect)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        lockKey,
        acc,
        plat,
        scope,
        nextRec.ownerKind,
        nextRec.ownerId,
        nextRec.heartbeatAtMs,
        nextRec.expiresAtMs,
        nextRec.fencingToken,
        nextRec.reconciledAfterReconnect ? 1 : 0
      );
    });

    return {
      acquired: true,
      lock: {
        lockKey,
        ownerKind: nextRec.ownerKind,
        ownerId: nextRec.ownerId,
        fencingToken: nextRec.fencingToken,
        heartbeatAtMs: nextRec.heartbeatAtMs,
        expiresAtMs: nextRec.expiresAtMs,
        reconciledAfterReconnect: nextRec.reconciledAfterReconnect,
      },
    };
  }

  public getExecutionLock(accountId: string, platform: MetaTraderPlatform, scope: string = 'auto_protection') {
    const acc = String(accountId || '').trim() || 'default';
    const plat: MetaTraderPlatform = platform === 'mt4' ? 'mt4' : 'mt5';
    const lockKey = `${acc}|${plat}|${scope}`;
    return this.executionLocksMem.get(lockKey) ?? null;
  }

  public releaseExecutionLock(accountId: string, platform: MetaTraderPlatform, scope: string, ownerId?: string): boolean {
    const acc = String(accountId || '').trim() || 'default';
    const plat: MetaTraderPlatform = platform === 'mt4' ? 'mt4' : 'mt5';
    const lockKey = `${acc}|${plat}|${scope}`;
    const existing = this.executionLocksMem.get(lockKey);
    if (!existing) return false;
    if (ownerId && existing.ownerId !== ownerId) return false;
    this.executionLocksMem.delete(lockKey);
    this.runSqliteWrite('releaseExecutionLock', (db) => {
      db.prepare('DELETE FROM execution_locks WHERE lock_key = ?').run(lockKey);
    });
    return true;
  }

  public recordProtectionExecution(rawUserId: string, entry: ProtectionExecutionHistoryEntry): void {
    const uid = sanitizeVpsUserId(rawUserId);
    this.protectionExecutionsMem.set(entry.idempotencyKey, entry);
    if (this.protectionExecutionsMem.size > 400) {
      const oldest = this.protectionExecutionsMem.keys().next().value;
      if (oldest) this.protectionExecutionsMem.delete(oldest);
    }
    this.runSqliteWrite('recordProtectionExecution', (db) => {
      db.prepare(
        `INSERT OR REPLACE INTO protection_executions
         (idempotency_key, user_id, account_id, protection_type, strategy_key, symbol, ticket_list_json,
          status, verified_closed_json, failed_tickets_json, total_pips, total_money, note, created_at_ms, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        entry.idempotencyKey,
        uid,
        entry.accountId,
        entry.protectionType,
        entry.strategyKey ?? null,
        entry.symbol ?? null,
        JSON.stringify(entry.ticketList || []),
        entry.status,
        JSON.stringify(entry.verifiedClosedTickets || []),
        JSON.stringify(entry.failedTickets || []),
        entry.totalPips ?? null,
        entry.totalMoney ?? null,
        entry.note ?? null,
        entry.createdAtMs,
        entry.verifiedAtMs ?? null
      );
    });
  }

  public hasProtectionExecution(idempotencyKey: string, cooldownMs: number = 60_000): boolean {
    const existing = this.protectionExecutionsMem.get(idempotencyKey);
    if (!existing) return false;
    if (existing.status === 'verified_closed') return true;
    return Date.now() - existing.createdAtMs < cooldownMs;
  }

  public getProtectionExecutions(accountId?: string, limit: number = 40): ProtectionExecutionHistoryEntry[] {
    const acc = accountId ? String(accountId).trim() : '';
    const out: ProtectionExecutionHistoryEntry[] = [];
    for (const item of this.protectionExecutionsMem.values()) {
      if (acc && item.accountId !== acc) continue;
      out.push(item);
    }
    return out.sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, Math.max(1, limit));
  }

  public flushAllAndClose() {
    if (this.candleFlushTimer) {
      clearTimeout(this.candleFlushTimer);
      this.candleFlushTimer = null;
    }
    if (this.indicatorFlushTimer) {
      clearTimeout(this.indicatorFlushTimer);
      this.indicatorFlushTimer = null;
    }
    if (this.stateFlushTimer) {
      clearTimeout(this.stateFlushTimer);
      this.stateFlushTimer = null;
    }
    if (this.notifFallbackFlushTimer) {
      clearTimeout(this.notifFallbackFlushTimer);
      this.notifFallbackFlushTimer = null;
    }
    this.flushCandlesSync();
    this.flushIndicatorsSync();
    this.flushStateJsonSync();
    if (!this.db) {
      this.flushJsonFallbackSignals();
      this.flushJsonFallbackNotifications();
      this.flushJsonFallbackOrderIntentsSync();
    }
    try {
      this.db?.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore
    }
    try {
      this.db?.close();
    } catch {
      // ignore
    }
    this.db = null;
  }
}
