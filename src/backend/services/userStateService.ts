import crypto from 'node:crypto';
import type { Env } from '../types';
import { getNodeBuiltin, isNodeRuntime } from '../utils';
import { getMysqlPool, loadFallbackState, saveFallbackState } from '../db/mysqlClient';

const MAX_TOTAL_STATE_BYTES = 1_800_000; // 1.8 MB safe limit below MySQL max_allowed_packet / Express 2MB
const MAX_STATE_KEYS = 260;
const MAX_KEY_LENGTH = 120;
const MAX_SINGLE_VALUE_BYTES = 700_000;
const SCHEMA_VERSION = 1;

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

let cachedMasterKey: Buffer | null = null;

async function resolveEncryptionKey(env?: Env): Promise<Buffer> {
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
    return crypto.createHash('sha256').update(`mfx-user-state:${envSecret.trim()}`, 'utf8').digest();
  }

  if (cachedMasterKey) return cachedMasterKey;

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
            cachedMasterKey = Buffer.from(hex, 'hex');
            return cachedMasterKey;
          }
        }
        if (!fs.existsSync(dataDir)) {
          fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        }
        const generated = crypto.randomBytes(32);
        const tmp = `${keyFile}.tmp.${process.pid}`;
        fs.writeFileSync(tmp, generated.toString('hex'), { mode: 0o600 });
        fs.renameSync(tmp, keyFile);
        cachedMasterKey = generated;
        return cachedMasterKey;
      }
    } catch {
      // fall through to in-memory key
    }
  }

  cachedMasterKey = crypto.randomBytes(32);
  return cachedMasterKey;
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
  const key = await resolveEncryptionKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(stateMap), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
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

    // Support encrypted envelope
    if (parsed.alg === 'aes-256-gcm' && parsed.iv && parsed.tag && parsed.data) {
      const key = await resolveEncryptionKey(env);
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(String(parsed.iv), 'base64')
      );
      decipher.setAuthTag(Buffer.from(String(parsed.tag), 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(String(parsed.data), 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const obj = JSON.parse(decrypted);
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
    const byteLen = Buffer.byteLength(rawVal, 'utf8');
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
  const pool = await getMysqlPool(env);
  if (pool) {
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
  }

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

  const pool = await getMysqlPool(env);
  if (pool) {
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
  }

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
