import type { Env } from '../types';
import { getNodeBuiltin, isNodeRuntime } from '../utils';
import {
  loadFallbackState,
  requireMysqlPool,
  resolveMysqlConfig,
  runMysqlTransaction,
  saveFallbackState,
} from '../db/mysqlClient';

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
];

// Lower priority = synced & preserved FIRST when enforcing total byte budget
function getStateKeyPriority(key: string): number {
  if (
    key === 'smc_mtf_settings' ||
    key === 'masterfx_settings' ||
    key === 'masterfx_chart_settings' ||
    key === 'master_scalping_settings' ||
    key === 'masterfx_app_theme' ||
    key === 'masterfx_user_preferences' ||
    key === 'masterfx_ai_engine_pref_v1' ||
    key === 'masterfx_voice_playback_rate' ||
    key === 'masterfx_symbol_id' ||
    key === 'masterfx_last_symbol_v1' ||
    key === 'masterfx_last_symbol_info_v1' ||
    key === 'master_scalping_symbol_id' ||
    key === 'masterfx_granularity' ||
    key === 'master_scalping_granularity' ||
    key === 'masterfx_active_nav_tab_v1' ||
    key === 'masterfx_news_subtab_v1' ||
    key === 'masterfx_trading_mode_v1' ||
    key === 'market_news_lang_pref' ||
    key === 'market_news_region_pref' ||
    key === 'masterfx_calendar_impact_filter_v1' ||
    key === 'mfx_signal_view_settings_v2' ||
    key === 'mfx_signals_ui_state_v1' ||
    key === 'masterfx_autosignal_indicator_config_v7' ||
    key === 'masterfx_autosignal_indicator_edit_at_v1' ||
    key === 'masterfx_autosignal_sl_tp_config_v7' ||
    key === 'masterfx_autosignal_sl_tp_pips_v1' ||
    key === 'masterfx_autosignal_sl_tp_pair_scope_v1' ||
    key === 'masterfx_autosignal_symbols_v1' ||
    key === 'masterfx_onetap_default_v1' ||
    key === 'masterfx_community_active_tab_v1' ||
    key === 'masterfx_community_signal_states_v1' ||
    key === 'masterfx_community_dismissed_toasts_v1' ||
    key === 'masterfx_dismissed_announcements_v1' ||
    key === 'masterfx_account_subtab_v1' ||
    key === 'masterfx_admin_section_v1' ||
    key === 'masterfx_admin_revenue_days_v1' ||
    key.startsWith('masterfx_community_last_read_v1_') ||
    key.startsWith('masterfx_community_deleted_v2_') ||
    key === 'masterfx_pwa_onboarding_completed' ||
    key === 'masterfx_pwa_launched_once' ||
    key === 'mfx_mt_autotrade_config_v1' ||
    key === 'mfx_vps_autotrade_profile_v1' ||
    key === 'mfx_vps_saved_profiles_v1' ||
    key === 'mfx_vps_client_config_seq_v1' ||
    key === 'mfx_user_id_v1' ||
    key === 'masterfx_journal_session' ||
    key === 'masterfx_journal_auth_v1' ||
    key === 'masterfx_journal_saved_accounts'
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

let cachedFallbackRawKey: Uint8Array | null = null;
let warnedMissingSecret = false;

async function resolveRawKeyBytes(env?: Env): Promise<Uint8Array> {
  const envSecret =
    env?.VPS_CREDENTIAL_SECRET ||
    env?.AUTH_SESSION_SECRET ||
    env?.AI_SESSION_SECRET ||
    env?.JOURNAL_SESSION_SECRET ||
    (typeof process !== 'undefined' && process.env
      ? process.env.VPS_CREDENTIAL_SECRET ||
        process.env.AUTH_SESSION_SECRET ||
        process.env.AI_SESSION_SECRET ||
        process.env.JOURNAL_SESSION_SECRET
      : '') ||
    '';

  if (typeof envSecret === 'string' && envSecret.trim().length >= 16) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      toArrayBuffer(textEncoder.encode(`mfx-user-state:${envSecret.trim()}`))
    );
    return new Uint8Array(digest);
  }

  if (cachedFallbackRawKey) return cachedFallbackRawKey;

  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const dataDir = path.join(process.cwd(), 'data');
        const keyFile = path.join(dataDir, '.state-master.key');
        if (fs.existsSync(keyFile)) {
          const hex = String(fs.readFileSync(keyFile, 'utf8')).trim();
          if (/^[0-9a-f]{64}$/i.test(hex)) {
            cachedFallbackRawKey = hexToBytes(hex);
            return cachedFallbackRawKey;
          }
        }
        if (!fs.existsSync(dataDir)) {
          fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        }
        const generated = globalThis.crypto.getRandomValues(new Uint8Array(32));
        const tmp = `${keyFile}.tmp.${process.pid}`;
        fs.writeFileSync(tmp, bytesToHex(generated), { mode: 0o600 });
        fs.renameSync(tmp, keyFile);
        cachedFallbackRawKey = generated;
        return cachedFallbackRawKey;
      }
    } catch {
      // fall through to volatile key
    }
  } else if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      '[UserState] AUTH_SESSION_SECRET / VPS_CREDENTIAL_SECRET belum diset di Cloudflare Workers; atur secret agar enkripsi state tetap konsisten antar deploy.'
    );
  }

  cachedFallbackRawKey = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return cachedFallbackRawKey;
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

