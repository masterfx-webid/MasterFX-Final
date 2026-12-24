import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  RefreshCw,
  TrendingUp,
  ChevronLeft,
  Feather,
  Search,
  Trash2,
  Megaphone,
  MessageSquare,
  ImagePlus,
} from 'lucide-react';
import {
  buildSocialHandle,
} from '../utils/socialText';
import { useAuth } from '../contexts/AuthContext';
import type { PublicUserProfile } from '../types/auth';
import { notificationService } from '../services/notificationService';
import { SymbolInfo } from '../types';
import { ALL_SYMBOLS, resolveCanonicalSymbolCode } from '../constants/symbols';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { marketPriceService, MarketTicker, VerifiedLiveQuote } from '../services/marketPriceService';
import { MessagesChatSkeleton, SkeletonBox } from './SkeletonLoader';
import { UserAvatar } from './UserAvatar';
import { GlobalMenuButton } from './GlobalNavMenu';
import { UserProfileModal, type UserProfileModalTarget } from './UserProfileModal';
import { DirectMessagePanel } from './DirectMessagePanel';
import { XPostCard } from './XPostCard';
import { XPostComposerModal } from './XPostComposerModal';
import { FloatingScrollButtons } from './FloatingScrollButtons';
import {
  evaluateSignal1mCandles,
  evaluateSignalLiveTick,
  getSignalPipMeta,
  getSignalPipSize,
  mergeHigherSignalState,
  normalizeSignalSymbolCode,
  parseQuoteTimestampMs,
  recordSignalDiagnostic,
  type SignalLiveQuoteSnapshot,
} from '../services/signalTracker';
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  ChatMessageItem,
  ChatReplyRef,
  ChatSignalPayload,
  ChatSignalResultPayload,
  CommunityChatSession,
  CommunityTabMode,
  CommunityUnreadSnapshot,
  DEFAULT_PUBLIC_CHANNEL_ID,
  PostEngagementSummary,
  QuotedPostRef,
  SignalLifecycleState,
  communityChatService,
  communityUnreadTracker,
  getCommunityLastReadAt,
  getSavedCommunityTab,
  isAllowedAnnouncementRoomMessage,
  isVerifiedRunningSignalState,
  isVerifiedTerminalSignalState,
  addDeletedMessageKeys,
  fetchCommunityRoomState,
  filterOutDeletedMessages,
  getMessageMatchKeys,
  loadCachedMessages,
  loadDeletedMessageKeys,
  loadSignalLifecycleMap,
  mergeChatMessages,
  mergeSignalLifecycleMaps,
  persistCommunitySignalState,
  saveCachedMessages,
  saveCommunityTab,
  saveSignalLifecycleMap,
  signalStateRank,
  toggleFollowUser,
  toggleSocialEngagement,
} from '../services/communityChatService';
import {
  BRIDGE_STORAGE_UPDATED_EVENT,
  isCommunityStorageKey,
} from '../services/serverBridgeService';

