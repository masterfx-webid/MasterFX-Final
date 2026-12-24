import type { Env } from '../types';
import {
  getMysqlPool,
  ensureMysqlSchema,
} from '../db/mysqlClient';
import {
  getAuthenticatedUserDetailed,
  getPublicUserProfile,
  isTrustedMutationRequest,
} from '../services/authService';
import {
  corsHeadersForRequest,
  getNodeBuiltin,
  isNodeRuntime,
} from '../utils';
import type { PublicUserProfile } from '../../types/auth';

export type SocialEngagementKind = 'like' | 'repost' | 'bookmark';

export interface StoredQuotedPost {
  id: string;
  room: string;
  senderId: string;
  sender: string;
  senderHandle?: string;
  senderAvatarUrl?: string;
  senderIsAdmin?: boolean;
  text: string;
  imageDataUrl?: string;
  createdAt: string;
  signal?: {
    symbolId: string;
    symbolCode: string;
    side: 'BUY' | 'SELL';
    entry: number;
    sl: number;
    tp: number;
    slPips: number;
    tpPips: number;
    decimals: number;
    initialStatus?: 'pending' | 'running';
  };
}

export interface SocialEngagementRow {
  postId: string;
  room: string;
  userId: string;
  userName: string;
  userHandle: string;
  kind: SocialEngagementKind;
  createdAt: string;
}

export interface SocialFollowRow {
  followerId: string;
  followingId: string;
  createdAt: string;
}

export interface SocialPinRow {
  scopeKey: string; // e.g. 'room:<roomId>' or 'user:<userId>'
  postId: string;
  pinnedBy: string;
  updatedAt: string;
}

export interface PostEngagementSummary {
  likes: number;
  reposts: number;
  quotes: number;
  bookmarks: number;
  likedByMe: boolean;
  repostedByMe: boolean;
  bookmarkedByMe: boolean;
  repostedBy: Array<{ userId: string; name: string; handle: string; at: string }>;
  pinned?: boolean;
}

interface SocialFallbackDb {
  engagements: SocialEngagementRow[];
  follows: SocialFollowRow[];
  quotes: Record<string, StoredQuotedPost>;
  pins: Record<string, SocialPinRow>;
}

const SOCIAL_KV_KEY = 'community:social:v1';
const SOCIAL_KV_TTL_MS = 4_000;
const SAFE_ID_RE = /^[a-zA-Z0-9_.:-]{1,120}$/;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_QUOTED_IMAGE_LEN = 180_000;

let socialMemoryStore: SocialFallbackDb | null = null;
let socialKvLoadedAtMs = 0;
let socialWriteQueue: Promise<void> = Promise.resolve();
let socialSchemaSyncPromise: Promise<void> | null = null;

function socialJson(req: Request | undefined, data: unknown, status = 200): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    ...(req ? corsHeadersForRequest(req) : {}),
  };
  return new Response(JSON.stringify(data), { status, headers });
}

function socialError(req: Request | undefined, message: string, status = 400): Response {
  return socialJson(req, { status: 'error', message }, status);
}

function toHandle(name?: string | null): string {
  const clean = String(name || 'trader')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '');
  return clean || 'trader';
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const errno = Number(err?.errno || 0);
  const msg = String(err?.message || err || '');
  return code === 'ER_NO_SUCH_TABLE' || errno === 1146 || /doesn't exist/i.test(msg);
}

async function withSocialSchemaRetry<T>(pool: any, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    if (!socialSchemaSyncPromise) {
      socialSchemaSyncPromise = ensureMysqlSchema(pool).finally(() => {
        socialSchemaSyncPromise = null;
      });
    }
    await socialSchemaSyncPromise;
    return fn();
  }
}

function emptyFallbackDb(): SocialFallbackDb {
  return {
    engagements: [],
    follows: [],
    quotes: {},
    pins: {},
  };
}

