import { connect, type IttyProtocol, type IttySocket } from 'itty-sockets';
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
import { vpsAutoTradeService } from './vpsAutoTradeService';
import { vpsStreamService } from './vpsStreamService';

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

export interface ChatMessageItem {
  id: string;
  room: string;
  createdAt: string;
  sender: string;
  senderId: string;
  isAdmin?: boolean;
  text: string;
  imageDataUrl?: string;
  signal?: ChatSignalPayload;
  signalState?: SignalLifecycleState;
  signalResult?: ChatSignalResultPayload;
  clientMsgId?: string;
  uid?: string;
  replyTo?: ChatReplyRef;
  threadRootId?: string;
  pending?: boolean;
  sendFailed?: boolean;
}

export interface ChatProfile {
  senderId: string;
  senderName: string;
}

export interface ChatRoomConfig {
  mode: 'public' | 'custom';
  roomCode: string;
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

const STORAGE_PROFILE_KEY = 'masterfx_ittychat_profile_v1';
const STORAGE_ROOM_KEY = 'masterfx_ittychat_room_v1';
const STORAGE_COMMUNITY_TAB_KEY = 'masterfx_community_active_tab_v1';
const STORAGE_LAST_READ_PREFIX = 'masterfx_community_last_read_v1_';
const STORAGE_MSG_CACHE_PREFIX = 'masterfx_ittychat_msgs_v1_';
const STORAGE_DELETED_MSG_PREFIX = 'masterfx_ittychat_deleted_v1_';
const STORAGE_SIGNAL_STATES_KEY = 'masterfx_community_signal_states_v1';
const STORAGE_SPECIAL_CODE_KEY = 'masterfx_community_special_code_v1';
const STORAGE_PREV_NAME_KEY = 'masterfx_community_prev_name_v1';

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
    // First-time baseline: treat messages from the last 24h as potentially unread while ignoring ancient seed history
    const baseline = Date.now() - 24 * 60 * 60 * 1000;
    localStorage.setItem(`${STORAGE_LAST_READ_PREFIX}${channelId}`, String(baseline));
    return baseline;
  } catch {
    return Date.now() - 24 * 60 * 60 * 1000;
  }
}

export function setCommunityLastReadAt(channelId: string, timestampMs: number): number {
  const safeTs = Number.isFinite(timestampMs) && timestampMs > 0 ? Math.floor(timestampMs) : Date.now();
  if (typeof window === 'undefined' || !channelId) return safeTs;
  try {
    const prevRaw = localStorage.getItem(`${STORAGE_LAST_READ_PREFIX}${channelId}`);
    const prev = prevRaw ? Number(prevRaw) : 0;
    const nextTs = Number.isFinite(prev) && prev > safeTs ? prev : safeTs;
    localStorage.setItem(`${STORAGE_LAST_READ_PREFIX}${channelId}`, String(nextTs));
    return nextTs;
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
  private publicChannelId: string = DEFAULT_PUBLIC_CHANNEL_ID;
  private roomMessages = new Map<string, ChatMessageItem[]>();
  private roomTabs = new Map<string, CommunityTabMode>();
  private listeners = new Set<CommunityUnreadListener>();
  private lastSnapshot: CommunityUnreadSnapshot = {
    publicChannelId: DEFAULT_PUBLIC_CHANNEL_ID,
    publicUnreadCount: 0,
    announcementsUnreadCount: 0,
    totalUnreadCount: 0,
    latestUnread: null,
  };

  public setPublicChannelId(channelId: string) {
    const clean = (channelId || '').trim() || DEFAULT_PUBLIC_CHANNEL_ID;
    if (clean === this.publicChannelId) return;
    this.publicChannelId = clean;
    this.recompute();
  }

  public updateRoomMessages(
    channelId: string,
    tab: CommunityTabMode,
    messages: ChatMessageItem[],
    markReadUpToNow = false
  ) {
    const cleanChannel = (channelId || '').trim();
    if (!cleanChannel) return;
    if (tab === 'public') {
      this.publicChannelId = cleanChannel;
    }
    this.roomTabs.set(cleanChannel, tab);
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
    const mySenderId = getChatProfile().senderId;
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
        if (m.senderId && m.senderId === mySenderId) continue;
        const ts = Date.parse(m.createdAt);
        if (!Number.isFinite(ts) || ts <= lastReadMs) continue;
        count += 1;
        if (!latest || ts >= latest.createdAtMs) {
          latest = {
            roomId: channelId,
            tab,
            msgId: String(m.id || m.clientMsgId || ts),
            sender: m.isAdmin ? 'Admin' : m.sender || 'Trader',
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

    const pub = computeForChannel(this.publicChannelId, 'public');
    const ann = computeForChannel(ANNOUNCEMENTS_CHANNEL_ID, 'announcements');
    const latestUnread =
      pub.latest && ann.latest
        ? ann.latest.createdAtMs >= pub.latest.createdAtMs
          ? ann.latest
          : pub.latest
        : ann.latest || pub.latest;

    const next: CommunityUnreadSnapshot = {
      publicChannelId: this.publicChannelId,
      publicUnreadCount: pub.count,
      announcementsUnreadCount: ann.count,
      totalUnreadCount: pub.count + ann.count,
      latestUnread,
    };

    const prev = this.lastSnapshot;
    const changed =
      prev.publicChannelId !== next.publicChannelId ||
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

export function getSavedSpecialCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(STORAGE_SPECIAL_CODE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveSpecialCode(code: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = code.trim();
    if (clean) {
      localStorage.setItem(STORAGE_SPECIAL_CODE_KEY, clean);
    } else {
      localStorage.removeItem(STORAGE_SPECIAL_CODE_KEY);
    }
  } catch {
    // ignore
  }
}

export function clearSavedSpecialCode(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_SPECIAL_CODE_KEY);
  } catch {
    // ignore
  }
}

export function savePreviousNonAdminName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = name.trim().slice(0, 40);
    if (clean && clean.toLowerCase() !== 'admin') {
      localStorage.setItem(STORAGE_PREV_NAME_KEY, clean);
    }
  } catch {
    // ignore
  }
}

export function popPreviousNonAdminName(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = (localStorage.getItem(STORAGE_PREV_NAME_KEY) || '').trim().slice(0, 40);
    localStorage.removeItem(STORAGE_PREV_NAME_KEY);
    return saved && saved.toLowerCase() !== 'admin' ? saved : '';
  } catch {
    return '';
  }
}

