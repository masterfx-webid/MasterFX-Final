import type { Env } from '../types';
import { getNodeBuiltin, isNodeRuntime } from '../utils';
import {
  loadFallbackState,
  PostgresUnavailableError,
  resolvePostgresConfig,
  runPostgresOperation,
  runPostgresTransaction,
  saveFallbackState,
} from '../db/postgresClient';

const MAX_TOTAL_STATE_BYTES = 3_500_000; // 3.5 MB safe budget (PostgreSQL TEXT / Express = 6MB)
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

const PERSISTED_MASTER_KEY_DB_KEY = 'user_state_master_key_v1';

const ENV_SECRET_NAMES = [
  'VPS_CREDENTIAL_SECRET',
  'AUTH_SESSION_SECRET',
  'AI_SESSION_SECRET',
  'JOURNAL_SESSION_SECRET',
] as const;

type KeySource = 'env' | 'db' | 'file' | 'volatile';

interface ResolvedKeyEntry {
  bytes: Uint8Array;
  source: KeySource;
}

let cachedDbMasterKey: Uint8Array | null = null;
let dbMasterKeyPromise: Promise<Uint8Array | null> | null = null;
let cachedFileMasterKey: Uint8Array | null | undefined = undefined;
let cachedVolatileRawKey: Uint8Array | null = null;
let warnedMissingSecret = false;

function readSecretEnv(name: string, env?: Env): string {
  const fromEnv = env && typeof (env as Record<string, unknown>)[name] === 'string'
    ? String((env as Record<string, unknown>)[name])
    : '';
  if (fromEnv.trim().length >= 16) return fromEnv.trim();
  if (typeof process !== 'undefined' && process.env && typeof process.env[name] === 'string') {
    const fromProc = String(process.env[name]);
    if (fromProc.trim().length >= 16) return fromProc.trim();
  }
  return '';
}

async function sha256Bytes(input: Uint8Array): Promise<Uint8Array> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toArrayBuffer(input));
  return new Uint8Array(digest);
}

async function computeKeyId(rawKey: Uint8Array): Promise<string> {
  const digest = await sha256Bytes(rawKey);
  return bytesToHex(digest.subarray(0, 6));
}

function parseStoredMasterKey(raw: unknown): Uint8Array | null {
  try {
    let candidate = '';
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        candidate = typeof parsed?.key === 'string' ? parsed.key.trim() : '';
      } else {
        candidate = trimmed;
      }
    } else if (raw && typeof raw === 'object' && typeof (raw as any).key === 'string') {
      candidate = String((raw as any).key).trim();
    }
    if (!candidate) return null;
    if (/^[0-9a-f]{64}$/i.test(candidate)) {
      return hexToBytes(candidate);
    }
    const decoded = base64ToBytes(candidate);
    return decoded.byteLength === 32 ? decoded : null;
  } catch {
    return null;
  }
}

async function readLocalNodeKeyFile(): Promise<Uint8Array | null> {
  if (cachedFileMasterKey !== undefined) return cachedFileMasterKey;
  if (!isNodeRuntime()) {
    cachedFileMasterKey = null;
    return null;
  }
  try {
    const fs = await getNodeBuiltin('fs');
    const path = await getNodeBuiltin('path');
    if (fs && path) {
      const keyFile = path.join(process.cwd(), 'data', '.state-master.key');
      if (fs.existsSync(keyFile)) {
        const raw = String(fs.readFileSync(keyFile, 'utf8')).trim();
        const parsed = parseStoredMasterKey(raw);
        if (parsed) {
          cachedFileMasterKey = parsed;
          return cachedFileMasterKey;
        }
      }
    }
  } catch {
    // ignore fs read errors
  }
  cachedFileMasterKey = null;
  return null;
}

async function writeLocalNodeKeyFile(bytes: Uint8Array): Promise<void> {
  if (!isNodeRuntime()) return;
  try {
    const fs = await getNodeBuiltin('fs');
    const path = await getNodeBuiltin('path');
    if (fs && path) {
      const dataDir = path.join(process.cwd(), 'data');
      const keyFile = path.join(dataDir, '.state-master.key');
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      }
      if (!fs.existsSync(keyFile)) {
        const tmp = `${keyFile}.tmp.${process.pid}`;
        fs.writeFileSync(tmp, bytesToHex(bytes), { mode: 0o600 });
        fs.renameSync(tmp, keyFile);
      }
      cachedFileMasterKey = bytes;
    }
  } catch {
    // ignore fs write errors
  }
}