async function loadFallbackDb(env?: Env): Promise<SocialFallbackDb> {
  const kv = env?.COMMUNITY_KV;
  const hasKv = Boolean(kv && typeof kv.get === 'function');
  const nowMs = Date.now();
  if (socialMemoryStore) {
    if (!hasKv || isNodeRuntime() || nowMs - socialKvLoadedAtMs < SOCIAL_KV_TTL_MS) {
      return socialMemoryStore;
    }
  }
  if (hasKv && kv) {
    try {
      const kvData = await kv.get(SOCIAL_KV_KEY, 'json');
      if (kvData && typeof kvData === 'object') {
        const parsed = kvData as Partial<SocialFallbackDb>;
        socialMemoryStore = {
          engagements: Array.isArray(parsed.engagements) ? parsed.engagements : [],
          follows: Array.isArray(parsed.follows) ? parsed.follows : [],
          quotes: parsed.quotes && typeof parsed.quotes === 'object' ? parsed.quotes : {},
          pins: parsed.pins && typeof parsed.pins === 'object' ? parsed.pins : {},
        };
        socialKvLoadedAtMs = nowMs;
        return socialMemoryStore;
      }
    } catch {
      if (socialMemoryStore) return socialMemoryStore;
    }
  }
  if (socialMemoryStore) return socialMemoryStore;
  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const dbFile = path.join(process.cwd(), 'data', 'community_social.json');
        if (fs.existsSync(dbFile)) {
          const raw = fs.readFileSync(dbFile, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<SocialFallbackDb>;
          socialMemoryStore = {
            engagements: Array.isArray(parsed?.engagements) ? parsed.engagements : [],
            follows: Array.isArray(parsed?.follows) ? parsed.follows : [],
            quotes: parsed?.quotes && typeof parsed.quotes === 'object' ? parsed.quotes : {},
            pins: parsed?.pins && typeof parsed.pins === 'object' ? parsed.pins : {},
          };
          return socialMemoryStore;
        }
      }
    } catch (err) {
      console.warn('[CommunitySocial] Failed reading community_social.json:', err);
    }
  }
  socialMemoryStore = emptyFallbackDb();
  return socialMemoryStore;
}

async function saveFallbackDb(db: SocialFallbackDb, env?: Env): Promise<void> {
  socialMemoryStore = db;
  socialKvLoadedAtMs = Date.now();
  const kv = env?.COMMUNITY_KV;
  if (kv && typeof kv.put === 'function') {
    try {
      await kv.put(SOCIAL_KV_KEY, JSON.stringify(db));
    } catch {
      // ignore KV errors
    }
  }
  if (!isNodeRuntime()) return;
  socialWriteQueue = socialWriteQueue
    .then(async () => {
      try {
        const fs = await getNodeBuiltin('fs');
        const path = await getNodeBuiltin('path');
        if (fs && path && typeof fs.writeFileSync === 'function') {
          const dataDir = path.join(process.cwd(), 'data');
          const dbFile = path.join(dataDir, 'community_social.json');
          if (!fs.existsSync(dataDir)) {
            fs.mkdirSync(dataDir, { recursive: true });
          }
          fs.writeFileSync(dbFile, JSON.stringify(db), 'utf-8');
        }
      } catch (err) {
        console.warn('[CommunitySocial] Failed writing community_social.json:', err);
      }
    })
    .catch(() => {});
  await socialWriteQueue;
}

export function sanitizeQuotedPost(raw: any): StoredQuotedPost | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : '';
  const senderId =
    typeof raw.senderId === 'string' && raw.senderId.trim()
      ? raw.senderId.trim().slice(0, 80)
      : '';
  const sender =
    typeof raw.sender === 'string' && raw.sender.trim()
      ? raw.sender.trim().slice(0, 60)
      : 'Trader';
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 1200) : '';
  const imageRaw = typeof raw.imageDataUrl === 'string' ? raw.imageDataUrl.trim() : '';
  const imageDataUrl =
    imageRaw && imageRaw.length <= MAX_QUOTED_IMAGE_LEN && SAFE_IMAGE_DATA_URL_RE.test(imageRaw)
      ? imageRaw
      : undefined;
  let signal: StoredQuotedPost['signal'] | undefined;
  if (raw.signal && typeof raw.signal === 'object') {
    const s = raw.signal;
    const symbolCode =
      typeof s.symbolCode === 'string' ? s.symbolCode.trim().toUpperCase().slice(0, 24) : '';
    const side = s.side === 'SELL' ? 'SELL' : s.side === 'BUY' ? 'BUY' : null;
    const entry = Number(s.entry);
    const sl = Number(s.sl);
    const tp = Number(s.tp);
    if (symbolCode && side && Number.isFinite(entry) && entry > 0 && Number.isFinite(sl) && Number.isFinite(tp)) {
      signal = {
        symbolId: typeof s.symbolId === 'string' && s.symbolId.trim() ? s.symbolId.trim().slice(0, 40) : `bq_${symbolCode}`,
        symbolCode,
        side,
        entry,
        sl,
        tp,
        slPips: Number.isFinite(Number(s.slPips)) ? Math.max(0, Number(s.slPips)) : 0,
        tpPips: Number.isFinite(Number(s.tpPips)) ? Math.max(0, Number(s.tpPips)) : 0,
        decimals: Number.isFinite(Number(s.decimals)) ? Math.max(0, Math.min(8, Math.round(Number(s.decimals)))) : 2,
        initialStatus: s.initialStatus === 'running' ? 'running' : 'pending',
      };
    }
  }
  if (!id || (!text && !imageDataUrl && !signal)) return undefined;
  return {
    id,
    room:
      typeof raw.room === 'string' && raw.room.trim()
        ? raw.room.trim().slice(0, 64)
        : 'masterfx-trader-lobby',
    senderId,
    sender,
    senderHandle:
      typeof raw.senderHandle === 'string' && raw.senderHandle.trim()
        ? raw.senderHandle.trim().slice(0, 40)
        : toHandle(sender),
    senderAvatarUrl:
      typeof raw.senderAvatarUrl === 'string' && raw.senderAvatarUrl.trim().length <= 180_000
        ? raw.senderAvatarUrl.trim()
        : undefined,
    ...(raw.senderIsAdmin === true ? { senderIsAdmin: true } : {}),
    text,
    ...(imageDataUrl ? { imageDataUrl } : {}),
    createdAt:
      typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
        ? raw.createdAt
        : new Date().toISOString(),
    ...(signal ? { signal } : {}),
  };
}

