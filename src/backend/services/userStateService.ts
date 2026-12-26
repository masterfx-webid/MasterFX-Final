import type { Env } from '../types';
import { getNodeBuiltin, isNodeRuntime } from '../utils';
import { loadFallbackState, runMysqlOperation, saveFallbackState } from '../db/mysqlClient';

const MAX_TOTAL_STATE_BYTES = 3_500_000; // 3.5 MB safe budget (MySQL MEDIUMTEXT = 16MB, Express = 6MB)
const MAX_STATE_KEYS = 400;
const MAX_KEY_LENGTH = 120;
const MAX_SINGLE_VALUE_BYTES = 1_000_000;
const SCHEMA_VERSION = 2;
const GCM_TAG_BYTES = 16;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Non-prefix user preference/setting keys that MUST persist per account across devices
const EXACT_ALLOWED_KEYS = new Set<string>([
  'smc_mtf_settings',
  'market_news_lang_pref',
  'market_news_region_pref',
]);

const BLOCKED_KEY_EXACT = new Set<string>([
  'mfx_session',
  'masterfx_social_links',
  'masterfx_ai_catalog_v2',
  'masterfx_prexzy_event_ai_cache_v1',
  'masterfx_tv_working_channels_v3',
  'masterfx_tv_dead_channels_v3',
  'masterfx_last_biquote_usdidr_v1',
  'masterfx_pwa_installed',
  'masterfx_pwa_modal_dismissed',
  'masterfx_push_meta',
  'mfx_bridge_late_sync_reloaded',
  '__mfx_last_synced_uid',
]);

const BLOCKED_KEY_PREFIXES = [
  'masterfx_community_msgs_',
  'masterfx_journal_cache_symbols',
  'market_news_cache_',
  'economic_calendar_events_',
  'mfx_article_image_',
  'biquote_',
  'mfx_host_bridge',
  'masterfx_server_iframe_',
  'masterfx_candles_',
];

// Lower priority = synced & preserved FIRST when enforcing total byte budget
function getStateKeyPriority(key: string): number {
  if (
    key === 'smc_mtf_settings' ||
    key === 'masterfx_settings' ||
    key === 'masterfx_app_theme' ||
    key === 'masterfx_user_preferences' ||
    key === 'masterfx_ai_engine_pref_v1' ||
    key === 'masterfx_voice_playback_rate' ||
    key === 'masterfx_symbol_id' ||
    key === 'masterfx_last_symbol_info_v1' ||
    key === 'masterfx_granularity' ||
    key === 'masterfx_active_nav_tab_v1' ||
    key === 'masterfx_trading_mode_v1' ||
    key === 'market_news_lang_pref' ||
    key === 'market_news_region_pref' ||
    key === 'masterfx_calendar_impact_filter_v1' ||
    key === 'mfx_signal_view_settings_v2' ||
    key === 'masterfx_autosignal_indicator_config_v7' ||
    key === 'masterfx_autosignal_indicator_edit_at_v1' ||
    key === 'masterfx_autosignal_sl_tp_config_v7' ||
    key === 'masterfx_autosignal_sl_tp_pair_scope_v1' ||
    key === 'masterfx_autosignal_symbols_v1' ||
    key === 'mfx_mt_autotrade_config_v1' ||
    key === 'mfx_vps_autotrade_profile_v1' ||
    key === 'mfx_vps_saved_profiles_v1' ||
    key === 'mfx_vps_client_config_seq_v1' ||
    key === 'mfx_user_id_v1' ||
    key === 'masterfx_journal_session' ||
    key === 'masterfx_journal_auth_v1' ||
    key === 'masterfx_journal_saved_accounts' ||
    key === 'masterfx_mt5_session_v1' ||
    key === 'masterfx_mt5_auth_v1' ||
    key === 'masterfx_mt5_saved_accounts_v1' ||
    key === 'masterfx_ai_saved_accounts_v1' ||
    key === 'mfx_vps_user_id_v1' ||
    key === 'masterfx_community_active_tab_v1'
  ) {
    return 0; // Critical settings & account connections
  }
  if (
    key.startsWith('masterfx_ai_chat_') ||
    key.startsWith('master_scalping_ai_chat_') ||
    key.startsWith('masterfx_ai_mindmap_') ||
    key === 'masterfx_ai_masterfx_usage_v1' ||
    key === 'mfx_mt_autotrade_records_v1' ||
    key === 'masterfx_backtest_account_v1' ||
    key.startsWith('masterfx_drawing_') ||
    key.startsWith('masterfx_pen_') ||
    key === 'masterfx_custom_swatches_v1' ||
    key === 'masterfx_favorite_drawing_bar_pos_v1' ||
    key === 'masterfx_show_favorite_tools_on_chart_v1' ||
    key === 'masterfx_favorite_drawing_bar_orient_v1' ||
    key === 'masterfx_stay_in_drawing_mode' ||
    key === 'masterfx_tv_active_channel_id' ||
    key === 'masterfx_news_active_day'
  ) {
    return 1; // Important user history, drawings, AI chats, robot logs, backtest
  }
  if (
    key === 'masterfx_autosignals_cache_v3' ||
    key.startsWith('masterfx_journal_cache_summary') ||
    key.startsWith('masterfx_journal_cache_trades')
  ) {
    return 3; // Large reconstructible history caches (synced only if budget allows)
  }
  return 2;
}