export interface MessagesViewProps {
  isActive?: boolean;
  requestedTab?: { tab: CommunityTabMode; threadRootId?: string; nonce: number } | null;
  onComposerFocusChange?: (focused: boolean) => void;
  currentSymbol?: SymbolInfo;
  livePrice?: number | null;
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDateDivider(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    const isSameDay =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    if (isSameDay) return 'Hari Ini';
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatRelativeElapsed(iso: string, nowMs: number = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'baru saja';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} j`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} h`;
}

function formatPipsCount(pips: number, decimals = 0): string {
  const abs = Math.abs(pips);
  return abs.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatSignalPrice(price: number, decimals: number): string {
  if (!Number.isFinite(price)) return '-';
  // Trim excess trailing zeros only if integer-like, otherwise show clean precision
  const fixed = price.toFixed(Math.max(0, Math.min(6, decimals)));
  return fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

function getSignalMessageKey(msg: ChatMessageItem): string {
  return msg.clientMsgId ? `cid:${msg.clientMsgId}` : `id:${String(msg.id)}`;
}

function getAnnouncementRootKey(msg: ChatMessageItem): string {
  return (msg.clientMsgId && msg.clientMsgId.trim()) || String(msg.id);
}

function buildReplySnippet(msg: ChatMessageItem): string {
  if (msg.signalResult) {
    return `[Hasil ${msg.signalResult.symbolCode} ${msg.signalResult.side}: ${
      msg.signalResult.status === 'tp' ? 'TP ✅' : 'SL ❌'
    }]`;
  }
  if (msg.signal) {
    return `[Signal ${msg.signal.side} ${msg.signal.symbolCode} @ ${formatSignalPrice(
      msg.signal.entry,
      msg.signal.decimals
    )}]`;
  }
  if (msg.text.trim()) {
    return msg.text.slice(0, 180);
  }
  return '[Gambar]';
}

function pickHigherSignalState(
  a?: SignalLifecycleState,
  b?: SignalLifecycleState
): SignalLifecycleState | undefined {
  return mergeHigherSignalState(a, b);
}

const TwitterVerifiedBadge: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 22 22"
    aria-label="Admin Terverifikasi"
    role="img"
    className={`inline-block shrink-0 ${className}`}
  >
    <path
      fill="#1D9BF0"
      d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816z"
    />
    <path
      fill="#FFFFFF"
      d="M9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"
    />
  </svg>
);

export const MessagesView: React.FC<MessagesViewProps> = React.memo(({
  isActive = true,
  requestedTab = null,
  onComposerFocusChange,
  currentSymbol,
  livePrice,
}) => {
  const { user, refreshAuth } = useAuth();
  const isAuthenticated = Boolean(user);
  const isStaff = Boolean(user && user.role === 'admin');
  const currentUserId = user?.id || '';
  const currentDisplayName = (user?.fullName || user?.username || '').trim();

  const [feedFilter, setFeedFilter] = useState<'for-you' | 'following'>('for-you');
  const [myFollowingIds, setMyFollowingIds] = useState<string[]>([]);
  const [pinnedPostId, setPinnedPostId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [activeThreadPostId, setActiveThreadPostId] = useState<string | null>(null);
  const [composerModal, setComposerModal] = useState<{
    mode: 'post' | 'reply' | 'quote';
    replyTo?: ChatMessageItem;
    quotedPost?: QuotedPostRef;
  } | null>(null);
  const [inlineReplyText, setInlineReplyText] = useState<string>('');
  const [inlineReplyBusy, setInlineReplyBusy] = useState<boolean>(false);

  const showQuickToast = useCallback((text: string) => {
    setCopyToast(text);
    window.setTimeout(() => {
      setCopyToast((cur) => (cur === text ? null : cur));
    }, 2400);
  }, []);

  const updatePostEngagementLocal = useCallback(
    (postId: string, engagement: PostEngagementSummary) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === postId || m.clientMsgId === postId ? { ...m, engagement } : m
        )
      );
    },
    []
  );

  const togglePostEngagement = useCallback(
    async (kind: 'like' | 'bookmark' | 'repost', msg: ChatMessageItem) => {
      if (!isAuthenticated || !currentUserId) {
        showQuickToast('Masuk untuk berinteraksi.');
        return;
      }
      const postId = String(msg.id);
      const room = msg.room || activeChannelRef.current;
      // Optimistic toggle
      const curEng: PostEngagementSummary = msg.engagement || {
        likes: 0,
        reposts: 0,
        quotes: 0,
        bookmarks: 0,
        likedByMe: false,
        repostedByMe: false,
        bookmarkedByMe: false,
        repostedBy: [],
      };
      const nextLiked = kind === 'like' ? !curEng.likedByMe : curEng.likedByMe;
      const nextReposted = kind === 'repost' ? !curEng.repostedByMe : curEng.repostedByMe;
      const nextBookmarked = kind === 'bookmark' ? !curEng.bookmarkedByMe : curEng.bookmarkedByMe;
      updatePostEngagementLocal(postId, {
        ...curEng,
        likedByMe: nextLiked,
        likes: Math.max(0, curEng.likes + (kind === 'like' ? (nextLiked ? 1 : -1) : 0)),
        repostedByMe: nextReposted,
        reposts: Math.max(0, curEng.reposts + (kind === 'repost' ? (nextReposted ? 1 : -1) : 0)),
        bookmarkedByMe: nextBookmarked,
        bookmarks: Math.max(
          0,
          curEng.bookmarks + (kind === 'bookmark' ? (nextBookmarked ? 1 : -1) : 0)
        ),
      });
      const res = await toggleSocialEngagement(postId, room, kind);
      if (!res.ok) {
        updatePostEngagementLocal(postId, curEng);
        showQuickToast(res.error || 'Gagal menyimpan interaksi.');
        return;
      }
      if (res.engagement) {
        updatePostEngagementLocal(postId, res.engagement);
      }
      if (kind === 'bookmark') {
        showQuickToast(res.active ? 'Disimpan ke Marka.' : 'Dihapus dari Marka.');
      } else if (kind === 'repost') {
        showQuickToast(res.active ? 'Diposting ulang.' : 'Posting ulang dibatalkan.');
      }
    },
    [
      isAuthenticated,
      currentUserId,
      updatePostEngagementLocal,
      showQuickToast,
    ]
  );

  const handleToggleFollowAuthor = useCallback(
    async (targetUserId: string) => {
      if (!isAuthenticated || !currentUserId) {
        showQuickToast('Masuk untuk mengikuti trader.');
        return;
      }
      if (!targetUserId || targetUserId === currentUserId) return;
      const wasFollowing = myFollowingIds.includes(targetUserId);
      setMyFollowingIds((prev) =>
        wasFollowing ? prev.filter((id) => id !== targetUserId) : [targetUserId, ...prev]
      );
      const res = await toggleFollowUser(targetUserId);
      if (!res.ok) {
        setMyFollowingIds((prev) =>
          wasFollowing ? [targetUserId, ...prev] : prev.filter((id) => id !== targetUserId)
        );
        showQuickToast(res.error || 'Gagal memperbarui status ikuti.');
        return;
      }
      showQuickToast(res.following ? 'Mengikuti trader.' : 'Berhenti mengikuti.');
    },
    [isAuthenticated, currentUserId, myFollowingIds, showQuickToast]
  );

  const handleTogglePinPost = useCallback(
    async (msg: ChatMessageItem) => {
      if (!isAuthenticated || !currentUserId) return;
      const isRoomPin = isStaff;
      const res = await toggleSocialEngagement(
        String(msg.id),
        msg.room || activeChannelRef.current,
        'pin',
        isRoomPin ? 'room' : 'user'
      );
      if (!res.ok) {
        showQuickToast(res.error || 'Gagal menyematkan postingan.');
        return;
      }
      setPinnedPostId(res.pinned ? String(msg.id) : null);
      showQuickToast(res.pinned ? 'Postingan disematkan.' : 'Sematan dilepas.');
    },
    [isAuthenticated, currentUserId, isStaff, showQuickToast]
  );

  const handleCopyPostText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        await navigator.clipboard.writeText(text);
        showQuickToast('Teks disalin.');
      } catch {
        showQuickToast('Tidak dapat menyalin teks.');
      }
    },
    [showQuickToast]
  );

  const [activeCommunityTab, setActiveCommunityTab] = useState<CommunityTabMode>(() =>
    getSavedCommunityTab()
  );
  const [showDmView, setShowDmView] = useState<boolean>(false);
  const [activeDmPeer, setActiveDmPeer] = useState<PublicUserProfile | null>(null);
  const [dmRefreshSignal, setDmRefreshSignal] = useState<number>(0);
  const [profileModalTarget, setProfileModalTarget] = useState<UserProfileModalTarget | null>(null);
  const [onlineCount, setOnlineCount] = useState<number>(0);

  const activeChannelId = useMemo(
    () =>
      activeCommunityTab === 'announcements'
        ? ANNOUNCEMENTS_CHANNEL_ID
        : DEFAULT_PUBLIC_CHANNEL_ID,
    [activeCommunityTab]
  );

  const secondaryChannelId = useMemo(
    () =>
      activeCommunityTab === 'announcements'
        ? DEFAULT_PUBLIC_CHANNEL_ID
        : ANNOUNCEMENTS_CHANNEL_ID,
    [activeCommunityTab]
  );

  const [unreadSnapshot, setUnreadSnapshot] = useState<CommunityUnreadSnapshot>(() =>
    communityUnreadTracker.getSnapshot()
  );

  const [messages, setMessages] = useState<ChatMessageItem[]>(() => {
    const initialTab = getSavedCommunityTab();
    const initialCh =
      initialTab === 'announcements' ? ANNOUNCEMENTS_CHANNEL_ID : DEFAULT_PUBLIC_CHANNEL_ID;
    const cached = loadCachedMessages(initialCh);
    return initialCh === ANNOUNCEMENTS_CHANNEL_ID
      ? cached.filter(isAllowedAnnouncementRoomMessage)
      : cached;
  });

  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isRoomSyncing, setIsRoomSyncing] = useState<boolean>(true);
  const roomSyncSeqRef = useRef<number>(0);
  const [composerText, setComposerText] = useState<string>('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState<boolean>(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatReplyRef | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isComposerFocused, setIsComposerFocused] = useState<boolean>(false);
  const lastFocusAtRef = useRef<number>(0);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState<boolean>(false);

  // Signal Composer State
  const defaultSignalSymbol = useMemo(
    () =>
      currentSymbol ||
      ALL_SYMBOLS.find((s) => s.code === 'XAUUSD') ||
      ALL_SYMBOLS[0],
    [currentSymbol]
  );
  const [isSignalComposerOpen, setIsSignalComposerOpen] = useState<boolean>(false);
  const [signalSymbol, setSignalSymbol] = useState<SymbolInfo>(defaultSignalSymbol);
  const [signalSide, setSignalSide] = useState<'BUY' | 'SELL'>('BUY');
  const [signalPairSearch, setSignalPairSearch] = useState<string>('');
  const [isSignalPairListOpen, setIsSignalPairListOpen] = useState<boolean>(false);
  const [signalEntryInput, setSignalEntryInput] = useState<string>('');
  const [signalSlInput, setSignalSlInput] = useState<string>('');
  const [signalTpInput, setSignalTpInput] = useState<string>('');
  const [signalSlUnit, setSignalSlUnit] = useState<'price' | 'pips'>('price');
  const [signalTpUnit, setSignalTpUnit] = useState<'price' | 'pips'>('price');

  // Live Market Tickers + Signal Lifecycle Map
  const [tickers, setTickers] = useState<Record<string, MarketTicker>>(() =>
    marketPriceService.getAllTickers()
  );
  const [signalStates, setSignalStates] = useState<Record<string, SignalLifecycleState>>(() =>
    loadSignalLifecycleMap()
  );
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Admin Clear-All Confirm State
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isAtBottomRef = useRef<boolean>(true);
  const sessionRef = useRef<CommunityChatSession | null>(null);
  const secondarySessionRef = useRef<CommunityChatSession | null>(null);
  const activeChannelRef = useRef<string>(activeChannelId);
  activeChannelRef.current = activeChannelId;
  const secondaryChannelRef = useRef<string>(secondaryChannelId);
  secondaryChannelRef.current = secondaryChannelId;
  const currentUserIdRef = useRef<string>(currentUserId);
  currentUserIdRef.current = currentUserId;
  const activeCommunityTabRef = useRef<CommunityTabMode>(activeCommunityTab);
  activeCommunityTabRef.current = activeCommunityTab;
  const canPostInActiveChannel =
    isAuthenticated && (activeCommunityTab !== 'announcements' || isStaff);
  const canPostInActiveChannelRef = useRef<boolean>(canPostInActiveChannel);
  canPostInActiveChannelRef.current = canPostInActiveChannel;
  const messagesRef = useRef<ChatMessageItem[]>(messages);
  messagesRef.current = messages;
  const signalStatesRef = useRef<Record<string, SignalLifecycleState>>(signalStates);
  signalStatesRef.current = signalStates;
  const tickersRef = useRef<Record<string, MarketTicker>>(tickers);
  tickersRef.current = tickers;
  const prevSignalPriceRef = useRef<Record<string, number>>({});
  const signalBaselineRef = useRef<Record<string, { quoteTs?: number; price?: number; createdMs: number }>>({});
  const lastEvaluatedTickTsRef = useRef<Record<string, number>>({});
  const lastEvaluatedPriceRef = useRef<Record<string, number>>({});
  const activatedTickAtRef = useRef<Record<string, number>>({});
  const serverClockOffsetRef = useRef<number>(0);
  const lastCandleCheckAtRef = useRef<Record<string, number>>({});
  const lastBroadcastRankRef = useRef<Record<string, number>>({});
  const inFlightTransitionsRef = useRef<Map<string, string>>(new Map());
  const usedLiveEntryRef = useRef<boolean>(false);
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;

  // Subscribe to Community unread tracker & seed caches on mount
  useEffect(() => {
    return communityUnreadTracker.subscribe(setUnreadSnapshot);
  }, []);

  useEffect(() => {
    const pubCached = loadCachedMessages(DEFAULT_PUBLIC_CHANNEL_ID);
    const annCached = loadCachedMessages(ANNOUNCEMENTS_CHANNEL_ID).filter(isAllowedAnnouncementRoomMessage);
    communityUnreadTracker.updateRoomMessages(DEFAULT_PUBLIC_CHANNEL_ID, 'public', pubCached, false);
    communityUnreadTracker.updateRoomMessages(ANNOUNCEMENTS_CHANNEL_ID, 'announcements', annCached, false);
  }, []);

  // Keep Community tab, messages, tombstones, signals & unread counts synced across tabs/storage
  useEffect(() => {
    const applySyncedCommunityKeys = (keys?: string[]) => {
      const hasRelevant =
        !keys || keys.length === 0 || keys.some((k) => isCommunityStorageKey(k));
      if (!hasRelevant) return;

      const nextTab = getSavedCommunityTab();
      setActiveCommunityTab((prev) => (prev === nextTab ? prev : nextTab));

      const nextSignals = loadSignalLifecycleMap();
      setSignalStates((prev) => mergeSignalLifecycleMaps(prev, nextSignals));

      const targetActiveChannel =
        nextTab === 'announcements' ? ANNOUNCEMENTS_CHANNEL_ID : DEFAULT_PUBLIC_CHANNEL_ID;
      const targetSecondaryChannel =
        nextTab === 'announcements' ? DEFAULT_PUBLIC_CHANNEL_ID : ANNOUNCEMENTS_CHANNEL_ID;
      const targetSecondaryTab: CommunityTabMode =
        targetSecondaryChannel === ANNOUNCEMENTS_CHANNEL_ID ? 'announcements' : 'public';

      const activeDeleted = new Set(loadDeletedMessageKeys(targetActiveChannel));
      const activeCachedRaw = filterOutDeletedMessages(
        loadCachedMessages(targetActiveChannel),
        activeDeleted
      );
      const activeCached =
        targetActiveChannel === ANNOUNCEMENTS_CHANNEL_ID
          ? activeCachedRaw.filter(isAllowedAnnouncementRoomMessage)
          : activeCachedRaw;

      setMessages((prev) => {
        const filteredPrev = filterOutDeletedMessages(prev, activeDeleted);
        const merged = mergeChatMessages(filteredPrev, activeCached, false);
        const cleanMerged =
          targetActiveChannel === ANNOUNCEMENTS_CHANNEL_ID
            ? merged.filter(isAllowedAnnouncementRoomMessage)
            : merged;
        communityUnreadTracker.updateRoomMessages(
          targetActiveChannel,
          nextTab,
          cleanMerged,
          false
        );
        return cleanMerged;
      });

      const secDeleted = new Set(loadDeletedMessageKeys(targetSecondaryChannel));
      const secCachedRaw = filterOutDeletedMessages(
        loadCachedMessages(targetSecondaryChannel),
        secDeleted
      );
      const secCached =
        targetSecondaryChannel === ANNOUNCEMENTS_CHANNEL_ID
          ? secCachedRaw.filter(isAllowedAnnouncementRoomMessage)
          : secCachedRaw;
      communityUnreadTracker.updateRoomMessages(
        targetSecondaryChannel,
        targetSecondaryTab,
        secCached,
        false
      );
    };

    const onBridgeSync = (event: Event) => {
      const custom = event as CustomEvent<{ keys?: string[] }>;
      applySyncedCommunityKeys(custom.detail?.keys);
    };

    const onStorage = (event: StorageEvent) => {
      if (!event.key || isCommunityStorageKey(event.key)) {
        applySyncedCommunityKeys(event.key ? [event.key] : undefined);
      }
    };

    window.addEventListener(BRIDGE_STORAGE_UPDATED_EVENT, onBridgeSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(BRIDGE_STORAGE_UPDATED_EVENT, onBridgeSync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (!requestedTab) return;
    setActiveCommunityTab(requestedTab.tab);
    saveCommunityTab(requestedTab.tab);
    if (requestedTab.tab === 'announcements' && requestedTab.threadRootId) {
      setActiveThreadPostId(requestedTab.threadRootId);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (!isAuthenticated || (activeCommunityTab === 'announcements' && !isStaff)) {
      setIsSignalComposerOpen(false);
      setIsSignalPairListOpen(false);
      setReplyTarget(null);
      setPendingImage(null);
      setIsComposerFocused(false);
      onComposerFocusChange?.(false);
    }
  }, [activeCommunityTab, isAuthenticated, isStaff, onComposerFocusChange]);

  const handleSelectCommunityTab = useCallback(
    (tab: CommunityTabMode) => {
      setShowDmView(false);
      setActiveDmPeer(null);
      setActiveCommunityTab(tab);
      saveCommunityTab(tab);
      setConfirmDeleteMsgId(null);
      setConfirmClearAll(false);
      setErrorBanner(null);
      if (!isAuthenticated || (tab === 'announcements' && !isStaff)) {
        setIsSignalComposerOpen(false);
        setIsSignalPairListOpen(false);
        setReplyTarget(null);
        setPendingImage(null);
        setIsComposerFocused(false);
        onComposerFocusChange?.(false);
      }
    },
    [isAuthenticated, isStaff, onComposerFocusChange]
  );

  const markActiveChannelRead = useCallback((msgsOverride?: ChatMessageItem[]) => {
    const ch = activeChannelRef.current;
    const tab = activeCommunityTabRef.current;
    if (msgsOverride) {
      communityUnreadTracker.updateRoomMessages(ch, tab, msgsOverride, true);
    } else {
      communityUnreadTracker.markChannelRead(ch);
    }
    void notificationService.markCommunityNotificationsRead(ch);
  }, []);

  // Keep default signal pair synced when user has not opened signal composer yet
  useEffect(() => {
    if (!isSignalComposerOpen && currentSymbol) {
      setSignalSymbol(currentSymbol);
    }
  }, [currentSymbol, isSignalComposerOpen]);

  // Reset focus/settings callbacks when tab becomes hidden; scroll to top & mark active room read when opened
  useEffect(() => {
    if (!isActive) {
      setIsComposerFocused(false);
      onComposerFocusChange?.(false);
    } else {
      requestAnimationFrame(() => {
        if (!activeThreadPostId && !showDmView) {
          const el = scrollContainerRef.current;
          if (el) {
            el.scrollTo({ top: 0, behavior: 'auto' });
          }
          isAtBottomRef.current = true;
          markActiveChannelRead();
        } else if (isAtBottomRef.current) {
          markActiveChannelRead();
        }
      });
    }
  }, [isActive, onComposerFocusChange, markActiveChannelRead]);

  // Always start thread view at the top so the focused post sits cleanly beneath the header
  useEffect(() => {
    if (!activeThreadPostId) return;
    requestAnimationFrame(() => {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    });
  }, [activeThreadPostId]);

  // Subscribe to real-time market tickers for Signal Cards & Signal Composer
  useEffect(() => {
    const unsub = marketPriceService.subscribe((nextTickers) => {
      setTickers(nextTickers);
    });
    return () => unsub();
  }, []);

  // Keep relative timestamps ("baru saja", "sejak ... mnt") updating in real time
  useEffect(() => {
    if (!isActive) return;
    setNowTick(Date.now());
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 10_000);
    return () => clearInterval(timer);
  }, [isActive]);

  // Watch all symbols referenced by signal posts or open signal composer
  useEffect(() => {
    const watched = new Set<string>();
    for (const msg of messages) {
      if (msg.signal?.symbolCode) {
        watched.add(msg.signal.symbolCode);
      }
    }
    if (isSignalComposerOpen && signalSymbol?.code) {
      watched.add(signalSymbol.code);
    }
    marketPriceService.setWatchedSignalSymbols(Array.from(watched));
  }, [messages, isSignalComposerOpen, signalSymbol]);

  // Single canonical LIVE snapshot shared between Signal Card display AND Signal Tracker evaluation
  const getSynchronizedLiveSnapshot = useCallback(
    (
      symId: string,
      symCode: string,
      tickerMap: Record<string, MarketTicker> = tickersRef.current
    ): SignalLiveQuoteSnapshot | null => {
      const rawClean = (symCode || '')
        .replace(/^bq_(?:broker_)?/i, '')
        .replace(/^broker_/i, '')
        .toUpperCase()
        .trim();
      const canonicalCode = normalizeSignalSymbolCode(symCode || symId) || resolveCanonicalSymbolCode(rawClean);
      if (!rawClean && !canonicalCode) return null;

      const findTickerMatch = (): MarketTicker | undefined => {
        if (symId && tickerMap[symId]) {
          const t = tickerMap[symId];
          if (t.isBrokerQuote || marketPriceService.hasLiveQuote(symId)) return t;
        }
        if (rawClean) {
          for (const [id, t] of Object.entries(tickerMap)) {
            if (!id.startsWith('bq_broker_') || !t?.isBrokerQuote) continue;
            if (id.slice('bq_broker_'.length).toUpperCase() === rawClean) {
              return t;
            }
          }
        }
        const lookupCodes = [rawClean, canonicalCode].filter(Boolean);
        for (const code of lookupCodes) {
          if (!marketPriceService.hasLiveQuote(code)) continue;
          const byCode = ALL_SYMBOLS.find((s) => s.code.toUpperCase() === code);
          const candidateId = byCode?.id || `bq_${code}`;
          if (tickerMap[candidateId]) return tickerMap[candidateId];
        }
        return undefined;
      };

      const ticker = findTickerMatch();
      if (
        ticker &&
        typeof ticker.verifiedLivePrice === 'number' &&
        Number.isFinite(ticker.verifiedLivePrice) &&
        ticker.verifiedLivePrice > 0 &&
        typeof ticker.verifiedLiveAt === 'number' &&
        ticker.verifiedLiveAt > 0
      ) {
        const normalizedQuoteTs = parseQuoteTimestampMs(ticker.verifiedQuoteTs ?? ticker.verifiedLiveAt);
        return {
          price: ticker.verifiedLivePrice,
          updatedAt: ticker.verifiedLiveAt,
          quoteTs: normalizedQuoteTs ?? ticker.verifiedLiveAt,
          marketState: 'open',
          source: 'biquote_live',
        };
      }

      const direct: VerifiedLiveQuote | null =
        marketPriceService.getVerifiedLiveQuote(symId || rawClean) ||
        (rawClean ? marketPriceService.getVerifiedLiveQuote(rawClean) : null) ||
        (canonicalCode ? marketPriceService.getVerifiedLiveQuote(canonicalCode) : null);
      if (direct && direct.price > 0) {
        const normalizedQuoteTs = parseQuoteTimestampMs(direct.quoteTs ?? direct.updatedAt);
        return {
          price: direct.price,
          updatedAt: direct.updatedAt,
          quoteTs: normalizedQuoteTs ?? direct.updatedAt,
          marketState: 'open',
          source: 'biquote_live',
        };
      }

      return null;
    },
    []
  );

  const getLiveQuoteForSymbol = useCallback(
    (symId: string, symCode: string): number | null => {
      const synced = getSynchronizedLiveSnapshot(symId, symCode, tickers);
      return synced ? synced.price : null;
    },
    [getSynchronizedLiveSnapshot, tickers]
  );

  const applyCanonicalSignalState = useCallback(
    (key: string, canonicalState: SignalLifecycleState) => {
      const nextRank = signalStateRank(canonicalState.status);
      lastBroadcastRankRef.current[key] = Math.max(
        lastBroadcastRankRef.current[key] ?? -1,
        nextRank
      );
      if (canonicalState.status === 'running' && canonicalState.activatedAt) {
        const actMs = Date.parse(canonicalState.activatedAt);
        if (Number.isFinite(actMs) && actMs > 0) {
          activatedTickAtRef.current[key] = Math.max(
            activatedTickAtRef.current[key] || 0,
            actMs
          );
        }
      }

      setSignalStates((prev) => {
        const cur = prev[key];
        const curRank = signalStateRank(cur?.status);
        if (curRank >= 2) return prev;
        if (
          cur &&
          curRank === nextRank &&
          cur.activatedAt === canonicalState.activatedAt &&
          cur.closedAt === canonicalState.closedAt &&
          cur.hitPrice === canonicalState.hitPrice &&
          cur.resultPips === canonicalState.resultPips &&
          cur.verifiedBy === canonicalState.verifiedBy
        ) {
          return prev;
        }
        const next = { ...prev, [key]: canonicalState };
        saveSignalLifecycleMap(next);
        return next;
      });

      setMessages((prev) => {
        let changed = false;
        const next = prev.map((m) => {
          if (!m.signal || getSignalMessageKey(m) !== key) return m;
          const cur = m.signalState;
          const curRank = signalStateRank(cur?.status);
          if (curRank >= 2) return m;
          if (
            nextRank > curRank ||
            cur?.activatedAt !== canonicalState.activatedAt ||
            cur?.closedAt !== canonicalState.closedAt ||
            cur?.hitPrice !== canonicalState.hitPrice ||
            cur?.resultPips !== canonicalState.resultPips ||
            cur?.verifiedBy !== canonicalState.verifiedBy
          ) {
            changed = true;
            return { ...m, signalState: canonicalState };
          }
          return m;
        });
        if (changed) {
          saveCachedMessages(activeChannelRef.current, next);
          return next;
        }
        return prev;
      });
    },
    []
  );

  // Persist signal state transitions to backend first (authoritative), then apply canonical result & broadcast
  const publishSignalTransitions = useCallback(
    async (
      broadcastUpdates: Array<{ key: string; state: SignalLifecycleState; msg: ChatMessageItem }>
    ) => {
      if (broadcastUpdates.length === 0) return;

      await Promise.all(
        broadcastUpdates.map(async ({ key, state, msg }) => {
          const rank = signalStateRank(state.status);
          const lastSentRank = lastBroadcastRankRef.current[key] ?? -1;
          const inFlightStatus = inFlightTransitionsRef.current.get(key);
          if (rank <= lastSentRank) return;
          if (inFlightStatus && signalStateRank(inFlightStatus) >= rank) return;

          // If signal reached verified terminal TP/SL, apply permanently on local UI immediately
          // while synchronizing to server so UI never freezes at BERJALAN on flaky sockets
          if (
            (state.status === 'tp' || state.status === 'sl') &&
            isVerifiedTerminalSignalState(state, msg.signal, msg.createdAt)
          ) {
            applyCanonicalSignalState(key, state);
          }

          inFlightTransitionsRef.current.set(key, state.status);
          try {
            let res = sessionRef.current
              ? await sessionRef.current.sendSignalState(key, state, msg.signal)
              : await persistCommunitySignalState(activeChannelRef.current, key, state);

            // If a catch-up candle verification skipped pending -> tp/sl directly and backend rejects
            // skipping RUNNING, stage the verified activation first and then finalize TP/SL.
            if (
              res &&
              res.status === 'ignored' &&
              res.reason === 'cannot_finalize_pending_signal' &&
              (state.status === 'tp' || state.status === 'sl') &&
              state.activatedAt
            ) {
              const stagedRunning: SignalLifecycleState = {
                status: 'running',
                activatedAt: state.activatedAt,
                hitPrice: msg.signal?.entry,
                verifiedBy: state.verifiedBy || 'candle_1m',
              };
              const runRes = sessionRef.current
                ? await sessionRef.current.sendSignalState(key, stagedRunning, msg.signal)
                : await persistCommunitySignalState(activeChannelRef.current, key, stagedRunning);
              if (
                runRes &&
                (runRes.status === 'success' || runRes.status === 'already_running')
              ) {
                res = sessionRef.current
                  ? await sessionRef.current.sendSignalState(key, state, msg.signal)
                  : await persistCommunitySignalState(activeChannelRef.current, key, state);
              }
            }

            if (!res) {
              recordSignalDiagnostic({
                signalKey: key,
                symbolCode: msg.signal?.symbolCode || 'UNKNOWN',
                side: msg.signal?.side || 'BUY',
                currentStatus: state.status,
                reasonCode: 'backend_sync_rejected',
                reasonDetail: 'Gagal menghubungi server untuk menyinkronkan status sinyal; akan dicoba ulang otomatis.',
                livePrice: state.hitPrice,
                source: 'frontend_publish',
              });
              return;
            }

            if (
              (res.status === 'success' ||
                res.status === 'already_running' ||
                res.status === 'already_final') &&
              res.state
            ) {
              applyCanonicalSignalState(key, res.state);
            } else if (res.status === 'ignored') {
              recordSignalDiagnostic({
                signalKey: key,
                symbolCode: msg.signal?.symbolCode || 'UNKNOWN',
                side: msg.signal?.side || 'BUY',
                currentStatus: res.state?.status || state.status,
                reasonCode: 'backend_sync_rejected',
                reasonDetail: `Server menolak update (${res.reason || 'ignored'}).`,
                livePrice: state.hitPrice,
                source: 'frontend_publish',
              });
              if (res.state) {
                const srvRank = signalStateRank(res.state.status);
                lastBroadcastRankRef.current[key] = srvRank;
                if (srvRank >= 2 || rank < 2) {
                  applyCanonicalSignalState(key, res.state);
                }
              }
            }
          } finally {
            if (inFlightTransitionsRef.current.get(key) === state.status) {
              inFlightTransitionsRef.current.delete(key);
            }
          }
        })
      );
    },
    [applyCanonicalSignalState]
  );

  // Shared immediate live signal evaluator invoked synchronously on every watched tick AND React updates
  const evaluateAllLiveSignals = useCallback(
    (tickerSnapshot?: Record<string, MarketTicker>) => {
      const signalMsgs = messagesRef.current.filter((m) => Boolean(m.signal));
      if (signalMsgs.length === 0) return;

      const effectiveTickers = tickerSnapshot || tickersRef.current;
      const currentStates = signalStatesRef.current;
      const transitions: Array<{ key: string; state: SignalLifecycleState; msg: ChatMessageItem }> = [];
      const evalNowMs = Date.now() + serverClockOffsetRef.current;

      for (const msg of signalMsgs) {
        const sig = msg.signal!;
        const key = getSignalMessageKey(msg);
        const curState: SignalLifecycleState =
          pickHigherSignalState(currentStates[key], msg.signalState) || {
            status: 'pending',
          };

        if (curState.status === 'tp' || curState.status === 'sl') {
          continue;
        }

        const liveSnapshot = getSynchronizedLiveSnapshot(
          sig.symbolId,
          sig.symbolCode,
          effectiveTickers
        );
        const baseline = signalBaselineRef.current[key];
        const pipSize = getSignalPipSize(sig.symbolCode, sig.symbolId, sig.entry);

        const evalRes = evaluateSignalLiveTick({
          signal: sig,
          currentState: curState,
          createdAtIso: msg.createdAt,
          tick: liveSnapshot,
          pipSize,
          nowMs: evalNowMs,
          baselineQuoteTs: baseline?.quoteTs,
          baselinePrice: baseline?.price,
          lastEvaluatedTickTs: lastEvaluatedTickTsRef.current[key],
          lastEvaluatedPrice: lastEvaluatedPriceRef.current[key],
          prevPrice: prevSignalPriceRef.current[key],
          activatedTickTs: activatedTickAtRef.current[key],
        });

        if (evalRes.shouldRecordPrice && liveSnapshot) {
          const tsToRecord = evalRes.effectiveQuoteTs || liveSnapshot.quoteTs || evalNowMs;
          lastEvaluatedTickTsRef.current[key] = tsToRecord;
          lastEvaluatedPriceRef.current[key] = liveSnapshot.price;
          prevSignalPriceRef.current[key] = liveSnapshot.price;
          if (evalRes.nextState?.status === 'running') {
            activatedTickAtRef.current[key] = tsToRecord;
          }
        }

        recordSignalDiagnostic({
          signalKey: key,
          symbolCode: sig.symbolCode,
          side: sig.side,
          currentStatus: curState.status,
          nextStatus: evalRes.nextState?.status,
          reasonCode: evalRes.reasonCode,
          reasonDetail: evalRes.reasonDetail,
          livePrice: liveSnapshot?.price,
          quoteTsIso: liveSnapshot?.quoteTs ? new Date(liveSnapshot.quoteTs).toISOString() : undefined,
          source: 'frontend_live',
        });

        if (evalRes.nextState) {
          const nextRank = signalStateRank(evalRes.nextState.status);
          const inFlightStatus = inFlightTransitionsRef.current.get(key);
          const lastSentRank = lastBroadcastRankRef.current[key] ?? -1;
          if (
            nextRank > lastSentRank &&
            (!inFlightStatus || nextRank > signalStateRank(inFlightStatus))
          ) {
            transitions.push({ key, state: evalRes.nextState, msg });
          }
        }
      }

      if (transitions.length > 0) {
        void publishSignalTransitions(transitions);
      }
    },
    [getSynchronizedLiveSnapshot, publishSignalTransitions]
  );

  // Subscribe synchronously to immediate LIVE signal ticks + trigger evaluation on messages/tickers change
  useEffect(() => {
    const unsubImmediate = marketPriceService.subscribeSignalImmediate(
      (_symbolCode, _quote, immediateTickers) => {
        evaluateAllLiveSignals(immediateTickers);
      }
    );
    return () => unsubImmediate();
  }, [evaluateAllLiveSignals]);

  useEffect(() => {
    evaluateAllLiveSignals(tickers);
  }, [messages, tickers, evaluateAllLiveSignals]);

  // Fallback & catch-up verification using closed 1m historical candles formed strictly after msg.createdAt
  useEffect(() => {
    let cancelled = false;

    const verifyFromCandles = async () => {
      if (cancelled) return;
      const utcNowMs = Date.now() + serverClockOffsetRef.current;
      const unresolved = messagesRef.current.filter((m) => {
        if (!m.signal) return false;
        const key = getSignalMessageKey(m);
        const resolved = pickHigherSignalState(signalStatesRef.current[key], m.signalState);
        const st = resolved?.status || 'pending';
        return st !== 'tp' && st !== 'sl';
      });
      if (unresolved.length === 0) return;

      const bySymbol = new Map<string, ChatMessageItem[]>();
      for (const msg of unresolved) {
        const sig = msg.signal!;
        const liveSnap = getSynchronizedLiveSnapshot(sig.symbolId, sig.symbolCode);
        const createdMs = Date.parse(msg.createdAt) || 0;
        const liveFeedFailed =
          !liveSnap || (typeof liveSnap.updatedAt === 'number' && utcNowMs - liveSnap.updatedAt > 30_000);

        // Run 1m candle verification immediately if LIVE feed failed/unavailable,
        // or every 12s as background gap catch-up when signal is older than 20s.
        if (!liveFeedFailed && (createdMs <= 0 || utcNowMs - createdMs < 20_000)) {
          continue;
        }
        const cleanCode = normalizeSignalSymbolCode(sig.symbolCode);
        if (!cleanCode) continue;
        const list = bySymbol.get(cleanCode) || [];
        list.push(msg);
        bySymbol.set(cleanCode, list);
      }

      if (bySymbol.size === 0) return;

      for (const [cleanCode, sigMsgs] of bySymbol.entries()) {
        if (cancelled) return;
        const checkWallMs = Date.now();
        const lastCheck = lastCandleCheckAtRef.current[cleanCode] || 0;
        if (checkWallMs - lastCheck < 12_000) continue;
        lastCandleCheckAtRef.current[cleanCode] = checkWallMs;

        const earliestSec = Math.max(
          0,
          Math.min(
            ...sigMsgs.map((m) => Math.floor((Date.parse(m.createdAt) || utcNowMs) / 1000))
          ) - 120
        );

        try {
          const url = `/api/tradingview/history?symbol=${encodeURIComponent(
            cleanCode
          )}&interval=1&start=${earliestSec}&limit=500&granularity=60`;
          const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
          if (!res.ok || cancelled) continue;
          const json = await res.json();
          if (
            typeof json?.serverTimeMs === 'number' &&
            Number.isFinite(json.serverTimeMs) &&
            json.serverTimeMs > 0
          ) {
            serverClockOffsetRef.current = json.serverTimeMs - Date.now();
          }

          const evalNowMs = Date.now() + serverClockOffsetRef.current;
          const evalNowSec = Math.floor(evalNowMs / 1000);
          const barsRaw = Array.isArray(json?.bars) ? json.bars : [];
          if (barsRaw.length === 0) continue;

          const bars = barsRaw
            .map((b: any) => ({
              time: Math.floor(new Date(b.openTime).getTime() / 1000),
              open: Number(b.open),
              high: Number(b.high),
              low: Number(b.low),
              close: Number(b.close),
            }))
            .filter(
              (c: any) =>
                Number.isFinite(c.time) &&
                c.time > 0 &&
                c.time <= evalNowSec &&
                Number.isFinite(c.high) &&
                Number.isFinite(c.low) &&
                c.high > 0 &&
                c.low > 0
            )
            .sort((a: any, b: any) => a.time - b.time);

          if (bars.length === 0 || cancelled) continue;

          const currentStates = signalStatesRef.current;
          const transitions: Array<{ key: string; state: SignalLifecycleState; msg: ChatMessageItem }> = [];

          for (const msg of sigMsgs) {
            const sig = msg.signal!;
            const key = getSignalMessageKey(msg);
            const cur: SignalLifecycleState =
              pickHigherSignalState(currentStates[key], msg.signalState) || {
                status: 'pending',
              };
            if (cur.status === 'tp' || cur.status === 'sl') continue;

            const createdMs = Date.parse(msg.createdAt) || 0;
            if (createdMs <= 0) continue;

            const pipSize = getSignalPipSize(sig.symbolCode, sig.symbolId, sig.entry);
            const candleRes = evaluateSignal1mCandles({
              signal: sig,
              currentState: cur,
              createdAtIso: msg.createdAt,
              bars,
              evalNowSec,
              pipSize,
            });

            recordSignalDiagnostic({
              signalKey: key,
              symbolCode: sig.symbolCode,
              side: sig.side,
              currentStatus: cur.status,
              nextStatus: candleRes.nextState?.status,
              reasonCode: candleRes.reasonCode,
              reasonDetail: candleRes.reasonDetail,
              source: 'frontend_candle_1m',
            });

            if (candleRes.nextState) {
              const nextRank = signalStateRank(candleRes.nextState.status);
              const inFlightStatus = inFlightTransitionsRef.current.get(key);
              const lastSentRank = lastBroadcastRankRef.current[key] ?? -1;
              if (
                nextRank > lastSentRank &&
                (!inFlightStatus || nextRank > signalStateRank(inFlightStatus))
              ) {
                transitions.push({ key, state: candleRes.nextState, msg });
              }
            }
          }

          if (transitions.length > 0 && !cancelled) {
            void publishSignalTransitions(transitions);
          }
        } catch {
          // ignore transient network failure
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastCandleCheckAtRef.current = {};
        void marketPriceService.fetchWatchedSignalsOnce().then(() => {
          evaluateAllLiveSignals();
        });
        void verifyFromCandles();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    void verifyFromCandles();
    const timer = setInterval(() => {
      void verifyFromCandles();
    }, 15_000);

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [isActive, getSynchronizedLiveSnapshot, evaluateAllLiveSignals, publishSignalTransitions]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: 0,
      behavior: smooth ? 'smooth' : 'auto',
    });
    isAtBottomRef.current = true;
    setShowScrollBottom(false);
    if (isActiveRef.current) {
      markActiveChannelRead();
    }
  }, [markActiveChannelRead]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const nearTop = el.scrollTop < 120;
    isAtBottomRef.current = nearTop;
    setShowScrollBottom(!nearTop);
    if (nearTop && isActiveRef.current) {
      markActiveChannelRead();
    }
  }, [markActiveChannelRead]);

  const notifyNewServerMessagesIfNeeded = useCallback(
    (channelId: string, msgs: ChatMessageItem[], prevLastReadMs: number, shouldMarkReadNow: boolean) => {
      if (shouldMarkReadNow) return;
      const mySenderId = currentUserIdRef.current;
      const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
      const minTs = Math.max(prevLastReadMs, cutoff24h);
      const recentUnseen = msgs.filter((m) => {
        if (m.pending || m.sendFailed) return false;
        if (channelId === ANNOUNCEMENTS_CHANNEL_ID && !isAllowedAnnouncementRoomMessage(m)) return false;
        if (mySenderId && m.senderId && m.senderId === mySenderId) return false;
        const ts = Date.parse(m.createdAt);
        return Number.isFinite(ts) && ts > minTs;
      });
      for (const unseen of recentUnseen.slice(-3)) {
        void notificationService.notifyIncomingCommunityMessage(unseen);
      }
    },
    []
  );

  const syncSecondaryRoomFromServer = useCallback(async (channelId: string) => {
    if (!channelId) return;
    const serverState = await fetchCommunityRoomState(channelId);
    if (!serverState) return;
    if (serverState.deletedKeys.length > 0) {
      addDeletedMessageKeys(channelId, serverState.deletedKeys);
    }
    const deletedSet = new Set(loadDeletedMessageKeys(channelId));
    const prevLastReadMs = getCommunityLastReadAt(channelId);
    const cachedPrev = filterOutDeletedMessages(loadCachedMessages(channelId), deletedSet);
    const incomingClean =
      channelId === ANNOUNCEMENTS_CHANNEL_ID
        ? serverState.messages.filter(isAllowedAnnouncementRoomMessage)
        : serverState.messages;
    const merged = mergeChatMessages(cachedPrev, incomingClean, true);
    const cleanFinal =
      channelId === ANNOUNCEMENTS_CHANNEL_ID
        ? merged.filter(isAllowedAnnouncementRoomMessage)
        : merged;
    saveCachedMessages(channelId, cleanFinal);

    const tab: CommunityTabMode =
      channelId === ANNOUNCEMENTS_CHANNEL_ID ? 'announcements' : 'public';
    const isNowActiveAndAtBottom =
      isActiveRef.current &&
      activeChannelRef.current === channelId &&
      isAtBottomRef.current;

    communityUnreadTracker.updateRoomMessages(channelId, tab, cleanFinal, isNowActiveAndAtBottom);
    notifyNewServerMessagesIfNeeded(channelId, cleanFinal, prevLastReadMs, isNowActiveAndAtBottom);
  }, [notifyNewServerMessagesIfNeeded]);

  const syncRoomFromServer = useCallback(async (channelId: string) => {
    const seq = ++roomSyncSeqRef.current;
    if (channelId === activeChannelRef.current && messagesRef.current.length === 0) {
      setIsRoomSyncing(true);
    }
    try {
      const serverState = await fetchCommunityRoomState(channelId);
      if (!serverState || activeChannelRef.current !== channelId || roomSyncSeqRef.current !== seq) return;

    if (
      typeof serverState.serverTimeMs === 'number' &&
      Number.isFinite(serverState.serverTimeMs) &&
      serverState.serverTimeMs > 0
    ) {
      serverClockOffsetRef.current = serverState.serverTimeMs - Date.now();
    }

    if (serverState.deletedKeys.length > 0) {
      addDeletedMessageKeys(channelId, serverState.deletedKeys);
    }
    const deletedSet = new Set(loadDeletedMessageKeys(channelId));
    const prevLastReadMs = getCommunityLastReadAt(channelId);

    const serverMsgsFiltered =
      channelId === ANNOUNCEMENTS_CHANNEL_ID
        ? serverState.messages.filter(isAllowedAnnouncementRoomMessage)
        : serverState.messages;

    const msgByKey = new Map<string, ChatMessageItem>();
    for (const m of messagesRef.current) {
      if (m.signal) msgByKey.set(getSignalMessageKey(m), m);
    }
    for (const m of serverMsgsFiltered) {
      if (m.signal) msgByKey.set(getSignalMessageKey(m), m);
    }

    const serverSignalKeys = new Set<string>();
    const verifiedServerStates: Record<string, SignalLifecycleState> = {};
    const pendingPushBack: Array<{ key: string; state: SignalLifecycleState; msg: ChatMessageItem }> = [];

    for (const m of serverMsgsFiltered) {
      if (!m.signal) continue;
      const k = getSignalMessageKey(m);
      if (deletedSet.has(k)) continue;
      serverSignalKeys.add(k);
      const rawSrv = serverState.signalStates[k] || m.signalState;
      const validSrv =
        rawSrv && isVerifiedTerminalSignalState(rawSrv, m.signal, m.createdAt)
          ? rawSrv
          : ({ status: 'pending' } as SignalLifecycleState);

      const localCur = pickHigherSignalState(
        signalStatesRef.current[k],
        msgByKey.get(k)?.signalState
      );
      const localVerifiedHigher =
        localCur &&
        signalStateRank(localCur.status) > signalStateRank(validSrv.status) &&
        isVerifiedTerminalSignalState(localCur, m.signal, m.createdAt);

      // Strictly preserve higher verified local states (both TP/SL and verified RUNNING) even if server temporarily returned older state
      if (localVerifiedHigher) {
        verifiedServerStates[k] = localCur!;
        pendingPushBack.push({ key: k, state: localCur!, msg: m });
      } else {
        verifiedServerStates[k] = pickHigherSignalState(validSrv, localCur) || validSrv;
      }

      if (!inFlightTransitionsRef.current.has(k)) {
        lastBroadcastRankRef.current[k] = signalStateRank(validSrv.status);
        if (verifiedServerStates[k].status === 'running' && verifiedServerStates[k].activatedAt) {
          const actMs = Date.parse(verifiedServerStates[k].activatedAt!);
          if (Number.isFinite(actMs) && actMs > 0) {
            activatedTickAtRef.current[k] = Math.max(activatedTickAtRef.current[k] || 0, actMs);
          }
        }
      }
    }

    setSignalStates((prev) => {
      const next: Record<string, SignalLifecycleState> = { ...prev };
      let changed = false;
      for (const dk of deletedSet) {
        if (dk in next) {
          delete next[dk];
          changed = true;
        }
      }
      for (const [k, st] of Object.entries(next) as Array<[string, SignalLifecycleState]>) {
        if (serverSignalKeys.has(k)) continue;
        const matched = msgByKey.get(k);
        if (!matched || !isVerifiedTerminalSignalState(st, matched.signal, matched.createdAt)) {
          delete next[k];
          changed = true;
        }
      }
      for (const k of serverSignalKeys) {
        if (inFlightTransitionsRef.current.has(k)) continue;
        const srv = verifiedServerStates[k];
        const cur = next[k];
        const curRank = signalStateRank(cur?.status);
        if (curRank >= 2 && signalStateRank(srv.status) < 2) {
          continue;
        }
        if (
          !cur ||
          cur.status !== srv.status ||
          cur.activatedAt !== srv.activatedAt ||
          cur.closedAt !== srv.closedAt ||
          cur.hitPrice !== srv.hitPrice ||
          cur.resultPips !== srv.resultPips ||
          cur.verifiedBy !== srv.verifiedBy
        ) {
          next[k] = srv;
          changed = true;
        }
      }
      if (changed) {
        saveSignalLifecycleMap(next);
        return next;
      }
      return prev;
    });

    const serverKeySet = new Set<string>();
    for (const m of serverMsgsFiltered) {
      if (m.clientMsgId) serverKeySet.add(`cid:${m.clientMsgId}`);
      if (m.id) serverKeySet.add(`id:${String(m.id)}`);
    }
    const oldestServerMs =
      serverMsgsFiltered.length >= 280 ? Date.parse(serverMsgsFiltered[0].createdAt) || 0 : 0;
    const filteredPrev = filterOutDeletedMessages(messagesRef.current, deletedSet).filter((m) => {
      if (m.pending || m.sendFailed) return true;
      if (m.clientMsgId && serverKeySet.has(`cid:${m.clientMsgId}`)) return true;
      if (m.id && serverKeySet.has(`id:${String(m.id)}`)) return true;
      if (oldestServerMs > 0) {
        const msgMs = Date.parse(m.createdAt);
        if (Number.isFinite(msgMs) && msgMs < oldestServerMs) return true;
      }
      return false;
    });
    const merged = mergeChatMessages(filteredPrev, serverMsgsFiltered, true);
    const withStatesRaw = merged.map((m) => {
      if (!m.signal) return m;
      const k = getSignalMessageKey(m);
      if (serverSignalKeys.has(k)) {
        return {
          ...m,
          signalState: pickHigherSignalState(m.signalState, verifiedServerStates[k]),
        };
      }
      const curValid =
        m.signalState && isVerifiedTerminalSignalState(m.signalState, m.signal, m.createdAt)
          ? m.signalState
          : { status: 'pending' as const };
      return { ...m, signalState: curValid };
    });
    const withStates =
      channelId === ANNOUNCEMENTS_CHANNEL_ID
        ? withStatesRaw.filter(isAllowedAnnouncementRoomMessage)
        : withStatesRaw;

    saveCachedMessages(channelId, withStates);
    setMessages(withStates);
    if (serverState.social) {
      setMyFollowingIds(serverState.social.myFollowingIds);
      setPinnedPostId(serverState.social.pinnedPostId);
    }

    const shouldMarkReadNow =
      isActiveRef.current &&
      activeChannelRef.current === channelId &&
      isAtBottomRef.current;

    const tab: CommunityTabMode =
      channelId === ANNOUNCEMENTS_CHANNEL_ID ? 'announcements' : 'public';
    communityUnreadTracker.updateRoomMessages(channelId, tab, withStates, shouldMarkReadNow);
    if (shouldMarkReadNow) {
      void notificationService.markCommunityNotificationsRead(channelId);
    } else {
      notifyNewServerMessagesIfNeeded(channelId, withStates, prevLastReadMs, false);
    }

    if (pendingPushBack.length > 0) {
      void publishSignalTransitions(pendingPushBack);
    }
    } finally {
      if (roomSyncSeqRef.current === seq) {
        setIsRoomSyncing(false);
      }
    }
  }, [publishSignalTransitions, notifyNewServerMessagesIfNeeded]);

  // Connect to native WebSocket room + sync authoritative backend state (Primary Active Channel)
  useEffect(() => {
    const cachedRaw = loadCachedMessages(activeChannelId);
    const cached =
      activeChannelId === ANNOUNCEMENTS_CHANNEL_ID
        ? cachedRaw.filter(isAllowedAnnouncementRoomMessage)
        : cachedRaw;
    setMessages(cached);
    setIsRoomSyncing(cached.length === 0);
    setReplyTarget(null);
    setErrorBanner(null);

    void syncRoomFromServer(activeChannelId);

    const session = communityChatService.connectRoom(
      activeChannelId,
      {
        onConnected: (info) => {
          setErrorBanner(null);
          if (typeof info.onlineCount === 'number') {
            setOnlineCount(info.onlineCount);
          }
          void syncRoomFromServer(activeChannelId);
        },
        onPresenceChange: (count) => {
          setOnlineCount(count);
        },
        onMessage: (incomingMsg) => {
          if (activeChannelId === ANNOUNCEMENTS_CHANNEL_ID && !isAllowedAnnouncementRoomMessage(incomingMsg)) {
            return;
          }
          const mySenderId = currentUserIdRef.current;
          const isReadingHere =
            isActiveRef.current &&
            activeChannelRef.current === activeChannelId &&
            isAtBottomRef.current;
          if (!incomingMsg.pending && (!mySenderId || incomingMsg.senderId !== mySenderId) && !isReadingHere) {
            void notificationService.notifyIncomingCommunityMessage(incomingMsg);
          }
          setMessages((prev) => {
            const next = mergeChatMessages(prev, [incomingMsg], true);
            const cleanNext =
              activeChannelRef.current === ANNOUNCEMENTS_CHANNEL_ID
                ? next.filter(isAllowedAnnouncementRoomMessage)
                : next;
            saveCachedMessages(activeChannelRef.current, cleanNext);
            communityUnreadTracker.updateRoomMessages(
              activeChannelRef.current,
              activeCommunityTabRef.current,
              cleanNext,
              isReadingHere
            );
            if (isReadingHere) {
              void notificationService.markCommunityNotificationsRead(activeChannelRef.current);
            }
            return cleanNext;
          });
        },
        onSignalStateSync: (incomingStates) => {
          const msgByKey = new Map<string, ChatMessageItem>();
          for (const m of messagesRef.current) {
            if (m.signal) msgByKey.set(getSignalMessageKey(m), m);
          }
          const verifiedIncoming: Record<string, SignalLifecycleState> = {};
          let needsServerSync = false;
          for (const [k, st] of Object.entries(incomingStates)) {
            const matchedMsg = msgByKey.get(k);
            if (!matchedMsg || !matchedMsg.signal) {
              if (st.status === 'tp' || st.status === 'sl' || st.status === 'running') {
                needsServerSync = true;
              }
              continue;
            }
            const existingCur = pickHigherSignalState(
              signalStatesRef.current[k],
              matchedMsg.signalState
            );
            if (existingCur && signalStateRank(existingCur.status) >= 2) {
              continue;
            }
            if (
              st.status === 'pending' ||
              (st.status === 'running' && isVerifiedRunningSignalState(st, matchedMsg.createdAt)) ||
              ((st.status === 'tp' || st.status === 'sl') &&
                isVerifiedTerminalSignalState(st, matchedMsg.signal, matchedMsg.createdAt))
            ) {
              verifiedIncoming[k] = st;
            }
          }
          if (needsServerSync) {
            void syncRoomFromServer(activeChannelRef.current);
          }
          if (Object.keys(verifiedIncoming).length === 0) return;

          setSignalStates((prev) => {
            const merged = mergeSignalLifecycleMaps(prev, verifiedIncoming);
            if (merged !== prev) {
              saveSignalLifecycleMap(merged);
            }
            return merged;
          });
          setMessages((prev) => {
            let changed = false;
            const next = prev.map((m) => {
              if (!m.signal) return m;
              const k = getSignalMessageKey(m);
              const inc = verifiedIncoming[k];
              if (!inc) return m;
              if (signalStateRank(m.signalState?.status) >= 2) return m;
              const merged = pickHigherSignalState(m.signalState, inc);
              if (
                merged &&
                (merged.status !== m.signalState?.status ||
                  merged.closedAt !== m.signalState?.closedAt ||
                  merged.activatedAt !== m.signalState?.activatedAt ||
                  merged.hitPrice !== m.signalState?.hitPrice ||
                  merged.verifiedBy !== m.signalState?.verifiedBy ||
                  merged.resultPips !== m.signalState?.resultPips)
              ) {
                changed = true;
                return { ...m, signalState: merged };
              }
              return m;
            });
            if (changed) {
              saveCachedMessages(activeChannelRef.current, next);
              return next;
            }
            return prev;
          });
        },
        onDeleteMessages: (deletedKeys) => {
          const deletedSet = new Set(deletedKeys);
          if (deletedSet.size === 0) return;
          setMessages((prev) => {
            const next = filterOutDeletedMessages(prev, deletedSet);
            if (next.length !== prev.length) {
              saveCachedMessages(activeChannelRef.current, next);
              communityUnreadTracker.updateRoomMessages(
                activeChannelRef.current,
                activeCommunityTabRef.current,
                next,
                isActiveRef.current && isAtBottomRef.current
              );
            }
            return next;
          });
          setSignalStates((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const dk of deletedKeys) {
              if (dk in next) {
                delete next[dk];
                changed = true;
              }
            }
            if (changed) {
              saveSignalLifecycleMap(next);
              return next;
            }
            return prev;
          });
        },
        onSendFailed: (failedClientMsgId, errMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMsgId === failedClientMsgId
                ? { ...m, pending: false, sendFailed: true }
                : m
            )
          );
          setErrorBanner(errMsg || 'Sebagian pesan gagal terkirim. Ketuk Kirim ulang pada pesan.');
        },
        onError: (errMsg) => {
          if (errMsg) setErrorBanner(errMsg);
        },
      }
    );

    sessionRef.current = session;
    requestAnimationFrame(() => scrollToBottom(false));

    return () => {
      session.close();
      if (sessionRef.current === session) {
        sessionRef.current = null;
      }
    };
  }, [activeChannelId, scrollToBottom, syncRoomFromServer]);

  // Background WebSocket listener & sync for the inactive sub-tab (Publik <-> Pengumuman)
  useEffect(() => {
    if (!secondaryChannelId || secondaryChannelId === activeChannelId) return;
    const secondaryTab: CommunityTabMode =
      secondaryChannelId === ANNOUNCEMENTS_CHANNEL_ID ? 'announcements' : 'public';

    void syncSecondaryRoomFromServer(secondaryChannelId);

    const bgSession = communityChatService.connectRoom(
      secondaryChannelId,
      {
        onConnected: () => {
          void syncSecondaryRoomFromServer(secondaryChannelId);
        },
        onMessage: (incomingMsg) => {
          if (secondaryChannelId === ANNOUNCEMENTS_CHANNEL_ID && !isAllowedAnnouncementRoomMessage(incomingMsg)) {
            return;
          }
          const mySenderId = currentUserIdRef.current;
          if (!incomingMsg.pending && (!mySenderId || incomingMsg.senderId !== mySenderId)) {
            void notificationService.notifyIncomingCommunityMessage(incomingMsg);
          }
          const deletedSet = new Set(loadDeletedMessageKeys(secondaryChannelId));
          const prevCached = filterOutDeletedMessages(loadCachedMessages(secondaryChannelId), deletedSet);
          const merged = mergeChatMessages(prevCached, [incomingMsg], true);
          const cleanMerged =
            secondaryChannelId === ANNOUNCEMENTS_CHANNEL_ID
              ? merged.filter(isAllowedAnnouncementRoomMessage)
              : merged;
          saveCachedMessages(secondaryChannelId, cleanMerged);
          communityUnreadTracker.updateRoomMessages(secondaryChannelId, secondaryTab, cleanMerged, false);
        },
        onDeleteMessages: (deletedKeys) => {
          const deletedSet = new Set(deletedKeys);
          if (deletedSet.size === 0) return;
          const prevCached = loadCachedMessages(secondaryChannelId);
          const next = filterOutDeletedMessages(prevCached, deletedSet);
          saveCachedMessages(secondaryChannelId, next);
          communityUnreadTracker.updateRoomMessages(secondaryChannelId, secondaryTab, next, false);
        },
      }
    );

    secondarySessionRef.current = bgSession;
    return () => {
      bgSession.close();
      if (secondarySessionRef.current === bgSession) {
        secondarySessionRef.current = null;
      }
    };
  }, [
    secondaryChannelId,
    activeChannelId,
    syncSecondaryRoomFromServer,
  ]);

  // Keep both Community rooms synced periodically (15s) even while user is on another app tab
  useEffect(() => {
    void syncRoomFromServer(activeChannelId);
    if (secondaryChannelId && secondaryChannelId !== activeChannelId) {
      void syncSecondaryRoomFromServer(secondaryChannelId);
    }
    const syncBoth = () => {
      void syncRoomFromServer(activeChannelRef.current);
      const sec = secondaryChannelRef.current;
      if (sec && sec !== activeChannelRef.current) {
        void syncSecondaryRoomFromServer(sec);
      }
    };
    const timer = setInterval(syncBoth, isActive ? 5_000 : 15_000);
    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        syncBoth();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleVisibilityOrOnline);
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    }
    return () => {
      clearInterval(timer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleVisibilityOrOnline);
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      }
    };
  }, [isActive, activeChannelId, secondaryChannelId, syncRoomFromServer, syncSecondaryRoomFromServer]);

  // Keep feed anchored cleanly at top (newest posts first) when user opens/views feed
  useEffect(() => {
    if (isActive && isAtBottomRef.current) {
      const el = scrollContainerRef.current;
      if (el && el.scrollTop < 120 && activeCommunityTabRef.current !== 'announcements') {
        markActiveChannelRead();
      }
    }
  }, [messages.length, isActive, markActiveChannelRead]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    setErrorBanner(null);
    lastCandleCheckAtRef.current = {};
    sessionRef.current?.reconnect();
    secondarySessionRef.current?.reconnect();
    try {
      await Promise.all([
        syncRoomFromServer(activeChannelRef.current),
        secondaryChannelRef.current && secondaryChannelRef.current !== activeChannelRef.current
          ? syncSecondaryRoomFromServer(secondaryChannelRef.current)
          : Promise.resolve(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [syncRoomFromServer, syncSecondaryRoomFromServer]);

  const handleReplyTo = useCallback((msg: ChatMessageItem) => {
    setReplyTarget({
      id: msg.clientMsgId || msg.id,
      sender: msg.isAdmin ? 'Admin' : msg.sender,
      ...(msg.isAdmin ? { senderIsAdmin: true } : {}),
      text: buildReplySnippet(msg),
    });
    inputRef.current?.focus();
  }, []);

  const filteredSignalPairs = useMemo(() => {
    const query = signalPairSearch.toLowerCase().trim();
    if (!query) return ALL_SYMBOLS;
    return ALL_SYMBOLS.filter(
      (sym) =>
        sym.name.toLowerCase().includes(query) ||
        sym.code.toLowerCase().includes(query) ||
        sym.nameId.toLowerCase().includes(query) ||
        (sym.description && sym.description.toLowerCase().includes(query))
    );
  }, [signalPairSearch]);

  const handleToggleSignalUnit = useCallback(
    (field: 'sl' | 'tp') => {
      const parseNum = (v: string) => {
        const normalized = v.replace(',', '.').trim();
        if (!normalized) return NaN;
        return Number(normalized);
      };
      const entry = parseNum(signalEntryInput);
      const pipSize = getSignalPipSize(
        signalSymbol.code,
        signalSymbol.id,
        Number.isFinite(entry) && entry > 0 ? entry : undefined
      );
      const pipDecs = pipSize < 1 ? Math.max(0, Math.round(-Math.log10(pipSize))) : 0;
      const pricePrecision = Math.max(0, Math.min(8, Math.max(signalSymbol.decimals, pipDecs + 1)));

      if (field === 'sl') {
        const nextUnit = signalSlUnit === 'price' ? 'pips' : 'price';
        const curVal = parseNum(signalSlInput);
        if (Number.isFinite(entry) && entry > 0 && Number.isFinite(curVal) && curVal > 0) {
          if (nextUnit === 'pips') {
            const convertedPips = Number((Math.abs(entry - curVal) / pipSize).toFixed(1));
            if (convertedPips > 0) setSignalSlInput(String(convertedPips));
          } else {
            const convertedPrice =
              signalSide === 'BUY' ? entry - curVal * pipSize : entry + curVal * pipSize;
            if (convertedPrice > 0) {
              setSignalSlInput(formatSignalPrice(convertedPrice, pricePrecision));
            }
          }
        }
        setSignalSlUnit(nextUnit);
      } else {
        const nextUnit = signalTpUnit === 'price' ? 'pips' : 'price';
        const curVal = parseNum(signalTpInput);
        if (Number.isFinite(entry) && entry > 0 && Number.isFinite(curVal) && curVal > 0) {
          if (nextUnit === 'pips') {
            const convertedPips = Number((Math.abs(curVal - entry) / pipSize).toFixed(1));
            if (convertedPips > 0) setSignalTpInput(String(convertedPips));
          } else {
            const convertedPrice =
              signalSide === 'BUY' ? entry + curVal * pipSize : entry - curVal * pipSize;
            if (convertedPrice > 0) {
              setSignalTpInput(formatSignalPrice(convertedPrice, pricePrecision));
            }
          }
        }
        setSignalTpUnit(nextUnit);
      }
    },
    [
      signalEntryInput,
      signalSlInput,
      signalTpInput,
      signalSlUnit,
      signalTpUnit,
      signalSide,
      signalSymbol.code,
      signalSymbol.id,
      signalSymbol.decimals,
    ]
  );

  const parsedSignalDraft = useMemo(() => {
    const parseNum = (v: string) => {
      const normalized = v.replace(',', '.').trim();
      if (!normalized) return NaN;
      return Number(normalized);
    };
    const entry = parseNum(signalEntryInput);
    const rawSl = parseNum(signalSlInput);
    const rawTp = parseNum(signalTpInput);
    const hasAllRaw =
      Number.isFinite(entry) &&
      entry > 0 &&
      Number.isFinite(rawSl) &&
      rawSl > 0 &&
      Number.isFinite(rawTp) &&
      rawTp > 0;

    if (!hasAllRaw) {
      return {
        valid: false,
        isError: false,
        entry,
        sl: NaN,
        tp: NaN,
        slPips: 0,
        tpPips: 0,
      };
    }

    const pipSize = getSignalPipSize(signalSymbol.code, signalSymbol.id, entry);
    const pipDecs = pipSize < 1 ? Math.max(0, Math.round(-Math.log10(pipSize))) : 0;
    const pricePrecision = Math.max(0, Math.min(8, Math.max(signalSymbol.decimals, pipDecs + 1)));

    const sl =
      signalSlUnit === 'pips'
        ? Number(
            (signalSide === 'BUY' ? entry - rawSl * pipSize : entry + rawSl * pipSize).toFixed(
              pricePrecision
            )
          )
        : rawSl;

    const tp =
      signalTpUnit === 'pips'
        ? Number(
            (signalSide === 'BUY' ? entry + rawTp * pipSize : entry - rawTp * pipSize).toFixed(
              pricePrecision
            )
          )
        : rawTp;

    if (!Number.isFinite(sl) || sl <= 0 || !Number.isFinite(tp) || tp <= 0) {
      return {
        valid: false,
        isError: true,
        entry,
        sl,
        tp,
        slPips: 0,
        tpPips: 0,
      };
    }

    if (signalSide === 'BUY' && (sl >= entry || tp <= entry)) {
      return {
        valid: false,
        isError: true,
        entry,
        sl,
        tp,
        slPips: 0,
        tpPips: 0,
      };
    }
    if (signalSide === 'SELL' && (sl <= entry || tp >= entry)) {
      return {
        valid: false,
        isError: true,
        entry,
        sl,
        tp,
        slPips: 0,
        tpPips: 0,
      };
    }

    const slPips = Number((Math.abs(entry - sl) / pipSize).toFixed(1));
    const tpPips = Number((Math.abs(tp - entry) / pipSize).toFixed(1));

    return {
      valid: true,
      isError: false,
      entry,
      sl,
      tp,
      slPips,
      tpPips,
    };
  }, [
    signalEntryInput,
    signalSlInput,
    signalTpInput,
    signalSlUnit,
    signalTpUnit,
    signalSide,
    signalSymbol.code,
    signalSymbol.id,
    signalSymbol.decimals,
  ]);

  const dispatchMessage = useCallback(
    (payload: {
      text: string;
      imageDataUrl?: string;
      signal?: ChatSignalPayload;
      signalState?: SignalLifecycleState;
      signalResult?: ChatSignalResultPayload;
    }) => {
      if (!isAuthenticated || !currentUserId) {
        setErrorBanner('Sesi akun belum aktif. Silakan muat ulang atau masuk kembali.');
        void refreshAuth();
        return;
      }
      if (activeCommunityTabRef.current === 'announcements' && !isStaff) {
        setErrorBanner('Hanya Admin yang dapat mengirim pesan di saluran Pengumuman.');
        return;
      }
      const clientMsgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const currentReply = replyTarget || undefined;
      const baselineQuote = payload.signal
        ? getSynchronizedLiveSnapshot(payload.signal.symbolId, payload.signal.symbolCode)
        : null;
      const rawNowMs = Date.now() + serverClockOffsetRef.current;
      const parsedBaselineTs = baselineQuote?.quoteTs
        ? parseQuoteTimestampMs(baselineQuote.quoteTs)
        : undefined;
      const safeBaselineTs =
        typeof parsedBaselineTs === 'number' && parsedBaselineTs > 0
          ? Math.min(parsedBaselineTs + 1, rawNowMs + 5_000)
          : 0;
      const utcNowMs = Math.max(rawNowMs, safeBaselineTs);
      const createdAt = new Date(utcNowMs).toISOString();

      const normalizedSignal = payload.signal
        ? { ...payload.signal, initialStatus: 'pending' as const }
        : undefined;
      const resolvedSignalState: SignalLifecycleState | undefined = normalizedSignal
        ? { status: 'pending' }
        : payload.signalState;

      const optimistic: ChatMessageItem = {
        id: clientMsgId,
        room: activeChannelRef.current,
        createdAt,
        sender: currentDisplayName || 'Trader',
        senderId: currentUserId,
        ...(isStaff ? { isAdmin: true } : {}),
        text: payload.text,
        imageDataUrl: payload.imageDataUrl,
        signal: normalizedSignal,
        signalState: resolvedSignalState,
        signalResult: payload.signalResult,
        clientMsgId,
        replyTo: currentReply,
        pending: true,
      };

      setComposerText('');
      setPendingImage(null);
      setReplyTarget(null);
      setErrorBanner(null);

      const signalKey = normalizedSignal ? getSignalMessageKey(optimistic) : '';
      if (normalizedSignal && resolvedSignalState) {
        signalBaselineRef.current[signalKey] = {
          quoteTs: baselineQuote?.quoteTs,
          price: baselineQuote?.price,
          createdMs: utcNowMs,
        };
        if (baselineQuote && baselineQuote.price > 0) {
          prevSignalPriceRef.current[signalKey] = baselineQuote.price;
          lastEvaluatedPriceRef.current[signalKey] = baselineQuote.price;
        }
        if (baselineQuote?.quoteTs && baselineQuote.quoteTs > 0) {
          lastEvaluatedTickTsRef.current[signalKey] = baselineQuote.quoteTs;
        }
        lastBroadcastRankRef.current[signalKey] = 0;
        setSignalStates((prev) => {
          const next = {
            ...prev,
            [signalKey]: resolvedSignalState,
          };
          saveSignalLifecycleMap(next);
          return next;
        });
      }

      setMessages((prev) => {
        const next = mergeChatMessages(prev, [optimistic]);
        saveCachedMessages(activeChannelRef.current, next);
        return next;
      });
      isAtBottomRef.current = true;

      try {
        sessionRef.current?.sendMessage({
          text: payload.text,
          imageDataUrl: payload.imageDataUrl,
          signal: normalizedSignal,
          signalState: resolvedSignalState,
          signalResult: payload.signalResult,
          createdAt,
          clientMsgId,
          replyTo: currentReply,
          onPersisted: (res) => {
            if (res.error) {
              setErrorBanner(res.error);
              setMessages((prev) =>
                prev.map((m) =>
                  m.clientMsgId === clientMsgId
                    ? { ...m, pending: false, sendFailed: true }
                    : m
                )
              );
              if (res.statusCode === 401) void refreshAuth();
              return;
            }
            if (typeof res.serverTimeMs === 'number' && Number.isFinite(res.serverTimeMs)) {
              serverClockOffsetRef.current = res.serverTimeMs - Date.now();
            }
            if (res.message && signalKey && signalBaselineRef.current[signalKey]) {
              const srvCreatedMs = Date.parse(res.message.createdAt);
              if (Number.isFinite(srvCreatedMs) && srvCreatedMs > 0) {
                signalBaselineRef.current[signalKey].createdMs = Math.max(
                  signalBaselineRef.current[signalKey].createdMs,
                  srvCreatedMs
                );
              }
            }
          },
        });
      } catch (err: any) {
        setErrorBanner(err?.message || 'Pesan gagal terkirim. Coba lagi.');
        setMessages((prev) => prev.filter((m) => m.clientMsgId !== clientMsgId));
        setComposerText(payload.text);
        if (payload.imageDataUrl) setPendingImage(payload.imageDataUrl);
        if (currentReply) setReplyTarget(currentReply);
      }
    },
    [replyTarget, isAuthenticated, isStaff, currentUserId, currentDisplayName, refreshAuth, getSynchronizedLiveSnapshot]
  );

  const handleRetryFailedMessage = useCallback(
    (msg: ChatMessageItem) => {
      if (!isAuthenticated || !currentUserId) {
        setErrorBanner('Sesi akun belum aktif. Silakan muat ulang atau masuk kembali.');
        void refreshAuth();
        return;
      }
      const cid = msg.clientMsgId || `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setErrorBanner(null);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id || (msg.clientMsgId && m.clientMsgId === msg.clientMsgId)
            ? {
                ...m,
                clientMsgId: cid,
                pending: true,
                sendFailed: false,
              }
            : m
        )
      );
      sessionRef.current?.sendMessage({
        text: msg.text,
        imageDataUrl: msg.imageDataUrl,
        signal: msg.signal,
        signalState: msg.signalState,
        signalResult: msg.signalResult,
        createdAt: msg.createdAt,
        clientMsgId: cid,
        replyTo: msg.replyTo,
        threadRootId: msg.threadRootId,
        onPersisted: (res) => {
          if (res.error) {
            setErrorBanner(res.error);
            setMessages((prev) =>
              prev.map((m) =>
                m.clientMsgId === cid
                  ? { ...m, pending: false, sendFailed: true }
                  : m
              )
            );
            if (res.statusCode === 401) void refreshAuth();
          }
        },
      });
    },
    [isAuthenticated, currentUserId, refreshAuth]
  );

  const handleDeleteMessage = useCallback((msg: ChatMessageItem) => {
    const keys = getMessageMatchKeys(msg);
    if (keys.length === 0) return;
    const keySet = new Set(keys);

    addDeletedMessageKeys(activeChannelRef.current, keys);
    setConfirmDeleteMsgId(null);

    setMessages((prev) => {
      const next = filterOutDeletedMessages(prev, keySet);
      saveCachedMessages(activeChannelRef.current, next);
      return next;
    });

    if (msg.signal) {
      for (const k of keys) {
        delete signalBaselineRef.current[k];
        delete lastEvaluatedTickTsRef.current[k];
        delete lastEvaluatedPriceRef.current[k];
        delete prevSignalPriceRef.current[k];
        delete activatedTickAtRef.current[k];
        delete lastBroadcastRankRef.current[k];
        inFlightTransitionsRef.current.delete(k);
      }
      setSignalStates((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const k of keys) {
          if (k in next) {
            delete next[k];
            changed = true;
          }
        }
        if (changed) {
          saveSignalLifecycleMap(next);
          return next;
        }
        return prev;
      });
    }

    setReplyTarget((prev) => {
      if (!prev) return prev;
      const rid = String(prev.id);
      if (rid === String(msg.id) || (msg.clientMsgId && rid === String(msg.clientMsgId))) {
        return null;
      }
      return prev;
    });

    void sessionRef.current?.deleteMessages(keys).then((res) => {
      if (res && !res.ok && res.error) {
        setErrorBanner(res.error);
      }
    });
  }, []);

  const handleClearAllMessages = useCallback(() => {
    if (!isStaff) return;
    const allKeys: string[] = [];
    for (const m of messagesRef.current) {
      allKeys.push(...getMessageMatchKeys(m));
    }
    const uniqueKeys = Array.from(new Set(allKeys));
    if (uniqueKeys.length > 0) {
      addDeletedMessageKeys(activeChannelRef.current, uniqueKeys);
    }
    signalBaselineRef.current = {};
    lastEvaluatedTickTsRef.current = {};
    lastEvaluatedPriceRef.current = {};
    prevSignalPriceRef.current = {};
    activatedTickAtRef.current = {};
    lastBroadcastRankRef.current = {};
    inFlightTransitionsRef.current.clear();
    setConfirmClearAll(false);
    setConfirmDeleteMsgId(null);
    setReplyTarget(null);
    setMessages([]);
    saveCachedMessages(activeChannelRef.current, []);
    setSignalStates({});
    saveSignalLifecycleMap({});
    void sessionRef.current?.deleteMessages(uniqueKeys, true).then((res) => {
      if (res && !res.ok && res.error) {
        setErrorBanner(res.error);
        void syncRoomFromServer(activeChannelRef.current);
      }
    });
  }, [isStaff, syncRoomFromServer]);

  useEffect(() => {
    return () => {
      onComposerFocusChange?.(false);
    };
  }, [onComposerFocusChange]);

  useEffect(() => {
    if (!lightboxImage) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxImage(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [lightboxImage]);

  // Structure announcements vs inline dropdown comments when on Pengumuman tab
  const announcementStructure = useMemo(() => {
    const commentsByRootKey = new Map<string, ChatMessageItem[]>();
    if (activeCommunityTab !== 'announcements') {
      return {
        topLevelMessages: messages,
        commentsByRootKey,
        idToRootKey: new Map<string, string>(),
      };
    }

    const rootAnnouncements: ChatMessageItem[] = [];
    const idToRootKey = new Map<string, string>();
    const pendingOrphans: ChatMessageItem[] = [];

    for (const msg of messages) {
      const hasExplicitThread = Boolean(msg.threadRootId && msg.threadRootId.trim());
      const replyId = msg.replyTo?.id !== undefined ? String(msg.replyTo.id).trim() : '';
      const isTopLevelAdminPost =
        msg.isAdmin === true && !hasExplicitThread && (!replyId || !idToRootKey.has(replyId));

      if (isTopLevelAdminPost) {
        const rootKey = getAnnouncementRootKey(msg);
        rootAnnouncements.push(msg);
        idToRootKey.set(String(msg.id), rootKey);
        if (msg.clientMsgId) idToRootKey.set(String(msg.clientMsgId), rootKey);
        commentsByRootKey.set(rootKey, commentsByRootKey.get(rootKey) || []);
      } else {
        pendingOrphans.push(msg);
      }
    }

    // Resolve comments (including nested replies to other comments) onto their root announcement
    let remaining = pendingOrphans;
    for (let pass = 0; pass < 3 && remaining.length > 0; pass += 1) {
      const nextRemaining: ChatMessageItem[] = [];
      for (const msg of remaining) {
        const explicitThread = (msg.threadRootId || '').trim();
        const replyId = msg.replyTo?.id !== undefined ? String(msg.replyTo.id).trim() : '';
        const resolvedRoot =
          (explicitThread ? idToRootKey.get(explicitThread) || (commentsByRootKey.has(explicitThread) ? explicitThread : '') : '') ||
          (replyId ? idToRootKey.get(replyId) || '' : '');

        if (resolvedRoot) {
          idToRootKey.set(String(msg.id), resolvedRoot);
          if (msg.clientMsgId) idToRootKey.set(String(msg.clientMsgId), resolvedRoot);
          const list = commentsByRootKey.get(resolvedRoot) || [];
          list.push(msg);
          commentsByRootKey.set(resolvedRoot, list);
        } else {
          nextRemaining.push(msg);
        }
      }
      remaining = nextRemaining;
    }

    for (const [k, list] of commentsByRootKey.entries()) {
      if (list.length > 1) {
        list.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        commentsByRootKey.set(k, list);
      }
    }

    return {
      topLevelMessages: rootAnnouncements,
      commentsByRootKey,
      idToRootKey,
    };
  }, [messages, activeCommunityTab]);

  // Group messages with date labels
  const messagesWithDates = useMemo(() => {
    const items: Array<
      | { type: 'date'; label: string; key: string }
      | { type: 'msg'; msg: ChatMessageItem; key: string }
    > = [];
    let lastDateLabel = '';
    for (const msg of announcementStructure.topLevelMessages) {
      const dateLabel = formatDateDivider(msg.createdAt);
      if (dateLabel && dateLabel !== lastDateLabel) {
        items.push({ type: 'date', label: dateLabel, key: `date_${dateLabel}_${msg.id}` });
        lastDateLabel = dateLabel;
      }
      items.push({ type: 'msg', msg, key: `msg_${msg.clientMsgId || msg.id}` });
    }
    return items;
  }, [announcementStructure.topLevelMessages]);

  const renderSignalResultCard = (msg: ChatMessageItem) => {
    const res = msg.signalResult!;
    const isTp = res.status === 'tp';
    const pipMeta = getSignalPipMeta(res.symbolCode, res.symbolId, res.entry);
    const pipsText = `${res.resultPips >= 0 ? '+' : '-'}${formatPipsCount(
      res.resultPips,
      res.resultPips % 1 !== 0 ? 1 : 0
    )} ${pipMeta.pipLabel}`;
    const targetOrClose =
      typeof res.closePrice === 'number' && res.closePrice > 0
        ? res.closePrice
        : isTp
          ? res.tp
          : res.sl;

    return (
      <div className="mt-1.5 rounded-xl fintech-card text-[#131722] dark:text-[#e5e5e5] overflow-hidden">
        <div
          className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${
            isTp
              ? 'bg-[#e9efe2] border-[#c6d5be] dark:bg-[#1a241e] dark:border-[#2a3b30]'
              : 'bg-[#f5f5f5] border-[#e5e5e5] dark:bg-[#2a2e39] dark:border-[#363a45]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-mono-num font-black uppercase tracking-tight text-[#131722] dark:text-[#e5e5e5] truncate">
              HASIL SINYAL · {res.symbolCode} {res.side}
            </span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-md border text-[10.5px] font-mono-num font-black uppercase shrink-0 ${
              isTp
                ? 'bg-[#ffffff] text-[#059669] border-[#c6d5be] dark:bg-[#131722] dark:text-[#34d399] dark:border-[#2a3b30]'
                : 'bg-[#ffffff] text-[#dc2626] border-[#e5e5e5] dark:bg-[#131722] dark:text-[#f87171] dark:border-[#363a45]'
            }`}
          >
            {isTp ? `TP ✅ ${pipsText}` : `SL ❌ ${pipsText}`}
          </span>
        </div>

        <div className="grid grid-cols-3 divide-x divide-[#131722]/10 dark:divide-[#d4d4d4]/10 bg-[#f0f0f0]/70 dark:bg-[#d4d4d4]/[0.03]">
          <div className="min-w-0 px-2.5 py-2">
            <span className="block text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
              ENTRY
            </span>
            <span className="block mt-0.5 text-[12px] font-black font-mono-num truncate">
              {formatSignalPrice(res.entry, res.decimals)}
            </span>
          </div>
          <div className="min-w-0 px-2.5 py-2">
            <span className="block text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
              {isTp ? 'TAKE PROFIT' : 'STOP LOSS'}
            </span>
            <span
              className={`block mt-0.5 text-[12px] font-black font-mono-num truncate ${
                isTp ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
              }`}
            >
              {formatSignalPrice(targetOrClose, res.decimals)}
            </span>
          </div>
          <div className="min-w-0 px-2.5 py-2">
            <span className="block text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
              HASIL
            </span>
            <span
              className={`block mt-0.5 text-[12px] font-black font-mono-num truncate ${
                isTp ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
              }`}
            >
              {pipsText}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderSignalCard = (msg: ChatMessageItem) => {
    const sig = msg.signal!;
    const stateKey = getSignalMessageKey(msg);
    const tracked: SignalLifecycleState =
      pickHigherSignalState(signalStates[stateKey], msg.signalState) || {
        status: 'pending',
      };

    const { pipSize, pipLabel } = getSignalPipMeta(sig.symbolCode, sig.symbolId, sig.entry);
    const liveMarketPrice = getLiveQuoteForSymbol(sig.symbolId, sig.symbolCode);

    let floatingPips: number | null = null;
    if (tracked.status === 'running' && typeof liveMarketPrice === 'number' && liveMarketPrice > 0) {
      const rawDiff =
        sig.side === 'BUY' ? liveMarketPrice - sig.entry : sig.entry - liveMarketPrice;
      floatingPips = Number((rawDiff / pipSize).toFixed(1));
    }

    const computedSlPips = Number((Math.abs(sig.entry - sig.sl) / pipSize).toFixed(1));
    const computedTpPips = Number((Math.abs(sig.tp - sig.entry) / pipSize).toFixed(1));
    const slDisplay = formatPipsCount(computedSlPips, computedSlPips % 1 !== 0 ? 1 : 0);
    const tpDisplay = formatPipsCount(computedTpPips, computedTpPips % 1 !== 0 ? 1 : 0);

    return (
      <div className="mt-1.5 rounded-xl fintech-card text-[#131722] dark:text-[#e5e5e5] overflow-hidden">
        {/* Card Header: Pair + BUY/SELL + SL/TP pips */}
        <div className="px-3 py-2.5 bg-[#f0f0f0]/70 dark:bg-[#d4d4d4]/[0.04] border-b border-[#131722]/10 dark:border-[#d4d4d4]/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-mono-num font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase">
              {sig.symbolCode}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono-num font-black uppercase tracking-wider ${
                sig.side === 'BUY'
                  ? 'fintech-badge-green'
                  : 'fintech-badge-red'
              }`}
            >
              {sig.side}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
            <span>
              SL {slDisplay} {pipLabel} · TP {tpDisplay} {pipLabel}
            </span>
            {typeof liveMarketPrice === 'number' && liveMarketPrice > 0 && (
              <span className="inline-flex items-center gap-1 ml-auto">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                  Live:
                </span>
                <span className="font-bold text-[#131722] dark:text-[#e5e5e5]">
                  {liveMarketPrice.toFixed(Math.max(0, Math.min(6, sig.decimals)))}
                </span>
              </span>
            )}
          </div>
        </div>

        {/* 3-Column Symmetrical Entry / Stop Loss / Take Profit Grid */}
        <div className="grid grid-cols-3 divide-x divide-[#131722]/10 dark:divide-[#d4d4d4]/10 border-b border-[#131722]/10 dark:border-[#d4d4d4]/10 bg-[#f0f0f0] dark:bg-black/20">
          <div className="min-w-0 px-2.5 py-2">
            <span className="block text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
              ENTRY
            </span>
            <span className="block mt-0.5 text-[12.5px] font-black font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
              {formatSignalPrice(sig.entry, sig.decimals)}
            </span>
          </div>
          <div className="min-w-0 px-2.5 py-2">
            <span className="block text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
              STOP LOSS
            </span>
            <span className="block mt-0.5 text-[12.5px] font-black font-mono-num text-[#dc2626] dark:text-[#f87171] truncate">
              {formatSignalPrice(sig.sl, sig.decimals)}
            </span>
          </div>
          <div className="min-w-0 px-2.5 py-2">
            <span className="block text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
              TAKE PROFIT
            </span>
            <span className="block mt-0.5 text-[12.5px] font-black font-mono-num text-[#059669] dark:text-[#34d399] truncate">
              {formatSignalPrice(sig.tp, sig.decimals)}
            </span>
          </div>
        </div>

        {/* Live Status Footer */}
        <div className="px-3 py-2 bg-[#f0f0f0]/60 dark:bg-[#d4d4d4]/[0.03] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center flex-wrap gap-2">
            {tracked.status === 'pending' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md fintech-badge-amber text-[11px] font-extrabold uppercase tracking-tight">
                Menunggu entry
              </span>
            )}

            {tracked.status === 'running' && (
              <>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#e5e5e5] bg-[#ffffff] text-[#ea580c] dark:bg-[#1e222d] dark:border-[#2a2e39] dark:text-[#fb923c] text-[11px] font-extrabold uppercase tracking-tight">
                  Berjalan
                </span>
                <span className="text-[11px] font-mono-num font-medium text-[#737373] dark:text-[#8a8a8a]">
                  sejak {formatRelativeElapsed(tracked.activatedAt || msg.createdAt, nowTick + serverClockOffsetRef.current)}
                </span>
              </>
            )}

            {tracked.status === 'tp' && (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md fintech-badge-green text-[11px] font-extrabold">
                  <span>TP ✅</span>
                  <span className="font-mono-num">
                    +{tpDisplay} {pipLabel}
                  </span>
                </span>
                <span className="text-[11px] font-mono-num font-medium text-[#737373] dark:text-[#8a8a8a]">
                  {formatRelativeElapsed(tracked.closedAt || msg.createdAt, nowTick + serverClockOffsetRef.current)}
                </span>
              </>
            )}

            {tracked.status === 'sl' && (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md fintech-badge-red text-[11px] font-extrabold">
                  <span>SL ❌</span>
                  <span className="font-mono-num">
                    -{slDisplay} {pipLabel}
                  </span>
                </span>
                <span className="text-[11px] font-mono-num font-medium text-[#737373] dark:text-[#8a8a8a]">
                  {formatRelativeElapsed(tracked.closedAt || msg.createdAt, nowTick + serverClockOffsetRef.current)}
                </span>
              </>
            )}
          </div>

          {tracked.status === 'running' && floatingPips !== null && (
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ml-auto ${
                floatingPips >= 0
                  ? 'fintech-badge-green'
                  : 'fintech-badge-red'
              }`}
            >
              <span className="text-[#525252] dark:text-[#e5e5e5] font-medium">Floating</span>
              <span className="font-black font-mono-num">
                {floatingPips >= 0 ? '+' : '-'}
                {formatPipsCount(floatingPips, 1)} {pipLabel}
              </span>
              <span className="text-[9.5px] font-mono-num font-black tracking-wider uppercase">LIVE</span>
            </span>
          )}
        </div>
      </div>
    );
  };

  const selectedSignalLivePrice =
    getLiveQuoteForSymbol(signalSymbol.id, signalSymbol.code) ??
    (currentSymbol &&
    (currentSymbol.id === signalSymbol.id || currentSymbol.code === signalSymbol.code) &&
    typeof livePrice === 'number' &&
    Number.isFinite(livePrice) &&
    livePrice > 0
      ? livePrice
      : null);
  const selectedSignalUnitLabel = getSignalPipMeta(
    signalSymbol.code,
    signalSymbol.id,
    selectedSignalLivePrice ?? undefined
  ).pipLabel;

  const activeThreadPost = useMemo(() => {
    if (!activeThreadPostId) return null;
    return (
      messages.find(
        (m) => String(m.id) === activeThreadPostId || m.clientMsgId === activeThreadPostId
      ) || null
    );
  }, [activeThreadPostId, messages]);

  const activeThreadParent = useMemo(() => {
    if (!activeThreadPost?.replyTo?.id) return null;
    const rid = String(activeThreadPost.replyTo.id);
    return messages.find((m) => String(m.id) === rid || m.clientMsgId === rid) || null;
  }, [activeThreadPost, messages]);

  const activeThreadReplies = useMemo(() => {
    if (!activeThreadPost) return [];
    const targetKeys = new Set<string>([
      String(activeThreadPost.id),
      ...(activeThreadPost.clientMsgId ? [activeThreadPost.clientMsgId] : []),
    ]);
    return messages
      .filter((m) => {
        if (m.id === activeThreadPost.id) return false;
        if (m.replyTo && targetKeys.has(String(m.replyTo.id))) return true;
        if (m.threadRootId && targetKeys.has(String(m.threadRootId))) return true;
        return false;
      })
      .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
  }, [activeThreadPost, messages]);

  const replyCountsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of messages) {
      if (m.replyTo?.id !== undefined) {
        const key = String(m.replyTo.id);
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return map;
  }, [messages]);

  const xFeedItems = useMemo(() => {
    const isAnnouncements = activeCommunityTab === "announcements";
    let list = messages.filter((m) => {
      if (isAnnouncements) {
        if (!isAllowedAnnouncementRoomMessage(m)) return false;
        return m.isAdmin === true && !m.replyTo && !m.threadRootId;
      }
      return !m.replyTo;
    });
    if (!isAnnouncements && feedFilter === "following") {
      const followSet = new Set(myFollowingIds);
      list = list.filter((m) => m.senderId === currentUserId || followSet.has(m.senderId));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((m) => {
        const hay = `${m.sender} @${buildSocialHandle(m.sender)} ${m.text} ${m.signal?.symbolCode || ""}`.toLowerCase();
        return hay.includes(q);
      });
    }
    return [...list].sort((a, b) => {
      const aPin =
        pinnedPostId && (String(a.id) === pinnedPostId || a.clientMsgId === pinnedPostId) ? 1 : 0;
      const bPin =
        pinnedPostId && (String(b.id) === pinnedPostId || b.clientMsgId === pinnedPostId) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
    });
  }, [messages, activeCommunityTab, feedFilter, myFollowingIds, currentUserId, searchQuery, pinnedPostId]);

  const toQuotedRef = useCallback(
    (msg: ChatMessageItem): QuotedPostRef => ({
      id: String(msg.id),
      room: msg.room || activeChannelRef.current,
      senderId: msg.senderId,
      sender: msg.sender,
      senderHandle: buildSocialHandle(msg.sender),
      senderAvatarUrl: msg.senderId === currentUserId ? user?.avatarUrl || msg.avatarUrl : msg.avatarUrl,
      ...(msg.isAdmin ? { senderIsAdmin: true } : {}),
      text: msg.text,
      ...(msg.imageDataUrl ? { imageDataUrl: msg.imageDataUrl } : {}),
      createdAt: msg.createdAt,
      ...(msg.signal ? { signal: msg.signal } : {}),
    }),
    [currentUserId, user?.avatarUrl]
  );

  const handleComposerSubmit = useCallback(
    async (payload: { text: string; imageDataUrl?: string; includeSignal?: boolean }): Promise<boolean> => {
      if (!isAuthenticated || !currentUserId) {
        showQuickToast("Masuk ke akun MasterFX untuk mengirim postingan.");
        return false;
      }
      const mode = composerModal?.mode || "post";
      const replyTargetMsg = composerModal?.replyTo;
      const quoted = composerModal?.quotedPost;
      const room = activeChannelRef.current;

      let signalPayload: ChatSignalPayload | undefined;
      let signalStatePayload: SignalLifecycleState | undefined;
      if (payload.includeSignal && parsedSignalDraft.valid) {
        signalPayload = {
          symbolId: signalSymbol.id,
          symbolCode: signalSymbol.code,
          side: signalSide,
          entry: parsedSignalDraft.entry,
          sl: parsedSignalDraft.sl,
          tp: parsedSignalDraft.tp,
          slPips: parsedSignalDraft.slPips,
          tpPips: parsedSignalDraft.tpPips,
          decimals: signalSymbol.decimals,
          initialStatus: "pending",
        };
        signalStatePayload = { status: "pending" };
      }

      const cid = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date(Date.now() + serverClockOffsetRef.current).toISOString();
      const replyToRef: ChatReplyRef | undefined =
        mode === "reply" && replyTargetMsg
          ? {
              id: replyTargetMsg.clientMsgId || replyTargetMsg.id,
              sender: replyTargetMsg.sender,
              ...(replyTargetMsg.isAdmin ? { senderIsAdmin: true } : {}),
              text:
                replyTargetMsg.text.trim().slice(0, 180) ||
                (replyTargetMsg.imageDataUrl ? "[Gambar]" : "[Postingan]"),
            }
          : undefined;
      const rootId =
        mode === "reply" && replyTargetMsg
          ? replyTargetMsg.threadRootId || String(replyTargetMsg.clientMsgId || replyTargetMsg.id)
          : undefined;

      const optimistic: ChatMessageItem = {
        id: cid,
        clientMsgId: cid,
        room,
        createdAt: nowIso,
        sender: currentDisplayName || "Trader",
        senderId: currentUserId,
        avatarUrl: user?.avatarUrl || undefined,
        ...(isStaff ? { isAdmin: true } : {}),
        text: payload.text,
        imageDataUrl: payload.imageDataUrl,
        signal: signalPayload,
        signalState: signalStatePayload,
        replyTo: replyToRef,
        threadRootId: rootId,
        quotedPost: quoted,
        pending: true,
      };
      setMessages((prev) => {
        const next = mergeChatMessages(prev, [optimistic]);
        saveCachedMessages(room, next);
        return next;
      });
      sessionRef.current?.sendMessage({
        text: payload.text,
        imageDataUrl: payload.imageDataUrl,
        signal: signalPayload,
        signalState: signalStatePayload,
        createdAt: nowIso,
        clientMsgId: cid,
        replyTo: replyToRef,
        threadRootId: rootId,
        quotedPost: quoted,
        onPersisted: (res) => {
          if (res.error) {
            setErrorBanner(res.error);
            setMessages((prev) =>
              prev.map((m) =>
                m.clientMsgId === cid ? { ...m, pending: false, sendFailed: true } : m
              )
            );
          } else {
            showQuickToast(
              mode === "reply"
                ? "Balasan dikirim."
                : mode === "quote"
                  ? "Kutipan diposting."
                  : "Postingan diterbitkan."
            );
          }
        },
      });
      if (payload.includeSignal) {
        usedLiveEntryRef.current = false;
        setSignalEntryInput("");
        setSignalSlInput("");
        setSignalTpInput("");
        setSignalPairSearch("");
        setIsSignalPairListOpen(false);
        setIsSignalComposerOpen(false);
      }
      return true;
    },
    [
      isAuthenticated,
      currentUserId,
      composerModal,
      parsedSignalDraft,
      signalSymbol,
      signalSide,
      currentDisplayName,
      user?.avatarUrl,
      isStaff,
      showQuickToast,
    ]
  );

  const handleSubmitInlineReply = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!activeThreadPost || !inlineReplyText.trim() || inlineReplyBusy) return;
      if (!isAuthenticated || !currentUserId) {
        showQuickToast("Masuk untuk membalas.");
        return;
      }
      setInlineReplyBusy(true);
      const room = activeChannelRef.current;
      const cid = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date(Date.now() + serverClockOffsetRef.current).toISOString();
      const text = inlineReplyText.trim();
      const replyToRef: ChatReplyRef = {
        id: activeThreadPost.clientMsgId || activeThreadPost.id,
        sender: activeThreadPost.sender,
        ...(activeThreadPost.isAdmin ? { senderIsAdmin: true } : {}),
        text:
          activeThreadPost.text.trim().slice(0, 180) ||
          (activeThreadPost.imageDataUrl ? "[Gambar]" : "[Postingan]"),
      };
      const rootId =
        activeThreadPost.threadRootId || String(activeThreadPost.clientMsgId || activeThreadPost.id);
      const optimistic: ChatMessageItem = {
        id: cid,
        clientMsgId: cid,
        room,
        createdAt: nowIso,
        sender: currentDisplayName || "Trader",
        senderId: currentUserId,
        avatarUrl: user?.avatarUrl || undefined,
        ...(isStaff ? { isAdmin: true } : {}),
        text,
        replyTo: replyToRef,
        threadRootId: rootId,
        pending: true,
      };
      setInlineReplyText("");
      setMessages((prev) => mergeChatMessages(prev, [optimistic]));
      sessionRef.current?.sendMessage({
        text,
        createdAt: nowIso,
        clientMsgId: cid,
        replyTo: replyToRef,
        threadRootId: rootId,
        onPersisted: (res) => {
          setInlineReplyBusy(false);
          if (res.error) setErrorBanner(res.error);
          else showQuickToast("Balasan dikirim.");
        },
      });
      setTimeout(() => setInlineReplyBusy(false), 600);
    },
    [activeThreadPost, inlineReplyText, inlineReplyBusy, isAuthenticated, currentUserId, currentDisplayName, user?.avatarUrl, isStaff, showQuickToast]
  );

  const handleSharePost = useCallback(
    async (msg: ChatMessageItem) => {
      const url = `${window.location.origin}/?tab=messages&post=${encodeURIComponent(String(msg.id))}`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: `${msg.sender} di MasterFX`,
            text: msg.text.slice(0, 160),
            url,
          });
          return;
        }
      } catch {
        // fallback clipboard
      }
      try {
        await navigator.clipboard.writeText(url);
        showQuickToast("Tautan postingan disalin.");
      } catch {
        showQuickToast("Tidak dapat menyalin tautan.");
      }
    },
    [showQuickToast]
  );

  const canComposeInCurrentView =
    !showDmView &&
    !activeThreadPost &&
    isAuthenticated &&
    (activeCommunityTab !== "announcements" || isStaff);

  const signalBuilderContent = (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setSignalSide("BUY")}
          className={`h-8 rounded-xl text-[11px] font-mono-num font-black uppercase tracking-wider border cursor-pointer transition-colors ${
            signalSide === "BUY"
              ? "bg-emerald-600 text-white border-emerald-600"
              : "fintech-pill-inactive"
          }`}
        >
          BUY
        </button>
        <button
          type="button"
          onClick={() => setSignalSide("SELL")}
          className={`h-8 rounded-xl text-[11px] font-mono-num font-black uppercase tracking-wider border cursor-pointer transition-colors ${
            signalSide === "SELL"
              ? "bg-rose-600 text-white border-rose-600"
              : "fintech-pill-inactive"
          }`}
        >
          SELL
        </button>
      </div>
      <div className="relative">
        <input
          type="text"
          value={isSignalPairListOpen ? signalPairSearch : `${signalSymbol.code} — ${signalSymbol.name}`}
          onFocus={() => {
            setIsSignalPairListOpen(true);
            setSignalPairSearch("");
          }}
          onChange={(e) => setSignalPairSearch(e.target.value)}
          placeholder="Cari pair (XAUUSD, EURUSD...)"
          className="w-full h-9 px-3 rounded-xl fintech-input text-xs font-bold text-[#131722] dark:text-[#e5e5e5] outline-none"
        />
        {isSignalPairListOpen && (
          <div className="mt-1 max-h-40 overflow-y-auto rounded-xl border border-neutral-200 dark:border-[#2e3342] bg-white dark:bg-[#1b1f2b] shadow-lg divide-y divide-neutral-100 dark:divide-[#252a38]">
            {filteredSignalPairs.slice(0, 18).map((sym) => (
              <button
                key={sym.id}
                type="button"
                onClick={() => {
                  setSignalSymbol(sym);
                  setIsSignalPairListOpen(false);
                  setSignalPairSearch("");
                }}
                className="w-full px-3 py-2 flex items-center justify-between text-left text-xs hover:bg-neutral-50 dark:hover:bg-[#252a38] cursor-pointer"
              >
                <span className="font-mono-num font-bold text-[#131722] dark:text-white">{sym.code}</span>
                <span className="text-[11px] text-neutral-500 truncate ml-2">{sym.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="block text-[9.5px] font-mono-num font-bold uppercase text-neutral-500 mb-1">
            ENTRY
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={signalEntryInput}
            onChange={(e) => {
              usedLiveEntryRef.current = false;
              setSignalEntryInput(e.target.value);
            }}
            placeholder={
              selectedSignalLivePrice
                ? formatSignalPrice(selectedSignalLivePrice, signalSymbol.decimals)
                : "0.00"
            }
            className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num font-bold text-[#131722] dark:text-white outline-none"
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[9.5px] font-mono-num font-bold uppercase text-rose-600">SL</label>
            <button
              type="button"
              onClick={() => handleToggleSignalUnit("sl")}
              className="text-[8.5px] font-mono-num font-bold uppercase text-[#ea580c] cursor-pointer"
            >
              {signalSlUnit === "pips" ? selectedSignalUnitLabel : "HARGA"}
            </button>
          </div>
          <input
            type="text"
            inputMode="decimal"
            value={signalSlInput}
            onChange={(e) => setSignalSlInput(e.target.value)}
            placeholder={signalSlUnit === "pips" ? selectedSignalUnitLabel : "SL"}
            className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num font-bold text-[#131722] dark:text-white outline-none"
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[9.5px] font-mono-num font-bold uppercase text-emerald-600">TP</label>
            <button
              type="button"
              onClick={() => handleToggleSignalUnit("tp")}
              className="text-[8.5px] font-mono-num font-bold uppercase text-[#ea580c] cursor-pointer"
            >
              {signalTpUnit === "pips" ? selectedSignalUnitLabel : "HARGA"}
            </button>
          </div>
          <input
            type="text"
            inputMode="decimal"
            value={signalTpInput}
            onChange={(e) => setSignalTpInput(e.target.value)}
            placeholder={signalTpUnit === "pips" ? selectedSignalUnitLabel : "TP"}
            className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num font-bold text-[#131722] dark:text-white outline-none"
          />
        </div>
      </div>
      {selectedSignalLivePrice && (
        <button
          type="button"
          onClick={() => {
            usedLiveEntryRef.current = true;
            setSignalEntryInput(formatSignalPrice(selectedSignalLivePrice, signalSymbol.decimals));
          }}
          className="w-full h-8 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#131722] dark:text-white cursor-pointer"
        >
          Gunakan Harga Live: {formatSignalPrice(selectedSignalLivePrice, signalSymbol.decimals)}
        </button>
      )}
    </div>
  );

  const renderPostNode = (
    msg: ChatMessageItem,
    options?: { showThreadLineAbove?: boolean; showThreadLineBelow?: boolean; isFocused?: boolean }
  ) => {
    const msgIdStr = String(msg.id);
    const isMine = Boolean(currentUserId && msg.senderId === currentUserId);
    const isPinned = Boolean(
      pinnedPostId && (msgIdStr === pinnedPostId || msg.clientMsgId === pinnedPostId)
    );
    const reposter = msg.engagement?.repostedBy?.[0];
    const repostedByLabel = reposter
      ? reposter.userId === currentUserId
        ? "Anda memposting ulang"
        : `${reposter.name} memposting ulang`
      : null;
    const replyCount =
      replyCountsMap.get(msgIdStr) || (msg.clientMsgId ? replyCountsMap.get(msg.clientMsgId) || 0 : 0);

    return (
      <XPostCard
        key={msg.clientMsgId || msgIdStr}
        id={msgIdStr}
        room={msg.room || activeChannelRef.current}
        senderId={msg.senderId}
        senderName={msg.sender}
        senderAvatarUrl={isMine ? user?.avatarUrl || msg.avatarUrl : msg.avatarUrl}
        senderIsAdmin={msg.isAdmin}
        createdAt={msg.createdAt}
        text={msg.text}
        imageDataUrl={msg.imageDataUrl}
        signalNode={
          msg.signal || msg.signalResult ? (
            <>
              {msg.signal && renderSignalCard(msg)}
              {msg.signalResult && renderSignalResultCard(msg)}
            </>
          ) : undefined
        }
        quotedPost={msg.quotedPost}
        replyToSender={msg.replyTo?.sender}
        replyCount={replyCount}
        engagement={msg.engagement}
        repostedByLabel={options?.isFocused ? null : repostedByLabel}
        isPinned={options?.isFocused ? false : isPinned}
        isMine={isMine}
        canDelete={isMine || isStaff}
        canPin={isMine || isStaff}
        isFollowingAuthor={myFollowingIds.includes(msg.senderId)}
        pending={msg.pending}
        sendFailed={msg.sendFailed}
        showThreadLineAbove={options?.showThreadLineAbove}
        showThreadLineBelow={options?.showThreadLineBelow}
        isFocused={options?.isFocused}
        onOpenThread={options?.isFocused ? undefined : () => setActiveThreadPostId(msgIdStr)}
        onOpenProfile={() => {
          if (!msg.senderId) return;
          setProfileModalTarget({
            userId: msg.senderId,
            displayName: msg.sender,
            avatarUrl: isMine ? user?.avatarUrl || msg.avatarUrl : msg.avatarUrl,
            isAdmin: msg.isAdmin,
          });
        }}
        onOpenQuotedPost={(q) => setActiveThreadPostId(q.id)}
        onImageClick={(src) => setLightboxImage(src)}
        onReply={() => setComposerModal({ mode: "reply", replyTo: msg })}
        onToggleRepost={() => void togglePostEngagement("repost", msg)}
        onQuote={() => setComposerModal({ mode: "quote", quotedPost: toQuotedRef(msg) })}
        onToggleLike={() => void togglePostEngagement("like", msg)}
        onToggleBookmark={() => void togglePostEngagement("bookmark", msg)}
        onToggleFollow={() => void handleToggleFollowAuthor(msg.senderId)}
        onTogglePin={() => void handleTogglePinPost(msg)}
        onSendDm={() => {
          if (!msg.senderId || isMine) return;
          setActiveDmPeer({
            id: msg.senderId,
            username: buildSocialHandle(msg.sender),
            fullName: msg.sender,
            role: msg.isAdmin ? "admin" : "user",
            avatarUrl: msg.avatarUrl || null,
            bannerUrl: null,
            bio: null,
            joinedAt: new Date().toISOString(),
            messageCount: 0,
            isVerified: Boolean(msg.isAdmin),
          });
          setShowDmView(true);
          setActiveThreadPostId(null);
        }}
        onShare={() => void handleSharePost(msg)}
        onCopyText={() => void handleCopyPostText(msg.text)}
        onCopyLink={() => void handleSharePost(msg)}
        onDelete={() => handleDeleteMessage(msg)}
        onTagClick={(tag) => {
          setIsSearchOpen(true);
          setSearchQuery(tag);
          setActiveThreadPostId(null);
        }}
      />
    );
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] relative overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]">
      {/* MasterFX Signature Floating Split-Capsule Header with clean fade shield */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 pb-4 bg-gradient-to-b from-white via-white/95 to-transparent dark:from-[#131722] dark:via-[#131722]/95 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-3xl mx-auto w-full flex items-center justify-between gap-2">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule backdrop-blur-md !bg-white/95 dark:!bg-[#131722]/95 flex items-center gap-2.5 min-w-0">
            {activeThreadPost || (showDmView && activeDmPeer) ? (
              <button
                type="button"
                onClick={() => {
                  if (activeThreadPost) setActiveThreadPostId(null);
                  else setActiveDmPeer(null);
                }}
                aria-label="Kembali"
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            ) : (
              <UserAvatar
                src={user?.avatarUrl}
                name={currentDisplayName || "MasterFX"}
                seed={currentUserId || "masterfx"}
                size="sm"
                className="border border-neutral-200/80 dark:border-[#2a2e39]"
              />
            )}
            <div
              className={`min-w-0 text-left ${showDmView && activeDmPeer ? 'cursor-pointer hover:opacity-80' : ''}`}
              onClick={() => {
                if (showDmView && activeDmPeer) {
                  setProfileModalTarget({
                    userId: activeDmPeer.id,
                    displayName: activeDmPeer.fullName,
                    avatarUrl: activeDmPeer.avatarUrl,
                    isAdmin: activeDmPeer.isVerified,
                  });
                }
              }}
            >
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {activeThreadPost
                  ? "UTAS POSTINGAN"
                  : showDmView
                    ? activeDmPeer
                      ? "PESAN PRIBADI"
                      : "KOTAK MASUK"
                    : activeCommunityTab === "announcements"
                      ? "RESMI MASTERFX"
                      : "MASTERFX"}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black tracking-tight uppercase leading-tight truncate text-[#131722] dark:text-white">
                {activeThreadPost
                  ? "Postingan"
                  : showDmView
                    ? activeDmPeer
                      ? activeDmPeer.fullName
                      : "Pesan"
                    : activeCommunityTab === "announcements"
                      ? "Pengumuman"
                      : "Komunitas"}
              </h1>
            </div>
          </div>

          {/* Right Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule backdrop-blur-md !bg-white/95 dark:!bg-[#131722]/95 p-[5px] flex items-center gap-1">
            {!showDmView && !activeThreadPost && (
              <button
                type="button"
                onClick={() => setIsSearchOpen((v) => !v)}
                aria-label="Cari postingan"
                title="Cari postingan atau #tag"
                className={`w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-colors ${
                  isSearchOpen
                    ? "bg-[#ea580c] text-white"
                    : "text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]"
                }`}
              >
                <Search className="w-4 h-4" />
              </button>
            )}
            {!showDmView && !activeThreadPost && isStaff &&
              (confirmClearAll ? (
                <div className="inline-flex items-center gap-1 px-1">
                  <button
                    type="button"
                    onClick={handleClearAllMessages}
                    className="h-7 px-2.5 rounded-full bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="h-7 px-2 rounded-full text-[11px] font-semibold text-neutral-500 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  aria-label="Bersihkan postingan"
                  title="Bersihkan postingan di saluran ini"
                  className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer active:scale-95 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              ))}
            <button
              type="button"
              onClick={() => {
                if (showDmView) setDmRefreshSignal((n) => n + 1);
                else void handleRefresh();
              }}
              disabled={!showDmView && isRefreshing}
              aria-label="Segarkan"
              title="Segarkan"
              className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] cursor-pointer active:scale-95 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${!showDmView && isRefreshing ? "animate-spin text-[#ea580c]" : ""}`} />
            </button>
            <GlobalMenuButton id="btn_messages_hamburger_menu" variant="inner" />
          </div>
        </div>
      </header>

      {showDmView ? (
        <div className="flex-1 min-h-0 flex flex-col pt-[calc(64px+max(8px,env(safe-area-inset-top,8px)))]">
          <div className="shrink-0 max-w-2xl mx-auto w-full border-b border-neutral-200/80 dark:border-[#222631] flex items-center justify-between px-1 select-none">
            {[
              { id: "for-you", label: "Untuk Anda", active: false },
              { id: "following", label: "Mengikuti", active: false },
              { id: "announcements", label: "Pengumuman", active: false },
              { id: "dm", label: "Pesan", active: true },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.id === "dm") return;
                  setShowDmView(false);
                  setActiveThreadPostId(null);
                  if (t.id === "announcements") handleSelectCommunityTab("announcements");
                  else {
                    handleSelectCommunityTab("public");
                    setFeedFilter(t.id === "following" ? "following" : "for-you");
                  }
                }}
                className={`relative flex-auto h-11 px-2 flex items-center justify-center text-[12px] sm:text-[13.5px] whitespace-nowrap transition-colors cursor-pointer ${
                  t.active
                    ? "font-extrabold text-[#131722] dark:text-white"
                    : "font-medium text-neutral-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-[#1a1e29]"
                }`}
              >
                <span>{t.label}</span>
                {t.active && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-10 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                )}
              </button>
            ))}
          </div>
          <DirectMessagePanel
            currentUserId={currentUserId}
            currentUserName={currentDisplayName || "Anda"}
            currentUserAvatar={user?.avatarUrl || null}
            currentUserIsAdmin={isStaff}
            isAuthenticated={isAuthenticated}
            activePeer={activeDmPeer}
            onSelectPeer={setActiveDmPeer}
            onViewProfile={setProfileModalTarget}
            onLightboxImage={setLightboxImage}
            refreshSignal={dmRefreshSignal}
            hideHeader={true}
          />
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 min-h-0 overflow-y-auto pt-[calc(64px+max(8px,env(safe-area-inset-top,8px)))] pb-28"
        >
          <div className="max-w-2xl mx-auto w-full min-h-full">
            <AnimatePresence>
              {errorBanner && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="px-4 py-2 bg-neutral-100/85 dark:bg-white/[0.05] border-b border-neutral-200/80 dark:border-white/10 text-[12px] text-[#ea580c] dark:text-[#fb923c] font-medium flex items-center justify-between gap-2"
                >
                  <span className="truncate">{errorBanner}</span>
                  <button type="button" onClick={() => setErrorBanner(null)} className="cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {activeThreadPost ? (
              <div>
                {activeThreadParent && renderPostNode(activeThreadParent, { showThreadLineBelow: true })}
                {renderPostNode(activeThreadPost, {
                  isFocused: true,
                  showThreadLineAbove: Boolean(activeThreadParent),
                })}

                {isAuthenticated ? (
                  <form
                    onSubmit={handleSubmitInlineReply}
                    className="px-4 py-3 border-b border-neutral-200/80 dark:border-[#222631] flex items-center gap-2.5 bg-white dark:bg-[#131722]"
                  >
                    <UserAvatar
                      src={user?.avatarUrl}
                      name={currentDisplayName || "Trader"}
                      seed={currentUserId}
                      size="md"
                    />
                    <div className="flex-1 min-w-0 flex items-center gap-1.5 pl-3.5 pr-1.5 py-1 rounded-full bg-neutral-100/80 dark:bg-white/[0.05] border border-neutral-200/80 dark:border-white/10 focus-within:border-[#ea580c]/60 transition-colors">
                      <input
                        type="text"
                        value={inlineReplyText}
                        onChange={(e) => setInlineReplyText(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && inlineReplyText.trim()) {
                            e.preventDefault();
                            void handleSubmitInlineReply(e);
                          }
                        }}
                        placeholder={`Balas @${buildSocialHandle(activeThreadPost.sender)}`}
                        className="flex-1 min-w-0 bg-transparent border-0 text-[14px] leading-snug text-[#131722] dark:text-white placeholder:text-neutral-400 focus:outline-none py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => setComposerModal({ mode: "reply", replyTo: activeThreadPost })}
                        title="Lampirkan gambar atau sinyal"
                        aria-label="Lampirkan gambar atau sinyal"
                        className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 hover:text-[#ea580c] dark:hover:text-[#fb923c] hover:bg-neutral-200/60 dark:hover:bg-white/[0.08] cursor-pointer shrink-0 transition-colors"
                      >
                        <ImagePlus className="w-4 h-4" />
                      </button>
                      <button
                        type="submit"
                        disabled={!inlineReplyText.trim() || inlineReplyBusy}
                        className="h-8 px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[12.5px] font-bold disabled:opacity-45 cursor-pointer shrink-0 transition-colors"
                      >
                        Balas
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="px-4 py-3 border-b border-neutral-100 dark:border-[#222631] text-center text-[12.5px] text-neutral-500">
                    Masuk ke akun MasterFX untuk membalas postingan ini.
                  </div>
                )}

                {activeThreadReplies.length === 0 ? (
                  <div className="py-12 px-4 text-center text-[13px] text-neutral-500 dark:text-neutral-400">
                    Belum ada balasan. Jadilah yang pertama berdiskusi!
                  </div>
                ) : (
                  activeThreadReplies.map((rep) => renderPostNode(rep))
                )}
              </div>
            ) : (
              <>
                <div
                  role="tablist"
                  aria-label="Saluran Komunitas"
                  className="border-b border-neutral-200/80 dark:border-[#222631] flex items-center justify-between px-1 select-none bg-white dark:bg-[#131722]"
                >
                  <button
                    id="btn_community_tab_public"
                    type="button"
                    role="tab"
                    aria-selected={activeCommunityTab === "public" && feedFilter === "for-you"}
                    onClick={() => {
                      handleSelectCommunityTab("public");
                      setFeedFilter("for-you");
                    }}
                    className={`relative flex-auto h-11 px-2 flex items-center justify-center gap-1 text-[12px] sm:text-[13.5px] whitespace-nowrap cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] transition-colors ${
                      activeCommunityTab === "public" && feedFilter === "for-you"
                        ? "font-extrabold text-[#131722] dark:text-white"
                        : "font-medium text-neutral-500 dark:text-neutral-400"
                    }`}
                  >
                    <span>Untuk Anda</span>
                    {unreadSnapshot.publicUnreadCount > 0 && (
                      <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-[#ea580c] text-white text-[9px] font-mono-num font-black inline-flex items-center justify-center">
                        {unreadSnapshot.publicUnreadCount > 99 ? "99+" : unreadSnapshot.publicUnreadCount}
                      </span>
                    )}
                    {activeCommunityTab === "public" && feedFilter === "for-you" && (
                      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeCommunityTab === "public" && feedFilter === "following"}
                    onClick={() => {
                      handleSelectCommunityTab("public");
                      setFeedFilter("following");
                    }}
                    className={`relative flex-auto h-11 px-2 flex items-center justify-center text-[12px] sm:text-[13.5px] whitespace-nowrap cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] transition-colors ${
                      activeCommunityTab === "public" && feedFilter === "following"
                        ? "font-extrabold text-[#131722] dark:text-white"
                        : "font-medium text-neutral-500 dark:text-neutral-400"
                    }`}
                  >
                    <span>Mengikuti</span>
                    {activeCommunityTab === "public" && feedFilter === "following" && (
                      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                    )}
                  </button>

                  <button
                    id="btn_community_tab_announcements"
                    type="button"
                    role="tab"
                    aria-selected={activeCommunityTab === "announcements"}
                    onClick={() => handleSelectCommunityTab("announcements")}
                    className={`relative flex-auto h-11 px-2 flex items-center justify-center gap-1 text-[12px] sm:text-[13.5px] whitespace-nowrap cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] transition-colors ${
                      activeCommunityTab === "announcements"
                        ? "font-extrabold text-[#131722] dark:text-white"
                        : "font-medium text-neutral-500 dark:text-neutral-400"
                    }`}
                  >
                    <span>Pengumuman</span>
                    {unreadSnapshot.announcementsUnreadCount > 0 && (
                      <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-[#ea580c] text-white text-[9px] font-mono-num font-black inline-flex items-center justify-center">
                        {unreadSnapshot.announcementsUnreadCount > 99
                          ? "99+"
                          : unreadSnapshot.announcementsUnreadCount}
                      </span>
                    )}
                    {activeCommunityTab === "announcements" && (
                      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                    )}
                  </button>

                  <button
                    id="btn_community_tab_dm"
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => {
                      setShowDmView(true);
                      setErrorBanner(null);
                    }}
                    className="relative flex-auto h-11 px-2 flex items-center justify-center text-[12px] sm:text-[13.5px] whitespace-nowrap font-medium text-neutral-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-[#1a1e29] cursor-pointer transition-colors"
                  >
                    <span>Pesan</span>
                  </button>
                </div>

                {isSearchOpen && (
                  <div className="px-4 py-2.5 border-b border-neutral-100 dark:border-[#222631] bg-neutral-50/70 dark:bg-[#181c26]/70 flex items-center gap-2">
                    <Search className="w-4 h-4 text-neutral-400 shrink-0" />
                    <input
                      type="text"
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari postingan, @trader, pair, atau #tag..."
                      className="flex-1 bg-transparent border-0 text-[13.5px] text-[#131722] dark:text-white placeholder:text-neutral-400 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-500 hover:bg-neutral-200/70 dark:hover:bg-[#2a2e39] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {searchQuery && !isSearchOpen && (
                  <div className="px-4 py-2 border-b border-neutral-100 dark:border-[#222631] flex items-center justify-between text-[12.5px]">
                    <span className="text-neutral-500">
                      Filter: <strong className="text-[#ea580c]">{searchQuery}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="text-[12px] font-bold text-neutral-500 hover:text-rose-600 cursor-pointer"
                    >
                      Hapus filter
                    </button>
                  </div>
                )}

                {isRoomSyncing && xFeedItems.length === 0 ? (
                  <div className="px-4 py-4">
                    <MessagesChatSkeleton />
                  </div>
                ) : xFeedItems.length === 0 ? (
                  <div className="py-16 px-6 text-center">
                    <div className="w-12 h-12 rounded-full bg-neutral-100/80 dark:bg-white/[0.05] text-[#ea580c] flex items-center justify-center mx-auto mb-3">
                      {activeCommunityTab === "announcements" ? (
                        <Megaphone className="w-5 h-5" />
                      ) : (
                        <MessageSquare className="w-5 h-5" />
                      )}
                    </div>
                    <h3 className="text-[16px] font-extrabold text-[#131722] dark:text-white">
                      {searchQuery
                        ? "Tidak ada hasil"
                        : feedFilter === "following" && activeCommunityTab === "public"
                          ? "Belum ada postingan dari yang Anda ikuti"
                          : activeCommunityTab === "announcements"
                            ? "Belum ada pengumuman"
                            : "Mulai percakapan di MasterFX"}
                    </h3>
                    <p className="text-[13px] text-neutral-500 dark:text-neutral-400 mt-1 max-w-xs mx-auto">
                      {searchQuery
                        ? `Tidak ditemukan postingan untuk "${searchQuery}".`
                        : feedFilter === "following" && activeCommunityTab === "public"
                          ? "Ikuti trader di tab Untuk Anda agar postingan mereka muncul di sini."
                          : activeCommunityTab === "announcements"
                            ? "Pengumuman resmi dan pembaruan MasterFX akan tampil di sini."
                            : "Ketuk tombol tulis di kanan bawah untuk membagikan analisis atau sinyal trading."}
                    </p>
                  </div>
                ) : (
                  xFeedItems.map((msg) => renderPostNode(msg))
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Symmetrical Centered Floating Action Stack (Scroll Arrows + Compose FAB) */}
      {!showDmView && (
        <div className="pointer-events-none fixed right-4 sm:right-6 bottom-[calc(76px+env(safe-area-inset-bottom,0px))] z-30 flex flex-col items-center gap-2.5">
          <FloatingScrollButtons
            containerRef={scrollContainerRef}
            idPrefix="community"
            isActive={isActive}
            embedded
          />
          {canComposeInCurrentView && (
            <button
              id="btn_community_compose_fab"
              type="button"
              onClick={() => setComposerModal({ mode: "post" })}
              aria-label="Buat postingan baru"
              title="Buat postingan baru"
              className="pointer-events-auto w-13 h-13 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
            >
              <Feather className="w-[22px] h-[22px]" />
            </button>
          )}
        </div>
      )}

      {user && (
        <XPostComposerModal
          isOpen={Boolean(composerModal)}
          mode={composerModal?.mode || "post"}
          isAnnouncement={activeCommunityTab === "announcements"}
          currentUser={{
            id: currentUserId,
            name: currentDisplayName || "Trader",
            username: user.username,
            avatarUrl: user.avatarUrl,
            isAdmin: isStaff,
          }}
          replyTo={
            composerModal?.replyTo
              ? {
                  id: String(composerModal.replyTo.id),
                  threadRootId: composerModal.replyTo.threadRootId,
                  sender: composerModal.replyTo.sender,
                  senderId: composerModal.replyTo.senderId,
                  senderAvatarUrl: composerModal.replyTo.avatarUrl,
                  senderIsAdmin: composerModal.replyTo.isAdmin,
                  text: composerModal.replyTo.text,
                  createdAt: composerModal.replyTo.createdAt,
                }
              : null
          }
          quotedPost={composerModal?.quotedPost || null}
          signalBuilder={
            composerModal?.mode === "post"
              ? {
                  enabled: isSignalComposerOpen,
                  onToggle: () => setIsSignalComposerOpen((v) => !v),
                  content: signalBuilderContent,
                  isValid: parsedSignalDraft.valid,
                }
              : undefined
          }
          onClose={() => setComposerModal(null)}
          onSubmit={handleComposerSubmit}
        />
      )}

      {copyToast && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#131722] dark:bg-white text-white dark:text-[#131722] text-[12.5px] font-semibold shadow-lg pointer-events-none whitespace-nowrap">
          {copyToast}
        </div>
      )}

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {lightboxImage && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setLightboxImage(null)}
                className="fixed inset-0 z-[130] bg-[#131722]/92 flex items-center justify-center p-4 select-none"
              >
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:bg-[#ea580c] hover:text-[#ffffff] cursor-pointer transition-colors"
                  title="Tutup"
                  aria-label="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
                <img
                  src={lightboxImage}
                  alt="Pratinjau gambar penuh"
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-full max-h-[88dvh] rounded-2xl object-contain border border-[#e5e5e5]/30"
                />
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {typeof document !== "undefined" &&
        profileModalTarget &&
        createPortal(
          <UserProfileModal
            target={profileModalTarget}
            currentUserId={currentUserId}
            isAuthenticated={isAuthenticated}
            onClose={() => setProfileModalTarget(null)}
            onSendMessage={(peer) => {
              setProfileModalTarget(null);
              setActiveDmPeer(peer);
              setShowDmView(true);
            }}
          />,
          document.body
        )}
    </div>
  );
});

MessagesView.displayName = 'MessagesView';