export async function saveQuotedPost(
  postId: string,
  quotedPost: StoredQuotedPost,
  env?: Env
): Promise<void> {
  const cleanId = String(postId || '').trim().slice(0, 80);
  if (!cleanId) return;
  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      await withSocialSchemaRetry(pool, () =>
        pool.execute(
          `INSERT INTO mfx_social_quotes (post_id, quoted_post_id, quote_json, created_at)
           VALUES (?, ?, ?, NOW(3))
           ON DUPLICATE KEY UPDATE
             quoted_post_id = VALUES(quoted_post_id),
             quote_json = VALUES(quote_json)`,
          [cleanId, quotedPost.id, JSON.stringify(quotedPost)]
        )
      );
      return;
    } catch (err) {
      console.warn('[CommunitySocial] MySQL saveQuotedPost fallback:', err);
    }
  }
  const db = await loadFallbackDb(env);
  db.quotes[cleanId] = quotedPost;
  await saveFallbackDb(db, env);
}

export interface RoomSocialSnapshot {
  engagementsByPost: Record<string, PostEngagementSummary>;
  quotesByPost: Record<string, StoredQuotedPost>;
  pinnedPostIdByRoom: Record<string, string>;
  pinnedPostIdByUser: Record<string, string>;
  myLikedIds: string[];
  myRepostedIds: string[];
  myBookmarkedIds: string[];
  myFollowingIds: string[];
  followersCountByUser: Record<string, number>;
  followingCountByUser: Record<string, number>;
}

