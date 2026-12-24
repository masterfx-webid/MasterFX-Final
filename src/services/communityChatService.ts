import {
  evaluateSignal1mCandles,
  evaluateSignalLiveTick,
  getSignalTrackerLogs,
  isTerminalSignalStatus,
  isVerifiedRunningSignalState,
  isVerifiedTerminalSignalState,
  mergeHigherSignalState,
  normalizeSignalLifecycleState,
  recordSignalDiagnostic,
  signalStateRank,
  type SignalCandleBar,
} from './signalTracker';
import { getAuthMemoryToken } from './authService';
import { vpsAutoTradeService } from './vpsAutoTradeService';
import { vpsStreamService } from './vpsStreamService';
import type { DmThreadSummary, PublicUserProfile } from '../types/auth';

export {
  evaluateSignal1mCandles,
  evaluateSignalLiveTick,
  getSignalTrackerLogs,
  isTerminalSignalStatus,
  isVerifiedRunningSignalState,
  isVerifiedTerminalSignalState,
  mergeHigherSignalState,
  normalizeSignalLifecycleState,
  recordSignalDiagnostic,
  signalStateRank,
  type SignalCandleBar,
};

export interface ChatReplyRef {
  id: string | number;
  sender: string;
  senderIsAdmin?: boolean;
  text: string;
}

export interface ChatSignalPayload {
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
}

export interface SignalLifecycleState {
  status: 'pending' | 'running' | 'tp' | 'sl';
  activatedAt?: string;
  closedAt?: string;
  resultPips?: number;
  hitPrice?: number;
  verifiedBy?: 'live_tick' | 'candle_1m';
}

export interface ChatSignalResultPayload {
  signalMsgKey: string;
  symbolId: string;
  symbolCode: string;
  side: 'BUY' | 'SELL';
  entry: number;
  sl: number;
  tp: number;
  closePrice?: number;
  status: 'running' | 'tp' | 'sl';
  resultPips: number;
  decimals: number;
  activatedAt?: string;
  closedAt?: string;
}

export interface QuotedPostRef {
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
  signal?: ChatSignalPayload;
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

export interface CommunitySocialSnapshot {
  myLikedIds: string[];
  myRepostedIds: string[];
  myBookmarkedIds: string[];
  myFollowingIds: string[];
  pinnedPostId: string | null;
}

export interface ChatMessageItem {
  id: string;
  room: string;
  createdAt: string;
  sender: string;
  senderId: string;
  avatarUrl?: string;
  isAdmin?: boolean;
  text: string;
  imageDataUrl?: string;
  signal?: ChatSignalPayload;
  signalState?: SignalLifecycleState;
  signalResult?: ChatSignalResultPayload;
  clientMsgId?: string;
  replyTo?: ChatReplyRef;
  threadRootId?: string;
  quotedPost?: QuotedPostRef;
  engagement?: PostEngagementSummary;
  pending?: boolean;
  sendFailed?: boolean;
}

export type CommunityTabMode = 'public' | 'announcements';

export const DEFAULT_PUBLIC_CHANNEL_ID = 'masterfx-trader-lobby';
export const ANNOUNCEMENTS_CHANNEL_ID = 'masterfx-announcements';

export function isAllowedAnnouncementRoomMessage(msg: ChatMessageItem): boolean {
  if (msg.isAdmin === true) return true;
  if (typeof msg.threadRootId === 'string' && msg.threadRootId.trim().length > 0) {
    return true;
  }
  return Boolean(msg.replyTo && msg.replyTo.id !== undefined && String(msg.replyTo.id).trim().length > 0);
}

const STORAGE_COMMUNITY_TAB_KEY = 'masterfx_community_active_tab_v1';
const STORAGE_LAST_READ_PREFIX = 'masterfx_community_last_read_v1_';
const STORAGE_MSG_CACHE_PREFIX = 'masterfx_community_msgs_v2_';
const STORAGE_DELETED_MSG_PREFIX = 'masterfx_community_deleted_v2_';
const STORAGE_SIGNAL_STATES_KEY = 'masterfx_community_signal_states_v1';

export function getSavedCommunityTab(): CommunityTabMode {
  if (typeof window === 'undefined') return 'public';
  try {
    return localStorage.getItem(STORAGE_COMMUNITY_TAB_KEY) === 'announcements'
      ? 'announcements'
      : 'public';
  } catch {
    return 'public';
  }
}

export function saveCommunityTab(tab: CommunityTabMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_COMMUNITY_TAB_KEY,
      tab === 'announcements' ? 'announcements' : 'public'
    );
  } catch {
    // ignore
  }
}