export function isAllowedUserStateKey(rawKey: string): boolean {
  const key = rawKey.trim();
  if (!key || key.length > MAX_KEY_LENGTH) return false;
  if (BLOCKED_KEY_EXACT.has(key)) return false;
  if (BLOCKED_KEY_PREFIXES.some((p) => key.startsWith(p))) return false;
  if (EXACT_ALLOWED_KEYS.has(key)) return true;
  return (
    key.startsWith('masterfx_') ||
    key.startsWith('master_scalping_') ||
    key.startsWith('mfx_')
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

const STATE_MASTER_KEY_DB_KEY = 'mfx_user_state_master_key_v1';
const STATE_MASTER_KEY_KV_KEY = 'mfx:user_state:master_key:v1';
const LEGACY_VPS_SHOP_KEY_DB_KEY = 'vps_shop_enc_key_v1';
const SECRET_ENV_NAMES = [
  'VPS_CREDENTIAL_SECRET',
  'AUTH_SESSION_SECRET',
  'AI_SESSION_SECRET',
  'JOURNAL_SESSION_SECRET',
  'DEATCODE_SESSION_SECRET',
] as const;

let cachedDbMasterKey: Uint8Array | null = null;
let cachedLegacyVpsKey: Uint8Array | null = null;
let cachedNodeFileKey: Uint8Array | null = null;
let cachedVolatileKey: Uint8Array | null = null;
let warnedMissingSecret = false;

function getStateKv(env?: Env) {
  return env?.AUTH_KV || env?.PAYQRIS_KV || env?.COMMUNITY_KV || null;
}

function parsePersistedKeyValue(raw: unknown): Uint8Array | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return hexToBytes(trimmed);
  try {
    const parsed = JSON.parse(trimmed);
    const val = typeof parsed?.key === 'string' ? parsed.key.trim() : '';
    if (/^[0-9a-f]{64}$/i.test(val)) return hexToBytes(val);
    if (val) {
      const b = base64ToBytes(val);
      if (b.length === 32) return b;
    }
  } catch {
    try {
      const b = base64ToBytes(trimmed);
      if (b.length === 32) return b;
    } catch {
      return null;
    }
  }
  return null;
}

async function deriveEnvKeyBytes(secret: string): Promise<Uint8Array> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    toArrayBuffer(textEncoder.encode(`mfx-user-state:${secret.trim()}`))
  );
  return new Uint8Array(digest);
}

async function getAllConfiguredEnvSecretValues(env?: Env): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (v: unknown) => {
    if (typeof v !== 'string') return;
    const t = v.trim();
    if (t.length >= 16 && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  };
  for (const name of SECRET_ENV_NAMES) {
    push(env?.[name]);
  }
  if (typeof process !== 'undefined' && process.env) {
    for (const name of SECRET_ENV_NAMES) {
      push(process.env[name]);
    }
  }
  return out;
}