export async function loadSocialSnapshot(
  env?: Env,
  viewerUserId?: string | null,
  roomFilter?: string | null
): Promise<RoomSocialSnapshot> {
  let engagements: SocialEngagementRow[] = [];
  let follows: SocialFollowRow[] = [];
  const quotesByPost: Record<string, StoredQuotedPost> = {};
  const pinnedPostIdByRoom: Record<string, string> = {};
  const pinnedPostIdByUser: Record<string, string> = {};

  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const [engRes, folRes, qRes, pinRes] = await withSocialSchemaRetry(pool, () =>
        Promise.all([
          roomFilter
            ? pool.execute(
                `SELECT post_id, room, user_id, user_name, user_handle, kind, created_at
                 FROM mfx_social_engagements
                 WHERE room = ?
                 ORDER BY created_at DESC
                 LIMIT 5000`,
                [roomFilter]
              )
            : pool.execute(
                `SELECT post_id, room, user_id, user_name, user_handle, kind, created_at
                 FROM mfx_social_engagements
                 ORDER BY created_at DESC
                 LIMIT 5000`
              ),
          pool.execute(
            `SELECT follower_id, following_id, created_at
             FROM mfx_social_follows
             LIMIT 10000`
          ),
          pool.execute(
            `SELECT post_id, quote_json FROM mfx_social_quotes
             ORDER BY created_at DESC
             LIMIT 2000`
          ),
          pool.execute(`SELECT scope_key, post_id FROM mfx_social_pins LIMIT 2000`),
        ])
      );
      const engRows = Array.isArray((engRes as any)?.[0]) ? ((engRes as any)[0] as any[]) : [];
      engagements = engRows.map((r) => ({
        postId: String(r.post_id),
        room: String(r.room || 'masterfx-trader-lobby'),
        userId: String(r.user_id),
        userName: String(r.user_name || 'Trader'),
        userHandle: String(r.user_handle || toHandle(r.user_name)),
        kind: (r.kind === 'repost' || r.kind === 'bookmark' ? r.kind : 'like') as SocialEngagementKind,
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at || new Date().toISOString()),
      }));
      const folRows = Array.isArray((folRes as any)?.[0]) ? ((folRes as any)[0] as any[]) : [];
      follows = folRows.map((r) => ({
        followerId: String(r.follower_id),
        followingId: String(r.following_id),
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at || new Date().toISOString()),
      }));
      const qRows = Array.isArray((qRes as any)?.[0]) ? ((qRes as any)[0] as any[]) : [];
      for (const r of qRows) {
        const raw = typeof r.quote_json === 'string' ? JSON.parse(r.quote_json) : r.quote_json;
        const clean = sanitizeQuotedPost(raw);
        if (clean) quotesByPost[String(r.post_id)] = clean;
      }
      const pRows = Array.isArray((pinRes as any)?.[0]) ? ((pinRes as any)[0] as any[]) : [];
      for (const r of pRows) {
        const sk = String(r.scope_key || '');
        const pid = String(r.post_id || '');
        if (!pid) continue;
        if (sk.startsWith('room:')) pinnedPostIdByRoom[sk.slice(5)] = pid;
        if (sk.startsWith('user:')) pinnedPostIdByUser[sk.slice(5)] = pid;
      }
    } catch (err) {
      console.warn('[CommunitySocial] MySQL loadSocialSnapshot fallback:', err);
      const db = await loadFallbackDb(env);
      engagements = roomFilter ? db.engagements.filter((e) => e.room === roomFilter) : db.engagements;
      follows = db.follows;
      Object.assign(quotesByPost, db.quotes);
      for (const [sk, pin] of Object.entries(db.pins)) {
        if (sk.startsWith('room:')) pinnedPostIdByRoom[sk.slice(5)] = pin.postId;
        if (sk.startsWith('user:')) pinnedPostIdByUser[sk.slice(5)] = pin.postId;
      }
    }
  } else {
    const db = await loadFallbackDb(env);
    engagements = roomFilter ? db.engagements.filter((e) => e.room === roomFilter) : db.engagements;
    follows = db.follows;
    Object.assign(quotesByPost, db.quotes);
    for (const [sk, pin] of Object.entries(db.pins)) {
      if (sk.startsWith('room:')) pinnedPostIdByRoom[sk.slice(5)] = pin.postId;
      if (sk.startsWith('user:')) pinnedPostIdByUser[sk.slice(5)] = pin.postId;
    }
  }

  const engagementsByPost: Record<string, PostEngagementSummary> = {};
  const myLikedSet = new Set<string>();
  const myRepostedSet = new Set<string>();
  const myBookmarkedSet = new Set<string>();

  const ensureSummary = (postId: string): PostEngagementSummary => {
    let s = engagementsByPost[postId];
    if (!s) {
      s = {
        likes: 0,
        reposts: 0,
        quotes: 0,
        bookmarks: 0,
        likedByMe: false,
        repostedByMe: false,
        bookmarkedByMe: false,
        repostedBy: [],
      };
      engagementsByPost[postId] = s;
    }
    return s;
  };

  for (const row of engagements) {
    const s = ensureSummary(row.postId);
    const isMe = Boolean(viewerUserId && row.userId === viewerUserId);
    if (row.kind === 'like') {
      s.likes += 1;
      if (isMe) {
        s.likedByMe = true;
        myLikedSet.add(row.postId);
      }
    } else if (row.kind === 'repost') {
      s.reposts += 1;
      s.repostedBy.push({
        userId: row.userId,
        name: row.userName,
        handle: row.userHandle,
        at: row.createdAt,
      });
      if (isMe) {
        s.repostedByMe = true;
        myRepostedSet.add(row.postId);
      }
    } else if (row.kind === 'bookmark') {
      s.bookmarks += 1;
      if (isMe) {
        s.bookmarkedByMe = true;
        myBookmarkedSet.add(row.postId);
      }
    }
  }

  // Tally quote counts on the quoted target posts
  for (const quoted of Object.values(quotesByPost)) {
    const s = ensureSummary(quoted.id);
    s.quotes += 1;
  }

  // Mark room-pinned posts
  if (roomFilter && pinnedPostIdByRoom[roomFilter]) {
    ensureSummary(pinnedPostIdByRoom[roomFilter]).pinned = true;
  }

  const followersCountByUser: Record<string, number> = {};
  const followingCountByUser: Record<string, number> = {};
  const myFollowingSet = new Set<string>();
  for (const f of follows) {
    followersCountByUser[f.followingId] = (followersCountByUser[f.followingId] || 0) + 1;
    followingCountByUser[f.followerId] = (followingCountByUser[f.followerId] || 0) + 1;
    if (viewerUserId && f.followerId === viewerUserId) {
      myFollowingSet.add(f.followingId);
    }
  }

  return {
    engagementsByPost,
    quotesByPost,
    pinnedPostIdByRoom,
    pinnedPostIdByUser,
    myLikedIds: Array.from(myLikedSet),
    myRepostedIds: Array.from(myRepostedSet),
    myBookmarkedIds: Array.from(myBookmarkedSet),
    myFollowingIds: Array.from(myFollowingSet),
    followersCountByUser,
    followingCountByUser,
  };
}