export function getCommunityLastReadAt(channelId: string): number {
  if (typeof window === 'undefined' || !channelId) return Date.now();
  try {
    const raw = localStorage.getItem(`${STORAGE_LAST_READ_PREFIX}${channelId}`);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return 0;
}

export function setCommunityLastReadAt(channelId: string, timestampMs: number): number {
  if (typeof window === 'undefined' || !channelId) return timestampMs;
  const safeTs = Number.isFinite(timestampMs) && timestampMs > 0 ? Math.floor(timestampMs) : Date.now();
  try {
    const prev = getCommunityLastReadAt(channelId);
    const next = Math.max(prev, safeTs);
    localStorage.setItem(`${STORAGE_LAST_READ_PREFIX}${channelId}`, String(next));
    return next;
  } catch {
    return safeTs;
  }
}

export interface CommunityUnreadItemPreview {
  roomId: string;
  tab: CommunityTabMode;
  msgId: string;
  sender: string;
  isAdmin?: boolean;
  threadRootId?: string;
  text: string;
  hasSignal?: boolean;
  hasImage?: boolean;
  createdAt: string;
  createdAtMs: number;
}

export interface CommunityUnreadSnapshot {
  publicChannelId: string;
  publicUnreadCount: number;
  announcementsUnreadCount: number;
  totalUnreadCount: number;
  latestUnread: CommunityUnreadItemPreview | null;
}

type CommunityUnreadListener = (snapshot: CommunityUnreadSnapshot) => void;

class CommunityUnreadTracker {
  private currentUserId: string | null = null;
  private roomMessages = new Map<string, ChatMessageItem[]>();
  private listeners = new Set<CommunityUnreadListener>();
  private lastSnapshot: CommunityUnreadSnapshot = {
    publicChannelId: DEFAULT_PUBLIC_CHANNEL_ID,
    publicUnreadCount: 0,
    announcementsUnreadCount: 0,
    totalUnreadCount: 0,
    latestUnread: null,
  };

  public setCurrentUserId(userId: string | null | undefined) {
    const next = userId && userId.trim() ? userId.trim() : null;
    if (next === this.currentUserId) return;
    this.currentUserId = next;
    this.recompute();
  }

  public getCurrentUserId(): string | null {
    return this.currentUserId;
  }

  public updateRoomMessages(
    channelId: string,
    _tab: CommunityTabMode,
    messages: ChatMessageItem[],
    markReadUpToNow = false
  ) {
    const cleanChannel = (channelId || '').trim();
    if (!cleanChannel) return;
    const filtered =
      cleanChannel === ANNOUNCEMENTS_CHANNEL_ID
        ? messages.filter(isAllowedAnnouncementRoomMessage)
        : messages;
    this.roomMessages.set(cleanChannel, filtered);

    if (markReadUpToNow) {
      let maxMsgMs = Date.now();
      for (const m of filtered) {
        if (m.pending || m.sendFailed) continue;
        const ts = Date.parse(m.createdAt);
        if (Number.isFinite(ts) && ts > maxMsgMs) maxMsgMs = ts;
      }
      setCommunityLastReadAt(cleanChannel, maxMsgMs);
    }
    this.recompute();
  }

  public markChannelRead(channelId: string, upToMs?: number) {
    const cleanChannel = (channelId || '').trim();
    if (!cleanChannel) return;
    const msgs = this.roomMessages.get(cleanChannel) || [];
    let maxMsgMs = typeof upToMs === 'number' && Number.isFinite(upToMs) ? upToMs : Date.now();
    for (const m of msgs) {
      if (m.pending || m.sendFailed) continue;
      const ts = Date.parse(m.createdAt);
      if (Number.isFinite(ts) && ts > maxMsgMs) maxMsgMs = ts;
    }
    setCommunityLastReadAt(cleanChannel, maxMsgMs);
    this.recompute();
  }

  public getSnapshot(): CommunityUnreadSnapshot {
    return this.lastSnapshot;
  }

  public subscribe(listener: CommunityUnreadListener): () => void {
    this.listeners.add(listener);
    listener(this.lastSnapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private recompute() {
    const myUserId = this.currentUserId;
    const computeForChannel = (
      channelId: string,
      tab: CommunityTabMode
    ): { count: number; latest: CommunityUnreadItemPreview | null } => {
      const msgs = this.roomMessages.get(channelId) || loadCachedMessages(channelId);
      const lastReadMs = getCommunityLastReadAt(channelId);
      let count = 0;
      let latest: CommunityUnreadItemPreview | null = null;
      for (const m of msgs) {
        if (m.pending || m.sendFailed) continue;
        if (channelId === ANNOUNCEMENTS_CHANNEL_ID && !isAllowedAnnouncementRoomMessage(m)) continue;
        if (myUserId && m.senderId && m.senderId === myUserId) continue;
        const ts = Date.parse(m.createdAt);
        if (!Number.isFinite(ts) || ts <= lastReadMs) continue;
        count += 1;
        if (!latest || ts >= latest.createdAtMs) {
          latest = {
            roomId: channelId,
            tab,
            msgId: String(m.id || m.clientMsgId || ts),
            sender: m.sender || 'Trader',
            isAdmin: Boolean(m.isAdmin),
            ...(m.threadRootId ? { threadRootId: m.threadRootId } : {}),
            text:
              (m.text || '').trim() ||
              (m.signal
                ? `${m.signal.side} ${m.signal.symbolCode} @ ${m.signal.entry}`
                : m.imageDataUrl
                  ? '[Mengirim gambar]'
                  : 'Pesan baru'),
            hasSignal: Boolean(m.signal),
            hasImage: Boolean(m.imageDataUrl),
            createdAt: m.createdAt,
            createdAtMs: ts,
          };
        }
      }
      return { count, latest };
    };

    const pub = computeForChannel(DEFAULT_PUBLIC_CHANNEL_ID, 'public');
    const ann = computeForChannel(ANNOUNCEMENTS_CHANNEL_ID, 'announcements');
    const latestUnread =
      pub.latest && ann.latest
        ? ann.latest.createdAtMs >= pub.latest.createdAtMs
          ? ann.latest
          : pub.latest
        : ann.latest || pub.latest;

    const next: CommunityUnreadSnapshot = {
      publicChannelId: DEFAULT_PUBLIC_CHANNEL_ID,
      publicUnreadCount: pub.count,
      announcementsUnreadCount: ann.count,
      totalUnreadCount: pub.count + ann.count,
      latestUnread,
    };

    const prev = this.lastSnapshot;
    const changed =
      prev.publicUnreadCount !== next.publicUnreadCount ||
      prev.announcementsUnreadCount !== next.announcementsUnreadCount ||
      prev.totalUnreadCount !== next.totalUnreadCount ||
      prev.latestUnread?.msgId !== next.latestUnread?.msgId ||
      prev.latestUnread?.roomId !== next.latestUnread?.roomId;

    this.lastSnapshot = next;
    if (changed) {
      for (const cb of this.listeners) {
        try {
          cb(next);
        } catch {
          // ignore listener errors
        }
      }
    }
  }
}

export const communityUnreadTracker = new CommunityUnreadTracker();

export function mergeSignalLifecycleMaps(
  existing: Record<string, SignalLifecycleState>,
  incoming: Record<string, SignalLifecycleState>
): Record<string, SignalLifecycleState> {
  let changed = false;
  const next = { ...existing };
  for (const [key, rawInc] of Object.entries(incoming)) {
    const inc = normalizeSignalLifecycleState(rawInc);
    if (!inc) continue;
    const cur = next[key];
    if (!cur) {
      next[key] = inc;
      changed = true;
      continue;
    }
    const curRank = signalStateRank(cur.status);
    if (curRank >= 2) {
      continue;
    }
    const merged = mergeHigherSignalState(cur, inc);
    if (
      merged &&
      (merged.status !== cur.status ||
        merged.activatedAt !== cur.activatedAt ||
        merged.closedAt !== cur.closedAt ||
        merged.resultPips !== cur.resultPips ||
        merged.hitPrice !== cur.hitPrice ||
        merged.verifiedBy !== cur.verifiedBy)
    ) {
      next[key] = merged;
      changed = true;
    }
  }
  return changed ? next : existing;
}

export function loadSignalLifecycleMap(): Record<string, SignalLifecycleState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_SIGNAL_STATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, SignalLifecycleState> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const norm = normalizeSignalLifecycleState(v);
      if (norm && isVerifiedTerminalSignalState(norm)) {
        clean[k] = norm;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveSignalLifecycleMap(map: Record<string, SignalLifecycleState>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map).slice(-200);
    localStorage.setItem(STORAGE_SIGNAL_STATES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

export function getMessageMatchKeys(msg: Pick<ChatMessageItem, 'id' | 'clientMsgId'>): string[] {
  const keys: string[] = [];
  if (msg.clientMsgId) keys.push(`cid:${String(msg.clientMsgId).slice(0, 80)}`);
  if (msg.id) keys.push(`id:${String(msg.id).slice(0, 80)}`);
  return keys;
}

export function loadDeletedMessageKeys(channelId: string): string[] {
  if (typeof window === 'undefined' || !channelId) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_DELETED_MSG_PREFIX}${channelId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((k) => String(k).slice(0, 100)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function addDeletedMessageKeys(channelId: string, keys: string[]): string[] {
  if (typeof window === 'undefined' || !channelId || keys.length === 0) return [];
  try {
    const existing = loadDeletedMessageKeys(channelId);
    const set = new Set(existing);
    for (const k of keys) {
      const clean = String(k || '').trim().slice(0, 100);
      if (clean) set.add(clean);
    }
    const trimmed = Array.from(set).slice(-250);
    localStorage.setItem(`${STORAGE_DELETED_MSG_PREFIX}${channelId}`, JSON.stringify(trimmed));
    return trimmed;
  } catch {
    return [];
  }
}

export function filterOutDeletedMessages(
  messages: ChatMessageItem[],
  deletedKeys: Set<string>
): ChatMessageItem[] {
  if (deletedKeys.size === 0) return messages;
  return messages.filter((m) => !getMessageMatchKeys(m).some((k) => deletedKeys.has(k)));
}

export function loadCachedMessages(channelId: string): ChatMessageItem[] {
  if (typeof window === 'undefined' || !channelId) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_MSG_CACHE_PREFIX}${channelId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deletedSet = new Set(loadDeletedMessageKeys(channelId));
    return filterOutDeletedMessages(parsed, deletedSet);
  } catch {
    return [];
  }
}

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_DATA_URL_LEN = 180000;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function sanitizeChatImageDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_DATA_URL_LEN) return undefined;
  if (!SAFE_IMAGE_DATA_URL_RE.test(trimmed)) return undefined;
  return trimmed;
}

export async function compressChatImageFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has((file.type || '').toLowerCase())) {
    throw new Error('Format gambar harus JPG, PNG, WEBP, atau GIF.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Ukuran gambar terlalu besar (maksimal 15 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    const maxDims = [720, 560, 440, 320];
    const qualities = [0.76, 0.62, 0.48, 0.36];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const q of qualities) {
        const webpUrl = canvas.toDataURL('image/webp', q);
        if (webpUrl.startsWith('data:image/webp;base64,') && webpUrl.length <= 65000) {
          return webpUrl;
        }
        const jpegUrl = canvas.toDataURL('image/jpeg', q);
        if (jpegUrl.startsWith('data:image/jpeg;base64,') && jpegUrl.length <= 65000) {
          return jpegUrl;
        }
      }
    }

    const fallback = canvas.toDataURL('image/jpeg', 0.45);
    const valid = sanitizeChatImageDataUrl(fallback);
    if (!valid) {
      throw new Error('Gambar terlalu kompleks untuk dikirim melalui obrolan.');
    }
    return valid;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function saveCachedMessages(channelId: string, messages: ChatMessageItem[]): void {
  if (typeof window === 'undefined' || !channelId) return;
  const key = `${STORAGE_MSG_CACHE_PREFIX}${channelId}`;
  const clean = messages.filter((m) => !m.pending && !m.sendFailed).slice(-140);
  try {
    localStorage.setItem(key, JSON.stringify(clean));
  } catch {
    try {
      const compacted = clean.map((m, idx) =>
        idx < clean.length - 12 && m.imageDataUrl
          ? { ...m, imageDataUrl: undefined, text: m.text || '[Gambar]' }
          : m
      );
      localStorage.setItem(key, JSON.stringify(compacted.slice(-40)));
    } catch {
      // ignore
    }
  }
}

export function mergeChatMessages(
  existing: ChatMessageItem[],
  incoming: ChatMessageItem[],
  authoritativeServer = false
): ChatMessageItem[] {
  const map = new Map<string, ChatMessageItem>();

  const getKey = (m: ChatMessageItem) => {
    if (m.clientMsgId) return `cid:${m.clientMsgId}`;
    return `id:${String(m.id)}`;
  };

  for (const m of existing) {
    map.set(getKey(m), m);
  }
  for (const m of incoming) {
    const key = getKey(m);
    const prev = map.get(key);
    if (!prev || prev.pending || prev.sendFailed) {
      const mergedState = (() => {
        if (!prev?.signalState) return m.signalState;
        if (!m.signalState) return prev.signalState;
        return mergeHigherSignalState(prev.signalState, m.signalState);
      })();
      map.set(key, {
        ...m,
        signalState: mergedState,
        pending: false,
        sendFailed: false,
      });
    } else {
      let updated = prev;
      if (
        authoritativeServer &&
        (prev.isAdmin !== m.isAdmin ||
          prev.sender !== m.sender ||
          prev.avatarUrl !== m.avatarUrl ||
          prev.createdAt !== m.createdAt ||
          Boolean(m.quotedPost) !== Boolean(prev.quotedPost) ||
          Boolean(m.engagement))
      ) {
        updated = {
          ...updated,
          sender: m.sender,
          avatarUrl: m.avatarUrl,
          isAdmin: m.isAdmin,
          createdAt: m.createdAt,
          ...(m.quotedPost ? { quotedPost: m.quotedPost } : {}),
          ...(m.engagement ? { engagement: m.engagement } : {}),
        };
      }
      if (m.signalState) {
        const prevRank = signalStateRank(updated.signalState?.status);
        const incRank = signalStateRank(m.signalState.status);
        const prevFinal =
          prevRank >= 2 &&
          isVerifiedTerminalSignalState(updated.signalState, updated.signal, updated.createdAt);

        if (prevFinal) {
          // keep finalized state untouched
        } else if (authoritativeServer) {
          const nextAuth = mergeHigherSignalState(updated.signalState, m.signalState);
          if (
            nextAuth &&
            (nextAuth.status !== updated.signalState?.status ||
              nextAuth.closedAt !== updated.signalState?.closedAt ||
              nextAuth.activatedAt !== updated.signalState?.activatedAt ||
              nextAuth.hitPrice !== updated.signalState?.hitPrice ||
              nextAuth.verifiedBy !== updated.signalState?.verifiedBy)
          ) {
            updated = {
              ...updated,
              signalState: nextAuth,
            };
          }
        } else if (
          incRank > prevRank ||
          (incRank === prevRank && !updated.signalState?.closedAt && m.signalState.closedAt)
        ) {
          updated = {
            ...updated,
            signalState: mergeHigherSignalState(updated.signalState, m.signalState),
          };
        }
      }
      if (updated !== prev) {
        map.set(key, updated);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  });
}

function normalizeReplyRef(raw: unknown): ChatReplyRef | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.text !== 'string' || !obj.text.trim()) return undefined;
  return {
    id:
      typeof obj.id === 'string' || typeof obj.id === 'number'
        ? obj.id
        : '',
    sender:
      typeof obj.sender === 'string' && obj.sender.trim()
        ? obj.sender.trim().slice(0, 40)
        : 'Trader',
    ...(obj.senderIsAdmin === true ? { senderIsAdmin: true } : {}),
    text: obj.text.slice(0, 280),
  };
}

function normalizeSignalPayload(raw: unknown): ChatSignalPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const symbolCode =
    typeof obj.symbolCode === 'string' ? obj.symbolCode.trim().toUpperCase().slice(0, 24) : '';
  const symbolId =
    typeof obj.symbolId === 'string' && obj.symbolId.trim()
      ? obj.symbolId.trim().slice(0, 40)
      : `bq_${symbolCode}`;
  const side = obj.side === 'SELL' ? 'SELL' : obj.side === 'BUY' ? 'BUY' : null;
  const entry = Number(obj.entry);
  const sl = Number(obj.sl);
  const tp = Number(obj.tp);
  const slPips = Number(obj.slPips);
  const tpPips = Number(obj.tpPips);
  const decimalsRaw = Number(obj.decimals);
  const decimals =
    Number.isFinite(decimalsRaw) && decimalsRaw >= 0 && decimalsRaw <= 8
      ? Math.round(decimalsRaw)
      : 2;

  if (
    !symbolCode ||
    !side ||
    !Number.isFinite(entry) ||
    entry <= 0 ||
    !Number.isFinite(sl) ||
    sl <= 0 ||
    !Number.isFinite(tp) ||
    tp <= 0
  ) {
    return undefined;
  }

  return {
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

function normalizeSignalResultPayload(raw: unknown): ChatSignalResultPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const symbolCode =
    typeof obj.symbolCode === 'string' ? obj.symbolCode.trim().toUpperCase().slice(0, 24) : '';
  const symbolId =
    typeof obj.symbolId === 'string' && obj.symbolId.trim()
      ? obj.symbolId.trim().slice(0, 40)
      : `bq_${symbolCode}`;
  const side = obj.side === 'SELL' ? 'SELL' : obj.side === 'BUY' ? 'BUY' : null;
  const status =
    obj.status === 'tp' || obj.status === 'sl' || obj.status === 'running' ? obj.status : null;
  const entry = Number(obj.entry);
  const sl = Number(obj.sl);
  const tp = Number(obj.tp);
  const closePriceRaw = Number(obj.closePrice);
  const resultPips = Number(obj.resultPips);
  const decimalsRaw = Number(obj.decimals);
  const decimals =
    Number.isFinite(decimalsRaw) && decimalsRaw >= 0 && decimalsRaw <= 8
      ? Math.round(decimalsRaw)
      : 2;

  if (
    !symbolCode ||
    !side ||
    !status ||
    !Number.isFinite(entry) ||
    entry <= 0 ||
    !Number.isFinite(sl) ||
    sl <= 0 ||
    !Number.isFinite(tp) ||
    tp <= 0 ||
    !Number.isFinite(resultPips)
  ) {
    return undefined;
  }

  return {
    signalMsgKey: typeof obj.signalMsgKey === 'string' ? obj.signalMsgKey.slice(0, 120) : '',
    symbolId,
    symbolCode,
    side,
    entry,
    sl,
    tp,
    closePrice:
      Number.isFinite(closePriceRaw) && closePriceRaw > 0 ? closePriceRaw : undefined,
    status,
    resultPips: Number(resultPips.toFixed(1)),
    decimals,
    activatedAt:
      typeof obj.activatedAt === 'string' && !Number.isNaN(Date.parse(obj.activatedAt))
        ? obj.activatedAt
        : undefined,
    closedAt:
      typeof obj.closedAt === 'string' && !Number.isNaN(Date.parse(obj.closedAt))
        ? obj.closedAt
        : undefined,
  };
}

function normalizeIncomingMessage(raw: unknown, channelId: string): ChatMessageItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawText = typeof obj.text === 'string' ? obj.text : '';
  const cleanText = rawText.trim().slice(0, 2000);
  const imageDataUrl = sanitizeChatImageDataUrl(obj.imageDataUrl);
  const signal = normalizeSignalPayload(obj.signal);
  const signalState = normalizeSignalLifecycleState(obj.signalState);
  const signalResult = normalizeSignalResultPayload(obj.signalResult);
  if (!cleanText && !imageDataUrl && !signal && !signalResult) return null;

  const clientMsgId =
    typeof obj.clientMsgId === 'string' && obj.clientMsgId.trim()
      ? obj.clientMsgId.trim().slice(0, 80)
      : undefined;

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 80)
      : clientMsgId || `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const sender =
    typeof obj.sender === 'string' && obj.sender.trim()
      ? obj.sender.trim().slice(0, 40)
      : 'Trader';

  const senderId =
    typeof obj.senderId === 'string' && obj.senderId.trim()
      ? obj.senderId.trim().slice(0, 80)
      : 'user';

  let createdAt = new Date().toISOString();
  if (typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))) {
    createdAt = obj.createdAt;
  }

  const rawAvatar = typeof obj.avatarUrl === 'string' ? obj.avatarUrl.trim() : '';
  const avatarUrl = sanitizeClientAvatarUrl(rawAvatar) || undefined;

  const isAdmin = obj.isAdmin === true;
  const threadRootId =
    typeof obj.threadRootId === 'string' && obj.threadRootId.trim()
      ? obj.threadRootId.trim().slice(0, 80)
      : undefined;

  const rawQuoted =
    obj.quotedPost && typeof obj.quotedPost === 'object'
      ? (obj.quotedPost as Record<string, any>)
      : null;
  const quotedPost: QuotedPostRef | undefined =
    rawQuoted && rawQuoted.id
      ? {
          id: String(rawQuoted.id),
          room: String(rawQuoted.room || channelId),
          senderId: String(rawQuoted.senderId || ''),
          sender: String(rawQuoted.sender || 'Trader'),
          senderHandle:
            typeof rawQuoted.senderHandle === 'string'
              ? rawQuoted.senderHandle
              : undefined,
          senderAvatarUrl:
            typeof rawQuoted.senderAvatarUrl === 'string'
              ? sanitizeClientAvatarUrl(rawQuoted.senderAvatarUrl) || undefined
              : undefined,
          ...(rawQuoted.senderIsAdmin === true ? { senderIsAdmin: true } : {}),
          text: String(rawQuoted.text || ''),
          imageDataUrl: sanitizeChatImageDataUrl(rawQuoted.imageDataUrl),
          createdAt: String(rawQuoted.createdAt || new Date().toISOString()),
          signal: normalizeSignalPayload(rawQuoted.signal),
        }
      : undefined;

  const rawEng =
    obj.engagement && typeof obj.engagement === 'object'
      ? (obj.engagement as Record<string, any>)
      : null;
  const engagement: PostEngagementSummary | undefined = rawEng
    ? {
        likes: Math.max(0, Number(rawEng.likes) || 0),
        reposts: Math.max(0, Number(rawEng.reposts) || 0),
        quotes: Math.max(0, Number(rawEng.quotes) || 0),
        bookmarks: Math.max(0, Number(rawEng.bookmarks) || 0),
        likedByMe: Boolean(rawEng.likedByMe),
        repostedByMe: Boolean(rawEng.repostedByMe),
        bookmarkedByMe: Boolean(rawEng.bookmarkedByMe),
        repostedBy: Array.isArray(rawEng.repostedBy)
          ? rawEng.repostedBy
              .filter((r: any) => r && r.userId)
              .map((r: any) => ({
                userId: String(r.userId),
                name: String(r.name || 'Trader'),
                handle: String(r.handle || 'trader'),
                at: String(r.at || ''),
              }))
          : [],
        ...(rawEng.pinned ? { pinned: true } : {}),
      }
    : undefined;

  return {
    id,
    room: channelId,
    createdAt,
    sender,
    senderId,
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(isAdmin ? { isAdmin: true } : {}),
    text: cleanText,
    imageDataUrl,
    signal,
    signalState,
    signalResult,
    clientMsgId,
    replyTo: normalizeReplyRef(obj.replyTo),
    ...(threadRootId ? { threadRootId } : {}),
    ...(quotedPost ? { quotedPost } : {}),
    ...(engagement ? { engagement } : {}),
    pending: false,
  };
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MasterFX',
    ...(extra || {}),
  };
  const token = getAuthMemoryToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchCommunityRoomState(channelId: string): Promise<{
  messages: ChatMessageItem[];
  signalStates: Record<string, SignalLifecycleState>;
  deletedKeys: string[];
  serverTimeMs?: number;
  social?: CommunitySocialSnapshot;
} | null> {
  if (typeof window === 'undefined' || !channelId) return null;
  try {
    const res = await fetch(
      `/api/community/messages?room=${encodeURIComponent(channelId)}`,
      { cache: 'no-store', credentials: 'include', headers: buildAuthHeaders() }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const serverTimeMs =
      typeof json?.serverTimeMs === 'number' && Number.isFinite(json.serverTimeMs)
        ? json.serverTimeMs
        : undefined;
    const deletedKeys: string[] = Array.isArray(json?.deletedKeys)
      ? json.deletedKeys.map((k: unknown) => String(k || '').trim()).filter(Boolean)
      : [];
    const deletedSet = new Set(deletedKeys);

    const rawMsgs = Array.isArray(json?.messages) ? json.messages : [];
    const messages: ChatMessageItem[] = [];
    for (const raw of rawMsgs) {
      const norm = normalizeIncomingMessage(raw, channelId);
      if (norm && !getMessageMatchKeys(norm).some((k) => deletedSet.has(k))) {
        messages.push(norm);
      }
    }

    const signalStates: Record<string, SignalLifecycleState> = {};
    if (json?.signalStates && typeof json.signalStates === 'object') {
      for (const [k, v] of Object.entries(json.signalStates as Record<string, unknown>)) {
        if (deletedSet.has(k)) continue;
        const norm = normalizeSignalLifecycleState(v);
        if (norm) signalStates[k] = norm;
      }
    }

    const social: CommunitySocialSnapshot | undefined =
      json?.social && typeof json.social === 'object'
        ? {
            myLikedIds: Array.isArray(json.social.myLikedIds) ? json.social.myLikedIds : [],
            myRepostedIds: Array.isArray(json.social.myRepostedIds) ? json.social.myRepostedIds : [],
            myBookmarkedIds: Array.isArray(json.social.myBookmarkedIds) ? json.social.myBookmarkedIds : [],
            myFollowingIds: Array.isArray(json.social.myFollowingIds) ? json.social.myFollowingIds : [],
            pinnedPostId:
              typeof json.social.pinnedPostId === 'string' ? json.social.pinnedPostId : null,
          }
        : undefined;

    return { messages, signalStates, deletedKeys, serverTimeMs, ...(social ? { social } : {}) };
  } catch {
    return null;
  }
}

export async function persistCommunityMessage(
  channelId: string,
  message: Record<string, any>
): Promise<{ message?: ChatMessageItem; serverTimeMs?: number; error?: string; statusCode?: number } | null> {
  if (typeof window === 'undefined' || !channelId) return null;
  try {
    const extra: Record<string, string> = {};
    try {
      const vpsProfile = vpsAutoTradeService.getSnapshot().profile;
      if (vpsProfile?.host && vpsProfile?.agentToken) {
        extra['x-vps-host'] = vpsProfile.host;
        extra['x-vps-port'] = String(vpsProfile.agentPort || 3847);
        extra['x-vps-token'] = vpsProfile.agentToken;
        const uid = vpsStreamService.getUserId();
        if (uid) extra['x-vps-userid'] = uid;
      }
    } catch {
      // ignore if VPS state unavailable
    }

    const res = await fetch('/api/community/messages', {
      method: 'POST',
      headers: buildAuthHeaders(extra),
      credentials: 'include',
      body: JSON.stringify({
        room: channelId,
        message,
      }),
      keepalive: true,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        error:
          typeof json?.message === 'string' && json.message.trim()
            ? json.message
            : typeof json?.error === 'string' && json.error.trim()
            ? json.error
            : `HTTP ${res.status}`,
        statusCode: res.status,
      };
    }
    if (!json) return null;
    const norm = json.message ? normalizeIncomingMessage(json.message, channelId) : undefined;
    return {
      message: norm || undefined,
      serverTimeMs:
        typeof json.serverTimeMs === 'number' && Number.isFinite(json.serverTimeMs)
          ? json.serverTimeMs
          : undefined,
    };
  } catch {
    return null;
  }
}

export interface PersistSignalStateResult {
  status: string;
  signalKey?: string;
  state?: SignalLifecycleState;
  serverTimeMs?: number;
  reason?: string;
}

export async function persistCommunitySignalState(
  channelId: string,
  signalKey: string,
  state: SignalLifecycleState
): Promise<PersistSignalStateResult | null> {
  if (typeof window === 'undefined' || !channelId || !signalKey) return null;
  try {
    const res = await fetch('/api/community/signal-state', {
      method: 'POST',
      headers: buildAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ room: channelId, signalKey, state }),
      keepalive: true,
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (!json || typeof json !== 'object') return null;
    return {
      status: String(json.status || ''),
      signalKey: typeof json.signalKey === 'string' ? json.signalKey : signalKey,
      state: normalizeSignalLifecycleState(json.state),
      serverTimeMs:
        typeof json.serverTimeMs === 'number' && Number.isFinite(json.serverTimeMs)
          ? json.serverTimeMs
          : undefined,
      reason: typeof json.reason === 'string' ? json.reason : undefined,
    };
  } catch {
    return null;
  }
}

export async function persistCommunityDelete(
  channelId: string,
  keys: string[],
  clearAll?: boolean
): Promise<{ ok: boolean; allDeletedKeys?: string[]; error?: string }> {
  if (typeof window === 'undefined' || !channelId || (keys.length === 0 && !clearAll)) {
    return { ok: false };
  }
  try {
    const res = await fetch('/api/community/messages', {
      method: 'DELETE',
      headers: buildAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        room: channelId,
        keys,
        clearAll: Boolean(clearAll),
      }),
      keepalive: true,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        error:
          typeof json?.message === 'string' && json.message.trim()
            ? json.message
            : typeof json?.error === 'string' && json.error.trim()
            ? json.error
            : `HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      allDeletedKeys: Array.isArray(json?.allDeletedKeys)
        ? json.allDeletedKeys.map((k: unknown) => String(k || '').trim()).filter(Boolean)
        : undefined,
    };
  } catch {
    return { ok: false, error: 'Gagal terhubung ke server.' };
  }
}