export async function encryptJsonPayload(
  payload: unknown,
  env?: Env
): Promise<string> {
  const rawKey = await resolveRawKeyBytes(env);
  const cryptoKey = await importAesKey(rawKey, ['encrypt']);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = textEncoder.encode(JSON.stringify(payload));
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

export async function decryptJsonPayload<T = unknown>(
  ciphertext: string,
  env?: Env
): Promise<{ data: T | null; decryptError: boolean }> {
  if (!ciphertext || typeof ciphertext !== 'string') {
    return { data: null, decryptError: false };
  }
  try {
    const parsed = JSON.parse(ciphertext);
    if (!parsed || typeof parsed !== 'object') {
      return { data: null, decryptError: false };
    }
    if (parsed.alg === 'aes-256-gcm' && parsed.iv && parsed.tag && parsed.data) {
      const rawKey = await resolveRawKeyBytes(env);
      const cryptoKey = await importAesKey(rawKey, ['decrypt']);
      const iv = base64ToBytes(String(parsed.iv));
      const cipherBytes = base64ToBytes(String(parsed.data));
      const tagBytes = base64ToBytes(String(parsed.tag));
      const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
      combined.set(cipherBytes, 0);
      combined.set(tagBytes, cipherBytes.length);
      const decryptedBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: GCM_TAG_BYTES * 8 },
        cryptoKey,
        toArrayBuffer(combined)
      );
      return { data: JSON.parse(textDecoder.decode(new Uint8Array(decryptedBuf))) as T, decryptError: false };
    }
    return { data: null, decryptError: true };
  } catch {
    return { data: null, decryptError: true };
  }
}

async function encryptStateMap(
  stateMap: Record<string, string>,
  env?: Env
): Promise<string> {
  return encryptJsonPayload(stateMap, env);
}

async function decryptStateMap(
  ciphertext: string,
  env?: Env
): Promise<{ state: Record<string, string>; decryptError: boolean }> {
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
      const rawKey = await resolveRawKeyBytes(env);
      const cryptoKey = await importAesKey(rawKey, ['decrypt']);
      const iv = base64ToBytes(String(parsed.iv));
      const cipherBytes = base64ToBytes(String(parsed.data));
      const tagBytes = base64ToBytes(String(parsed.tag));
      const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
      combined.set(cipherBytes, 0);
      combined.set(tagBytes, cipherBytes.length);
      const decryptedBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: GCM_TAG_BYTES * 8 },
        cryptoKey,
        toArrayBuffer(combined)
      );
      const obj = JSON.parse(textDecoder.decode(new Uint8Array(decryptedBuf)));
      return { state: sanitizeIncomingStateMap(obj).state, decryptError: false };
    }

    // Legacy unencrypted object safety fallback
    return { state: sanitizeIncomingStateMap(parsed).state, decryptError: false };
  } catch (err) {
    console.error('[UserState] Failed to decrypt stored user state envelope:', err);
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
  dbEngine: 'mysql';
  decryptError?: boolean;
}