export async function getUserEngagementIds(
  env?: Env,
  userId?: string | null
): Promise<{
  likedIds: Set<string>;
  repostedIds: Set<string>;
  bookmarkedIds: Set<string>;
  repostedAtByPostId: Map<string, string>;
}> {
  const likedIds = new Set<string>();
  const repostedIds = new Set<string>();
  const bookmarkedIds = new Set<string>();
  const repostedAtByPostId = new Map<string, string>();
  if (!userId) return { likedIds, repostedIds, bookmarkedIds, repostedAtByPostId };

  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const resRaw = (await withSocialSchemaRetry(pool, () =>
        pool.execute(
          `SELECT post_id, kind, created_at FROM mfx_social_engagements
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 1000`,
          [userId]
        )
      )) as any;
      const rowsRaw = Array.isArray(resRaw) ? resRaw[0] : [];
      const rows = Array.isArray(rowsRaw) ? (rowsRaw as any[]) : [];
      for (const r of rows) {
        const pid = String(r.post_id);
        if (r.kind === 'like') likedIds.add(pid);
        else if (r.kind === 'repost') {
          repostedIds.add(pid);
          repostedAtByPostId.set(
            pid,
            r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at || '')
          );
        } else if (r.kind === 'bookmark') bookmarkedIds.add(pid);
      }
      return { likedIds, repostedIds, bookmarkedIds, repostedAtByPostId };
    } catch {
      // fall through to JSON fallback
    }
  }
  const db = await loadFallbackDb(env);
  for (const row of db.engagements) {
    if (row.userId !== userId) continue;
    if (row.kind === 'like') likedIds.add(row.postId);
    else if (row.kind === 'repost') {
      repostedIds.add(row.postId);
      repostedAtByPostId.set(row.postId, row.createdAt);
    } else if (row.kind === 'bookmark') bookmarkedIds.add(row.postId);
  }
  return { likedIds, repostedIds, bookmarkedIds, repostedAtByPostId };
}

export async function getUserFollowCounts(
  env?: Env,
  targetUserId?: string,
  viewerUserId?: string | null
): Promise<{ followersCount: number; followingCount: number; isFollowing: boolean }> {
  if (!targetUserId) return { followersCount: 0, followingCount: 0, isFollowing: false };
  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const [fcRes, fgRes, relRes] = await withSocialSchemaRetry(pool, () =>
        Promise.all([
          pool.execute(`SELECT COUNT(*) AS cnt FROM mfx_social_follows WHERE following_id = ?`, [targetUserId]),
          pool.execute(`SELECT COUNT(*) AS cnt FROM mfx_social_follows WHERE follower_id = ?`, [targetUserId]),
          viewerUserId
            ? pool.execute(
                `SELECT 1 FROM mfx_social_follows WHERE follower_id = ? AND following_id = ? LIMIT 1`,
                [viewerUserId, targetUserId]
              )
            : Promise.resolve([[]]),
        ])
      );
      const followersCount = Number(((fcRes as any)?.[0]?.[0]?.cnt) || 0);
      const followingCount = Number(((fgRes as any)?.[0]?.[0]?.cnt) || 0);
      const relRows = (relRes as any)?.[0];
      return {
        followersCount,
        followingCount,
        isFollowing: Array.isArray(relRows) && relRows.length > 0,
      };
    } catch {
      // fall through
    }
  }
  const db = await loadFallbackDb(env);
  let followersCount = 0;
  let followingCount = 0;
  let isFollowing = false;
  for (const f of db.follows) {
    if (f.followingId === targetUserId) followersCount += 1;
    if (f.followerId === targetUserId) followingCount += 1;
    if (viewerUserId && f.followerId === viewerUserId && f.followingId === targetUserId) {
      isFollowing = true;
    }
  }
  return { followersCount, followingCount, isFollowing };
}