export interface CommunityChatSession {
  sendMessage: (params: {
    text: string;
    imageDataUrl?: string;
    signal?: ChatSignalPayload;
    signalState?: SignalLifecycleState;
    signalResult?: ChatSignalResultPayload;
    createdAt?: string;
    clientMsgId: string;
    replyTo?: ChatReplyRef;
    threadRootId?: string;
    quotedPost?: QuotedPostRef;
    onPersisted?: (res: {
      message?: ChatMessageItem;
      serverTimeMs?: number;
      error?: string;
      statusCode?: number;
    }) => void;
  }) => void;
  sendSignalState: (
    signalKey: string,
    state: SignalLifecycleState,
    signal?: ChatSignalPayload
  ) => Promise<PersistSignalStateResult | null>;
  deleteMessages: (
    keys: string[],
    clearAll?: boolean
  ) => Promise<{ ok: boolean; allDeletedKeys?: string[]; error?: string }>;
  requestSync: () => void;
  reconnect: () => void;
  close: () => void;
}

export const communityChatService = {
  connectRoom(
    channelId: string,
    handlers: {
      onConnected?: (info: { channelId: string; onlineCount?: number }) => void;
      onPresenceChange?: (onlineCount: number) => void;
      onMessage: (msg: ChatMessageItem) => void;
      onSignalStateSync?: (states: Record<string, SignalLifecycleState>) => void;
      onDeleteMessages?: (keys: string[]) => void;
      onSendFailed?: (clientMsgId: string, error?: string, statusCode?: number) => void;
      onReconnecting?: () => void;
      onError?: (message: string) => void;
    }
  ): CommunityChatSession {
    const cleanChannel =
      channelId === ANNOUNCEMENTS_CHANNEL_ID ? ANNOUNCEMENTS_CHANNEL_ID : DEFAULT_PUBLIC_CHANNEL_ID;

    let ws: WebSocket | null = null;
    let closed = false;
    let backoffMs = 1500;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const clearTimers = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(15_000, Math.round(backoffMs * 1.6));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed) openSocket();
      }, delay);
    };

    const openSocket = () => {
      if (closed || typeof window === 'undefined') return;
      if (ws) {
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onclose = null;
          ws.onerror = null;
          ws.close();
        } catch {}
        ws = null;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/api/community/ws?room=${encodeURIComponent(cleanChannel)}`;

      try {
        const socket = new WebSocket(url);
        ws = socket;

        socket.onopen = () => {
          if (closed) return;
          backoffMs = 1500;
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              try {
                socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
              } catch {}
            }
          }, 25_000);
          handlers.onConnected?.({ channelId: cleanChannel });
        };

        socket.onmessage = (evt) => {
          if (closed || typeof evt.data !== 'string') return;
          let payload: any = null;
          try {
            payload = JSON.parse(evt.data);
          } catch {
            return;
          }
          if (!payload || typeof payload !== 'object') return;

          if (payload.type === 'connected') {
            handlers.onConnected?.({
              channelId: cleanChannel,
              onlineCount: typeof payload.onlineCount === 'number' ? payload.onlineCount : undefined,
            });
            return;
          }

          if (payload.type === 'presence') {
            if (typeof payload.onlineCount === 'number') {
              handlers.onPresenceChange?.(payload.onlineCount);
            }
            return;
          }

          if (payload.type === 'chat:message' && payload.message) {
            const msg = normalizeIncomingMessage(payload.message, cleanChannel);
            if (!msg) return;
            const deletedSet = new Set(loadDeletedMessageKeys(cleanChannel));
            if (getMessageMatchKeys(msg).some((k) => deletedSet.has(k))) return;
            if (msg.signal && msg.signalState) {
              const sKey = msg.clientMsgId ? `cid:${msg.clientMsgId}` : `id:${String(msg.id)}`;
              handlers.onSignalStateSync?.({ [sKey]: msg.signalState });
            }
            handlers.onMessage(msg);
            return;
          }

          if (payload.type === 'chat:signal_state' && payload.signalKey && payload.state) {
            const norm = normalizeSignalLifecycleState(payload.state);
            if (norm) {
              handlers.onSignalStateSync?.({ [String(payload.signalKey).slice(0, 120)]: norm });
            }
            return;
          }

          if (
            (payload.type === 'chat:delete' || payload.type === 'chat:clear') &&
            Array.isArray(payload.deletedKeys)
          ) {
            const cleanKeys = payload.deletedKeys
              .map((k: unknown) => String(k || '').trim().slice(0, 100))
              .filter(Boolean);
            if (cleanKeys.length > 0) {
              addDeletedMessageKeys(cleanChannel, cleanKeys);
              const cached = loadCachedMessages(cleanChannel);
              saveCachedMessages(cleanChannel, cached);
              handlers.onDeleteMessages?.(cleanKeys);
            }
          }
        };

        socket.onclose = () => {
          if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (closed) return;
          handlers.onReconnecting?.();
          scheduleReconnect();
        };

        socket.onerror = () => {
          // Close event will trigger reconnect
        };
      } catch {
        scheduleReconnect();
      }
    };

    const handleOnlineOrVisible = () => {
      if (closed) return;
      if (document.visibilityState === 'visible' && (!ws || ws.readyState === WebSocket.CLOSED)) {
        clearTimers();
        backoffMs = 1500;
        openSocket();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnlineOrVisible);
      document.addEventListener('visibilitychange', handleOnlineOrVisible);
    }

    openSocket();

    return {
      sendMessage: (params) => {
        if (closed) return;
        const cleanText = params.text.trim().slice(0, 2000);
        const cleanImage = sanitizeChatImageDataUrl(params.imageDataUrl);
        const cleanSignal = normalizeSignalPayload(params.signal);
        const cleanSignalState = normalizeSignalLifecycleState(params.signalState);
        const cleanSignalResult = normalizeSignalResultPayload(params.signalResult);
        const cleanQuotedPost =
          params.quotedPost && params.quotedPost.id ? params.quotedPost : undefined;
        if (!cleanText && !cleanImage && !cleanSignal && !cleanSignalResult && !cleanQuotedPost) return;

        const wirePayload: Record<string, any> = {
          id: params.clientMsgId,
          clientMsgId: params.clientMsgId,
          text: cleanText,
          imageDataUrl: cleanImage,
          signal: cleanSignal,
          signalState: cleanSignalState,
          signalResult: cleanSignalResult,
          createdAt: params.createdAt || new Date().toISOString(),
          replyTo: params.replyTo,
          ...(params.threadRootId ? { threadRootId: params.threadRootId } : {}),
          ...(cleanQuotedPost ? { quotedPost: cleanQuotedPost } : {}),
        };

        void persistCommunityMessage(cleanChannel, wirePayload).then((res) => {
          if (closed) return;
          if (!res || res.error) {
            handlers.onSendFailed?.(params.clientMsgId, res?.error, res?.statusCode);
            params.onPersisted?.(res || { error: 'Gagal menghubungi server.' });
            return;
          }
          params.onPersisted?.(res);
          if (res.message) {
            handlers.onMessage(res.message);
          }
        });
      },
      sendSignalState: async (signalKey, state, signal) => {
        if (closed) return null;
        const norm = normalizeSignalLifecycleState(state);
        if (!signalKey || !norm) return null;
        const cleanKey = signalKey.slice(0, 120);
        const serverRes = await persistCommunitySignalState(cleanChannel, cleanKey, norm);
        if (!serverRes) {
          recordSignalDiagnostic({
            signalKey: cleanKey,
            symbolCode: signal?.symbolCode || 'UNKNOWN',
            side: signal?.side || 'BUY',
            currentStatus: norm.status,
            reasonCode: 'backend_sync_rejected',
            reasonDetail: 'Server tidak terjangkau saat menyinkronkan status sinyal.',
            livePrice: norm.hitPrice,
            quoteTsIso: norm.closedAt || norm.activatedAt,
            source: 'community_sendSignalState',
          });
        }
        return serverRes;
      },
      deleteMessages: async (keys, clearAll) => {
        const cleanKeys = keys.map((k) => String(k || '').trim().slice(0, 100)).filter(Boolean);
        if (cleanKeys.length === 0 && !clearAll) return { ok: false };
        const res = await persistCommunityDelete(cleanChannel, cleanKeys, clearAll);
        if (res.ok && res.allDeletedKeys && res.allDeletedKeys.length > 0) {
          addDeletedMessageKeys(cleanChannel, res.allDeletedKeys);
        }
        return res;
      },
      requestSync: () => {
        if (closed) return;
        if (!ws || ws.readyState === WebSocket.CLOSED) {
          openSocket();
        }
      },
      reconnect: () => {
        if (closed) return;
        clearTimers();
        backoffMs = 1500;
        openSocket();
      },
      close: () => {
        closed = true;
        clearTimers();
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', handleOnlineOrVisible);
          document.removeEventListener('visibilitychange', handleOnlineOrVisible);
        }
        if (ws) {
          try {
            ws.onopen = null;
            ws.onmessage = null;
            ws.onclose = null;
            ws.onerror = null;
            ws.close();
          } catch {}
          ws = null;
        }
      },
    };
  },
};

const SAFE_CLIENT_AVATAR_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_CLIENT_AVATAR_DATA_URL_LEN = 160_000;
const DM_ROOM_PREFIX = 'dm_';
const DM_PARTICIPANT_RE = /^[a-zA-Z0-9_-]{3,28}$/;

const MAX_CLIENT_BANNER_DATA_URL_LEN = 380_000;
const SAFE_BANNER_PRESET_CLIENT_RE = /^preset:[a-z0-9-]{2,40}$/;

export interface ProfileBannerPreset {
  id: string;
  label: string;
  background: string;
  overlay?: string;
}

export const PROFILE_BANNER_PRESETS: ProfileBannerPreset[] = [
  {
    id: 'preset:mfx-orange',
    label: 'MFX Orange',
    background: 'linear-gradient(135deg, #c2410c 0%, #ea580c 52%, #fb923c 100%)',
    overlay: 'radial-gradient(circle at 82% 20%, rgba(255,255,255,0.22) 0%, transparent 52%)',
  },
  {
    id: 'preset:obsidian',
    label: 'Obsidian',
    background: 'linear-gradient(135deg, #0b0e14 0%, #131722 55%, #2a2e39 100%)',
    overlay: 'radial-gradient(circle at 85% 15%, rgba(234,88,12,0.34) 0%, transparent 56%)',
  },
  {
    id: 'preset:carbon-grid',
    label: 'Carbon Grid',
    background: 'linear-gradient(135deg, #131722 0%, #1c2230 100%)',
    overlay:
      'linear-gradient(to right, rgba(234,88,12,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
  },
  {
    id: 'preset:emerald-pro',
    label: 'Emerald',
    background: 'linear-gradient(135deg, #064e3b 0%, #059669 58%, #10b981 100%)',
    overlay: 'radial-gradient(circle at 78% 18%, rgba(255,255,255,0.18) 0%, transparent 50%)',
  },
  {
    id: 'preset:slate-horizon',
    label: 'Slate',
    background: 'linear-gradient(135deg, #1e293b 0%, #334155 55%, #475569 100%)',
    overlay: 'radial-gradient(circle at 18% 85%, rgba(234,88,12,0.22) 0%, transparent 55%)',
  },
  {
    id: 'preset:graphite-amber',
    label: 'Amber Ink',
    background: 'linear-gradient(125deg, #131722 0%, #3b1d0c 58%, #ea580c 100%)',
    overlay: 'radial-gradient(circle at 70% 10%, rgba(251,146,60,0.25) 0%, transparent 48%)',
  },
];

export function sanitizeClientBannerUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (SAFE_BANNER_PRESET_CLIENT_RE.test(trimmed)) {
    return PROFILE_BANNER_PRESETS.some((p) => p.id === trimmed) ? trimmed : null;
  }
  if (trimmed.length <= MAX_CLIENT_BANNER_DATA_URL_LEN && SAFE_CLIENT_AVATAR_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  ) {
    return trimmed.slice(0, 512);
  }
  return null;
}

export async function compressBannerImageFile(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes((file.type || '').toLowerCase())) {
    throw new Error('Format file harus PNG, JPG, atau WebP.');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Ukuran gambar terlalu besar (maks. 6 MB sebelum kompresi).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Gagal membaca file gambar.'));
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak valid atau rusak.'));
    el.src = dataUrl;
  });

  const targetW = 960;
  const targetH = 360;
  const targetRatio = targetW / targetH;
  const natW = img.naturalWidth || img.width || targetW;
  const natH = img.naturalHeight || img.height || targetH;
  const srcRatio = natW / natH;

  let sx = 0;
  let sy = 0;
  let sw = natW;
  let sh = natH;
  if (srcRatio > targetRatio) {
    sw = Math.round(natH * targetRatio);
    sx = Math.max(0, Math.round((natW - sw) / 2));
  } else {
    sh = Math.round(natW / targetRatio);
    sy = Math.max(0, Math.round((natH - sh) / 2));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung kompresi gambar.');
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

  const encode = (mime: string, q: number) => canvas.toDataURL(mime, q);
  let out = encode('image/webp', 0.82);
  if (!out.startsWith('data:image/webp;base64,')) {
    out = encode('image/jpeg', 0.82);
  }
  if (out.length > MAX_CLIENT_BANNER_DATA_URL_LEN) {
    out = encode('image/webp', 0.68);
    if (!out.startsWith('data:image/webp;base64,' ) || out.length > MAX_CLIENT_BANNER_DATA_URL_LEN) {
      out = encode('image/jpeg', 0.64);
    }
  }
  if (out.length > MAX_CLIENT_BANNER_DATA_URL_LEN) {
    canvas.width = 768;
    canvas.height = 288;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 768, 288);
    out = encode('image/webp', 0.65);
    if (!out.startsWith('data:image/webp;base64,' ) || out.length > MAX_CLIENT_BANNER_DATA_URL_LEN) {
      out = encode('image/jpeg', 0.6);
    }
  }
  if (out.length > MAX_CLIENT_BANNER_DATA_URL_LEN) {
    throw new Error('Gambar background masih terlalu besar setelah kompresi. Pilih gambar lain.');
  }
  return out;
}

export function sanitizeClientAvatarUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length <= MAX_CLIENT_AVATAR_DATA_URL_LEN && SAFE_CLIENT_AVATAR_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  ) {
    return trimmed.slice(0, 512);
  }
  return null;
}

export function buildDmRoomId(idA: string, idB: string): string | null {
  const a = String(idA || '').trim();
  const b = String(idB || '').trim();
  if (!a || !b || a === b) return null;
  if (!DM_PARTICIPANT_RE.test(a) || !DM_PARTICIPANT_RE.test(b)) return null;
  const [first, second] = a < b ? [a, b] : [b, a];
  const room = `${DM_ROOM_PREFIX}${first}__${second}`;
  return room.length <= 64 ? room : null;
}

export function isDmRoomId(roomId?: string | null): boolean {
  const trimmed = String(roomId || '').trim();
  if (!trimmed.startsWith(DM_ROOM_PREFIX) || trimmed.length > 64) return false;
  const parts = trimmed.slice(DM_ROOM_PREFIX.length).split('__');
  return (
    parts.length === 2 &&
    parts[0] !== parts[1] &&
    DM_PARTICIPANT_RE.test(parts[0]) &&
    DM_PARTICIPANT_RE.test(parts[1])
  );
}

export interface UserProfilePostItem {
  id: string;
  room: string;
  createdAt: number;
  sender: string;
  senderId: string;
  isAdmin: boolean;
  text: string;
  imageDataUrl?: string;
  signal?: ChatSignalPayload;
  replyTo?: ChatReplyRef;
  quotedPost?: QuotedPostRef;
  engagement?: PostEngagementSummary;
  repostedByUser?: boolean;
  replyCount: number;
}

export interface UserProfilePostsResponse {
  posts: UserProfilePostItem[];
  replies: UserProfilePostItem[];
  media: UserProfilePostItem[];
  likes: UserProfilePostItem[];
  bookmarks: UserProfilePostItem[];
  pinnedPostId: string | null;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  counts: {
    posts: number;
    replies: number;
    media: number;
    likes: number;
    bookmarks: number;
    total: number;
  };
  error?: string;
}

export async function fetchPublicUserPosts(
  userId: string
): Promise<UserProfilePostsResponse> {
  const empty: UserProfilePostsResponse = {
    posts: [],
    replies: [],
    media: [],
    likes: [],
    bookmarks: [],
    pinnedPostId: null,
    followersCount: 0,
    followingCount: 0,
    isFollowing: false,
    counts: { posts: 0, replies: 0, media: 0, likes: 0, bookmarks: 0, total: 0 },
  };
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { ...empty, error: 'ID pengguna tidak valid.' };
  try {
    const res = await fetch(
      `/api/community/user-posts?id=${encodeURIComponent(cleanId)}`,
      { cache: 'no-store', credentials: 'include', headers: buildAuthHeaders() }
    );
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) {
      return {
        ...empty,
        error:
          typeof json?.message === 'string' && json.message.trim()
            ? json.message
            : 'Gagal memuat postingan.',
      };
    }
    const posts = Array.isArray(json.posts) ? (json.posts as UserProfilePostItem[]) : [];
    const replies = Array.isArray(json.replies) ? (json.replies as UserProfilePostItem[]) : [];
    const media = Array.isArray(json.media) ? (json.media as UserProfilePostItem[]) : [];
    const likes = Array.isArray(json.likes) ? (json.likes as UserProfilePostItem[]) : [];
    const bookmarks = Array.isArray(json.bookmarks) ? (json.bookmarks as UserProfilePostItem[]) : [];
    const counts =
      json.counts && typeof json.counts === 'object'
        ? {
            posts: Number(json.counts.posts) || posts.length,
            replies: Number(json.counts.replies) || replies.length,
            media: Number(json.counts.media) || media.length,
            likes: Number(json.counts.likes) || likes.length,
            bookmarks: Number(json.counts.bookmarks) || bookmarks.length,
            total: Number(json.counts.total) || posts.length + replies.length,
          }
        : {
            posts: posts.length,
            replies: replies.length,
            media: media.length,
            likes: likes.length,
            bookmarks: bookmarks.length,
            total: posts.length + replies.length,
          };
    return {
      posts,
      replies,
      media,
      likes,
      bookmarks,
      pinnedPostId: typeof json.pinnedPostId === 'string' ? json.pinnedPostId : null,
      followersCount: Number(json.followersCount) || 0,
      followingCount: Number(json.followingCount) || 0,
      isFollowing: Boolean(json.isFollowing),
      counts,
    };
  } catch {
    return { ...empty, error: 'Gagal terhubung ke server.' };
  }
}

export async function toggleSocialEngagement(
  postId: string,
  room: string,
  action: 'like' | 'repost' | 'bookmark' | 'pin',
  scope: 'user' | 'room' = 'user'
): Promise<{
  ok: boolean;
  active?: boolean;
  pinned?: boolean;
  engagement?: PostEngagementSummary;
  error?: string;
}> {
  try {
    const res = await fetch('/api/community/engage', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(),
      body: JSON.stringify({ postId, room, action, scope }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.status !== 'success') {
      return { ok: false, error: json?.message || 'Gagal memperbarui interaksi.' };
    }
    return {
      ok: true,
      active: Boolean(json.active),
      pinned: typeof json.pinned === 'boolean' ? json.pinned : undefined,
      engagement: json.engagement as PostEngagementSummary | undefined,
    };
  } catch {
    return { ok: false, error: 'Gagal terhubung ke server.' };
  }
}

export async function toggleFollowUser(targetUserId: string): Promise<{
  ok: boolean;
  following?: boolean;
  followersCount?: number;
  followingCount?: number;
  error?: string;
}> {
  try {
    const res = await fetch('/api/community/follow', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(),
      body: JSON.stringify({ targetUserId }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.status !== 'success') {
      return { ok: false, error: json?.message || 'Gagal memperbarui status ikuti.' };
    }
    return {
      ok: true,
      following: Boolean(json.following),
      followersCount: Number(json.followersCount) || 0,
      followingCount: Number(json.followingCount) || 0,
    };
  } catch {
    return { ok: false, error: 'Gagal terhubung ke server.' };
  }
}

export async function fetchFollowGraph(userId?: string): Promise<{
  ok: boolean;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  followers: PublicUserProfile[];
  following: PublicUserProfile[];
  error?: string;
}> {
  try {
    const q = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    const res = await fetch(`/api/community/follow-graph${q}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.status !== 'success') {
      return {
        ok: false,
        followersCount: 0,
        followingCount: 0,
        isFollowing: false,
        followers: [],
        following: [],
        error: json?.message || 'Gagal memuat daftar pengikut.',
      };
    }
    return {
      ok: true,
      followersCount: Number(json.followersCount) || 0,
      followingCount: Number(json.followingCount) || 0,
      isFollowing: Boolean(json.isFollowing),
      followers: Array.isArray(json.followers)
        ? json.followers.map((p: PublicUserProfile) => ({
            ...p,
            avatarUrl: sanitizeClientAvatarUrl(p.avatarUrl),
            bannerUrl: sanitizeClientBannerUrl(p.bannerUrl),
          }))
        : [],
      following: Array.isArray(json.following)
        ? json.following.map((p: PublicUserProfile) => ({
            ...p,
            avatarUrl: sanitizeClientAvatarUrl(p.avatarUrl),
            bannerUrl: sanitizeClientBannerUrl(p.bannerUrl),
          }))
        : [],
    };
  } catch {
    return {
      ok: false,
      followersCount: 0,
      followingCount: 0,
      isFollowing: false,
      followers: [],
      following: [],
      error: 'Gagal terhubung ke server.',
    };
  }
}

