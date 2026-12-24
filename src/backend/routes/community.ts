import {
  corsHeadersForRequest,
  jsonResponse,
  errorResponse,
  getNodeBuiltin,
  isNodeRuntime,
} from '../utils';
import { ensureMysqlSchema, getMysqlPool } from '../db/mysqlClient';
import { fetchTradingViewCandles } from '../services/tradingViewService';
import {
  getAuthenticatedUserDetailed,
  getPublicUserProfile,
  getPublicUserProfilesMap,
  isTrustedMutationRequest,
  sanitizeAvatarUrl,
} from '../services/authService';
import type { DmThreadSummary, UserRole } from '../../types/auth';
import type { Env, ExecutionContext } from '../types';
import { forwardCommunityEventToRemoteVps } from './vps';
import {
  evaluateSignal1mCandles,
  evaluateSignalLiveTick,
  getSignalPipSize,
  mergeHigherSignalState,
  normalizeSignalLifecycleState,
  normalizeSignalSymbolCode,
  parseQuoteTimestampMs,
  recordSignalDiagnostic,
  signalStateRank,
  type SignalCandleBar,
  type SignalLiveQuoteSnapshot,
  type TrackedSignalPayload,
  type TrackedSignalState,
} from '../../services/signalTracker';
import {
  getUserEngagementIds,
  getUserFollowCounts,
  loadSocialSnapshot,
  sanitizeQuotedPost,
  saveQuotedPost,
  type PostEngagementSummary,
  type StoredQuotedPost,
} from './communitySocial';

type StoredSignalPayload = TrackedSignalPayload;
type StoredSignalLifecycleState = TrackedSignalState;

interface StoredReplyRef {
  id: string | number;
  sender: string;
  senderIsAdmin?: boolean;
  text: string;
}

interface StoredChatMessage {
  id: string;
  room: string;
  createdAt: string;
  sender: string;
  senderId: string;
  avatarUrl?: string;
  isAdmin?: boolean;
  text: string;
  imageDataUrl?: string;
  signal?: StoredSignalPayload;
  signalState?: StoredSignalLifecycleState;
  clientMsgId?: string;
  replyTo?: StoredReplyRef;
  threadRootId?: string;
  quotedPost?: StoredQuotedPost;
  engagement?: PostEngagementSummary;
}

interface CommunityRoomStore {
  messages: StoredChatMessage[];
  signalStates: Record<string, StoredSignalLifecycleState>;
  deletedKeys: string[];
}

type CommunityDb = Record<string, CommunityRoomStore>;

const MAX_ROOM_MESSAGES = 160;
const MAX_MYSQL_ROOM_MESSAGES = 300;
const MAX_ROOM_DELETED_KEYS = 400;
const MAX_ROOM_SIGNAL_STATES = 150;
export const DEFAULT_PUBLIC_ROOM_ID = 'masterfx-trader-lobby';
export const ANNOUNCEMENTS_ROOM_ID = 'masterfx-announcements';
const STAFF_ROLES: ReadonlySet<UserRole> = new Set(['admin']);