// GET /api/community/social-state?room=...
export async function handleGetSocialState(
  url: URL,
  env?: Env,
  req?: Request
): Promise<Response> {
  const roomParam = String(url.searchParams.get('room') || '').trim() || undefined;
  let viewerUserId: string | null = null;
  if (req) {
    const authRes = await getAuthenticatedUserDetailed(req, env).catch(() => ({ auth: null }));
    viewerUserId = authRes.auth?.user.id || null;
  }
  const snapshot = await loadSocialSnapshot(env, viewerUserId, roomParam);
  return socialJson(req, {
    status: 'success',
    ...snapshot,
  });
}

// POST /api/community/engage { postId, room, action: 'like' | 'repost' | 'bookmark' | 'pin' }
export async function handlePostSocialEngage(req: Request, env?: Env): Promise<Response> {
  try {
    const authRes = await getAuthenticatedUserDetailed(req, env);
    if (!authRes.auth) {
      return socialError(
        req,
        authRes.transientError
          ? 'Koneksi database sedang dipulihkan. Silakan coba lagi.'
          : 'Silakan masuk ke akun MasterFX untuk berinteraksi.',
        authRes.transientError ? 503 : 401
      );
    }
    const auth = authRes.auth;
    if (!isTrustedMutationRequest(req, auth.source)) {
      return socialError(req, 'Permintaan tidak diizinkan.', 403);
    }
    const body = await req.json();
    const postId = String(body?.postId || '').trim().slice(0, 80);
    const room = String(body?.room || 'masterfx-trader-lobby').trim().slice(0, 64) || 'masterfx-trader-lobby';
    const action = String(body?.action || '').trim().toLowerCase();
    const scope = String(body?.scope || 'user').trim().toLowerCase(); // 'user' | 'room' for pin

    if (!postId || !SAFE_ID_RE.test(postId)) {
      return socialError(req, 'ID postingan tidak valid.', 400);
    }

    if (action === 'pin') {
      const isRoomPin = scope === 'room';
      if (isRoomPin && auth.user.role !== 'admin') {
        return socialError(req, 'Hanya Admin yang dapat menyematkan postingan saluran.', 403);
      }
      const scopeKey = isRoomPin ? `room:${room}` : `user:${auth.user.id}`;
      let pinned = false;
      const pool = await getMysqlPool(env);
      if (pool) {
        try {
          const existingRes = (await withSocialSchemaRetry(pool, () =>
            pool.execute(`SELECT post_id FROM mfx_social_pins WHERE scope_key = ? LIMIT 1`, [scopeKey])
          )) as any;
          const existingRaw = Array.isArray(existingRes) ? existingRes[0] : [];
          const existing = Array.isArray(existingRaw) ? (existingRaw[0] as any) : null;
          if (existing && String(existing.post_id) === postId) {
            await withSocialSchemaRetry(pool, () =>
              pool.execute(`DELETE FROM mfx_social_pins WHERE scope_key = ?`, [scopeKey])
            );
            pinned = false;
          } else {
            await withSocialSchemaRetry(pool, () =>
              pool.execute(
                `INSERT INTO mfx_social_pins (scope_key, post_id, pinned_by, updated_at)
                 VALUES (?, ?, ?, NOW(3))
                 ON DUPLICATE KEY UPDATE post_id = VALUES(post_id), pinned_by = VALUES(pinned_by), updated_at = NOW(3)`,
                [scopeKey, postId, auth.user.id]
              )
            );
            pinned = true;
          }
          return socialJson(req, { status: 'success', action: 'pin', scope, postId, pinned });
        } catch {
          // fallback below
        }
      }
      const db = await loadFallbackDb(env);
      if (db.pins[scopeKey]?.postId === postId) {
        delete db.pins[scopeKey];
        pinned = false;
      } else {
        db.pins[scopeKey] = {
          scopeKey,
          postId,
          pinnedBy: auth.user.id,
          updatedAt: new Date().toISOString(),
        };
        pinned = true;
      }
      await saveFallbackDb(db, env);
      return socialJson(req, { status: 'success', action: 'pin', scope, postId, pinned });
    }

    if (action !== 'like' && action !== 'repost' && action !== 'bookmark') {
      return socialError(req, 'Aksi interaksi tidak dikenal.', 400);
    }

    const kind = action as SocialEngagementKind;
    const userId = auth.user.id;
    const userName = (auth.user.fullName || auth.user.username || 'Trader').trim().slice(0, 60);
    const userHandle = auth.user.username ? auth.user.username.toLowerCase() : toHandle(userName);
    let active = false;

    const pool = await getMysqlPool(env);
    if (pool) {
      try {
        const existingRes = (await withSocialSchemaRetry(pool, () =>
          pool.execute(
            `SELECT 1 FROM mfx_social_engagements
             WHERE post_id = ? AND user_id = ? AND kind = ? LIMIT 1`,
            [postId, userId, kind]
          )
        )) as any;
        const existingRaw = Array.isArray(existingRes) ? existingRes[0] : [];
        const exists = Array.isArray(existingRaw) && existingRaw.length > 0;
        if (exists) {
          await withSocialSchemaRetry(pool, () =>
            pool.execute(
              `DELETE FROM mfx_social_engagements WHERE post_id = ? AND user_id = ? AND kind = ?`,
              [postId, userId, kind]
            )
          );
          active = false;
        } else {
          await withSocialSchemaRetry(pool, () =>
            pool.execute(
              `INSERT INTO mfx_social_engagements (post_id, room, user_id, user_name, user_handle, kind, created_at)
               VALUES (?, ?, ?, ?, ?, ?, NOW(3))`,
              [postId, room, userId, userName, userHandle, kind]
            )
          );
          active = true;
        }
        const snap = await loadSocialSnapshot(env, userId, room);
        return socialJson(req, {
          status: 'success',
          action: kind,
          postId,
          active,
          engagement: snap.engagementsByPost[postId] || {
            likes: 0,
            reposts: 0,
            quotes: 0,
            bookmarks: 0,
            likedByMe: false,
            repostedByMe: false,
            bookmarkedByMe: false,
            repostedBy: [],
          },
        });
      } catch (err) {
        console.warn('[CommunitySocial] MySQL engage fallback:', err);
      }
    }

    const db = await loadFallbackDb(env);
    const idx = db.engagements.findIndex(
      (e) => e.postId === postId && e.userId === userId && e.kind === kind
    );
    if (idx >= 0) {
      db.engagements.splice(idx, 1);
      active = false;
    } else {
      db.engagements.unshift({
        postId,
        room,
        userId,
        userName,
        userHandle,
        kind,
        createdAt: new Date().toISOString(),
      });
      if (db.engagements.length > 8000) {
        db.engagements = db.engagements.slice(0, 8000);
      }
      active = true;
    }
    await saveFallbackDb(db, env);
    const snap = await loadSocialSnapshot(env, userId, room);
    return socialJson(req, {
      status: 'success',
      action: kind,
      postId,
      active,
      engagement: snap.engagementsByPost[postId] || {
        likes: 0,
        reposts: 0,
        quotes: 0,
        bookmarks: 0,
        likedByMe: false,
        repostedByMe: false,
        bookmarkedByMe: false,
        repostedBy: [],
      },
    });
  } catch (err: any) {
    return socialError(req, err?.message || 'Gagal memproses interaksi.', 400);
  }
}