export async function fetchPublicUserProfile(
  userId: string
): Promise<{ profile: PublicUserProfile | null; error?: string }> {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { profile: null, error: 'ID pengguna tidak valid.' };
  try {
    const res = await fetch(
      `/api/community/user-profile?id=${encodeURIComponent(cleanId)}`,
      { cache: 'no-store', credentials: 'include', headers: buildAuthHeaders() }
    );
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.profile) {
      return {
        profile: null,
        error:
          typeof json?.message === 'string' && json.message.trim()
            ? json.message
            : 'Profil pengguna tidak dapat dimuat.',
      };
    }
    const p = json.profile as PublicUserProfile;
    return {
      profile: {
        ...p,
        avatarUrl: sanitizeClientAvatarUrl(p.avatarUrl),
        bannerUrl: sanitizeClientBannerUrl(p.bannerUrl),
      },
    };
  } catch {
    return { profile: null, error: 'Gagal terhubung ke server.' };
  }
}

export async function fetchDmThreads(): Promise<{ threads: DmThreadSummary[]; error?: string }> {
  try {
    const res = await fetch('/api/community/dm-threads', {
      cache: 'no-store',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        threads: [],
        error:
          typeof json?.message === 'string' && json.message.trim()
            ? json.message
            : 'Gagal memuat pesan pribadi.',
      };
    }
    const list: DmThreadSummary[] = Array.isArray(json?.threads)
      ? json.threads.map((t: DmThreadSummary) => ({
          ...t,
          peer: {
            ...t.peer,
            avatarUrl: sanitizeClientAvatarUrl(t.peer?.avatarUrl),
          },
        }))
      : [];
    return { threads: list };
  } catch {
    return { threads: [], error: 'Gagal terhubung ke server.' };
  }
}