// Per-user async write queue prevents concurrent PUT /api/user/state requests from overwriting each other
const userSaveQueues = new Map<string, Promise<unknown>>();

function withUserWriteLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const prev = userSaveQueues.get(userId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const tracked = next.finally(() => {
    if (userSaveQueues.get(userId) === tracked) {
      userSaveQueues.delete(userId);
    }
  });
  userSaveQueues.set(userId, tracked);
  return next;
}

export async function getUserState(env: Env | undefined, userId: string): Promise<UserStateRecord> {
  if (!resolveMysqlConfig(env).configured) {
    const fb = await loadFallbackState(env);
    const entry = fb.userStates[userId];
    if (entry) {
      const decrypted = await decryptStateMap(String(entry.state_ciphertext || ''), env);
      return {
        state: decrypted.state,
        version: Number(entry.state_version || 1) || 1,
        updatedAt: toIso(entry.updated_at),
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
  }
  const pool = await requireMysqlPool(env);
  const [rows] = await pool.execute(
    `SELECT state_ciphertext, state_version, updated_at
     FROM mfx_user_state
     WHERE user_id = ? LIMIT 1`,
    [userId]
  );
  if (Array.isArray(rows) && rows[0]) {
    const row = rows[0] as Record<string, any>;
    const decrypted = await decryptStateMap(String(row.state_ciphertext || ''), env);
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

    if (!resolveMysqlConfig(env).configured) {
      const fb = await loadFallbackState(env);
      fb.userStates[userId] = {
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
        dbEngine: 'mysql',
      };
    }

    return await runMysqlTransaction<UserStateRecord>(env, async (conn) => {
      await conn.execute(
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
  });
}


export async function migrateUserState(
  env: Env | undefined,
  userId: string,
  legacyState: Record<string, string>
): Promise<{
  version: number;
  updatedAt: string | null;
  dbEngine: 'mysql';
  migratedCount: number;
  skippedCount: number;
  totalKeys: number;
}> {
  return withUserWriteLock(userId, async () => {
    const existing = await getUserState(env, userId);
    if (existing.decryptError) {
      throw new Error(
        'Data akun terenkripsi tidak dapat dibaca sementara (kunci enkripsi berbeda). Migrasi dibatalkan agar data lama tidak tertimpa.'
      );
    }

    const { state: cleanLegacy } = sanitizeIncomingStateMap(legacyState);
    const merged: Record<string, string> = { ...existing.state };
    let migratedCount = 0;
    let skippedCount = 0;

    for (const [k, v] of Object.entries(cleanLegacy)) {
      if (!(k in merged) || merged[k] === '' || merged[k] === 'null') {
        merged[k] = v;
        migratedCount += 1;
      } else {
        skippedCount += 1;
      }
    }

    if (migratedCount === 0) {
      return {
        version: existing.version,
        updatedAt: existing.updatedAt,
        dbEngine: 'mysql',
        migratedCount: 0,
        skippedCount,
        totalKeys: Object.keys(existing.state).length,
      };
    }

    const sanitizedFinal = sanitizeIncomingStateMap(merged).state;
    const ciphertext = await encryptStateMap(sanitizedFinal, env);
    const nextVersion = existing.version + 1;
    const nowIso = new Date().toISOString();

    if (!resolveMysqlConfig(env).configured) {
      const fb = await loadFallbackState(env);
      fb.userStates[userId] = {
        user_id: userId,
        state_ciphertext: ciphertext,
        state_version: nextVersion,
        schema_version: SCHEMA_VERSION,
        updated_at: nowIso,
      };
      await saveFallbackState(env);
      return {
        version: nextVersion,
        updatedAt: nowIso,
        dbEngine: 'mysql' as const,
        migratedCount,
        skippedCount,
        totalKeys: Object.keys(sanitizedFinal).length,
      };
    }

    return await runMysqlTransaction(env, async (conn) => {
      await conn.execute(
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
        version: nextVersion,
        updatedAt: nowIso,
        dbEngine: 'mysql' as const,
        migratedCount,
        skippedCount,
        totalKeys: Object.keys(sanitizedFinal).length,
      };
    });
  });
}