// POST /api/community/follow { targetUserId }
export async function handlePostSocialFollow(req: Request, env?: Env): Promise<Response> {
  try {
    const authRes = await getAuthenticatedUserDetailed(req, env);
    if (!authRes.auth) {
      return socialError(
        req,
        authRes.transientError
          ? 'Koneksi database sedang dipulihkan. Silakan coba lagi.'
          : 'Silakan masuk ke akun MasterFX untuk mengikuti trader.',
        authRes.transientError ? 503 : 401
      );
    }
    const auth = authRes.auth;
    if (!isTrustedMutationRequest(req, auth.source)) {
      return socialError(req, 'Permintaan tidak diizinkan.', 403);
    }
    const body = await req.json();
    const targetUserId = String(body?.targetUserId || '').trim();
    if (!targetUserId || !SAFE_USER_ID_RE.test(targetUserId)) {
      return socialError(req, 'ID pengguna tujuan tidak valid.', 400);
    }
    if (targetUserId === auth.user.id) {
      return socialError(req, 'Anda tidak dapat mengikuti akun sendiri.', 400);
    }
    let following = false;
    const pool = await getMysqlPool(env);
    if (pool) {
      try {
        const existingRes = (await withSocialSchemaRetry(pool, () =>
          pool.execute(
            `SELECT 1 FROM mfx_social_follows WHERE follower_id = ? AND following_id = ? LIMIT 1`,
            [auth.user.id, targetUserId]
          )
        )) as any;
        const existingRaw = Array.isArray(existingRes) ? existingRes[0] : [];
        const exists = Array.isArray(existingRaw) && existingRaw.length > 0;
        if (exists) {
          await withSocialSchemaRetry(pool, () =>
            pool.execute(`DELETE FROM mfx_social_follows WHERE follower_id = ? AND following_id = ?`, [
              auth.user.id,
              targetUserId,
            ])
          );
          following = false;
        } else {
          await withSocialSchemaRetry(pool, () =>
            pool.execute(
              `INSERT INTO mfx_social_follows (follower_id, following_id, created_at)
               VALUES (?, ?, NOW(3))`,
              [auth.user.id, targetUserId]
            )
          );
          following = true;
        }
        const counts = await getUserFollowCounts(env, targetUserId, auth.user.id);
        return socialJson(req, {
          status: 'success',
          targetUserId,
          following,
          followersCount: counts.followersCount,
          followingCount: counts.followingCount,
        });
      } catch (err) {
        console.warn('[CommunitySocial] MySQL follow fallback:', err);
      }
    }

    const db = await loadFallbackDb(env);
    const idx = db.follows.findIndex(
      (f) => f.followerId === auth.user.id && f.followingId === targetUserId
    );
    if (idx >= 0) {
      db.follows.splice(idx, 1);
      following = false;
    } else {
      db.follows.unshift({
        followerId: auth.user.id,
        followingId: targetUserId,
        createdAt: new Date().toISOString(),
      });
      following = true;
    }
    await saveFallbackDb(db, env);
    const counts = await getUserFollowCounts(env, targetUserId, auth.user.id);
    return socialJson(req, {
      status: 'success',
      targetUserId,
      following,
      followersCount: counts.followersCount,
      followingCount: counts.followingCount,
    });
  } catch (err: any) {
    return socialError(req, err?.message || 'Gagal memperbarui status ikuti.', 400);
  }
}

