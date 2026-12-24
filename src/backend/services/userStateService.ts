import type { Env } from '../types';
import { getNodeBuiltin, isNodeRuntime } from '../utils';
import { loadFallbackState, runMysqlOperation, saveFallbackState } from '../db/mysqlClient';

const MAX_TOTAL_STATE_BYTES = 1_800_000; // 1.8 MB safe limit below MySQL max_allowed_packet / Express 2MB
const MAX_STATE_KEYS = 260;
const MAX_KEY_LENGTH = 120;
const MAX_SINGLE_VALUE_BYTES = 700_000;
const SCHEMA_VERSION = 1;
const GCM_TAG_BYTES = 16;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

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

export function isAllowedUserStateKey(rawKey: string): boolean {
  const key = rawKey.trim();
  if (!key || key.length > MAX_KEY_LENGTH) return false;
  if (BLOCKED_KEY_EXACT.has(key)) return false;
  if (BLOCKED_KEY_PREFIXES.some((p) => key.startsWith(p))) return false;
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

async function encryptStateMap(
  stateMap: Record<string, string>,
  env?: Env
): Promise<string> {
  const rawKey = await resolveRawKeyBytes(env);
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
  env?: Env
): Promise<Record<string, string>> {
  if (!ciphertext || typeof ciphertext !== 'string') return {};
  try {
    const parsed = JSON.parse(ciphertext);
    if (!parsed || typeof parsed !== 'object') return {};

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
      return sanitizeIncomingStateMap(obj).state;
    }

    // Legacy unencrypted object safety fallback
    return sanitizeIncomingStateMap(parsed).state;
  } catch {
    return {};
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

  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_STATE_KEYS) break;
    if (!isAllowedUserStateKey(rawKey)) continue;
    if (typeof rawVal !== 'string') continue;
    const byteLen = textEncoder.encode(rawVal).byteLength;
    if (byteLen > MAX_SINGLE_VALUE_BYTES) continue;
    if (totalBytes + byteLen > MAX_TOTAL_STATE_BYTES) break;
    out[rawKey] = rawVal;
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
      const state = await decryptStateMap(String(row.state_ciphertext || ''), env);
      return {
        state,
        version: Number(row.state_version || 1) || 1,
        updatedAt: toIso(row.updated_at),
        dbEngine: 'mysql',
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
  const state = await decryptStateMap(rec.state_ciphertext, env);
  return {
    state,
    version: Number(rec.state_version || 1) || 1,
    updatedAt: toIso(rec.updated_at),
    dbEngine: 'local-fallback',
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
  const existing = await getUserState(env, userId);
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

  // Re-enforce global total size cap cleanly (drop oldest overflow keys if ever exceeded)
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
}