async function getEnvSecretEntries(env?: Env): Promise<ResolvedKeyEntry[]> {
  const entries: ResolvedKeyEntry[] = [];
  const seen = new Set<string>();
  for (const name of ENV_SECRET_NAMES) {
    const secret = readSecretEnv(name, env);
    if (!secret) continue;
    const derived = await sha256Bytes(textEncoder.encode(`mfx-user-state:${secret}`));
    const hex = bytesToHex(derived);
    if (!seen.has(hex)) {
      seen.add(hex);
      entries.push({ bytes: derived, source: 'env' });
    }
  }
  return entries;
}

async function ensureDbPersistedMasterKey(env?: Env): Promise<Uint8Array | null> {
  if (!resolvePostgresConfig(env).configured) return null;
  if (cachedDbMasterKey) return cachedDbMasterKey;
  if (dbMasterKeyPromise) return dbMasterKeyPromise;

  const task = (async (): Promise<Uint8Array | null> => {
    try {
      const readRes = await runPostgresOperation(
        env,
        async (pool) => {
          const [rows] = await pool.query(
            `SELECT setting_value FROM mfx_app_settings WHERE setting_key = $1 LIMIT 1`,
            [PERSISTED_MASTER_KEY_DB_KEY]
          );
          if (Array.isArray(rows) && rows[0]) {
            return parseStoredMasterKey((rows[0] as any).setting_value);
          }
          return null;
        },
        { maxRetries: 2 }
      );
      if (readRes.usedPostgres && readRes.value) {
        cachedDbMasterKey = readRes.value;
        return cachedDbMasterKey;
      }
    } catch {
      // fall through to seed attempt or return null on transient outage
    }

    // Seed from existing Node key file when present so prior local-file ciphertexts remain readable across all deploys/isolates
    const fileSeed = await readLocalNodeKeyFile();
    const generated = fileSeed || globalThis.crypto.getRandomValues(new Uint8Array(32));
    const jsonPayload = JSON.stringify({
      key: bytesToBase64(generated),
      createdAt: new Date().toISOString(),
    });

    try {
      const writeRes = await runPostgresOperation(
        env,
        async (pool) => {
          await pool.query(
            `INSERT INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
             VALUES ($1, $2::jsonb, 'system', CURRENT_TIMESTAMP)
             ON CONFLICT (setting_key) DO NOTHING`,
            [PERSISTED_MASTER_KEY_DB_KEY, jsonPayload]
          );
          const [rows] = await pool.query(
            `SELECT setting_value FROM mfx_app_settings WHERE setting_key = $1 LIMIT 1`,
            [PERSISTED_MASTER_KEY_DB_KEY]
          );
          if (Array.isArray(rows) && rows[0]) {
            return parseStoredMasterKey((rows[0] as any).setting_value);
          }
          return null;
        },
        { maxRetries: 2 }
      );
      if (writeRes.usedPostgres && writeRes.value) {
        cachedDbMasterKey = writeRes.value;
        return cachedDbMasterKey;
      }
    } catch {
      // PostgreSQL unavailable right now; do not lock a random volatile key into cache
    }
    return null;
  })().finally(() => {
    dbMasterKeyPromise = null;
  });

  dbMasterKeyPromise = task;
  return task;
}

async function resolvePrimaryKeyEntry(
  env: Env | undefined,
  forWrite: boolean
): Promise<ResolvedKeyEntry> {
  const envEntries = await getEnvSecretEntries(env);
  if (envEntries.length > 0) {
    return envEntries[0];
  }

  if (resolvePostgresConfig(env).configured) {
    const dbKey = await ensureDbPersistedMasterKey(env);
    if (dbKey) {
      return { bytes: dbKey, source: 'db' };
    }
    if (forWrite) {
      throw new PostgresUnavailableError(undefined, true);
    }
  }

  const fileKey = await readLocalNodeKeyFile();
  if (fileKey) {
    return { bytes: fileKey, source: 'file' };
  }

  if (isNodeRuntime()) {
    const generated = globalThis.crypto.getRandomValues(new Uint8Array(32));
    await writeLocalNodeKeyFile(generated);
    cachedFileMasterKey = generated;
    return { bytes: generated, source: 'file' };
  }

  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      '[UserState] AUTH_SESSION_SECRET / VPS_CREDENTIAL_SECRET belum diset; menggunakan kunci persisten cadangan.'
    );
  }
  if (!cachedVolatileRawKey) {
    cachedVolatileRawKey = globalThis.crypto.getRandomValues(new Uint8Array(32));
  }
  return { bytes: cachedVolatileRawKey, source: 'volatile' };
}