export async function verifyCommunitySpecialCode(
  code: string
): Promise<{ valid: boolean; message?: string }> {
  const clean = code.trim();
  if (!clean) {
    return { valid: false, message: 'Kode salah' };
  }
  try {
    const res = await fetch('/api/community/special-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: clean }),
      cache: 'no-store',
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.valid) {
      return { valid: true };
    }
    return { valid: false, message: json?.message || 'Kode salah' };
  } catch {
    return { valid: false, message: 'Gagal memverifikasi kode' };
  }
}

export interface SignalTickInput {
  price: number;
  quoteTs: number;
  updatedAt?: number;
  marketState?: string;
}

export function evaluateSignalTickTransition(params: {
  signal: ChatSignalPayload;
  currentState: SignalLifecycleState;
  createdAtIso: string;
  tick: SignalTickInput;
  pipSize: number;
  baselineQuoteTs?: number;
  baselinePrice?: number;
  lastEvaluatedTickTs?: number;
  lastEvaluatedPrice?: number;
  prevPrice?: number;
  activatedTickTs?: number;
}): { nextState: SignalLifecycleState | null; shouldRecordPrice: boolean } {
  const res = evaluateSignalLiveTick({
    signal: params.signal,
    currentState: params.currentState,
    createdAtIso: params.createdAtIso,
    tick: {
      price: params.tick.price,
      quoteTs: params.tick.quoteTs,
      updatedAt: params.tick.updatedAt,
      marketState: params.tick.marketState,
      source: 'biquote_live',
    },
    pipSize: params.pipSize,
    baselineQuoteTs: params.baselineQuoteTs,
    baselinePrice: params.baselinePrice,
    lastEvaluatedTickTs: params.lastEvaluatedTickTs,
    lastEvaluatedPrice: params.lastEvaluatedPrice,
    prevPrice: params.prevPrice,
    activatedTickTs: params.activatedTickTs,
  });
  return { nextState: res.nextState, shouldRecordPrice: res.shouldRecordPrice };
}

export function evaluateSignalCandlesTransition(params: {
  signal: ChatSignalPayload;
  currentState: SignalLifecycleState;
  createdAtIso: string;
  bars: SignalCandleBar[];
  evalNowSec: number;
  pipSize: number;
}): SignalLifecycleState | null {
  return evaluateSignal1mCandles(params).nextState;
}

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
      // Finalized states (tp/sl) are strictly immutable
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

export function sanitizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function generateRandomRoomCode(): string {
  const partA = Math.random().toString(36).slice(2, 6);
  const partB = Math.floor(1000 + Math.random() * 9000);
  return `mfx-${partA}-${partB}`;
}

export function resolveIttyChannelId(cfg: ChatRoomConfig): string {
  if (cfg.mode === 'custom') {
    const clean = sanitizeRoomCode(cfg.roomCode);
    if (clean) {
      return clean.startsWith('masterfx-') ? clean : `masterfx-room-${clean}`;
    }
  }
  return DEFAULT_PUBLIC_CHANNEL_ID;
}