function isStaffRole(role?: UserRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_DATA_URL_LEN = 180000;
const SAFE_SYMBOL_CODE_RE = /^[A-Z0-9_-]{1,24}$/;
const CLOCK_SKEW_TOLERANCE_MS = 5_000;
const ROOM_LIVE_VERIFY_COOLDOWN_MS = 2_000;
const ROOM_CANDLE_VERIFY_COOLDOWN_MS = 12_000;

let communityMemoryStore: CommunityDb | null = null;
let communityKvLoadedAtMs = 0;
const COMMUNITY_KV_CACHE_TTL_MS = 4_000;
let writeQueue: Promise<void> = Promise.resolve();
let daemonIntervalId: ReturnType<typeof setInterval> | null = null;
let daemonRunning = false;

export interface CommunityMessageNotificationEvent {
  roomId: string;
  message: StoredChatMessage;
  repliedMessage?: StoredChatMessage;
  recentSenders: Array<{ senderId: string; sender: string }>;
}

const communityMessageListeners = new Set<(evt: CommunityMessageNotificationEvent) => void>();

export function registerCommunityMessageListener(
  cb: (evt: CommunityMessageNotificationEvent) => void
): () => void {
  communityMessageListeners.add(cb);
  return () => {
    communityMessageListeners.delete(cb);
  };
}

const roomVerifyInFlight = new Map<string, Promise<boolean>>();
const lastRoomLiveCheckAt = new Map<string, number>();
const lastRoomCandleCheckAt = new Map<string, number>();
const backendTickCursors = new Map<
  string,
  {
    lastEvaluatedTickTs?: number;
    lastEvaluatedPrice?: number;
    prevPrice?: number;
    activatedTickTs?: number;
  }
>();

export type CommunityRealtimeEvent =
  | {
      type: 'chat:message';
      room: string;
      message: StoredChatMessage;
      serverTimeMs: number;
    }
  | {
      type: 'chat:signal_state';
      room: string;
      signalKey: string;
      state: StoredSignalLifecycleState;
      serverTimeMs: number;
    }
  | {
      type: 'chat:delete';
      room: string;
      deletedKeys: string[];
      serverTimeMs: number;
    }
  | {
      type: 'chat:clear';
      room: string;
      deletedKeys: string[];
      serverTimeMs: number;
    };

const communityRoomListeners = new Set<(evt: CommunityRealtimeEvent) => void>();

export function registerCommunityRoomListener(
  cb: (evt: CommunityRealtimeEvent) => void
): () => void {
  communityRoomListeners.add(cb);
  return () => {
    communityRoomListeners.delete(cb);
  };
}

function broadcastCommunityRoomEvent(evt: CommunityRealtimeEvent): void {
  for (const cb of communityRoomListeners) {
    try {
      cb(evt);
    } catch {
      // ignore listener errors
    }
  }
}

const DM_ROOM_PREFIX = 'dm_';
const DM_PARTICIPANT_RE = /^[a-zA-Z0-9_-]{3,28}$/;

export function buildDmRoomId(idA: string, idB: string): string | null {
  const a = String(idA || '').trim();
  const b = String(idB || '').trim();
  if (!a || !b || a === b) return null;
  if (!DM_PARTICIPANT_RE.test(a) || !DM_PARTICIPANT_RE.test(b)) return null;
  const [first, second] = a < b ? [a, b] : [b, a];
  const room = `${DM_ROOM_PREFIX}${first}__${second}`;
  return room.length <= 64 ? room : null;
}

export function parseDmRoomParticipants(roomId?: string | null): [string, string] | null {
  const trimmed = String(roomId || '').trim();
  if (!trimmed.startsWith(DM_ROOM_PREFIX) || trimmed.length > 64) return null;
  const body = trimmed.slice(DM_ROOM_PREFIX.length);
  const parts = body.split('__');
  if (parts.length !== 2) return null;
  const [a, b] = parts;
  if (!a || !b || a === b || !DM_PARTICIPANT_RE.test(a) || !DM_PARTICIPANT_RE.test(b)) return null;
  return a < b ? [a, b] : [b, a];
}

export function isDmRoomId(roomId?: string | null): boolean {
  return parseDmRoomParticipants(roomId) !== null;
}

export function sanitizeCommunityRoomId(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  const dmPair = parseDmRoomParticipants(trimmed);
  if (dmPair) {
    return `${DM_ROOM_PREFIX}${dmPair[0]}__${dmPair[1]}`;
  }
  const clean = trimmed.toLowerCase();
  if (clean === ANNOUNCEMENTS_ROOM_ID || clean === 'announcements') {
    return ANNOUNCEMENTS_ROOM_ID;
  }
  return DEFAULT_PUBLIC_ROOM_ID;
}

function signalRank(status?: string): number {
  if (status === 'tp' || status === 'sl') return 2;
  if (status === 'running') return 1;
  return 0;
}

function getMessageKeys(msg: { id?: string; clientMsgId?: string }): string[] {
  const keys: string[] = [];
  if (msg.clientMsgId) keys.push(`cid:${String(msg.clientMsgId).slice(0, 80)}`);
  if (msg.id) keys.push(`id:${String(msg.id).slice(0, 80)}`);
  return keys;
}

function getSignalKey(msg: { id?: string; clientMsgId?: string }): string {
  return msg.clientMsgId ? `cid:${String(msg.clientMsgId).slice(0, 80)}` : `id:${String(msg.id || '').slice(0, 80)}`;
}

function normalizeSignalState(raw: any): StoredSignalLifecycleState | undefined {
  return normalizeSignalLifecycleState(raw);
}

function mergeSignalStates(
  a?: StoredSignalLifecycleState,
  b?: StoredSignalLifecycleState
): StoredSignalLifecycleState | undefined {
  return mergeHigherSignalState(a, b);
}

function sanitizeMessage(
  raw: any,
  room: string,
  account: { id: string; displayName: string; isStaff: boolean }
): StoredChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 2000) : '';
  const imageRaw = typeof raw.imageDataUrl === 'string' ? raw.imageDataUrl.trim() : '';
  const imageDataUrl =
    imageRaw && imageRaw.length <= MAX_IMAGE_DATA_URL_LEN && SAFE_IMAGE_DATA_URL_RE.test(imageRaw)
      ? imageRaw
      : undefined;

  let signal: StoredSignalPayload | undefined;
  if (raw.signal && typeof raw.signal === 'object') {
    const s = raw.signal;
    const symbolCode =
      typeof s.symbolCode === 'string' ? s.symbolCode.trim().toUpperCase().slice(0, 24) : '';
    const symbolId =
      typeof s.symbolId === 'string' && s.symbolId.trim()
        ? s.symbolId.trim().slice(0, 40)
        : `bq_${symbolCode}`;
    const side = s.side === 'SELL' ? 'SELL' : s.side === 'BUY' ? 'BUY' : null;
    const entry = Number(s.entry);
    const sl = Number(s.sl);
    const tp = Number(s.tp);
    const slPips = Number(s.slPips);
    const tpPips = Number(s.tpPips);
    const decRaw = Number(s.decimals);
    const decimals =
      Number.isFinite(decRaw) && decRaw >= 0 && decRaw <= 8 ? Math.round(decRaw) : 2;
    if (
      symbolCode &&
      side &&
      Number.isFinite(entry) &&
      entry > 0 &&
      Number.isFinite(sl) &&
      sl > 0 &&
      Number.isFinite(tp) &&
      tp > 0
    ) {
      signal = {
        symbolId,
        symbolCode,
        side,
        entry,
        sl,
        tp,
        slPips: Number.isFinite(slPips) && slPips >= 0 ? slPips : 0,
        tpPips: Number.isFinite(tpPips) && tpPips >= 0 ? tpPips : 0,
        decimals,
        initialStatus: 'pending',
      };
    }
  }

  if (!text && !imageDataUrl && !signal) return null;

  const clientMsgId =
    typeof raw.clientMsgId === 'string' && raw.clientMsgId.trim()
      ? raw.clientMsgId.trim().slice(0, 80)
      : undefined;
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 80)
      : clientMsgId || `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const sender = (account.displayName || 'Trader').trim().slice(0, 40);
  const senderId = account.id.slice(0, 80);
  const createdAt =
    typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
      ? raw.createdAt
      : new Date().toISOString();

  let replyTo: StoredReplyRef | undefined;
  if (raw.replyTo && typeof raw.replyTo === 'object' && typeof raw.replyTo.text === 'string') {
    const rText = raw.replyTo.text.trim().slice(0, 280);
    if (rText) {
      replyTo = {
        id:
          typeof raw.replyTo.id === 'string' || typeof raw.replyTo.id === 'number'
            ? raw.replyTo.id
            : '',
        sender:
          typeof raw.replyTo.sender === 'string' && raw.replyTo.sender.trim()
            ? raw.replyTo.sender.trim().slice(0, 40)
            : 'Trader',
        ...(raw.replyTo.senderIsAdmin === true ? { senderIsAdmin: true } : {}),
        text: rText,
      };
    }
  }

  const threadRootId =
    typeof raw.threadRootId === 'string' && raw.threadRootId.trim()
      ? raw.threadRootId.trim().slice(0, 80)
      : undefined;

  return {
    id,
    room,
    createdAt,
    sender,
    senderId,
    ...(account.isStaff ? { isAdmin: true } : {}),
    text,
    imageDataUrl,
    signal,
    signalState: normalizeSignalState(raw.signalState),
    clientMsgId,
    replyTo,
    ...(threadRootId ? { threadRootId } : {}),
  };
}

const COMMUNITY_KV_KEY = 'community:rooms:v1';

async function loadDb(env?: Env): Promise<CommunityDb> {
  const kv = env?.COMMUNITY_KV;
  const hasKv = Boolean(kv && typeof kv.get === 'function');
  const nowMs = Date.now();

  if (communityMemoryStore) {
    if (!hasKv || isNodeRuntime() || nowMs - communityKvLoadedAtMs < COMMUNITY_KV_CACHE_TTL_MS) {
      return communityMemoryStore;
    }
  }

  if (hasKv && kv) {
    try {
      const kvData = await kv.get(COMMUNITY_KV_KEY, 'json');
      if (kvData && typeof kvData === 'object' && !Array.isArray(kvData)) {
        communityMemoryStore = kvData as CommunityDb;
        communityKvLoadedAtMs = nowMs;
        return communityMemoryStore;
      }
    } catch {
      if (communityMemoryStore) return communityMemoryStore;
    }
  }

  if (communityMemoryStore) {
    return communityMemoryStore;
  }

  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const dataDir = path.join(process.cwd(), 'data');
        const dbFile = path.join(dataDir, 'community_rooms.json');
        if (fs.existsSync(dbFile)) {
          const raw = fs.readFileSync(dbFile, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            communityMemoryStore = parsed as CommunityDb;
            return communityMemoryStore;
          }
        }
      }
    } catch (err) {
      console.warn('[Community] Failed to read community_rooms.json, starting fresh:', err);
    }
  }

  communityMemoryStore = {};
  return communityMemoryStore;
}

async function saveDb(db: CommunityDb, env?: Env): Promise<void> {
  communityMemoryStore = db;
  communityKvLoadedAtMs = Date.now();

  const kv = env?.COMMUNITY_KV;
  if (kv && typeof kv.put === 'function') {
    try {
      await kv.put(COMMUNITY_KV_KEY, JSON.stringify(db));
    } catch {
      // ignore KV write failure
    }
  }

  if (!isNodeRuntime()) return;

  writeQueue = writeQueue
    .then(async () => {
      try {
        const fs = await getNodeBuiltin('fs');
        const path = await getNodeBuiltin('path');
        if (fs && path && typeof fs.writeFileSync === 'function') {
          const dataDir = path.join(process.cwd(), 'data');
          const dbFile = path.join(dataDir, 'community_rooms.json');
          if (typeof fs.existsSync === 'function' && !fs.existsSync(dataDir)) {
            fs.mkdirSync(dataDir, { recursive: true });
          }
          fs.writeFileSync(dbFile, JSON.stringify(db), 'utf-8');
        }
      } catch (err) {
        console.error('[Community] Failed to write community_rooms.json:', err);
      }
    })
    .catch(() => {});

  await writeQueue;
}

function getOrCreateRoom(db: CommunityDb, roomId: string): CommunityRoomStore {
  if (!db[roomId]) {
    db[roomId] = {
      messages: [],
      signalStates: {},
      deletedKeys: [],
    };
  }
  const r = db[roomId];
  if (!Array.isArray(r.messages)) r.messages = [];
  if (!r.signalStates || typeof r.signalStates !== 'object') r.signalStates = {};
  if (!Array.isArray(r.deletedKeys)) r.deletedKeys = [];
  return r;
}

function communityJson(req: Request | undefined, data: unknown, status = 200): Response {
  if (!req) {
    return jsonResponse(data, status, 'no-cache, no-store, must-revalidate');
  }
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    })
  );
  return new Response(JSON.stringify(data), { status, headers });
}

function communityError(req: Request | undefined, message: string, status = 400): Response {
  return communityJson(req, { status: 'error', message }, status);
}

function toMysqlDateTime(isoOrDate?: string | Date): string {
  const d =
    isoOrDate instanceof Date
      ? isoOrDate
      : typeof isoOrDate === 'string' && !Number.isNaN(Date.parse(isoOrDate))
        ? new Date(isoOrDate)
        : new Date();
  return d.toISOString().slice(0, 23).replace('T', ' ');
}

function mysqlDateToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    return s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function safeJsonParse<T = any>(val: unknown): T | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'object') return val as T;
  if (typeof val !== 'string' || !val.trim()) return undefined;
  try {
    return JSON.parse(val) as T;
  } catch {
    return undefined;
  }
}

function isMissingChatTableError(err: any): boolean {
  const code = String(err?.code || '');
  const errno = Number(err?.errno || 0);
  const msg = String(err?.message || err || '');
  return code === 'ER_NO_SUCH_TABLE' || errno === 1146 || /doesn't exist/i.test(msg);
}

let chatSchemaSyncPromise: Promise<void> | null = null;

async function withChatSchemaRetry<T>(pool: any, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingChatTableError(err)) throw err;
    if (!chatSchemaSyncPromise) {
      chatSchemaSyncPromise = ensureMysqlSchema(pool).finally(() => {
        chatSchemaSyncPromise = null;
      });
    }
    await chatSchemaSyncPromise;
    return fn();
  }
}

async function loadRoomFromMysql(pool: any, roomId: string): Promise<CommunityRoomStore> {
  const safeDeletedLimit = Math.max(1, Math.min(2000, Math.floor(MAX_ROOM_DELETED_KEYS)));
  const safeSignalStateLimit = Math.max(1, Math.min(2000, Math.floor(MAX_ROOM_SIGNAL_STATES)));
  const safeMessageLimit = Math.max(1, Math.min(500, Math.floor(MAX_MYSQL_ROOM_MESSAGES)));
  const [delRowsRaw, sigRowsRaw, msgRowsRaw] = await withChatSchemaRetry(pool, () =>
    Promise.all([
    pool.execute(
      `SELECT msg_key FROM mfx_chat_deleted_keys
       WHERE room = ?
       ORDER BY created_at DESC
       LIMIT ${safeDeletedLimit}`,
      [roomId]
    ),
    pool.execute(
      `SELECT signal_key, state_json FROM mfx_chat_signal_states
       WHERE room = ?
       ORDER BY updated_at DESC
       LIMIT ${safeSignalStateLimit}`,
      [roomId]
    ),
    pool.execute(
      `SELECT m.id, m.room, m.sender_id, m.sender_name, m.is_admin,
              m.text_content, m.image_data_url, m.signal_json, m.signal_state_json,
              m.client_msg_id, m.reply_to_json, m.thread_root_id, m.created_at,
              u.full_name AS user_full_name, u.username AS user_username,
              u.role AS user_role, u.avatar_url AS user_avatar_url
       FROM (
         SELECT * FROM mfx_chat_messages
         WHERE room = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ${safeMessageLimit}
       ) m
       LEFT JOIN mfx_users u ON u.id = m.sender_id
       ORDER BY m.created_at ASC, m.id ASC`,
      [roomId]
    ),
    ])
  );

  const delRows = Array.isArray(delRowsRaw?.[0]) ? (delRowsRaw[0] as any[]) : [];
  const sigRows = Array.isArray(sigRowsRaw?.[0]) ? (sigRowsRaw[0] as any[]) : [];
  const msgRows = Array.isArray(msgRowsRaw?.[0]) ? (msgRowsRaw[0] as any[]) : [];

  const deletedKeys: string[] = [];
  const deletedSet = new Set<string>();
  for (const r of delRows) {
    const k = String(r?.msg_key || '').trim();
    if (k && !deletedSet.has(k)) {
      deletedSet.add(k);
      deletedKeys.push(k);
    }
  }

  const signalStates: Record<string, StoredSignalLifecycleState> = {};
  for (const r of sigRows) {
    const k = String(r?.signal_key || '').trim();
    if (!k || deletedSet.has(k)) continue;
    const norm = normalizeSignalState(safeJsonParse(r?.state_json));
    if (norm) signalStates[k] = norm;
  }

  const messages: StoredChatMessage[] = [];
  for (const r of msgRows) {
    const id = String(r?.id || '').trim();
    if (!id) continue;
    const clientMsgId = r?.client_msg_id ? String(r.client_msg_id).trim() : undefined;
    const keys: string[] = [];
    if (clientMsgId) keys.push(`cid:${clientMsgId.slice(0, 80)}`);
    keys.push(`id:${id.slice(0, 80)}`);
    if (keys.some((k) => deletedSet.has(k))) continue;

    const signal = safeJsonParse<StoredSignalPayload>(r?.signal_json);
    const rowSigState = normalizeSignalState(safeJsonParse(r?.signal_state_json));
    const sKey = clientMsgId ? `cid:${clientMsgId.slice(0, 80)}` : `id:${id.slice(0, 80)}`;
    const mergedSigState = signal ? mergeSignalStates(signalStates[sKey], rowSigState) : undefined;
    const replyTo = safeJsonParse<StoredReplyRef>(r?.reply_to_json);
    const imageDataUrlRaw =
      typeof r?.image_data_url === 'string' && SAFE_IMAGE_DATA_URL_RE.test(r.image_data_url)
        ? r.image_data_url
        : undefined;
    const isAdmin = Boolean(Number(r?.is_admin || 0)) || r?.user_role === 'admin';
    const senderName =
      String(r?.user_full_name || r?.user_username || r?.sender_name || 'Trader').trim().slice(0, 40) ||
      'Trader';
    const avatarUrl = sanitizeAvatarUrl(r?.user_avatar_url ? String(r.user_avatar_url) : null) || undefined;
    const threadRootId = r?.thread_root_id ? String(r.thread_root_id).trim() : undefined;

    messages.push({
      id,
      room: roomId,
      createdAt: mysqlDateToIso(r?.created_at),
      sender: senderName,
      senderId: String(r?.sender_id || ''),
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(isAdmin ? { isAdmin: true } : {}),
      text: typeof r?.text_content === 'string' ? r.text_content : '',
      ...(imageDataUrlRaw ? { imageDataUrl: imageDataUrlRaw } : {}),
      ...(signal ? { signal } : {}),
      ...(mergedSigState ? { signalState: mergedSigState } : {}),
      ...(clientMsgId ? { clientMsgId } : {}),
      ...(replyTo ? { replyTo } : {}),
      ...(threadRootId ? { threadRootId } : {}),
    });
  }

  return { messages, signalStates, deletedKeys };
}

async function upsertMessageToMysql(pool: any, msg: StoredChatMessage): Promise<void> {
  await withChatSchemaRetry(pool, () =>
    pool.execute(
      `INSERT INTO mfx_chat_messages (
      id, room, sender_id, sender_name, is_admin, text_content,
      image_data_url, signal_json, signal_state_json,
      client_msg_id, reply_to_json, thread_root_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      sender_name = VALUES(sender_name),
      is_admin = GREATEST(is_admin, VALUES(is_admin)),
      text_content = VALUES(text_content),
      image_data_url = COALESCE(VALUES(image_data_url), image_data_url),
      signal_json = COALESCE(signal_json, VALUES(signal_json)),
      signal_state_json = COALESCE(VALUES(signal_state_json), signal_state_json),
      reply_to_json = COALESCE(VALUES(reply_to_json), reply_to_json),
      thread_root_id = COALESCE(VALUES(thread_root_id), thread_root_id)`,
    [
      msg.id,
      msg.room,
      msg.senderId,
      msg.sender.slice(0, 60),
      msg.isAdmin ? 1 : 0,
      msg.text || '',
      msg.imageDataUrl || null,
      msg.signal ? JSON.stringify(msg.signal) : null,
      msg.signalState ? JSON.stringify(msg.signalState) : null,
      msg.clientMsgId || null,
      msg.replyTo ? JSON.stringify(msg.replyTo) : null,
      msg.threadRootId || null,
      toMysqlDateTime(msg.createdAt),
    ]
    )
  );

  if (msg.signal && msg.signalState) {
    const sKey = getSignalKey(msg);
    await pool.execute(
      `INSERT INTO mfx_chat_signal_states (room, signal_key, state_json)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE state_json = VALUES(state_json)`,
      [msg.room, sKey, JSON.stringify(msg.signalState)]
    );
  }
}

async function upsertSignalStateToMysql(
  pool: any,
  roomId: string,
  signalKey: string,
  state: StoredSignalLifecycleState,
  targetMsg?: StoredChatMessage
): Promise<void> {
  const stateJson = JSON.stringify(state);
  await pool.execute(
    `INSERT INTO mfx_chat_signal_states (room, signal_key, state_json)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE state_json = VALUES(state_json)`,
    [roomId, signalKey, stateJson]
  );
  if (targetMsg) {
    await pool.execute(
      `UPDATE mfx_chat_messages
       SET signal_state_json = ?
       WHERE room = ? AND (id = ? OR client_msg_id = ?)`,
      [stateJson, roomId, targetMsg.id, targetMsg.clientMsgId || targetMsg.id]
    );
  }
}

async function deleteMessagesFromMysql(
  pool: any,
  roomId: string,
  keys: string[],
  deletedBy: string,
  clearAll: boolean
): Promise<void> {
  if (clearAll) {
    await pool.execute(`DELETE FROM mfx_chat_messages WHERE room = ?`, [roomId]);
    await pool.execute(`DELETE FROM mfx_chat_signal_states WHERE room = ?`, [roomId]);
  } else if (keys.length > 0) {
    const idValues: string[] = [];
    const cidValues: string[] = [];
    for (const k of keys) {
      if (k.startsWith('id:')) idValues.push(k.slice(3));
      else if (k.startsWith('cid:')) cidValues.push(k.slice(4));
      else {
        idValues.push(k);
        cidValues.push(k);
      }
    }
    if (idValues.length > 0) {
      const ph = idValues.map(() => '?').join(',');
      await pool.execute(`DELETE FROM mfx_chat_messages WHERE room = ? AND id IN (${ph})`, [
        roomId,
        ...idValues,
      ]);
    }
    if (cidValues.length > 0) {
      const ph = cidValues.map(() => '?').join(',');
      await pool.execute(
        `DELETE FROM mfx_chat_messages WHERE room = ? AND client_msg_id IN (${ph})`,
        [roomId, ...cidValues]
      );
    }
    const sigPh = keys.map(() => '?').join(',');
    await pool.execute(
      `DELETE FROM mfx_chat_signal_states WHERE room = ? AND signal_key IN (${sigPh})`,
      [roomId, ...keys]
    );
  }

  for (const k of keys.slice(-MAX_ROOM_DELETED_KEYS)) {
    const cleanKey = String(k || '').trim().slice(0, 120);
    if (!cleanKey) continue;
    await pool.execute(
      `INSERT INTO mfx_chat_deleted_keys (room, msg_key, deleted_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE deleted_by = VALUES(deleted_by), created_at = CURRENT_TIMESTAMP(3)`,
      [roomId, cleanKey, deletedBy.slice(0, 80)]
    );
  }
}

function extractValidQuoteSnapshot(quote: any, nowMs: number): SignalLiveQuoteSnapshot | null {
  if (!quote || typeof quote !== 'object') return null;
  if (quote.stale === true) return null;
  if (quote.marketState === 'closed') return null;
  if (typeof quote.quoteAgeSeconds === 'number' && quote.quoteAgeSeconds > 90) {
    return null;
  }

  const bid = typeof quote.bid === 'number' && Number.isFinite(quote.bid) ? quote.bid : 0;
  const ask = typeof quote.ask === 'number' && Number.isFinite(quote.ask) ? quote.ask : 0;
  const mid = typeof quote.mid === 'number' && Number.isFinite(quote.mid) ? quote.mid : 0;
  const last = typeof quote.last === 'number' && Number.isFinite(quote.last) ? quote.last : 0;

  if (bid > 0 && ask > 0 && (ask < bid * 0.99 || (ask - bid) / bid > 0.1)) {
    return null;
  }

  const price =
    mid > 0
      ? mid
      : bid > 0 && ask > 0
        ? (bid + ask) / 2
        : bid > 0
          ? bid
          : last > 0
            ? last
            : 0;

  if (!Number.isFinite(price) || price <= 0) return null;

  const quoteTs =
    parseQuoteTimestampMs(quote.lastQuoteAt) ??
    parseQuoteTimestampMs(quote.timestamp) ??
    parseQuoteTimestampMs(quote.time) ??
    nowMs;

  return {
    price,
    quoteTs,
    updatedAt: nowMs,
    marketState: typeof quote.marketState === 'string' ? quote.marketState : 'open',
    source: 'backend_live',
  };
}

async function fetchBackendLiveQuotes(
  symbolCodes: string[]
): Promise<Map<string, SignalLiveQuoteSnapshot>> {
  const result = new Map<string, SignalLiveQuoteSnapshot>();
  const cleanCodes = Array.from(
    new Set(
      symbolCodes
        .map((c) => normalizeSignalSymbolCode(c))
        .filter((c) => SAFE_SYMBOL_CODE_RE.test(c))
    )
  );
  if (cleanCodes.length === 0) return result;

  const nowMs = Date.now();
  try {
    const query = cleanCodes.map((c) => `symbols=${encodeURIComponent(c)}`).join('&');
    const res = await fetch(`https://biquote.io/api/latest?${query}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
    });
    if (res.ok) {
      const data: any = await res.json().catch(() => null);
      if (data && typeof data === 'object') {
        for (const code of cleanCodes) {
          const snap = extractValidQuoteSnapshot(data[code], nowMs);
          if (snap) result.set(code, snap);
        }
      }
    }
  } catch {
    // Fallback below per missing symbol
  }

  const missingCodes = cleanCodes.filter((c) => !result.has(c));
  if (missingCodes.length > 0) {
    await Promise.all(
      missingCodes.slice(0, 6).map(async (code) => {
        try {
          const res = await fetch(`https://biquote.io/api/${encodeURIComponent(code)}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(2500),
            cache: 'no-store',
          });
          if (!res.ok) return;
          const quote: any = await res.json().catch(() => null);
          const snap = extractValidQuoteSnapshot(quote, Date.now());
          if (snap) result.set(code, snap);
        } catch {
          // ignore
        }
      })
    );
  }

  return result;
}

async function verifyRoomSignalsInternal(
  roomId: string,
  options?: { force?: boolean; env?: Env }
): Promise<boolean> {
  const pool = await getMysqlPool(options?.env);
  const db = pool ? null : await loadDb(options?.env);
  const room = pool ? await loadRoomFromMysql(pool, roomId) : getOrCreateRoom(db!, roomId);
  const deletedSet = new Set(room.deletedKeys);

  const unresolved = room.messages.filter((m) => {
    if (!m.signal) return false;
    if (getMessageKeys(m).some((k) => deletedSet.has(k))) return false;
    const sKey = getSignalKey(m);
    const merged = mergeSignalStates(room.signalStates[sKey], m.signalState) || {
      status: 'pending' as const,
    };
    return merged.status !== 'tp' && merged.status !== 'sl';
  });

  if (unresolved.length === 0) {
    return false;
  }

  const nowMs = Date.now();
  const force = Boolean(options?.force);
  const lastLive = lastRoomLiveCheckAt.get(roomId) || 0;
  if (!force && nowMs - lastLive < ROOM_LIVE_VERIFY_COOLDOWN_MS) {
    return false;
  }
  lastRoomLiveCheckAt.set(roomId, nowMs);

  const codes = Array.from(
    new Set(
      unresolved
        .map((m) => normalizeSignalSymbolCode(m.signal!.symbolCode))
        .filter((c) => SAFE_SYMBOL_CODE_RE.test(c))
    )
  );

  const liveQuotes = await fetchBackendLiveQuotes(codes);
  let mutated = false;
  const unresolvedAfterLive: StoredChatMessage[] = [];

  for (const msg of unresolved) {
    const sig = msg.signal!;
    const sKey = getSignalKey(msg);
    const curState: StoredSignalLifecycleState = mergeSignalStates(
      room.signalStates[sKey],
      msg.signalState
    ) || { status: 'pending' };

    if (curState.status === 'tp' || curState.status === 'sl') continue;

    const cleanCode = normalizeSignalSymbolCode(sig.symbolCode);
    const liveTick = liveQuotes.get(cleanCode) || null;
    const cursorKey = `${roomId}:${sKey}`;
    const cursor = backendTickCursors.get(cursorKey) || {};
    const pipSize = getSignalPipSize(sig.symbolCode, sig.symbolId, sig.entry);

    if (curState.status === 'running' && curState.activatedAt) {
      const actMs = Date.parse(curState.activatedAt);
      if (Number.isFinite(actMs) && actMs > 0) {
        cursor.activatedTickTs = Math.max(cursor.activatedTickTs || 0, actMs);
      }
    }

    const evalRes = evaluateSignalLiveTick({
      signal: sig,
      currentState: curState,
      createdAtIso: msg.createdAt,
      tick: liveTick,
      pipSize,
      nowMs: Date.now(),
      lastEvaluatedTickTs: cursor.lastEvaluatedTickTs,
      lastEvaluatedPrice: cursor.lastEvaluatedPrice,
      prevPrice: cursor.prevPrice,
      activatedTickTs: cursor.activatedTickTs,
    });

    if (evalRes.shouldRecordPrice && liveTick) {
      cursor.lastEvaluatedTickTs = evalRes.effectiveQuoteTs || liveTick.quoteTs;
      cursor.lastEvaluatedPrice = liveTick.price;
      cursor.prevPrice = liveTick.price;
      if (evalRes.nextState?.status === 'running' && evalRes.effectiveQuoteTs) {
        cursor.activatedTickTs = evalRes.effectiveQuoteTs;
      }
      backendTickCursors.set(cursorKey, cursor);
    }

    recordSignalDiagnostic({
      signalKey: sKey,
      symbolCode: sig.symbolCode,
      side: sig.side,
      currentStatus: curState.status,
      nextStatus: evalRes.nextState?.status,
      reasonCode: evalRes.reasonCode,
      reasonDetail: evalRes.reasonDetail,
      livePrice: liveTick?.price,
      quoteTsIso: liveTick?.quoteTs ? new Date(liveTick.quoteTs).toISOString() : undefined,
      source: 'backend_live',
    });

    if (
      evalRes.nextState &&
      signalStateRank(evalRes.nextState.status) > signalStateRank(curState.status)
    ) {
      room.signalStates[sKey] = evalRes.nextState;
      for (let i = 0; i < room.messages.length; i += 1) {
        if (room.messages[i].signal && getMessageKeys(room.messages[i]).includes(sKey)) {
          room.messages[i] = { ...room.messages[i], signalState: evalRes.nextState };
        }
      }
      mutated = true;
      broadcastCommunityRoomEvent({
        type: 'chat:signal_state',
        room: roomId,
        signalKey: sKey,
        state: evalRes.nextState,
        serverTimeMs: Date.now(),
      });
      if (evalRes.nextState.status !== 'tp' && evalRes.nextState.status !== 'sl') {
        unresolvedAfterLive.push({ ...msg, signalState: evalRes.nextState });
      }
    } else {
      unresolvedAfterLive.push(msg);
    }
  }

  // Fallback to 1m historical candles if LIVE feed failed OR signals stayed unresolved >= 20s (e.g. app minimized/reopened)
  const lastCandleCheck = lastRoomCandleCheckAt.get(roomId) || 0;
  if (
    unresolvedAfterLive.length > 0 &&
    (force || Date.now() - lastCandleCheck >= ROOM_CANDLE_VERIFY_COOLDOWN_MS)
  ) {
    const bySymbol = new Map<string, StoredChatMessage[]>();
    const evalWallMs = Date.now();
    for (const msg of unresolvedAfterLive) {
      const cleanCode = normalizeSignalSymbolCode(msg.signal!.symbolCode);
      const missingLive = !liveQuotes.has(cleanCode);
      const createdMs = Date.parse(msg.createdAt) || 0;
      if (!missingLive && (createdMs <= 0 || evalWallMs - createdMs < 20_000)) {
        continue;
      }
      const list = bySymbol.get(cleanCode) || [];
      list.push(msg);
      bySymbol.set(cleanCode, list);
    }

    if (bySymbol.size > 0) {
      lastRoomCandleCheckAt.set(roomId, evalWallMs);
      for (const [cleanCode, sigMsgs] of bySymbol.entries()) {
        try {
          const tvBars = await fetchTradingViewCandles(cleanCode, '1m', 500);
          const evalNowSec = Math.floor(Date.now() / 1000);
          const bars: SignalCandleBar[] = tvBars
            .map((b) => ({
              time:
                typeof b.epoch === 'number' && b.epoch > 0
                  ? b.epoch
                  : Math.floor(Date.parse(b.openTime) / 1000),
              open: Number(b.open),
              high: Number(b.high),
              low: Number(b.low),
              close: Number(b.close),
            }))
            .filter((b) => Number.isFinite(b.time) && b.time > 0 && b.high > 0 && b.low > 0);

          for (const msg of sigMsgs) {
            const sig = msg.signal!;
            const sKey = getSignalKey(msg);
            const curState: StoredSignalLifecycleState = mergeSignalStates(
              room.signalStates[sKey],
              msg.signalState
            ) || { status: 'pending' };
            if (curState.status === 'tp' || curState.status === 'sl') continue;

            const pipSize = getSignalPipSize(sig.symbolCode, sig.symbolId, sig.entry);
            const candleRes = evaluateSignal1mCandles({
              signal: sig,
              currentState: curState,
              createdAtIso: msg.createdAt,
              bars,
              evalNowSec,
              pipSize,
            });

            recordSignalDiagnostic({
              signalKey: sKey,
              symbolCode: sig.symbolCode,
              side: sig.side,
              currentStatus: curState.status,
              nextStatus: candleRes.nextState?.status,
              reasonCode: candleRes.reasonCode,
              reasonDetail: candleRes.reasonDetail,
              source: 'backend_candle_1m',
            });

            if (
              candleRes.nextState &&
              signalStateRank(candleRes.nextState.status) > signalStateRank(curState.status)
            ) {
              room.signalStates[sKey] = candleRes.nextState;
              for (let i = 0; i < room.messages.length; i += 1) {
                if (room.messages[i].signal && getMessageKeys(room.messages[i]).includes(sKey)) {
                  room.messages[i] = { ...room.messages[i], signalState: candleRes.nextState };
                }
              }
              mutated = true;
              broadcastCommunityRoomEvent({
                type: 'chat:signal_state',
                room: roomId,
                signalKey: sKey,
                state: candleRes.nextState,
                serverTimeMs: Date.now(),
              });
            }
          }
        } catch (err: any) {
          for (const msg of sigMsgs) {
            const sig = msg.signal!;
            const sKey = getSignalKey(msg);
            recordSignalDiagnostic({
              signalKey: sKey,
              symbolCode: sig.symbolCode,
              side: sig.side,
              currentStatus: msg.signalState?.status || 'pending',
              reasonCode: 'candle_fallback_no_bars',
              reasonDetail: `Fallback candle 1m gagal dimuat di backend: ${err?.message || 'network error'}`,
              source: 'backend_candle_1m',
            });
          }
        }
      }
    }
  }

  if (mutated) {
    if (pool) {
      for (const msg of room.messages) {
        if (!msg.signal) continue;
        const sKey = getSignalKey(msg);
        const st = room.signalStates[sKey];
        if (st && st.status !== 'pending') {
          try {
            await upsertSignalStateToMysql(pool, roomId, sKey, st, msg);
          } catch {
            // non-fatal background update error
          }
        }
      }
    } else if (db) {
      const keys = Object.keys(room.signalStates);
      if (keys.length > MAX_ROOM_SIGNAL_STATES) {
        for (const oldKey of keys.slice(0, keys.length - MAX_ROOM_SIGNAL_STATES)) {
          delete room.signalStates[oldKey];
        }
      }
      await saveDb(db, options?.env);
    }
  }

  return mutated;
}

export async function verifyRoomSignals(
  roomId: string,
  options?: { force?: boolean; env?: Env }
): Promise<boolean> {
  if (!isNodeRuntime()) {
    return verifyRoomSignalsInternal(roomId, options).catch((err) => {
      console.warn(`[SignalTracker][Worker] verifyRoomSignals error for ${roomId}:`, err);
      return false;
    });
  }

  const existing = roomVerifyInFlight.get(roomId);
  if (existing) return existing;

  const task = verifyRoomSignalsInternal(roomId, options)
    .catch((err) => {
      console.warn(`[SignalTracker][Backend] verifyRoomSignals error for ${roomId}:`, err);
      return false;
    })
    .finally(() => {
      roomVerifyInFlight.delete(roomId);
    });

  roomVerifyInFlight.set(roomId, task);
  return task;
}

export async function verifyAllActiveRoomsSignals(env?: Env): Promise<void> {
  const pool = await getMysqlPool(env);
  const roomIds = [DEFAULT_PUBLIC_ROOM_ID, ANNOUNCEMENTS_ROOM_ID];
  if (pool) {
    for (const roomId of roomIds) {
      try {
        const room = await loadRoomFromMysql(pool, roomId);
        const hasUnresolved = room.messages.some((m) => {
          if (!m.signal) return false;
          const sKey = getSignalKey(m);
          const st = mergeSignalStates(room.signalStates?.[sKey], m.signalState);
          const status = st?.status || 'pending';
          return status !== 'tp' && status !== 'sl';
        });
        if (hasUnresolved) {
          await verifyRoomSignals(roomId, { env });
        }
      } catch {
        // ignore transient DB error in background loop
      }
    }
    return;
  }

  const db = await loadDb();
  for (const roomId of roomIds) {
    const room = db[roomId];
    if (!room || !Array.isArray(room.messages)) continue;
    const deletedSet = new Set(room.deletedKeys || []);
    const hasUnresolved = room.messages.some((m) => {
      if (!m.signal) return false;
      if (getMessageKeys(m).some((k) => deletedSet.has(k))) return false;
      const sKey = getSignalKey(m);
      const st = mergeSignalStates(room.signalStates?.[sKey], m.signalState);
      const status = st?.status || 'pending';
      return status !== 'tp' && status !== 'sl';
    });
    if (hasUnresolved) {
      await verifyRoomSignals(roomId, { env });
    }
  }
}

export function startCommunitySignalTrackerDaemon(): void {
  if (!isNodeRuntime()) return;
  if (daemonIntervalId) return;

  void verifyAllActiveRoomsSignals();
  daemonIntervalId = setInterval(() => {
    if (daemonRunning) return;
    daemonRunning = true;
    void verifyAllActiveRoomsSignals().finally(() => {
      daemonRunning = false;
    });
  }, 4_000);
}

export function stopCommunitySignalTrackerDaemon(): void {
  if (daemonIntervalId) {
    clearInterval(daemonIntervalId);
    daemonIntervalId = null;
  }
  daemonRunning = false;
}

// GET /api/community/messages?room=...
export async function handleGetCommunityMessages(
  url: URL,
  env?: Env,
  req?: Request
): Promise<Response> {
  const roomId = sanitizeCommunityRoomId(url.searchParams.get('room'));
  const dmParticipants = parseDmRoomParticipants(roomId);

  if (dmParticipants) {
    if (!req) {
      return communityError(req, 'Akses pesan pribadi memerlukan autentikasi.', 401);
    }
    const authRes = await getAuthenticatedUserDetailed(req, env);
    if (!authRes.auth) {
      if (authRes.transientError) {
        return communityError(
          req,
          'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
          503
        );
      }
      return communityError(req, 'Silakan masuk untuk membaca pesan pribadi.', 401);
    }
    if (!dmParticipants.includes(authRes.auth.user.id)) {
      return communityError(req, 'Anda tidak memiliki akses ke percakapan pribadi ini.', 403);
    }
  } else {
    // Run authoritative backend verification before serving room state (non-blocking timeout 3.2s on Node; bounded 2s on Workers)
    const verifyTimeoutMs = isNodeRuntime() ? 3200 : 2000;
    let verifyTimer: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([
      verifyRoomSignals(roomId, { env }),
      new Promise<boolean>((resolve) => {
        verifyTimer = setTimeout(() => resolve(false), verifyTimeoutMs);
      }),
    ]).finally(() => {
      if (verifyTimer) clearTimeout(verifyTimer);
    });
  }

  const pool = await getMysqlPool(env);
  let room: CommunityRoomStore;
  if (pool) {
    try {
      room = await loadRoomFromMysql(pool, roomId);
    } catch (err) {
      console.error('[Community] MySQL load failed, falling back:', err);
      const db = await loadDb(env);
      room = getOrCreateRoom(db, roomId);
    }
  } else {
    const db = await loadDb(env);
    room = getOrCreateRoom(db, roomId);
  }

  let viewerUserId: string | null = null;
  if (req && !dmParticipants) {
    const authOpt = await getAuthenticatedUserDetailed(req, env).catch(() => ({ auth: null }));
    viewerUserId = authOpt.auth?.user.id || null;
  }
  const socialSnapshot = !dmParticipants
    ? await loadSocialSnapshot(env, viewerUserId, roomId).catch(() => null)
    : null;

  const deletedSet = new Set(room.deletedKeys);

  const visibleMessages = room.messages
    .filter((m) => !getMessageKeys(m).some((k) => deletedSet.has(k)))
    .map((m) => {
      let next: StoredChatMessage = m;
      if (m.signal) {
        const sKey = getSignalKey(m);
        const merged = mergeSignalStates(room.signalStates[sKey], m.signalState);
        if (merged) next = { ...next, signalState: merged };
      }
      if (socialSnapshot) {
        const lookupQuote =
          socialSnapshot.quotesByPost[m.id] ||
          (m.clientMsgId ? socialSnapshot.quotesByPost[m.clientMsgId] : undefined);
        const lookupEng =
          socialSnapshot.engagementsByPost[m.id] ||
          (m.clientMsgId ? socialSnapshot.engagementsByPost[m.clientMsgId] : undefined);
        const pinnedId = socialSnapshot.pinnedPostIdByRoom[roomId];
        const isPinned = Boolean(
          pinnedId && (pinnedId === m.id || (m.clientMsgId && pinnedId === m.clientMsgId))
        );
        if (lookupQuote && !next.quotedPost) {
          next = { ...next, quotedPost: lookupQuote };
        }
        if (lookupEng || isPinned) {
          next = {
            ...next,
            engagement: {
              likes: lookupEng?.likes || 0,
              reposts: lookupEng?.reposts || 0,
              quotes: lookupEng?.quotes || 0,
              bookmarks: lookupEng?.bookmarks || 0,
              likedByMe: Boolean(lookupEng?.likedByMe),
              repostedByMe: Boolean(lookupEng?.repostedByMe),
              bookmarkedByMe: Boolean(lookupEng?.bookmarkedByMe),
              repostedBy: lookupEng?.repostedBy || [],
              ...(isPinned ? { pinned: true } : {}),
            },
          };
        }
      }
      return next;
    });

  return communityJson(req, {
    status: 'success',
    room: roomId,
    dbEngine: pool ? 'mysql' : 'local-fallback',
    serverTimeMs: Date.now(),
    messages: visibleMessages,
    signalStates: room.signalStates,
    deletedKeys: room.deletedKeys,
    ...(socialSnapshot
      ? {
          social: {
            myLikedIds: socialSnapshot.myLikedIds,
            myRepostedIds: socialSnapshot.myRepostedIds,
            myBookmarkedIds: socialSnapshot.myBookmarkedIds,
            myFollowingIds: socialSnapshot.myFollowingIds,
            pinnedPostId: socialSnapshot.pinnedPostIdByRoom[roomId] || null,
          },
        }
      : {}),
  });
}

// POST /api/community/messages
export async function handlePostCommunityMessage(
  req: Request,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  try {
    const authRes = await getAuthenticatedUserDetailed(req, env);
    if (!authRes.auth) {
      if (authRes.transientError) {
        return communityError(
          req,
          'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
          503
        );
      }
      return communityError(
        req,
        'Silakan masuk ke akun MasterFX terlebih dahulu untuk mengirim pesan.',
        401
      );
    }
    const auth = authRes.auth;
    if (!isTrustedMutationRequest(req, auth.source)) {
      return communityError(req, 'Permintaan tidak diizinkan.', 403);
    }

    const body = await req.json();
    const roomId = sanitizeCommunityRoomId(body?.room);
    const dmParticipants = parseDmRoomParticipants(roomId);
    if (dmParticipants && !dmParticipants.includes(auth.user.id)) {
      return communityError(req, 'Anda tidak memiliki akses ke percakapan pribadi ini.', 403);
    }
    const isStaff = isStaffRole(auth.user.role);
    const cleanMsg = sanitizeMessage(body?.message, roomId, {
      id: auth.user.id,
      displayName: auth.user.fullName || auth.user.username,
      isStaff,
    });
    if (!cleanMsg) {
      return communityError(req, 'Format pesan community tidak valid', 400);
    }
    if (dmParticipants && cleanMsg.signal) {
      return communityError(req, 'Kartu sinyal hanya tersedia di saluran publik.', 400);
    }
    const avatarUrl = sanitizeAvatarUrl(auth.user.avatarUrl || null);
    if (avatarUrl) {
      cleanMsg.avatarUrl = avatarUrl;
    }

    const pool = await getMysqlPool(env);
    const db = pool ? null : await loadDb(env);
    const room = pool ? await loadRoomFromMysql(pool, roomId) : getOrCreateRoom(db!, roomId);

    if (roomId === ANNOUNCEMENTS_ROOM_ID && !isStaff) {
      if (cleanMsg.signal) {
        return errorResponse('Hanya Admin yang dapat memposting sinyal di Pengumuman.', 403);
      }
      const replyTargetId = cleanMsg.replyTo ? String(cleanMsg.replyTo.id || '').trim() : '';
      const threadTargetId = cleanMsg.threadRootId ? cleanMsg.threadRootId.trim() : '';
      const lookupIds = [threadTargetId, replyTargetId].filter(Boolean);
      const matchedTarget =
        lookupIds.length > 0
          ? room.messages.find((m) =>
              lookupIds.includes(String(m.id)) ||
              (m.clientMsgId ? lookupIds.includes(String(m.clientMsgId)) : false)
            )
          : undefined;

      if (!matchedTarget) {
        return errorResponse(
          'Hanya Admin yang dapat membuat pengumuman baru. Gunakan Balas untuk berkomentar.',
          403
        );
      }

      const resolvedRootKey = matchedTarget.threadRootId
        ? matchedTarget.threadRootId
        : matchedTarget.clientMsgId || matchedTarget.id;
      cleanMsg.threadRootId = resolvedRootKey;
      if (!cleanMsg.replyTo) {
        const snippet =
          matchedTarget.text.trim().slice(0, 180) ||
          (matchedTarget.imageDataUrl ? '[Gambar]' : '[Pengumuman]');
        cleanMsg.replyTo = {
          id: matchedTarget.clientMsgId || matchedTarget.id,
          sender: matchedTarget.sender,
          ...(matchedTarget.isAdmin ? { senderIsAdmin: true } : {}),
          text: snippet,
        };
      }
    }

    if (cleanMsg.replyTo && cleanMsg.replyTo.senderIsAdmin) {
      const targetKey = String(cleanMsg.replyTo.id || '');
      const repliedMsg = room.messages.find(
        (m) => m.id === targetKey || m.clientMsgId === targetKey
      );
      if (repliedMsg && !repliedMsg.isAdmin) {
        delete cleanMsg.replyTo.senderIsAdmin;
      }
    }

    const deletedSet = new Set(room.deletedKeys);
    const msgKeys = getMessageKeys(cleanMsg);

    if (msgKeys.some((k) => deletedSet.has(k))) {
      return jsonResponse(
        {
          status: 'ignored',
          reason: 'deleted',
          deletedKeys: room.deletedKeys,
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    const existingIdx = room.messages.findIndex((existing) =>
      getMessageKeys(existing).some((k) => msgKeys.includes(k))
    );

    let persistedMsg: StoredChatMessage;

    if (existingIdx >= 0) {
      const prev = room.messages[existingIdx];
      const sKey = prev.signal ? getSignalKey(prev) : getSignalKey(cleanMsg);
      const authoritativeState = prev.signal
        ? room.signalStates[sKey] || prev.signalState || { status: 'pending' }
        : undefined;
      persistedMsg = {
        ...prev,
        ...cleanMsg,
        createdAt: prev.createdAt,
        signal: prev.signal || cleanMsg.signal,
        isAdmin: prev.isAdmin || cleanMsg.isAdmin ? true : undefined,
        sender: prev.sender || cleanMsg.sender,
        senderId: prev.senderId,
        ...(authoritativeState ? { signalState: authoritativeState } : {}),
      };
      room.messages[existingIdx] = persistedMsg;
    } else {
      if (cleanMsg.signal) {
        // Enforce mandatory PENDING status on initial signal creation
        cleanMsg.signal = {
          ...cleanMsg.signal,
          initialStatus: 'pending',
        };
        cleanMsg.signalState = { status: 'pending' };
        const sKey = getSignalKey(cleanMsg);
        room.signalStates[sKey] = { status: 'pending' };
      }
      persistedMsg = cleanMsg;
      room.messages.push(persistedMsg);
      room.messages.sort((a, b) => {
        const ta = Date.parse(a.createdAt) || 0;
        const tb = Date.parse(b.createdAt) || 0;
        return ta !== tb ? ta - tb : String(a.id).localeCompare(String(b.id));
      });
      if (room.messages.length > MAX_ROOM_MESSAGES) {
        room.messages = room.messages.slice(-MAX_ROOM_MESSAGES);
      }
    }

    const cleanQuotedPost = !dmParticipants ? sanitizeQuotedPost(body?.message?.quotedPost) : undefined;
    if (cleanQuotedPost) {
      persistedMsg.quotedPost = cleanQuotedPost;
    }

    if (pool) {
      await upsertMessageToMysql(pool, persistedMsg);
    } else if (db) {
      await saveDb(db, env);
    }
    if (cleanQuotedPost) {
      await saveQuotedPost(persistedMsg.id, cleanQuotedPost, env).catch(() => {});
      if (persistedMsg.clientMsgId && persistedMsg.clientMsgId !== persistedMsg.id) {
        await saveQuotedPost(persistedMsg.clientMsgId, cleanQuotedPost, env).catch(() => {});
      }
    }

    if (existingIdx < 0) {
      const repliedMessage = persistedMsg.replyTo?.id
        ? room.messages.find(
            (m) =>
              m.id === String(persistedMsg.replyTo!.id) ||
              m.clientMsgId === String(persistedMsg.replyTo!.id)
          )
        : undefined;
      const recentSendersMap = new Map<string, string>();
      for (const m of room.messages.slice(-40)) {
        if (m.senderId && m.sender && m.senderId !== persistedMsg.senderId) {
          recentSendersMap.set(m.senderId, m.sender);
        }
      }
      const evt: CommunityMessageNotificationEvent = {
        roomId,
        message: persistedMsg,
        repliedMessage,
        recentSenders: Array.from(recentSendersMap.entries()).map(([senderId, sender]) => ({
          senderId,
          sender,
        })),
      };
      for (const cb of communityMessageListeners) {
        try {
          cb(evt);
        } catch {
          // ignore listener errors
        }
      }
      // Forward to remote/default VPS when running stateless (Cloudflare Workers) or paired with external VPS
      const forwardPromise = forwardCommunityEventToRemoteVps(evt, req, env).catch(() => false);
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(forwardPromise);
      } else {
        void forwardPromise;
      }
    }

    const serverTimeMs = Date.now();
    broadcastCommunityRoomEvent({
      type: 'chat:message',
      room: roomId,
      message: persistedMsg,
      serverTimeMs,
    });

    return communityJson(req, {
      status: 'success',
      dbEngine: pool ? 'mysql' : 'local-fallback',
      serverTimeMs,
      message: persistedMsg,
    });
  } catch (err: any) {
    return communityError(req, err?.message || 'Gagal menyimpan pesan community', 400);
  }
}

// POST /api/community/signal-state
export async function handlePostCommunitySignalState(req: Request, env?: Env): Promise<Response> {
  try {
    const body = await req.json();
    const roomId = sanitizeCommunityRoomId(body?.room);
    if (isDmRoomId(roomId)) {
      return communityError(req, 'Status sinyal tidak berlaku di percakapan pribadi.', 400);
    }
    const signalKey =
      typeof body?.signalKey === 'string' ? body.signalKey.trim().slice(0, 120) : '';
    const state = normalizeSignalState(body?.state);
    if (!signalKey || !state) {
      return errorResponse('Payload signal state tidak valid', 400);
    }

    const pool = await getMysqlPool(env);
    const db = pool ? null : await loadDb(env);
    const room = pool ? await loadRoomFromMysql(pool, roomId) : getOrCreateRoom(db!, roomId);
    if (room.deletedKeys.includes(signalKey)) {
      return jsonResponse(
        { status: 'ignored', reason: 'deleted', serverTimeMs: Date.now() },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    const targetMsg = room.messages.find((m) => m.signal && getMessageKeys(m).includes(signalKey));
    if (!targetMsg || !targetMsg.signal) {
      return jsonResponse(
        { status: 'ignored', reason: 'signal_not_found', serverTimeMs: Date.now() },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    const canonicalKey = getSignalKey(targetMsg);
    const existingState: StoredSignalLifecycleState =
      room.signalStates[canonicalKey] ||
      room.signalStates[signalKey] ||
      targetMsg.signalState || { status: 'pending' };

    // Final state (TP or SL) is strictly immutable once reached
    if (existingState.status === 'tp' || existingState.status === 'sl') {
      return jsonResponse(
        {
          status: 'already_final',
          signalKey: canonicalKey,
          state: existingState,
          serverTimeMs: Date.now(),
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    const nowMs = Date.now();
    const createdMs = Date.parse(targetMsg.createdAt);

    // Prevent regressing RUNNING -> PENDING
    if (existingState.status === 'running' && state.status === 'pending') {
      recordSignalDiagnostic({
        signalKey: canonicalKey,
        symbolCode: targetMsg.signal.symbolCode,
        side: targetMsg.signal.side,
        currentStatus: existingState.status,
        reasonCode: 'backend_sync_rejected',
        reasonDetail: 'cannot_revert_running_to_pending',
        source: 'backend_post_signal_state',
      });
      return jsonResponse(
        {
          status: 'ignored',
          reason: 'cannot_revert_running_to_pending',
          signalKey: canonicalKey,
          state: existingState,
          serverTimeMs: nowMs,
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    // Prevent skipping RUNNING unless verified 1m candle catch-up provides a valid activation timestamp before close
    if (existingState.status === 'pending' && (state.status === 'tp' || state.status === 'sl')) {
      const actMs = state.activatedAt ? Date.parse(state.activatedAt) : NaN;
      const closeMs = state.closedAt ? Date.parse(state.closedAt) : NaN;
      const hasValidCandleCatchUp =
        state.verifiedBy === 'candle_1m' &&
        Number.isFinite(actMs) &&
        Number.isFinite(closeMs) &&
        actMs > 0 &&
        closeMs > actMs &&
        (!Number.isFinite(createdMs) || actMs >= createdMs - CLOCK_SKEW_TOLERANCE_MS) &&
        actMs <= nowMs + 60_000;

      if (!hasValidCandleCatchUp) {
        recordSignalDiagnostic({
          signalKey: canonicalKey,
          symbolCode: targetMsg.signal.symbolCode,
          side: targetMsg.signal.side,
          currentStatus: existingState.status,
          reasonCode: 'backend_sync_rejected',
          reasonDetail: 'cannot_finalize_pending_signal',
          source: 'backend_post_signal_state',
        });
        return jsonResponse(
          {
            status: 'ignored',
            reason: 'cannot_finalize_pending_signal',
            signalKey: canonicalKey,
            state: existingState,
            serverTimeMs: nowMs,
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }
    }

    // Idempotent handling when already RUNNING
    if (existingState.status === 'running' && state.status === 'running') {
      return jsonResponse(
        {
          status: 'already_running',
          signalKey: canonicalKey,
          state: existingState,
          serverTimeMs: nowMs,
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    let nextState: StoredSignalLifecycleState;

    if (state.status === 'running') {
      if (state.verifiedBy !== 'live_tick' && state.verifiedBy !== 'candle_1m') {
        recordSignalDiagnostic({
          signalKey: canonicalKey,
          symbolCode: targetMsg.signal.symbolCode,
          side: targetMsg.signal.side,
          currentStatus: existingState.status,
          reasonCode: 'backend_sync_rejected',
          reasonDetail: 'unverified_activation',
          source: 'backend_post_signal_state',
        });
        return jsonResponse(
          {
            status: 'ignored',
            reason: 'unverified_activation',
            signalKey: canonicalKey,
            state: existingState,
            serverTimeMs: nowMs,
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }
      const rawActivatedMs = state.activatedAt ? Date.parse(state.activatedAt) : NaN;
      if (
        !Number.isFinite(rawActivatedMs) ||
        (Number.isFinite(createdMs) && rawActivatedMs < createdMs - CLOCK_SKEW_TOLERANCE_MS) ||
        rawActivatedMs > nowMs + 60_000
      ) {
        recordSignalDiagnostic({
          signalKey: canonicalKey,
          symbolCode: targetMsg.signal.symbolCode,
          side: targetMsg.signal.side,
          currentStatus: existingState.status,
          reasonCode: 'backend_sync_rejected',
          reasonDetail: `invalid_activation_timestamp (${state.activatedAt})`,
          source: 'backend_post_signal_state',
        });
        return jsonResponse(
          {
            status: 'ignored',
            reason: 'invalid_activation_timestamp',
            signalKey: canonicalKey,
            state: existingState,
            serverTimeMs: nowMs,
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }

      const normalizedActMs = Number.isFinite(createdMs)
        ? Math.max(rawActivatedMs, createdMs + 1)
        : rawActivatedMs;

      nextState = {
        status: 'running',
        activatedAt: new Date(normalizedActMs).toISOString(),
        verifiedBy: state.verifiedBy,
        ...(typeof state.hitPrice === 'number' && Number.isFinite(state.hitPrice) && state.hitPrice > 0
          ? { hitPrice: state.hitPrice }
          : {}),
      };
    } else if (state.status === 'tp' || state.status === 'sl') {
      if (
        (state.verifiedBy !== 'live_tick' && state.verifiedBy !== 'candle_1m') ||
        typeof state.hitPrice !== 'number' ||
        !Number.isFinite(state.hitPrice) ||
        state.hitPrice <= 0
      ) {
        recordSignalDiagnostic({
          signalKey: canonicalKey,
          symbolCode: targetMsg.signal.symbolCode,
          side: targetMsg.signal.side,
          currentStatus: existingState.status,
          reasonCode: 'backend_sync_rejected',
          reasonDetail: 'unverified_transition',
          source: 'backend_post_signal_state',
        });
        return jsonResponse(
          {
            status: 'ignored',
            reason: 'unverified_transition',
            signalKey: canonicalKey,
            state: existingState,
            serverTimeMs: nowMs,
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }

      const sig = targetMsg.signal;
      const validPrice =
        state.status === 'tp'
          ? sig.side === 'BUY'
            ? state.hitPrice >= sig.tp
            : state.hitPrice <= sig.tp
          : sig.side === 'BUY'
            ? state.hitPrice <= sig.sl
            : state.hitPrice >= sig.sl;
      if (!validPrice) {
        recordSignalDiagnostic({
          signalKey: canonicalKey,
          symbolCode: sig.symbolCode,
          side: sig.side,
          currentStatus: existingState.status,
          reasonCode: 'backend_sync_rejected',
          reasonDetail: `invalid_hit_price (${state.hitPrice} for ${sig.side} ${state.status})`,
          livePrice: state.hitPrice,
          source: 'backend_post_signal_state',
        });
        return jsonResponse(
          {
            status: 'ignored',
            reason: 'invalid_hit_price',
            signalKey: canonicalKey,
            state: existingState,
            serverTimeMs: nowMs,
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }

      const rawActivatedIso = existingState.activatedAt || state.activatedAt;
      const rawActivatedMs = rawActivatedIso ? Date.parse(rawActivatedIso) : NaN;
      const effectiveActivatedMs =
        Number.isFinite(rawActivatedMs) && rawActivatedMs > 0
          ? Number.isFinite(createdMs)
            ? Math.max(rawActivatedMs, createdMs + 1)
            : rawActivatedMs
          : Number.isFinite(createdMs)
            ? createdMs + 1
            : NaN;
      const rawClosedMs = state.closedAt ? Date.parse(state.closedAt) : NaN;

      if (
        !Number.isFinite(effectiveActivatedMs) ||
        !Number.isFinite(rawClosedMs) ||
        (Number.isFinite(createdMs) && rawClosedMs < createdMs - CLOCK_SKEW_TOLERANCE_MS) ||
        rawClosedMs < effectiveActivatedMs - CLOCK_SKEW_TOLERANCE_MS ||
        rawClosedMs > nowMs + 60_000
      ) {
        recordSignalDiagnostic({
          signalKey: canonicalKey,
          symbolCode: sig.symbolCode,
          side: sig.side,
          currentStatus: existingState.status,
          reasonCode: 'backend_sync_rejected',
          reasonDetail: `invalid_close_timestamp (closed=${state.closedAt}, act=${rawActivatedIso})`,
          livePrice: state.hitPrice,
          source: 'backend_post_signal_state',
        });
        return jsonResponse(
          {
            status: 'ignored',
            reason: 'invalid_close_timestamp',
            signalKey: canonicalKey,
            state: existingState,
            serverTimeMs: nowMs,
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }

      if (typeof state.resultPips === 'number') {
        if ((state.status === 'tp' && state.resultPips < 0) || (state.status === 'sl' && state.resultPips > 0)) {
          return jsonResponse(
            {
              status: 'ignored',
              reason: 'invalid_result_pips',
              signalKey: canonicalKey,
              state: existingState,
              serverTimeMs: nowMs,
            },
            200,
            'no-cache, no-store, must-revalidate'
          );
        }
      }

      const normalizedCloseMs = Math.max(
        rawClosedMs,
        effectiveActivatedMs + 1,
        Number.isFinite(createdMs) ? createdMs + 2 : 0
      );

      nextState = {
        status: state.status,
        activatedAt: new Date(effectiveActivatedMs).toISOString(),
        closedAt: new Date(normalizedCloseMs).toISOString(),
        resultPips: state.resultPips,
        hitPrice: state.hitPrice,
        verifiedBy: state.verifiedBy,
      };
    } else {
      return jsonResponse(
        {
          status: 'ignored',
          reason: 'noop',
          signalKey: canonicalKey,
          state: existingState,
          serverTimeMs: nowMs,
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    room.signalStates[canonicalKey] = nextState;

    const keys = Object.keys(room.signalStates);
    if (keys.length > MAX_ROOM_SIGNAL_STATES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_ROOM_SIGNAL_STATES)) {
        delete room.signalStates[oldKey];
      }
    }

    for (let i = 0; i < room.messages.length; i += 1) {
      const m = room.messages[i];
      if (m.signal && getMessageKeys(m).includes(canonicalKey)) {
        room.messages[i] = { ...m, signalState: nextState };
      }
    }

    if (pool) {
      await upsertSignalStateToMysql(pool, roomId, canonicalKey, nextState, targetMsg);
    } else if (db) {
      await saveDb(db, env);
    }

    const serverTimeMs = Date.now();
    broadcastCommunityRoomEvent({
      type: 'chat:signal_state',
      room: roomId,
      signalKey: canonicalKey,
      state: nextState,
      serverTimeMs,
    });

    return jsonResponse(
      {
        status: 'success',
        signalKey: canonicalKey,
        state: nextState,
        serverTimeMs,
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  } catch (err: any) {
    return errorResponse(err?.message || 'Gagal menyimpan status sinyal', 400);
  }
}

// DELETE /api/community/messages
export async function handleDeleteCommunityMessages(req: Request, env?: Env): Promise<Response> {
  try {
    const authRes = await getAuthenticatedUserDetailed(req, env);
    if (!authRes.auth) {
      if (authRes.transientError) {
        return communityError(
          req,
          'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
          503
        );
      }
      return communityError(
        req,
        'Silakan masuk ke akun MasterFX terlebih dahulu untuk menghapus pesan.',
        401
      );
    }
    const auth = authRes.auth;
    if (!isTrustedMutationRequest(req, auth.source)) {
      return communityError(req, 'Permintaan tidak diizinkan.', 403);
    }

    const body = await req.json();
    const roomId = sanitizeCommunityRoomId(body?.room);
    const dmParticipants = parseDmRoomParticipants(roomId);
    if (dmParticipants && !dmParticipants.includes(auth.user.id)) {
      return communityError(req, 'Anda tidak memiliki akses ke percakapan pribadi ini.', 403);
    }
    const isStaff = isStaffRole(auth.user.role);
    const senderId = auth.user.id;
    const clearAll = Boolean(body?.clearAll);
    const rawKeys: unknown[] = Array.isArray(body?.keys) ? body.keys : [];
    const reqKeys = rawKeys
      .map((k) => String(k || '').trim().slice(0, 100))
      .filter(Boolean);

    const pool = await getMysqlPool(env);
    const db = pool ? null : await loadDb(env);
    const room = pool ? await loadRoomFromMysql(pool, roomId) : getOrCreateRoom(db!, roomId);

    const tombstoneKeys = new Set<string>(room.deletedKeys);

    if (clearAll) {
      if (dmParticipants) {
        return errorResponse('Pembersihan massal tidak tersedia di percakapan pribadi.', 403);
      }
      if (!isStaff) {
        return errorResponse('Hanya Admin yang dapat membersihkan semua pesan di saluran ini.', 403);
      }
      const clearedKeys: string[] = [];
      for (const m of room.messages) {
        for (const k of getMessageKeys(m)) {
          tombstoneKeys.add(k);
          clearedKeys.push(k);
        }
      }
      for (const k of reqKeys) {
        tombstoneKeys.add(k);
        clearedKeys.push(k);
      }
      room.messages = [];
      room.signalStates = {};
      room.deletedKeys = Array.from(tombstoneKeys).slice(-MAX_ROOM_DELETED_KEYS);
      const uniqueCleared = Array.from(new Set(clearedKeys));
      if (pool) {
        await deleteMessagesFromMysql(pool, roomId, uniqueCleared, senderId, true);
      } else if (db) {
        await saveDb(db, env);
      }

      broadcastCommunityRoomEvent({
        type: 'chat:clear',
        room: roomId,
        deletedKeys: uniqueCleared,
        serverTimeMs: Date.now(),
      });

      return communityJson(req, {
        status: 'success',
        dbEngine: pool ? 'mysql' : 'local-fallback',
        room: roomId,
        deletedKeys: uniqueCleared,
        allDeletedKeys: room.deletedKeys,
      });
    }

    if (reqKeys.length === 0) {
      return errorResponse('Parameter penghapusan pesan tidak lengkap', 400);
    }

    const reqKeySet = new Set(reqKeys);
    const remaining: StoredChatMessage[] = [];
    const removedKeys: string[] = [];
    let blockedByOwnership = false;

    for (const m of room.messages) {
      const mKeys = getMessageKeys(m);
      const matches = mKeys.some((k) => reqKeySet.has(k));
      if (matches) {
        if (isStaff || m.senderId === senderId) {
          for (const k of mKeys) {
            tombstoneKeys.add(k);
            removedKeys.push(k);
            delete room.signalStates[k];
          }
          continue;
        } else {
          blockedByOwnership = true;
        }
      }
      remaining.push(m);
    }

    if (blockedByOwnership && removedKeys.length === 0) {
      return errorResponse('Hanya pengirim pesan atau Admin yang dapat menghapus pesan ini.', 403);
    }

    room.messages = remaining;
    room.deletedKeys = Array.from(tombstoneKeys).slice(-MAX_ROOM_DELETED_KEYS);

    const uniqueRemoved = Array.from(new Set(removedKeys));
    if (pool) {
      await deleteMessagesFromMysql(pool, roomId, uniqueRemoved, senderId, false);
    } else if (db) {
      await saveDb(db, env);
    }

    if (uniqueRemoved.length > 0) {
      broadcastCommunityRoomEvent({
        type: 'chat:delete',
        room: roomId,
        deletedKeys: uniqueRemoved,
        serverTimeMs: Date.now(),
      });
    }

    return communityJson(req, {
      status: 'success',
      dbEngine: pool ? 'mysql' : 'local-fallback',
      room: roomId,
      deletedKeys: uniqueRemoved,
      allDeletedKeys: room.deletedKeys,
    });
  } catch (err: any) {
    return communityError(req, err?.message || 'Gagal menghapus pesan community', 400);
  }
}

const SAFE_PUBLIC_USER_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;

// GET /api/community/user-profile?id=<userId>
export async function handleGetPublicUserProfile(
  url: URL,
  env?: Env,
  req?: Request
): Promise<Response> {
  if (!req) {
    return communityError(req, 'Akses memerlukan autentikasi.', 401);
  }
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return communityError(
        req,
        'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
        503
      );
    }
    return communityError(req, 'Silakan masuk untuk melihat profil trader.', 401);
  }

  const targetId = String(url.searchParams.get('id') || '').trim();
  if (!targetId || !SAFE_PUBLIC_USER_ID_RE.test(targetId)) {
    return communityError(req, 'ID pengguna tidak valid.', 400);
  }

  const profile = await getPublicUserProfile(env, targetId);
  if (!profile) {
    return communityError(req, 'Profil pengguna tidak ditemukan.', 404);
  }

  let messageCount = 0;
  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const [rows] = await withChatSchemaRetry<any>(pool, () =>
        pool.execute(
          `SELECT COUNT(*) AS cnt FROM mfx_chat_messages
           WHERE sender_id = ? AND room IN (?, ?)`,
          [targetId, DEFAULT_PUBLIC_ROOM_ID, ANNOUNCEMENTS_ROOM_ID]
        )
      );
      if (Array.isArray(rows) && rows[0]) {
        messageCount = Number((rows[0] as any).cnt || 0);
      }
    } catch {
      messageCount = 0;
    }
  } else {
    const db = await loadDb(env);
    for (const rId of [DEFAULT_PUBLIC_ROOM_ID, ANNOUNCEMENTS_ROOM_ID]) {
      const room = db[rId];
      if (!room || !Array.isArray(room.messages)) continue;
      const deletedSet = new Set(Array.isArray(room.deletedKeys) ? room.deletedKeys : []);
      for (const m of room.messages) {
        if (m.senderId === targetId && !getMessageKeys(m).some((k) => deletedSet.has(k))) {
          messageCount += 1;
        }
      }
    }
  }

  const followCounts = await getUserFollowCounts(env, targetId, authRes.auth.user.id).catch(() => ({
    followersCount: 0,
    followingCount: 0,
    isFollowing: false,
  }));

  return communityJson(req, {
    status: 'success',
    profile: {
      ...profile,
      messageCount,
      followersCount: followCounts.followersCount,
      followingCount: followCounts.followingCount,
      isFollowing: followCounts.isFollowing,
    },
  });
}

// GET /api/community/user-posts?id=<userId>
export async function handleGetPublicUserPosts(
  url: URL,
  env?: Env,
  req?: Request
): Promise<Response> {
  if (!req) {
    return communityError(req, 'Akses memerlukan autentikasi.', 401);
  }
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return communityError(
        req,
        'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
        503
      );
    }
    return communityError(req, 'Silakan masuk untuk melihat postingan.', 401);
  }

  const targetId = String(url.searchParams.get('id') || '').trim();
  if (!targetId || !SAFE_PUBLIC_USER_ID_RE.test(targetId)) {
    return communityError(req, 'ID pengguna tidak valid.', 400);
  }

  interface UserPostRow {
    id: string;
    room: string;
    createdAt: number;
    sender: string;
    senderId: string;
    isAdmin: boolean;
    text: string;
    imageDataUrl?: string;
    signal?: StoredSignalPayload;
    replyTo?: StoredReplyRef;
    quotedPost?: StoredQuotedPost;
    engagement?: PostEngagementSummary;
    repostedByUser?: boolean;
    replyCount: number;
  }
  const viewerId = authRes.auth.user.id;
  const isSelfView = viewerId === targetId;
  const [socialSnap, targetEng, followCounts] = await Promise.all([
    loadSocialSnapshot(env, viewerId, null).catch(() => null),
    getUserEngagementIds(env, targetId).catch(() => ({
      likedIds: new Set<string>(),
      repostedIds: new Set<string>(),
      bookmarkedIds: new Set<string>(),
      repostedAtByPostId: new Map<string, string>(),
    })),
    getUserFollowCounts(env, targetId, viewerId).catch(() => ({
      followersCount: 0,
      followingCount: 0,
      isFollowing: false,
    })),
  ]);

  const rawAllPosts: UserPostRow[] = [];
  const replyCountMap = new Map<string, number>();

  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const [rows] = await withChatSchemaRetry<any>(pool, () =>
        pool.execute(
          `SELECT id, room, sender_id, sender_name, is_admin, text_content,
                  image_data_url, signal_json, reply_to_json, created_at
           FROM mfx_chat_messages
           WHERE room IN (?, ?)
           ORDER BY created_at DESC, id DESC
           LIMIT 300`,
          [DEFAULT_PUBLIC_ROOM_ID, ANNOUNCEMENTS_ROOM_ID]
        )
      );
      if (Array.isArray(rows)) {
        for (const rr of rows) {
          const ref = safeJsonParse<StoredReplyRef>(rr?.reply_to_json);
          const refId = ref?.id !== undefined ? String(ref.id) : '';
          if (refId) replyCountMap.set(refId, (replyCountMap.get(refId) || 0) + 1);
        }
        for (const r of rows) {
          const id = String(r?.id || '').trim();
          if (!id) continue;
          const tsVal = r?.created_at ? new Date(r.created_at).getTime() : Date.now();
          const img =
            typeof r?.image_data_url === 'string' && SAFE_IMAGE_DATA_URL_RE.test(r.image_data_url)
              ? r.image_data_url
              : undefined;
          rawAllPosts.push({
            id,
            room: String(r?.room || DEFAULT_PUBLIC_ROOM_ID),
            createdAt: Number.isFinite(tsVal) ? tsVal : Date.now(),
            sender: String(r?.sender_name || 'Trader').trim().slice(0, 40) || 'Trader',
            senderId: String(r?.sender_id || ''),
            isAdmin: Boolean(Number(r?.is_admin || 0)),
            text: String(r?.text_content || ''),
            imageDataUrl: img,
            signal: safeJsonParse<StoredSignalPayload>(r?.signal_json),
            replyTo: safeJsonParse<StoredReplyRef>(r?.reply_to_json),
            replyCount: 0,
          });
        }
      }
    } catch {
      // Return empty gracefully
    }
  } else {
    const db = await loadDb(env);
    for (const rId of [DEFAULT_PUBLIC_ROOM_ID, ANNOUNCEMENTS_ROOM_ID]) {
      const room = db[rId];
      if (!room || !Array.isArray(room.messages)) continue;
      const deletedSet = new Set(Array.isArray(room.deletedKeys) ? room.deletedKeys : []);
      for (const m of room.messages) {
        if (getMessageKeys(m).some((k) => deletedSet.has(k))) continue;
        if (m.replyTo?.id !== undefined) {
          const refId = String(m.replyTo.id);
          replyCountMap.set(refId, (replyCountMap.get(refId) || 0) + 1);
        }
        const parsedTs =
          typeof m.createdAt === 'number'
            ? m.createdAt
            : Date.parse(String(m.createdAt || '')) || Date.now();
        rawAllPosts.push({
          id: String(m.id),
          room: rId,
          createdAt: parsedTs,
          sender: m.sender || 'Trader',
          senderId: m.senderId || '',
          isAdmin: Boolean(m.isAdmin),
          text: m.text || '',
          imageDataUrl: m.imageDataUrl,
          signal: m.signal,
          replyTo: m.replyTo,
          quotedPost: m.quotedPost,
          replyCount: 0,
        });
      }
    }
  }

  const pinnedPostId = socialSnap?.pinnedPostIdByUser[targetId] || null;
  for (const item of rawAllPosts) {
    item.replyCount = replyCountMap.get(item.id) || 0;
    if (socialSnap) {
      if (!item.quotedPost && socialSnap.quotesByPost[item.id]) {
        item.quotedPost = socialSnap.quotesByPost[item.id];
      }
      const eng = socialSnap.engagementsByPost[item.id];
      item.engagement = {
        likes: eng?.likes || 0,
        reposts: eng?.reposts || 0,
        quotes: eng?.quotes || 0,
        bookmarks: eng?.bookmarks || 0,
        likedByMe: Boolean(eng?.likedByMe),
        repostedByMe: Boolean(eng?.repostedByMe),
        bookmarkedByMe: Boolean(eng?.bookmarkedByMe),
        repostedBy: eng?.repostedBy || [],
        ...(pinnedPostId === item.id ? { pinned: true } : {}),
      };
    }
  }
  rawAllPosts.sort((a, b) => b.createdAt - a.createdAt);

  const authored = rawAllPosts.filter((i) => i.senderId === targetId);
  const reposted = rawAllPosts
    .filter((i) => i.senderId !== targetId && targetEng.repostedIds.has(i.id))
    .map((i) => ({ ...i, repostedByUser: true }));

  const postsRaw = [
    ...authored.filter((i) => !i.replyTo),
    ...reposted,
  ].sort((a, b) => {
    const aPin = pinnedPostId === a.id ? 1 : 0;
    const bPin = pinnedPostId === b.id ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    return b.createdAt - a.createdAt;
  });

  const replies = authored.filter((i) => Boolean(i.replyTo));
  const media = authored.filter((i) => Boolean(i.imageDataUrl || i.signal));
  const likes = rawAllPosts.filter((i) => targetEng.likedIds.has(i.id));
  const bookmarks = isSelfView ? rawAllPosts.filter((i) => targetEng.bookmarkedIds.has(i.id)) : [];

  return communityJson(req, {
    status: 'success',
    posts: postsRaw.slice(0, 80),
    replies: replies.slice(0, 80),
    media: media.slice(0, 80),
    likes: likes.slice(0, 80),
    bookmarks: bookmarks.slice(0, 80),
    pinnedPostId,
    followersCount: followCounts.followersCount,
    followingCount: followCounts.followingCount,
    isFollowing: followCounts.isFollowing,
    counts: {
      posts: postsRaw.length,
      replies: replies.length,
      media: media.length,
      likes: likes.length,
      bookmarks: bookmarks.length,
      total: authored.length,
    },
  });
}

// GET /api/community/dm-threads
export async function handleGetDmThreads(env?: Env, req?: Request): Promise<Response> {
  if (!req) {
    return communityError(req, 'Akses memerlukan autentikasi.', 401);
  }
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return communityError(
        req,
        'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.',
        503
      );
    }
    return communityError(req, 'Silakan masuk untuk melihat pesan pribadi.', 401);
  }

  const meId = authRes.auth.user.id;
  const rawThreads = new Map<
    string,
    { peerId: string; lastMessageText: string; lastMessageSenderId: string; lastMessageAt: string; messageCount: number }
  >();

  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const patternStart = `dm_${meId}__%`;
      const patternEnd = `dm_%__${meId}`;
      const [rows] = await withChatSchemaRetry<any>(pool, () =>
        pool.execute(
          `SELECT room, sender_id, text_content, image_data_url, created_at
           FROM mfx_chat_messages
           WHERE room LIKE ? OR room LIKE ?
           ORDER BY created_at DESC, id DESC
           LIMIT 500`,
          [patternStart, patternEnd]
        )
      );
      if (Array.isArray(rows)) {
        for (const r of rows as any[]) {
          const roomId = String(r?.room || '').trim();
          const pair = parseDmRoomParticipants(roomId);
          // Defense-in-depth exact check because SQL LIKE treats '_' as a single-char wildcard.
          if (!pair || !pair.includes(meId)) continue;
          const peerId = pair[0] === meId ? pair[1] : pair[0];
          const existing = rawThreads.get(roomId);
          if (!existing) {
            const text = typeof r?.text_content === 'string' ? r.text_content.trim() : '';
            const preview = text ? text.slice(0, 120) : r?.image_data_url ? '[Gambar]' : '';
            rawThreads.set(roomId, {
              peerId,
              lastMessageText: preview,
              lastMessageSenderId: String(r?.sender_id || ''),
              lastMessageAt: mysqlDateToIso(r?.created_at),
              messageCount: 1,
            });
          } else {
            existing.messageCount += 1;
          }
        }
      }
    } catch (err) {
      console.error('[Community] Failed to load DM threads from MySQL:', err);
    }
  } else {
    const db = await loadDb(env);
    for (const [roomId, room] of Object.entries(db)) {
      const pair = parseDmRoomParticipants(roomId);
      if (!pair || !pair.includes(meId)) continue;
      if (!room || !Array.isArray(room.messages)) continue;
      const deletedSet = new Set(Array.isArray(room.deletedKeys) ? room.deletedKeys : []);
      const visible = room.messages.filter(
        (m) => !getMessageKeys(m).some((k) => deletedSet.has(k))
      );
      if (visible.length === 0) continue;
      const latest = visible[visible.length - 1];
      const peerId = pair[0] === meId ? pair[1] : pair[0];
      rawThreads.set(roomId, {
        peerId,
        lastMessageText: latest.text?.trim()
          ? latest.text.trim().slice(0, 120)
          : latest.imageDataUrl
            ? '[Gambar]'
            : '',
        lastMessageSenderId: latest.senderId,
        lastMessageAt: latest.createdAt,
        messageCount: visible.length,
      });
    }
  }

  const peerIds = Array.from(rawThreads.values()).map((t) => t.peerId);
  const profilesMap = await getPublicUserProfilesMap(env, peerIds);

  const threads: DmThreadSummary[] = [];
  for (const [roomId, info] of rawThreads.entries()) {
    const peer = profilesMap.get(info.peerId);
    if (!peer) continue;
    threads.push({
      roomId,
      peer,
      lastMessageText: info.lastMessageText,
      lastMessageSenderId: info.lastMessageSenderId,
      lastMessageAt: info.lastMessageAt,
      messageCount: info.messageCount,
    });
  }

  threads.sort((a, b) => (Date.parse(b.lastMessageAt) || 0) - (Date.parse(a.lastMessageAt) || 0));

  return communityJson(req, {
    status: 'success',
    threads,
  });
}