async function resolveCandidateKeyEntries(env?: Env): Promise<{
  primaryHex: string;
  hasEnvSecret: boolean;
  candidates: ResolvedKeyEntry[];
}> {
  const candidates: ResolvedKeyEntry[] = [];
  const seen = new Set<string>();
  const push = (entry: ResolvedKeyEntry | null) => {
    if (!entry) return;
    const hex = bytesToHex(entry.bytes);
    if (!seen.has(hex)) {
      seen.add(hex);
      candidates.push(entry);
    }
  };

  const envEntries = await getEnvSecretEntries(env);
  for (const e of envEntries) push(e);

  if (resolvePostgresConfig(env).configured) {
    const dbKey = await ensureDbPersistedMasterKey(env);
    if (dbKey) push({ bytes: dbKey, source: 'db' });
  }

  const fileKey = await readLocalNodeKeyFile();
  if (fileKey) push({ bytes: fileKey, source: 'file' });

  if (cachedVolatileRawKey) {
    push({ bytes: cachedVolatileRawKey, source: 'volatile' });
  }

  const primaryHex = candidates.length > 0 ? bytesToHex(candidates[0].bytes) : '';
  return {
    primaryHex,
    hasEnvSecret: envEntries.length > 0,
    candidates,
  };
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
  v: 1 | 2;
  alg: 'aes-256-gcm';
  kid?: string;
  ks?: KeySource;
  iv: string;
  tag: string;
  data: string;
}

export async function encryptJsonPayload(
  payload: unknown,
  env?: Env
): Promise<string> {
  const primary = await resolvePrimaryKeyEntry(env, true);
  const cryptoKey = await importAesKey(primary.bytes, ['encrypt']);
  const kid = await computeKeyId(primary.bytes);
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
    v: 2,
    alg: 'aes-256-gcm',
    kid,
    ks: primary.source,
    iv: bytesToBase64(iv),
    tag: bytesToBase64(tagBytes),
    data: bytesToBase64(cipherBytes),
  };
  return JSON.stringify(envelope);
}