// GET /api/community/follow-graph?userId=...
export async function handleGetFollowGraph(
  url: URL,
  env?: Env,
  req?: Request
): Promise<Response> {
  if (!req) {
    return socialError(req, 'Akses memerlukan autentikasi.', 401);
  }
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    return socialError(req, 'Silakan masuk untuk melihat daftar pengikut.', 401);
  }
  const viewerId = authRes.auth.user.id;
  const targetUserId = String(url.searchParams.get('userId') || viewerId).trim();
  if (!targetUserId || !SAFE_USER_ID_RE.test(targetUserId)) {
    return socialError(req, 'ID pengguna tidak valid.', 400);
  }

  let followerIds: string[] = [];
  let followingIds: string[] = [];
  const viewerFollowingSet = new Set<string>();

  const pool = await getMysqlPool(env);
  if (pool) {
    try {
      const [frRes, fgRes, vfRes] = await withSocialSchemaRetry(pool, () =>
        Promise.all([
          pool.execute(
            `SELECT follower_id FROM mfx_social_follows WHERE following_id = ? ORDER BY created_at DESC LIMIT 200`,
            [targetUserId]
          ),
          pool.execute(
            `SELECT following_id FROM mfx_social_follows WHERE follower_id = ? ORDER BY created_at DESC LIMIT 200`,
            [targetUserId]
          ),
          pool.execute(
            `SELECT following_id FROM mfx_social_follows WHERE follower_id = ? LIMIT 1000`,
            [viewerId]
          ),
        ])
      );
      followerIds = ((frRes as any)?.[0] || []).map((r: any) => String(r.follower_id));
      followingIds = ((fgRes as any)?.[0] || []).map((r: any) => String(r.following_id));
      for (const r of (vfRes as any)?.[0] || []) viewerFollowingSet.add(String(r.following_id));
    } catch {
      const db = await loadFallbackDb(env);
      followerIds = db.follows.filter((f) => f.followingId === targetUserId).map((f) => f.followerId);
      followingIds = db.follows.filter((f) => f.followerId === targetUserId).map((f) => f.followingId);
      for (const f of db.follows) {
        if (f.followerId === viewerId) viewerFollowingSet.add(f.followingId);
      }
    }
  } else {
    const db = await loadFallbackDb(env);
    followerIds = db.follows.filter((f) => f.followingId === targetUserId).map((f) => f.followerId);
    followingIds = db.follows.filter((f) => f.followerId === targetUserId).map((f) => f.followingId);
    for (const f of db.follows) {
      if (f.followerId === viewerId) viewerFollowingSet.add(f.followingId);
    }
  }

  const resolveList = async (ids: string[]): Promise<PublicUserProfile[]> => {
    const unique = Array.from(new Set(ids)).slice(0, 100);
    const profiles = await Promise.all(unique.map((id) => getPublicUserProfile(env, id)));
    return profiles
      .filter((p): p is PublicUserProfile => Boolean(p))
      .map((p) => ({
        ...p,
        isFollowing: viewerFollowingSet.has(p.id),
      }));
  };

  const [followers, following] = await Promise.all([
    resolveList(followerIds),
    resolveList(followingIds),
  ]);

  return socialJson(req, {
    status: 'success',
    userId: targetUserId,
    followersCount: followerIds.length,
    followingCount: followingIds.length,
    isFollowing: viewerFollowingSet.has(targetUserId),
    followers,
    following,
  });
}