export function getChatProfile(): ChatProfile {
  if (typeof window === 'undefined') {
    return { senderId: 'trader_ssr', senderName: 'Trader' };
  }
  try {
    const raw = localStorage.getItem(STORAGE_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.senderId && parsed?.senderName) {
        return {
          senderId: String(parsed.senderId).slice(0, 80),
          senderName: String(parsed.senderName).slice(0, 40),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const suffix = Math.floor(1000 + Math.random() * 9000);
  const created: ChatProfile = {
    senderId: `mfx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    senderName: `Trader-${suffix}`,
  };
  saveChatProfile(created);
  return created;
}

export function saveChatProfile(profile: ChatProfile): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_PROFILE_KEY,
      JSON.stringify({
        senderId: profile.senderId.slice(0, 80),
        senderName: (profile.senderName.trim() || 'Trader').slice(0, 40),
      })
    );
  } catch {
    // ignore
  }
}

export function getSavedRoomConfig(): ChatRoomConfig {
  if (typeof window === 'undefined') {
    return { mode: 'public', roomCode: '' };
  }
  try {
    const raw = localStorage.getItem(STORAGE_ROOM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        mode: parsed?.mode === 'custom' ? 'custom' : 'public',
        roomCode: typeof parsed?.roomCode === 'string' ? sanitizeRoomCode(parsed.roomCode) : '',
      };
    }
  } catch {
    // ignore
  }
  return { mode: 'public', roomCode: '' };
}

export function saveRoomConfig(cfg: ChatRoomConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_ROOM_KEY,
      JSON.stringify({
        mode: cfg.mode === 'custom' ? 'custom' : 'public',
        roomCode: sanitizeRoomCode(cfg.roomCode || ''),
      })
    );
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
      // Fallback: strip older image payloads if localStorage quota is tight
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
      if (authoritativeServer && (prev.isAdmin !== m.isAdmin || prev.sender !== m.sender || prev.createdAt !== m.createdAt)) {
        updated = {
          ...updated,
          sender: m.sender,
          isAdmin: m.isAdmin,
          createdAt: m.createdAt,
        };
      }
      if (m.signalState) {
        const prevRank = signalStateRank(updated.signalState?.status);
        const incRank = signalStateRank(m.signalState.status);
        const prevFinal =
          prevRank >= 2 &&
          isVerifiedTerminalSignalState(updated.signalState, updated.signal, updated.createdAt);

        // Final TP/SL states are strictly permanent and NEVER revert to running/pending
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

function normalizeIncomingMessage(
  raw: unknown,
  channelId: string,
  fallbackMeta?: { uid?: string; alias?: string; date?: number }
): ChatMessageItem | null {
  if (!raw) return null;

  if (typeof raw === 'string') {
    const cleanText = raw.trim().slice(0, 2000);
    if (!cleanText) return null;
    const ts =
      typeof fallbackMeta?.date === 'number' && Number.isFinite(fallbackMeta.date)
        ? new Date(fallbackMeta.date).toISOString()
        : new Date().toISOString();
    return {
      id: `ws_${fallbackMeta?.date || Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      room: channelId,
      createdAt: ts,
      sender: (fallbackMeta?.alias || 'Trader').slice(0, 40),
      senderId: (fallbackMeta?.uid || 'peer').slice(0, 80),
      text: cleanText,
      uid: fallbackMeta?.uid,
      pending: false,
    };
  }

  if (typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (
    obj.kind === 'sync_req' ||
    obj.kind === 'sync_res' ||
    obj.kind === 'signal_state' ||
    obj.kind === 'signal_state_batch' ||
    obj.kind === 'delete_msg' ||
    obj.kind === 'delete_msg_batch'
  ) {
    return null;
  }

  const rawText =
    typeof obj.text === 'string'
      ? obj.text
      : typeof obj.message === 'string'
        ? obj.message
        : '';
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
      : clientMsgId ||
        `ws_${fallbackMeta?.date || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const sender =
    typeof obj.sender === 'string' && obj.sender.trim()
      ? obj.sender.trim().slice(0, 40)
      : typeof obj.alias === 'string' && obj.alias.trim()
        ? obj.alias.trim().slice(0, 40)
        : fallbackMeta?.alias
          ? fallbackMeta.alias.slice(0, 40)
          : 'Trader';

  const senderId =
    typeof obj.senderId === 'string' && obj.senderId.trim()
      ? obj.senderId.trim().slice(0, 80)
      : typeof obj.uid === 'string' && obj.uid.trim()
        ? obj.uid.trim().slice(0, 80)
        : fallbackMeta?.uid
          ? fallbackMeta.uid.slice(0, 80)
          : 'peer';

  let createdAt = new Date().toISOString();
  if (typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))) {
    createdAt = obj.createdAt;
  } else if (typeof fallbackMeta?.date === 'number' && Number.isFinite(fallbackMeta.date)) {
    createdAt = new Date(fallbackMeta.date).toISOString();
  }

  const isAdmin = obj.isAdmin === true;

  const threadRootId =
    typeof obj.threadRootId === 'string' && obj.threadRootId.trim()
      ? obj.threadRootId.trim().slice(0, 80)
      : undefined;

  return {
    id,
    room: channelId,
    createdAt,
    sender: isAdmin ? 'Admin' : sender,
    senderId,
    ...(isAdmin ? { isAdmin: true } : {}),
    text: cleanText,
    imageDataUrl,
    signal,
    signalState,
    signalResult,
    clientMsgId,
    uid: typeof obj.uid === 'string' ? obj.uid : fallbackMeta?.uid,
    replyTo: normalizeReplyRef(obj.replyTo),
    ...(threadRootId ? { threadRootId } : {}),
    pending: false,
  };
}

function chunkMessagesForSync(
  messages: ChatMessageItem[],
  signalStates: Record<string, SignalLifecycleState>,
  maxChunkBytes = 42000
): ChatMessageItem[][] {
  const enriched = messages.map((m) => {
    if (!m.signal) return m;
    const key = m.clientMsgId ? `cid:${m.clientMsgId}` : `id:${String(m.id)}`;
    const st = signalStates[key];
    return st ? { ...m, signalState: st } : m;
  });

  const chunks: ChatMessageItem[][] = [];
  let current: ChatMessageItem[] = [];
  let currentBytes = 0;

  for (const msg of enriched) {
    let msgSize = 400;
    try {
      msgSize = JSON.stringify(msg).length;
    } catch {
      msgSize = 1000;
    }
    if (current.length > 0 && currentBytes + msgSize > maxChunkBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(msg);
    currentBytes += msgSize;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

export async function fetchCommunityRoomState(channelId: string): Promise<{
  messages: ChatMessageItem[];
  signalStates: Record<string, SignalLifecycleState>;
  deletedKeys: string[];
  serverTimeMs?: number;
} | null> {
  if (typeof window === 'undefined' || !channelId) return null;
  try {
    const res = await fetch(
      `/api/community/messages?room=${encodeURIComponent(channelId)}`,
      { cache: 'no-store' }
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

    return { messages, signalStates, deletedKeys, serverTimeMs };
  } catch {
    return null;
  }
}

export async function persistCommunityMessage(
  channelId: string,
  message: Record<string, any>,
  specialCode?: string
): Promise<{ message?: ChatMessageItem; serverTimeMs?: number; error?: string; statusCode?: number } | null> {
  if (typeof window === 'undefined' || !channelId) return null;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const profile = vpsAutoTradeService.getSnapshot().profile;
      if (profile?.host && profile?.agentToken) {
        headers['x-vps-host'] = profile.host;
        headers['x-vps-port'] = String(profile.agentPort || 3847);
        headers['x-vps-token'] = profile.agentToken;
        const uid = vpsStreamService.getUserId();
        if (uid) headers['x-vps-userid'] = uid;
      }
    } catch {
      // ignore if VPS state unavailable
    }
    const res = await fetch('/api/community/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        room: channelId,
        message,
        ...(specialCode ? { specialCode } : {}),
      }),
      keepalive: true,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        error: typeof json?.error === 'string' ? json.error : `HTTP ${res.status}`,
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
      headers: { 'Content-Type': 'application/json' },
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
  senderId?: string,
  specialCode?: string,
  clearAll?: boolean
): Promise<string[] | null> {
  if (typeof window === 'undefined' || !channelId || (keys.length === 0 && !clearAll)) return null;
  try {
    const res = await fetch('/api/community/messages', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room: channelId,
        keys,
        senderId: senderId || '',
        specialCode: specialCode || '',
        clearAll: Boolean(clearAll),
      }),
      keepalive: true,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return Array.isArray(json?.allDeletedKeys)
      ? json.allDeletedKeys.map((k: unknown) => String(k || '').trim()).filter(Boolean)
      : null;
  } catch {
    return null;
  }
}

export interface IttyChatSession {
  sendMessage: (params: {
    sender: string;
    senderId: string;
    isAdmin?: boolean;
    specialCode?: string;
    text: string;
    imageDataUrl?: string;
    signal?: ChatSignalPayload;
    signalState?: SignalLifecycleState;
    signalResult?: ChatSignalResultPayload;
    createdAt?: string;
    clientMsgId: string;
    replyTo?: ChatReplyRef;
    threadRootId?: string;
    onPersisted?: (res: { message?: ChatMessageItem; serverTimeMs?: number; error?: string; statusCode?: number }) => void;
  }) => void;
  sendSignalState: (
    signalKey: string,
    state: SignalLifecycleState,
    signal?: ChatSignalPayload
  ) => Promise<PersistSignalStateResult | null>;
  deleteMessages: (
    keys: string[],
    senderId?: string,
    specialCode?: string,
    clearAll?: boolean
  ) => void;
  requestSync: () => void;
  reconnect: () => void;
  close: () => void;
}

export const ittyChatService = {
  connectRoom(
    channelId: string,
    senderName: string,
    handlers: {
      onConnected?: (info: { channelId: string; uid?: string; onlineCount?: number }) => void;
      onPresenceChange?: (onlineCount: number) => void;
      onMessage: (msg: ChatMessageItem) => void;
      onHistorySync?: (msgs: ChatMessageItem[]) => void;
      onSignalStateSync?: (states: Record<string, SignalLifecycleState>) => void;
      onDeleteMessages?: (keys: string[]) => void;
      onSendFailed?: (clientMsgId: string) => void;
      onReconnecting?: () => void;
      onError?: (message: string) => void;
    }
  ): IttyChatSession {
    const cleanChannel = channelId.trim() || DEFAULT_PUBLIC_CHANNEL_ID;
    const cleanAlias = (senderName.trim() || 'Trader').slice(0, 40);

    let socket: IttySocket<IttyProtocol, Record<string, any>> | null = null;
    let closed = false;
    let isConnected = false;
    let myUid: string | undefined;
    let requestedSync = false;
    let backoffMs = 1500;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const pendingOutbox = new Map<
      string,
      {
        wirePayload: Record<string, any>;
        attempts: number;
        timer: ReturnType<typeof setTimeout> | null;
      }
    >();
    const pendingSignalStates = new Map<
      string,
      { state: SignalLifecycleState; signal?: ChatSignalPayload }
    >();
    const pendingDeletes = new Set<string>();

    const clearReconnectTimer = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const clearOutboxItem = (clientMsgId?: string) => {
      if (!clientMsgId) return;
      const item = pendingOutbox.get(clientMsgId);
      if (item) {
        if (item.timer) clearTimeout(item.timer);
        pendingOutbox.delete(clientMsgId);
      }
    };

    const clearAllOutboxTimers = () => {
      for (const item of pendingOutbox.values()) {
        if (item.timer) clearTimeout(item.timer);
      }
      pendingOutbox.clear();
    };

    const armOutboxRetry = (clientMsgId: string) => {
      const entry = pendingOutbox.get(clientMsgId);
      if (!entry || closed) return;
      if (entry.timer) clearTimeout(entry.timer);

      entry.timer = setTimeout(() => {
        if (closed || !pendingOutbox.has(clientMsgId)) return;
        const current = pendingOutbox.get(clientMsgId)!;
        if (current.attempts >= 4) {
          clearOutboxItem(clientMsgId);
          handlers.onSendFailed?.(clientMsgId);
          return;
        }
        current.attempts += 1;
        if (isConnected && socket) {
          try {
            socket.send(current.wirePayload);
          } catch {
            // Will retry after reopen below
            isConnected = false;
          }
        }
        if (!isConnected && socket) {
          socket.open();
        }
        armOutboxRetry(clientMsgId);
      }, 4500);
    };

    const flushOutbox = () => {
      if (!isConnected || !socket || closed) return;
      for (const [cid, entry] of pendingOutbox.entries()) {
        try {
          socket.send(entry.wirePayload);
          armOutboxRetry(cid);
        } catch {
          isConnected = false;
          scheduleReconnect();
          return;
        }
      }
      if (pendingSignalStates.size > 0) {
        const queued = Array.from(pendingSignalStates.entries());
        pendingSignalStates.clear();
        for (const [signalKey, item] of queued) {
          try {
            socket.send({
              kind: 'signal_state',
              signalKey: signalKey.slice(0, 120),
              state: item.state,
              signal: item.signal,
            });
          } catch {
            pendingSignalStates.set(signalKey, item);
            isConnected = false;
            scheduleReconnect();
            break;
          }
        }
      }
      if (pendingDeletes.size > 0) {
        const keys = Array.from(pendingDeletes);
        pendingDeletes.clear();
        try {
          socket.send({
            kind: 'delete_msg_batch',
            keys: keys.slice(0, 120),
          });
        } catch {
          for (const k of keys) pendingDeletes.add(k);
          isConnected = false;
          scheduleReconnect();
        }
      }
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer) return;
      const delay = backoffMs;
      backoffMs = Math.min(15000, Math.round(backoffMs * 1.6));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed && socket) {
          socket.open();
        }
      }, delay);
    };

    const initSocket = () => {
      if (closed) return;
      const instance = connect(cleanChannel, {
        as: cleanAlias,
        echo: true,
        announce: true,
        list: true,
      });
      socket = instance;

      instance.on('open', () => {
        if (closed) return;
        isConnected = true;
        backoffMs = 1500;
        clearReconnectTimer();
        handlers.onConnected?.({ channelId: cleanChannel, uid: myUid });
        flushOutbox();
      });

      instance.on('join', (evt) => {
        if (closed) return;
        if (typeof evt.total === 'number') {
          handlers.onPresenceChange?.(evt.total);
        }
        if (evt.self) {
          myUid = evt.uid;
          handlers.onConnected?.({
            channelId: cleanChannel,
            uid: evt.uid,
            onlineCount: evt.total,
          });
          if ((evt.total === undefined || evt.total > 1) && !requestedSync && isConnected) {
            requestedSync = true;
            instance.send({ kind: 'sync_req' });
            const signalStates = loadSignalLifecycleMap();
            const stateEntries = Object.entries(signalStates).slice(-100);
            if (stateEntries.length > 0) {
              try {
                instance.send({
                  kind: 'signal_state_batch',
                  states: Object.fromEntries(stateEntries),
                });
              } catch {
                // ignore
              }
            }
            const deletedKeys = loadDeletedMessageKeys(cleanChannel).slice(-120);
            if (deletedKeys.length > 0) {
              try {
                instance.send({
                  kind: 'delete_msg_batch',
                  keys: deletedKeys,
                });
              } catch {
                // ignore
              }
            }
          }
        } else if (evt.uid && evt.uid !== myUid && isConnected) {
          const signalStates = loadSignalLifecycleMap();
          const stateEntries = Object.entries(signalStates).slice(-100);
          if (stateEntries.length > 0) {
            try {
              instance.send(
                {
                  kind: 'signal_state_batch',
                  states: Object.fromEntries(stateEntries),
                },
                evt.uid
              );
            } catch {
              // ignore
            }
          }
          const deletedKeys = loadDeletedMessageKeys(cleanChannel).slice(-120);
          if (deletedKeys.length > 0) {
            try {
              instance.send(
                {
                  kind: 'delete_msg_batch',
                  keys: deletedKeys,
                },
                evt.uid
              );
            } catch {
              // ignore
            }
          }
        }
      });

      instance.on('leave', (evt) => {
        if (closed) return;
        if (typeof evt.total === 'number') {
          handlers.onPresenceChange?.(evt.total);
        }
      });

      instance.on('error', (evt) => {
        if (closed) return;
        handlers.onError?.(evt?.message || 'Terjadi gangguan pada koneksi obrolan.');
      });

      instance.on('close', () => {
        isConnected = false;
        requestedSync = false;
        if (closed) return;
        handlers.onReconnecting?.();
        scheduleReconnect();
      });

      instance.on('message', (evt: any) => {
        if (closed || !evt) return;
        const payload = evt.message !== undefined ? evt.message : evt;

        if (payload && typeof payload === 'object') {
          if (payload.kind === 'sync_req') {
            if (evt.uid && evt.uid !== myUid && isConnected) {
              const deletedKeys = loadDeletedMessageKeys(cleanChannel).slice(-120);
              if (deletedKeys.length > 0) {
                try {
                  instance.send(
                    {
                      kind: 'delete_msg_batch',
                      keys: deletedKeys,
                    },
                    evt.uid
                  );
                } catch {
                  // ignore
                }
              }

              const signalStates = loadSignalLifecycleMap();
              const stateEntries = Object.entries(signalStates).slice(-100);
              if (stateEntries.length > 0) {
                try {
                  instance.send(
                    {
                      kind: 'signal_state_batch',
                      states: Object.fromEntries(stateEntries),
                    },
                    evt.uid
                  );
                } catch {
                  // ignore
                }
              }

              const cached = loadCachedMessages(cleanChannel).slice(-40);
              if (cached.length > 0) {
                const chunks = chunkMessagesForSync(cached, signalStates, 42000);
                for (const batch of chunks) {
                  try {
                    instance.send({ kind: 'sync_res', messages: batch }, evt.uid);
                  } catch {
                    // ignore
                  }
                }
              }
            }
            return;
          }

          if (payload.kind === 'delete_msg' || payload.kind === 'delete_msg_batch') {
            const rawKeys = Array.isArray(payload.keys)
              ? payload.keys
              : typeof payload.msgKey === 'string'
                ? [payload.msgKey]
                : [];
            const cleanKeys = rawKeys
              .map((k: unknown) => String(k || '').trim().slice(0, 100))
              .filter(Boolean);
            if (cleanKeys.length > 0) {
              addDeletedMessageKeys(cleanChannel, cleanKeys);
              const cached = loadCachedMessages(cleanChannel);
              saveCachedMessages(cleanChannel, cached);
              handlers.onDeleteMessages?.(cleanKeys);
            }
            return;
          }

          if (payload.kind === 'signal_state') {
            const signalKey =
              typeof payload.signalKey === 'string' ? payload.signalKey.slice(0, 120) : '';
            const norm = normalizeSignalLifecycleState(payload.state);
            const attachedSignal = normalizeSignalPayload(payload.signal);
            if (signalKey && norm) {
              // Terminal transitions via Itty Sockets must include verified signal price/time proof
              if ((norm.status === 'tp' || norm.status === 'sl') && !attachedSignal) {
                return;
              }
              if (isVerifiedTerminalSignalState(norm, attachedSignal)) {
                handlers.onSignalStateSync?.({ [signalKey]: norm });
              }
            }
            return;
          }

          if (
            payload.kind === 'signal_state_batch' &&
            payload.states &&
            typeof payload.states === 'object'
          ) {
            const batch: Record<string, SignalLifecycleState> = {};
            for (const [k, v] of Object.entries(payload.states as Record<string, unknown>)) {
              const norm = normalizeSignalLifecycleState(v);
              if (norm && isVerifiedTerminalSignalState(norm)) {
                batch[String(k).slice(0, 120)] = norm;
              }
            }
            if (Object.keys(batch).length > 0) {
              handlers.onSignalStateSync?.(batch);
            }
            return;
          }

          if (payload.kind === 'sync_res' && Array.isArray(payload.messages)) {
            const deletedSet = new Set(loadDeletedMessageKeys(cleanChannel));
            const synced: ChatMessageItem[] = [];
            const extractedStates: Record<string, SignalLifecycleState> = {};
            for (const rawItem of payload.messages) {
              const normalized = normalizeIncomingMessage(rawItem, cleanChannel);
              if (normalized && !getMessageMatchKeys(normalized).some((k) => deletedSet.has(k))) {
                if (normalized.signal) {
                  if (
                    normalized.signalState &&
                    !isVerifiedTerminalSignalState(
                      normalized.signalState,
                      normalized.signal,
                      normalized.createdAt
                    )
                  ) {
                    normalized.signalState = { status: 'pending' };
                  }
                }
                synced.push(normalized);
                if (normalized.signal && normalized.signalState) {
                  const sKey = normalized.clientMsgId
                    ? `cid:${normalized.clientMsgId}`
                    : `id:${String(normalized.id)}`;
                  extractedStates[sKey] = normalized.signalState;
                }
              }
            }
            if (Object.keys(extractedStates).length > 0) {
              handlers.onSignalStateSync?.(extractedStates);
            }
            if (synced.length > 0) {
              handlers.onHistorySync?.(synced);
            }
            return;
          }
        }

        const msg = normalizeIncomingMessage(payload, cleanChannel, {
          uid: evt.uid,
          alias: evt.alias,
          date: evt.date,
        });
        if (msg) {
          clearOutboxItem(msg.clientMsgId);
          const deletedSet = new Set(loadDeletedMessageKeys(cleanChannel));
          if (getMessageMatchKeys(msg).some((k) => deletedSet.has(k))) {
            return;
          }
          if (msg.signal) {
            // New incoming signal messages over P2P must never start as SL/TP
            if (
              !msg.signalState ||
              msg.signalState.status === 'tp' ||
              msg.signalState.status === 'sl' ||
              !isVerifiedTerminalSignalState(msg.signalState, msg.signal, msg.createdAt)
            ) {
              msg.signalState = { status: 'pending' };
            }
            const sKey = msg.clientMsgId ? `cid:${msg.clientMsgId}` : `id:${String(msg.id)}`;
            handlers.onSignalStateSync?.({ [sKey]: msg.signalState });
          }
          handlers.onMessage(msg);
        }
      });
    };

    const handleOnlineOrVisible = () => {
      if (closed) return;
      if (document.visibilityState === 'visible' && !isConnected) {
        clearReconnectTimer();
        backoffMs = 1500;
        socket?.open();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnlineOrVisible);
      document.addEventListener('visibilitychange', handleOnlineOrVisible);
    }

    initSocket();

    return {
      sendMessage: (params) => {
        if (closed || !socket) return;
        const cleanText = params.text.trim().slice(0, 2000);
        const cleanImage = sanitizeChatImageDataUrl(params.imageDataUrl);
        const cleanSignal = normalizeSignalPayload(params.signal);
        const cleanSignalState = normalizeSignalLifecycleState(params.signalState);
        const cleanSignalResult = normalizeSignalResultPayload(params.signalResult);
        if (!cleanText && !cleanImage && !cleanSignal && !cleanSignalResult) return;

        const wirePayload: Record<string, any> = {
          kind: 'chat',
          id: params.clientMsgId,
          clientMsgId: params.clientMsgId,
          sender: params.isAdmin ? 'Admin' : (params.sender.trim() || 'Trader').slice(0, 40),
          senderId: params.senderId.slice(0, 80),
          ...(params.isAdmin ? { isAdmin: true } : {}),
          text: cleanText,
          imageDataUrl: cleanImage,
          signal: cleanSignal,
          signalState: cleanSignalState,
          signalResult: cleanSignalResult,
          createdAt: params.createdAt || new Date().toISOString(),
          replyTo: params.replyTo,
          ...(params.threadRootId ? { threadRootId: params.threadRootId } : {}),
        };

        pendingOutbox.set(params.clientMsgId, {
          wirePayload,
          attempts: 0,
          timer: null,
        });

        void persistCommunityMessage(cleanChannel, wirePayload, params.specialCode).then((res) => {
          if (res) {
            params.onPersisted?.(res);
          }
        });

        if (isConnected) {
          try {
            socket.send(wirePayload);
          } catch {
            isConnected = false;
            socket.open();
          }
        } else {
          socket.open();
        }
        armOutboxRetry(params.clientMsgId);
      },
      sendSignalState: async (signalKey, state, signal) => {
        if (closed || !socket) return null;
        const norm = normalizeSignalLifecycleState(state);
        if (!signalKey || !norm) return null;
        const cleanKey = signalKey.slice(0, 120);

        // Backend is the primary source of truth: persist & validate on server BEFORE broadcasting
        const serverRes = await persistCommunitySignalState(cleanChannel, cleanKey, norm);
        if (closed) return serverRes;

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
            source: 'itty_sendSignalState',
          });
          return null;
        }

        if (serverRes.status === 'ignored') {
          recordSignalDiagnostic({
            signalKey: cleanKey,
            symbolCode: signal?.symbolCode || 'UNKNOWN',
            side: signal?.side || 'BUY',
            currentStatus: serverRes.state?.status || norm.status,
            reasonCode: 'backend_sync_rejected',
            reasonDetail: `Server menolak transisi ke ${norm.status}: ${serverRes.reason || 'ignored'}`,
            livePrice: norm.hitPrice,
            quoteTsIso: norm.closedAt || norm.activatedAt,
            source: 'itty_sendSignalState',
          });
          return serverRes;
        }

        const canonicalState = serverRes.state || norm;
        if (serverRes.status === 'success') {
          if (!isConnected) {
            pendingSignalStates.set(cleanKey, { state: canonicalState, signal });
            socket?.open();
          } else {
            try {
              socket?.send({
                kind: 'signal_state',
                signalKey: cleanKey,
                state: canonicalState,
                signal,
              });
            } catch {
              pendingSignalStates.set(cleanKey, { state: canonicalState, signal });
              isConnected = false;
              socket?.open();
            }
          }
        }
        return serverRes;
      },
      deleteMessages: (keys, senderId, specialCode, clearAll) => {
        const cleanKeys = keys.map((k) => String(k || '').trim().slice(0, 100)).filter(Boolean);
        if (cleanKeys.length === 0 && !clearAll) return;
        if (cleanKeys.length > 0) {
          addDeletedMessageKeys(cleanChannel, cleanKeys);
          for (const k of cleanKeys) {
            if (k.startsWith('cid:')) {
              clearOutboxItem(k.slice(4));
            }
          }
        }
        void persistCommunityDelete(cleanChannel, cleanKeys, senderId, specialCode, clearAll).then(
          (allDeleted) => {
            if (allDeleted && allDeleted.length > 0) {
              addDeletedMessageKeys(cleanChannel, allDeleted);
            }
          }
        );
        if (closed || !socket || cleanKeys.length === 0) return;
        if (!isConnected) {
          for (const k of cleanKeys) pendingDeletes.add(k);
          socket.open();
          return;
        }
        try {
          socket.send({
            kind: 'delete_msg_batch',
            keys: cleanKeys.slice(0, 120),
          });
        } catch {
          for (const k of cleanKeys) pendingDeletes.add(k);
          isConnected = false;
          socket.open();
        }
      },
      requestSync: () => {
        if (closed || !socket) return;
        if (isConnected) {
          try {
            socket.send({ kind: 'sync_req' });
          } catch {
            isConnected = false;
            socket.open();
          }
        } else {
          socket.open();
        }
      },
      reconnect: () => {
        if (closed || !socket) return;
        clearReconnectTimer();
        backoffMs = 1500;
        requestedSync = false;
        if (isConnected) {
          try {
            socket.send({ kind: 'sync_req' });
            flushOutbox();
          } catch {
            isConnected = false;
            socket.open();
          }
        } else {
          socket.open();
        }
      },
      close: () => {
        closed = true;
        isConnected = false;
        clearReconnectTimer();
        clearAllOutboxTimers();
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', handleOnlineOrVisible);
          document.removeEventListener('visibilitychange', handleOnlineOrVisible);
        }
        try {
          socket?.close();
        } catch {
          // ignore
        }
        socket = null;
      },
    };
  },
};