export async function decryptJsonPayload<T = unknown>(
  ciphertext: string,
  env?: Env
): Promise<{
  data: T | null;
  decryptError: boolean;
  usedSecondaryKey?: boolean;
  envelopeVersion?: number;
  envelopeKeySource?: KeySource;
  hasEnvSecret?: boolean;
}> {
  if (!ciphertext || typeof ciphertext !== 'string') {
    return { data: null, decryptError: false };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(ciphertext);
  } catch {
    return { data: null, decryptError: true };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { data: null, decryptError: false };
  }
  if (parsed.alg !== 'aes-256-gcm' || !parsed.iv || !parsed.tag || !parsed.data) {
    return { data: null, decryptError: true };
  }

  const envelopeVersion = Number(parsed.v || 1) || 1;
  const envelopeKeySource: KeySource | undefined =
    parsed.ks === 'env' || parsed.ks === 'db' || parsed.ks === 'file' || parsed.ks === 'volatile'
      ? parsed.ks
      : undefined;

  const { primaryHex, hasEnvSecret, candidates } = await resolveCandidateKeyEntries(env);
  if (candidates.length === 0) {
    return {
      data: null,
      decryptError: true,
      envelopeVersion,
      envelopeKeySource,
      hasEnvSecret,
    };
  }

  const iv = base64ToBytes(String(parsed.iv));
  const cipherBytes = base64ToBytes(String(parsed.data));
  const tagBytes = base64ToBytes(String(parsed.tag));
  const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
  combined.set(cipherBytes, 0);
  combined.set(tagBytes, cipherBytes.length);

  for (const candidate of candidates) {
    try {
      const cryptoKey = await importAesKey(candidate.bytes, ['decrypt']);
      const decryptedBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: GCM_TAG_BYTES * 8 },
        cryptoKey,
        toArrayBuffer(combined)
      );
      const data = JSON.parse(textDecoder.decode(new Uint8Array(decryptedBuf))) as T;
      const usedSecondaryKey =
        bytesToHex(candidate.bytes) !== primaryHex || envelopeVersion < 2;
      return {
        data,
        decryptError: false,
        usedSecondaryKey,
        envelopeVersion,
        envelopeKeySource,
        hasEnvSecret,
      };
    } catch {
      // try next candidate key
    }
  }

  return {
    data: null,
    decryptError: true,
    envelopeVersion,
    envelopeKeySource,
    hasEnvSecret,
  };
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
): Promise<{
  state: Record<string, string>;
  decryptError: boolean;
  usedSecondaryKey?: boolean;
  allowRecoveryWrite?: boolean;
}> {
  if (!ciphertext || typeof ciphertext !== 'string') {
    return { state: {}, decryptError: false };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(ciphertext);
  } catch (err) {
    console.error('[UserState] Failed to parse stored user state envelope:', err);
    return { state: {}, decryptError: true };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { state: {}, decryptError: false };
  }

  // Support encrypted envelope (100% compatible with both Node node:crypto and Web Crypto AES-256-GCM)
  if (parsed.alg === 'aes-256-gcm' && parsed.iv && parsed.tag && parsed.data) {
    const dec = await decryptJsonPayload<Record<string, unknown>>(ciphertext, env);
    if (!dec.decryptError && dec.data && typeof dec.data === 'object') {
      return {
        state: sanitizeIncomingStateMap(dec.data).state,
        decryptError: false,
        ...(dec.usedSecondaryKey ? { usedSecondaryKey: true } : {}),
      };
    }
    // Pre-fix v1 envelopes written without an env secret may have used a dead ephemeral RAM key.
    // Never allow silently wiping v2 env-encrypted rows when env secrets are merely absent/rotated.
    const allowRecoveryWrite =
      !dec.hasEnvSecret &&
      (dec.envelopeVersion || 1) < 2 &&
      dec.envelopeKeySource !== 'env';
    console.warn('[UserState] Failed to decrypt stored user state envelope with available keys.');
    return {
      state: {},
      decryptError: true,
      ...(allowRecoveryWrite ? { allowRecoveryWrite: true } : {}),
    };
  }

  // Legacy unencrypted object safety fallback
  return { state: sanitizeIncomingStateMap(parsed).state, decryptError: false, usedSecondaryKey: true };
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
  dbEngine: 'postgres';
  decryptError?: boolean;
  allowRecoveryWrite?: boolean;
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
  if (!resolvePostgresConfig(env).configured) {
    const fb = await loadFallbackState(env);
    const entry = fb.userStates[userId];
    if (entry) {
      const decrypted = await decryptStateMap(String(entry.state_ciphertext || ''), env);
      return {
        state: decrypted.state,
        version: Number(entry.state_version || 1) || 1,
        updatedAt: toIso(entry.updated_at),
        dbEngine: 'postgres',
        ...(decrypted.decryptError ? { decryptError: true } : {}),
        ...(decrypted.allowRecoveryWrite ? { allowRecoveryWrite: true } : {}),
      };
    }
    return {
      state: {},
      version: 0,
      updatedAt: null,
      dbEngine: 'postgres',
    };
  }
  const op = await runPostgresOperation(
    env,
    (pool) =>
      pool.query(
        `SELECT state_ciphertext, state_version, updated_at
         FROM mfx_user_state
         WHERE user_id = $1 LIMIT 1`,
        [userId]
      ),
    { maxRetries: 2 }
  );
  if (!op.usedPostgres) {
    throw new PostgresUnavailableError(undefined, true);
  }
  const [rows] = op.value as any;
  if (Array.isArray(rows) && rows[0]) {
    const row = rows[0] as Record<string, any>;
    const version = Number(row.state_version || 1) || 1;
    const decrypted = await decryptStateMap(String(row.state_ciphertext || ''), env);

    // Transparently migrate rows decrypted with a legacy/secondary key to the active primary key using CAS
    if (!decrypted.decryptError && decrypted.usedSecondaryKey) {
      void (async () => {
        try {
          const reencrypted = await encryptStateMap(decrypted.state, env);
          await runPostgresOperation(
            env,
            (pool) =>
              pool.query(
                `UPDATE mfx_user_state
                 SET state_ciphertext = $1, schema_version = $2
                 WHERE user_id = $3 AND state_version = $4`,
                [reencrypted, SCHEMA_VERSION, userId, version]
              ),
            { maxRetries: 1 }
          );
        } catch {
          // non-fatal; will re-encrypt on next save
        }
      })();
    }

    return {
      state: decrypted.state,
      version,
      updatedAt: toIso(row.updated_at),
      dbEngine: 'postgres',
      ...(decrypted.decryptError ? { decryptError: true } : {}),
      ...(decrypted.allowRecoveryWrite ? { allowRecoveryWrite: true } : {}),
    };
  }
  return {
    state: {},
    version: 0,
    updatedAt: null,
    dbEngine: 'postgres',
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

    // Protect existing env-encrypted account data from being silently wiped on temporary key mismatch.
    // Allow recovery writes only for pre-fix v1 envelopes when no env secret is configured.
    if (existing.decryptError && options.mode !== 'replace' && !existing.allowRecoveryWrite) {
      throw new Error(
        'Data akun terenkripsi tidak dapat dibaca sementara (kunci enkripsi berbeda). Penyimpanan dibatalkan agar data lama tidak tertimpa.'
      );
    }

    const { state: cleanPatch } = sanitizeIncomingStateMap(options.patch);

    let nextState: Record<string, string>;
    if (options.mode === 'replace' || (existing.decryptError && existing.allowRecoveryWrite)) {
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

    if (!resolvePostgresConfig(env).configured) {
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
        dbEngine: 'postgres',
      };
    }

    return await runPostgresTransaction<UserStateRecord>(env, async (conn) => {
      await conn.query(
        `INSERT INTO mfx_user_state (user_id, state_ciphertext, state_version, schema_version, updated_at)
         VALUES ($1, $2, $3, $4, $5::timestamptz)
         ON CONFLICT (user_id) DO UPDATE SET
           state_ciphertext = EXCLUDED.state_ciphertext,
           state_version = mfx_user_state.state_version + 1,
           schema_version = EXCLUDED.schema_version,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          ciphertext,
          nextVersion,
          SCHEMA_VERSION,
          nowIso,
        ]
      );
      return {
        state: sanitizedFinal,
        version: nextVersion,
        updatedAt: nowIso,
        dbEngine: 'postgres',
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
  dbEngine: 'postgres';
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
        dbEngine: 'postgres',
        migratedCount: 0,
        skippedCount,
        totalKeys: Object.keys(existing.state).length,
      };
    }

    const sanitizedFinal = sanitizeIncomingStateMap(merged).state;
    const ciphertext = await encryptStateMap(sanitizedFinal, env);
    const nextVersion = existing.version + 1;
    const nowIso = new Date().toISOString();

    if (!resolvePostgresConfig(env).configured) {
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
        dbEngine: 'postgres' as const,
        migratedCount,
        skippedCount,
        totalKeys: Object.keys(sanitizedFinal).length,
      };
    }

    return await runPostgresTransaction(env, async (conn) => {
      await conn.query(
        `INSERT INTO mfx_user_state (user_id, state_ciphertext, state_version, schema_version, updated_at)
         VALUES ($1, $2, $3, $4, $5::timestamptz)
         ON CONFLICT (user_id) DO UPDATE SET
           state_ciphertext = EXCLUDED.state_ciphertext,
           state_version = mfx_user_state.state_version + 1,
           schema_version = EXCLUDED.schema_version,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          ciphertext,
          nextVersion,
          SCHEMA_VERSION,
          nowIso,
        ]
      );
      return {
        version: nextVersion,
        updatedAt: nowIso,
        dbEngine: 'postgres' as const,
        migratedCount,
        skippedCount,
        totalKeys: Object.keys(sanitizedFinal).length,
      };
    });
  });
}