export async function compressAvatarImageFile(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes((file.type || '').toLowerCase())) {
    throw new Error('Format file harus PNG, JPG, atau WebP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran gambar terlalu besar (maks. 5 MB sebelum kompresi).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Gagal membaca file gambar.'));
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak valid atau rusak.'));
    el.src = dataUrl;
  });

  const size = 220;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung kompresi gambar.');
  }

  const natW = img.naturalWidth || img.width || size;
  const natH = img.naturalHeight || img.height || size;
  const side = Math.min(natW, natH);
  const sx = Math.max(0, (natW - side) / 2);
  const sy = Math.max(0, (natH - side) / 2);

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  const tryEncode = (mime: string, quality: number) => canvas.toDataURL(mime, quality);
  let out = tryEncode('image/webp', 0.85);
  if (!out.startsWith('data:image/webp;base64,')) {
    out = tryEncode('image/jpeg', 0.85);
  }
  if (out.length > MAX_CLIENT_AVATAR_DATA_URL_LEN) {
    out = tryEncode('image/webp', 0.7);
    if (!out.startsWith('data:image/webp;base64,') || out.length > MAX_CLIENT_AVATAR_DATA_URL_LEN) {
      out = tryEncode('image/jpeg', 0.68);
    }
  }
  if (out.length > MAX_CLIENT_AVATAR_DATA_URL_LEN) {
    throw new Error('Gambar masih terlalu besar setelah kompresi. Pilih gambar lain.');
  }
  return out;
}