async function loadNodeFileKey(): Promise<Uint8Array | null> {
  if (cachedNodeFileKey) return cachedNodeFileKey;
  if (!isNodeRuntime()) return null;
  try {
    const fs = await getNodeBuiltin('fs');
    const path = await getNodeBuiltin('path');
    if (!fs || !path) return null;
    const dataDir = path.join(process.cwd(), 'data');
    const keyFile = path.join(dataDir, '.state-master.key');
    if (fs.existsSync(keyFile)) {
      const parsed = parsePersistedKeyValue(String(fs.readFileSync(keyFile, 'utf8')));
      if (parsed) {
        cachedNodeFileKey = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore FS errors
  }
  return null;
}

async function persistNodeFileKey(keyBytes: Uint8Array): Promise<void> {
  if (!isNodeRuntime()) return;
  try {
    const fs = await getNodeBuiltin('fs');
    const path = await getNodeBuiltin('path');
    if (!fs || !path) return;
    const dataDir = path.join(process.cwd(), 'data');
    const keyFile = path.join(dataDir, '.state-master.key');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
    if (!fs.existsSync(keyFile)) {
      const tmp = `${keyFile}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, bytesToHex(keyBytes), { mode: 0o600 });
      fs.renameSync(tmp, keyFile);
    }
    cachedNodeFileKey = keyBytes;
  } catch {
    // ignore FS errors
  }
}

async function ensurePersistentDbMasterKey(env?: Env, pool?: any): Promise<Uint8Array | null> {
  if (cachedDbMasterKey) return cachedDbMasterKey;

  const kv = getStateKv(env);

  // 1. Try reading directly from MySQL (using active pool if provided)
  const readFromPool = async (p: any): Promise<Uint8Array | null> => {
    const [rows] = await p.execute(
      `SELECT setting_key, setting_value FROM mfx_app_settings WHERE setting_key IN (?, ?)`,
      [STATE_MASTER_KEY_DB_KEY, LEGACY_VPS_SHOP_KEY_DB_KEY]
    );
    let mainKey: Uint8Array | null = null;
    if (Array.isArray(rows)) {
      for (const r of rows as Array<Record<string, any>>) {
        const sk = String(r.setting_key || '');
        const parsed = parsePersistedKeyValue(r.setting_value);
        if (!parsed) continue;
        if (sk === STATE_MASTER_KEY_DB_KEY) mainKey = parsed;
        if (sk === LEGACY_VPS_SHOP_KEY_DB_KEY) cachedLegacyVpsKey = parsed;
      }
    }
    return mainKey;
  };

  try {
    if (pool) {
      const existing = await readFromPool(pool);
      if (existing) {
        cachedDbMasterKey = existing;
        return existing;
      }
    } else {
      const dbRead = await runMysqlOperation<Uint8Array | null>(env, readFromPool);
      if (dbRead.usedMysql && dbRead.value) {
        cachedDbMasterKey = dbRead.value;
        return dbRead.value;
      }
    }
  } catch {
    // fall through to KV / Node file
  }

  // 2. Try KV cache (Workers)
  if (kv) {
    try {
      const kvVal = await kv.get(STATE_MASTER_KEY_KV_KEY, 'text');
      const parsed = parsePersistedKeyValue(kvVal);
      if (parsed) {
        cachedDbMasterKey = parsed;
        return parsed;
      }
    } catch {
      // ignore KV read failure
    }
  }

  // 3. Seed from existing Node file key if present, else generate once and persist atomically
  const existingNodeKey = await loadNodeFileKey();
  const seedKey = existingNodeKey || globalThis.crypto.getRandomValues(new Uint8Array(32));
  const payload = JSON.stringify({
    key: bytesToHex(seedKey),
    createdAt: new Date().toISOString(),
  });

  const writeToPool = async (p: any): Promise<Uint8Array | null> => {
    await p.execute(
      `INSERT IGNORE INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
       VALUES (?, ?, 'system', UTC_TIMESTAMP(3))`,
      [STATE_MASTER_KEY_DB_KEY, payload]
    );
    const [rows] = await p.execute(
      `SELECT setting_value FROM mfx_app_settings WHERE setting_key = ? LIMIT 1`,
      [STATE_MASTER_KEY_DB_KEY]
    );
    if (Array.isArray(rows) && rows[0]) {
      return parsePersistedKeyValue((rows[0] as Record<string, any>).setting_value);
    }
    return null;
  };

  try {
    const persisted = pool
      ? await writeToPool(pool)
      : await runMysqlOperation<Uint8Array | null>(env, writeToPool).then((r) => (r.usedMysql ? r.value : null));
    if (persisted) {
      cachedDbMasterKey = persisted;
      if (kv) {
        await kv.put(STATE_MASTER_KEY_KV_KEY, bytesToHex(persisted)).catch(() => {});
      }
      return persisted;
    }
  } catch {
    // continue to KV / Node file
  }

  if (kv) {
    try {
      await kv.put(STATE_MASTER_KEY_KV_KEY, bytesToHex(seedKey));
      cachedDbMasterKey = seedKey;
      return seedKey;
    } catch {
      // ignore KV write failure
    }
  }

  if (isNodeRuntime()) {
    await persistNodeFileKey(seedKey);
    if (cachedNodeFileKey) {
      cachedDbMasterKey = cachedNodeFileKey;
      return cachedNodeFileKey;
    }
  }

  return null;
}

async function resolvePrimaryRawKeyBytes(env?: Env, pool?: any): Promise<Uint8Array> {
  const secrets = await getAllConfiguredEnvSecretValues(env);
  if (secrets.length > 0) {
    return deriveEnvKeyBytes(secrets[0]);
  }
  const dbKey = await ensurePersistentDbMasterKey(env, pool);
  if (dbKey) return dbKey;

  const nodeKey = await loadNodeFileKey();
  if (nodeKey) return nodeKey;

  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      '[UserState] AUTH_SESSION_SECRET / VPS_CREDENTIAL_SECRET belum diset & penyimpanan master key persisten tidak tersedia.'
    );
  }
  if (!cachedVolatileKey) {
    cachedVolatileKey = globalThis.crypto.getRandomValues(new Uint8Array(32));
  }
  return cachedVolatileKey;
}

async function resolveCandidateRawKeys(env?: Env, pool?: any): Promise<Uint8Array[]> {
  const candidates: Uint8Array[] = [];
  const seen = new Set<string>();
  const push = (bytes: Uint8Array | null) => {
    if (!bytes || bytes.length !== 32) return;
    const h = bytesToHex(bytes);
    if (!seen.has(h)) {
      seen.add(h);
      candidates.push(bytes);
    }
  };

  // 1. All configured env secrets (survives priority changes & secret additions)
  const secrets = await getAllConfiguredEnvSecretValues(env);
  for (const s of secrets) {
    push(await deriveEnvKeyBytes(s));
  }

  // 2. Persistent DB / KV master key (survives Cloudflare Workers deploys & isolate restarts)
  push(await ensurePersistentDbMasterKey(env, pool));

  // 3. Legacy Node file key & legacy VPS Shop shared master key
  push(await loadNodeFileKey());
  push(cachedLegacyVpsKey);
  push(cachedVolatileKey);

  return candidates;
}

async function importAesKey(rawKey: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

async function encryptStateMap(
  stateMap: Record<string, string>,
  env?: Env,
  pool?: any
): Promise<string> {
  const rawKey = await resolvePrimaryRawKeyBytes(env, pool);
  const cryptoKey = await importAesKey(rawKey, ['encrypt']);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = textEncoder.encode(JSON.stringify(stateMap));
  const encryptedBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: GCM_TAG_BYTES * 8 },
    cryptoKey,
    toArrayBuffer(plaintext)
  );
  const combined = new Uint8Array(encryptedBuf);
  const cipherBytes = combined.subarray(0, combined.length - GCM_TAG_BYTES);
  const tagBytes = combined.subarray(combined.length - GCM_TAG_BYTES);
  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    iv: bytesToBase64(iv),
    tag: bytesToBase64(tagBytes),
    data: bytesToBase64(cipherBytes),
  };
  return JSON.stringify(envelope);
}

async function decryptStateMap(
  ciphertext: string,
  env?: Env,
  pool?: any
): Promise<{ state: Record<string, string>; decryptError: boolean; usedFallbackKey?: boolean }> {
  if (!ciphertext || typeof ciphertext !== 'string') {
    return { state: {}, decryptError: false };
  }
  try {
    const parsed = JSON.parse(ciphertext);
    if (!parsed || typeof parsed !== 'object') {
      return { state: {}, decryptError: false };
    }

    // Support encrypted envelope (100% compatible with both Node node:crypto and Web Crypto AES-256-GCM)
    if (parsed.alg === 'aes-256-gcm' && parsed.iv && parsed.tag && parsed.data) {
      const candidates = await resolveCandidateRawKeys(env, pool);
      const iv = base64ToBytes(String(parsed.iv));
      const cipherBytes = base64ToBytes(String(parsed.data));
      const tagBytes = base64ToBytes(String(parsed.tag));
      const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
      combined.set(cipherBytes, 0);
      combined.set(tagBytes, cipherBytes.length);

      for (let i = 0; i < candidates.length; i++) {
        try {
          const cryptoKey = await importAesKey(candidates[i], ['decrypt']);
          const decryptedBuf = await globalThis.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: GCM_TAG_BYTES * 8 },
            cryptoKey,
            toArrayBuffer(combined)
          );
          const obj = JSON.parse(textDecoder.decode(new Uint8Array(decryptedBuf)));
          return {
            state: sanitizeIncomingStateMap(obj).state,
            decryptError: false,
            usedFallbackKey: i > 0,
          };
        } catch {
          // Try next candidate key
        }
      }

      console.error('[UserState] Failed to decrypt stored user state envelope with all candidate keys.');
      return { state: {}, decryptError: true };
    }

    // Legacy unencrypted object safety fallback
    return { state: sanitizeIncomingStateMap(parsed).state, decryptError: false };
  } catch (err) {
    console.error('[UserState] Failed to parse stored user state envelope:', err);
    return { state: {}, decryptError: true };
  }
}

export function sanitizeIncomingStateMap(raw: unknown): {
  state: Record<string, string>;
  totalBytes: number;
} {
  const out: Record<string, string> = {};
  let totalBytes = 0;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { state: out, totalBytes };
  }

  // Sort by priority so critical settings & history are NEVER crowded out by large caches
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([rawKey, rawVal]) => isAllowedUserStateKey(rawKey) && typeof rawVal === 'string')
    .sort(([a], [b]) => {
      const pa = getStateKeyPriority(a);
      const pb = getStateKeyPriority(b);
      if (pa !== pb) return pa - pb;
      return a.localeCompare(b);
    });

  let count = 0;
  for (const [rawKey, rawVal] of entries) {
    if (count >= MAX_STATE_KEYS) break;
    const strVal = rawVal as string;
    const byteLen = textEncoder.encode(strVal).byteLength;
    if (byteLen > MAX_SINGLE_VALUE_BYTES) continue;
    if (totalBytes + byteLen > MAX_TOTAL_STATE_BYTES) continue;
    out[rawKey] = strVal;
    totalBytes += byteLen;
    count += 1;
  }

  return { state: out, totalBytes };
}

function toIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    return s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface UserStateRecord {
  state: Record<string, string>;
  version: number;
  updatedAt: string | null;
  dbEngine: 'mysql' | 'local-fallback';
  decryptError?: boolean;
}

// Per-user async write queue prevents concurrent PUT /api/user/state requests from overwriting each other
const userSaveQueues = new Map<string, Promise<unknown>>();

function withUserWriteLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const prev = userSaveQueues.get(userId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const tracked = next.catch(() => undefined).finally(() => {
    if (userSaveQueues.get(userId) === tracked) {
      userSaveQueues.delete(userId);
    }
  });
  userSaveQueues.set(userId, tracked);
  return next;
}

export async function getUserState(env: Env | undefined, userId: string): Promise<UserStateRecord> {
  const dbRes = await runMysqlOperation<UserStateRecord>(env, async (pool) => {
    const [rows] = await pool.execute(
      `SELECT state_ciphertext, state_version, updated_at
       FROM mfx_user_state
       WHERE user_id = ? LIMIT 1`,
      [userId]
    );
    if (Array.isArray(rows) && rows[0]) {
      const row = rows[0] as Record<string, any>;
      const decrypted = await decryptStateMap(String(row.state_ciphertext || ''), env, pool);
      if (!decrypted.decryptError && decrypted.usedFallbackKey) {
        try {
          const upgradedCipher = await encryptStateMap(decrypted.state, env, pool);
          await pool.execute(
            `UPDATE mfx_user_state SET state_ciphertext = ?, updated_at = updated_at WHERE user_id = ?`,
            [upgradedCipher, userId]
          );
        } catch {
          // Non-fatal; will re-encrypt on next save
        }
      }
      return {
        state: decrypted.state,
        version: Number(row.state_version || 1) || 1,
        updatedAt: toIso(row.updated_at),
        dbEngine: 'mysql',
        ...(decrypted.decryptError ? { decryptError: true } : {}),
      };
    }
    return {
      state: {},
      version: 0,
      updatedAt: null,
      dbEngine: 'mysql',
    };
  });
  if (dbRes.usedMysql) return dbRes.value;

  const fallback = await loadFallbackState(env);
  const rec = fallback.userStates?.[userId];
  if (!rec) {
    return { state: {}, version: 0, updatedAt: null, dbEngine: 'local-fallback' };
  }
  const decrypted = await decryptStateMap(rec.state_ciphertext, env);
  return {
    state: decrypted.state,
    version: Number(rec.state_version || 1) || 1,
    updatedAt: toIso(rec.updated_at),
    dbEngine: 'local-fallback',
    ...(decrypted.decryptError ? { decryptError: true } : {}),
  };
}

export async function saveUserState(
  env: Env | undefined,
  userId: string,
  options: {
    patch: Record<string, string>;
    removedKeys?: string[];
    mode?: 'merge' | 'replace';
  }
): Promise<UserStateRecord> {
  return withUserWriteLock(userId, async () => {
    const existing = await getUserState(env, userId);

    // Protect existing stored account data from being silently wiped if decryption failed
    if (existing.decryptError && options.mode !== 'replace') {
      throw new Error(
        'Data akun terenkripsi tidak dapat dibaca sementara (kunci enkripsi berbeda). Penyimpanan dibatalkan agar data lama tidak tertimpa.'
      );
    }

    const { state: cleanPatch } = sanitizeIncomingStateMap(options.patch);

    let nextState: Record<string, string>;
    if (options.mode === 'replace') {
      nextState = { ...cleanPatch };
    } else {
      nextState = { ...existing.state, ...cleanPatch };
    }

    if (Array.isArray(options.removedKeys)) {
      for (const rk of options.removedKeys) {
        if (typeof rk === 'string' && isAllowedUserStateKey(rk)) {
          delete nextState[rk];
        }
      }
    }

    // Re-enforce priority-sorted global size cap so critical settings always survive
    const sanitizedFinal = sanitizeIncomingStateMap(nextState).state;
    const ciphertext = await encryptStateMap(sanitizedFinal, env);
    const nextVersion = existing.version + 1;
    const nowIso = new Date().toISOString();

    const saveRes = await runMysqlOperation<UserStateRecord>(env, async (pool) => {
      await pool.execute(
        `INSERT INTO mfx_user_state (user_id, state_ciphertext, state_version, schema_version, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           state_ciphertext = VALUES(state_ciphertext),
           state_version = state_version + 1,
           schema_version = VALUES(schema_version),
           updated_at = VALUES(updated_at)`,
        [
          userId,
          ciphertext,
          nextVersion,
          SCHEMA_VERSION,
          nowIso.slice(0, 23).replace('T', ' '),
        ]
      );
      return {
        state: sanitizedFinal,
        version: nextVersion,
        updatedAt: nowIso,
        dbEngine: 'mysql',
      };
    });
    if (saveRes.usedMysql) return saveRes.value;

    const fallback = await loadFallbackState(env);
    if (!fallback.userStates || typeof fallback.userStates !== 'object') {
      fallback.userStates = {};
    }
    fallback.userStates[userId] = {
      user_id: userId,
      state_ciphertext: ciphertext,
      state_version: nextVersion,
      schema_version: SCHEMA_VERSION,
      updated_at: nowIso,
    };
    await saveFallbackState(env);
    return {
      state: sanitizedFinal,
      version: nextVersion,
      updatedAt: nowIso,
      dbEngine: 'local-fallback',
    };
  });
}
