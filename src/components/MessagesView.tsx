import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Send,
  Reply,
  X,
  RefreshCw,
  ArrowDown,
  ImagePlus,
  TrendingUp,
  ChevronDown,
  Search,
  Trash2,
  Megaphone,
  Lock,
  MessageSquare,
  MessageCircle,
  LogIn,
  Bookmark,
  Copy,
  Heart,
  MoreHorizontal,
  Repeat2,
  Share,
  User as UserIcon,
} from 'lucide-react';
import {
  buildSocialHandle,
  formatXShortTime,
  loadSocialIdList,
  renderSocialText,
  saveSocialIdList,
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
import { UserProfileModal, type UserProfileModalTarget } from './UserProfileModal';
import { DirectMessagePanel } from './DirectMessagePanel';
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
  SignalLifecycleState,
  communityChatService,
  communityUnreadTracker,
  compressChatImageFile,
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

  useEffect(() => {
    if (!currentUserId) {
      setLikedPostIds([]);
      setBookmarkedPostIds([]);
      setRepostedPostIds([]);
      return;
    }
    setLikedPostIds(loadSocialIdList(`masterfx_profile_likes_${currentUserId}`));
    setBookmarkedPostIds(loadSocialIdList(`masterfx_profile_bookmarks_${currentUserId}`));
    setRepostedPostIds(loadSocialIdList(`masterfx_profile_reposts_${currentUserId}`));
  }, [currentUserId]);



  const showQuickToast = useCallback((text: string) => {
    setCopyToast(text);
    window.setTimeout(() => {
      setCopyToast((cur) => (cur === text ? null : cur));
    }, 2400);
  }, []);

  const togglePostEngagement = useCallback(
    (kind: 'like' | 'bookmark' | 'repost', msgId: string) => {
      if (!currentUserId) {
        showQuickToast('Masuk untuk menyimpan interaksi.');
        return;
      }
      if (kind === 'like') {
        setLikedPostIds((prev) => {
          const next = prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [msgId, ...prev];
          saveSocialIdList(`masterfx_profile_likes_${currentUserId}`, next);
          return next;
        });
      } else if (kind === 'bookmark') {
        setBookmarkedPostIds((prev) => {
          const exists = prev.includes(msgId);
          const next = exists ? prev.filter((id) => id !== msgId) : [msgId, ...prev];
          saveSocialIdList(`masterfx_profile_bookmarks_${currentUserId}`, next);
          showQuickToast(exists ? 'Dihapus dari marka.' : 'Disimpan ke marka.');
          return next;
        });
      } else {
        setRepostedPostIds((prev) => {
          const next = prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [msgId, ...prev];
          saveSocialIdList(`masterfx_profile_reposts_${currentUserId}`, next);
          return next;
        });
      }
    },
    [currentUserId, showQuickToast]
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
  const [openPostMenuId, setOpenPostMenuId] = useState<string | null>(null);
  const [likedPostIds, setLikedPostIds] = useState<string[]>([]);
  const [bookmarkedPostIds, setBookmarkedPostIds] = useState<string[]>([]);
  const [repostedPostIds, setRepostedPostIds] = useState<string[]>([]);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  useEffect(() => {
    if (!openPostMenuId) return;
    const onDocClick = () => setOpenPostMenuId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [openPostMenuId]);
  const [showScrollBottom, setShowScrollBottom] = useState<boolean>(false);
  const [openAnnouncementThreads, setOpenAnnouncementThreads] = useState<Record<string, boolean>>({});
  const [threadDrafts, setThreadDrafts] = useState<Record<string, string>>({});
  const [threadReplyTargets, setThreadReplyTargets] = useState<Record<string, ChatReplyRef | null>>({});
  const [confirmDeleteThreadCommentKey, setConfirmDeleteThreadCommentKey] = useState<string | null>(null);
  const threadInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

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
      const targetRoot = requestedTab.threadRootId;
      setOpenAnnouncementThreads((prev) => ({ ...prev, [targetRoot]: true }));
      setTimeout(() => {
        const el =
          document.getElementById(`chat_msg_${targetRoot}`) ||
          (document.querySelector(`[data-msg-client-id="${targetRoot.replace(/"/g, '')}"]`) as HTMLElement | null);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const resolvedId = el.id.replace(/^chat_msg_/, '') || targetRoot;
          setHighlightedMsgId(resolvedId);
          setTimeout(() => {
            setHighlightedMsgId((prev) => (prev === resolvedId ? null : prev));
          }, 1500);
        }
      }, 180);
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

  // Reset focus/settings callbacks when tab becomes hidden; mark active room read when opened at bottom
  useEffect(() => {
    if (!isActive) {
      setIsComposerFocused(false);
      onComposerFocusChange?.(false);
    } else {
      requestAnimationFrame(() => {
        if (isAtBottomRef.current) {
          const el = scrollContainerRef.current;
          if (el) {
            el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
          }
          markActiveChannelRead();
        }
      });
    }
  }, [isActive, onComposerFocusChange, markActiveChannelRead]);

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
      top: el.scrollHeight,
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
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = dist < 72;
    isAtBottomRef.current = nearBottom;
    setShowScrollBottom(!nearBottom);
    if (nearBottom && isActiveRef.current) {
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

  // Auto-scroll when new messages arrive and user is near bottom
  useEffect(() => {
    if (isActive && isAtBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom(true));
    }
  }, [messages.length, isActive, scrollToBottom]);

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

  const handleOpenAnnouncementThread = useCallback(
    (rootMsg: ChatMessageItem, targetComment?: ChatMessageItem, focusInput = true) => {
      const rootKey = getAnnouncementRootKey(rootMsg);
      setOpenAnnouncementThreads((prev) => ({ ...prev, [rootKey]: true }));
      const targetMsg = targetComment || rootMsg;
      setThreadReplyTargets((prev) => ({
        ...prev,
        [rootKey]: {
          id: targetMsg.clientMsgId || targetMsg.id,
          sender: targetMsg.isAdmin ? 'Admin' : targetMsg.sender,
          ...(targetMsg.isAdmin ? { senderIsAdmin: true } : {}),
          text: buildReplySnippet(targetMsg),
        },
      }));
      if (focusInput) {
        requestAnimationFrame(() => {
          setTimeout(() => {
            threadInputRefs.current[rootKey]?.focus();
          }, 60);
        });
      }
    },
    []
  );

  const handleToggleAnnouncementThread = useCallback((rootMsg: ChatMessageItem) => {
    const rootKey = getAnnouncementRootKey(rootMsg);
    const msgIdKey = String(rootMsg.id);
    setOpenAnnouncementThreads((prev) => {
      const nextOpen = !(prev[rootKey] || prev[msgIdKey]);
      return {
        ...prev,
        [rootKey]: nextOpen,
      };
    });
    setThreadReplyTargets((prev) => {
      if (prev[rootKey]) return prev;
      return {
        ...prev,
        [rootKey]: {
          id: rootMsg.clientMsgId || rootMsg.id,
          sender: rootMsg.isAdmin ? 'Admin' : rootMsg.sender,
          ...(rootMsg.isAdmin ? { senderIsAdmin: true } : {}),
          text: buildReplySnippet(rootMsg),
        },
      };
    });
  }, []);

  const handleSendAnnouncementComment = useCallback(
    (rootMsg: ChatMessageItem, e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (activeCommunityTabRef.current !== 'announcements') return;
      if (!isAuthenticated || !currentUserId) {
        setErrorBanner('Sesi akun belum aktif. Silakan muat ulang atau masuk kembali.');
        void refreshAuth();
        return;
      }
      const rootKey = getAnnouncementRootKey(rootMsg);
      const draft = (threadDrafts[rootKey] || '').trim();
      if (!draft) return;

      const clientMsgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const currentTarget = threadReplyTargets[rootKey] || {
        id: rootMsg.clientMsgId || rootMsg.id,
        sender: rootMsg.sender,
        ...(rootMsg.isAdmin ? { senderIsAdmin: true } : {}),
        text: buildReplySnippet(rootMsg),
      };

      const rawNowMs = Date.now() + serverClockOffsetRef.current;
      const createdAt = new Date(rawNowMs).toISOString();

      const optimistic: ChatMessageItem = {
        id: clientMsgId,
        room: ANNOUNCEMENTS_CHANNEL_ID,
        createdAt,
        sender: currentDisplayName || 'Trader',
        senderId: currentUserId,
        ...(isStaff ? { isAdmin: true } : {}),
        text: draft,
        clientMsgId,
        replyTo: currentTarget,
        threadRootId: rootKey,
        pending: true,
      };

      setThreadDrafts((prev) => ({ ...prev, [rootKey]: '' }));
      setThreadReplyTargets((prev) => ({ ...prev, [rootKey]: null }));
      setOpenAnnouncementThreads((prev) => ({ ...prev, [rootKey]: true }));
      setErrorBanner(null);

      setMessages((prev) => {
        const next = mergeChatMessages(prev, [optimistic]);
        saveCachedMessages(activeChannelRef.current, next);
        return next;
      });

      try {
        sessionRef.current?.sendMessage({
          text: draft,
          createdAt,
          clientMsgId,
          replyTo: currentTarget,
          threadRootId: rootKey,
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
          },
        });
      } catch (err: any) {
        setErrorBanner(err?.message || 'Komentar gagal terkirim. Coba lagi.');
        setMessages((prev) => prev.filter((m) => m.clientMsgId !== clientMsgId));
        setThreadDrafts((prev) => ({ ...prev, [rootKey]: draft }));
        setThreadReplyTargets((prev) => ({ ...prev, [rootKey]: currentTarget }));
      }
    },
    [threadDrafts, threadReplyTargets, isAuthenticated, isStaff, currentUserId, currentDisplayName, refreshAuth]
  );

  const handleJumpToMessage = useCallback((targetId: string | number) => {
    const key = String(targetId);
    const el =
      document.getElementById(`chat_msg_${key}`) ||
      (document.querySelector(`[data-msg-client-id="${key.replace(/"/g, '')}"]`) as HTMLElement | null);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const resolvedId = el.id.replace(/^chat_msg_/, '') || key;
      setHighlightedMsgId(resolvedId);
      setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === resolvedId ? null : prev));
      }, 1500);
    }
  }, []);

  const processSelectedImage = useCallback(async (file: File) => {
    setIsProcessingImage(true);
    setErrorBanner(null);
    try {
      const compressed = await compressChatImageFile(file);
      setPendingImage(compressed);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal memproses gambar.');
    } finally {
      setIsProcessingImage(false);
    }
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) {
        void processSelectedImage(file);
      }
    },
    [processSelectedImage]
  );

  const handleComposerPaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processSelectedImage(file);
            return;
          }
        }
      }
    },
    [processSelectedImage]
  );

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

  const handlePostSignal = useCallback(() => {
    if (!parsedSignalDraft.valid) return;

    const signalPayload: ChatSignalPayload = {
      symbolId: signalSymbol.id,
      symbolCode: signalSymbol.code,
      side: signalSide,
      entry: parsedSignalDraft.entry,
      sl: parsedSignalDraft.sl,
      tp: parsedSignalDraft.tp,
      slPips: parsedSignalDraft.slPips,
      tpPips: parsedSignalDraft.tpPips,
      decimals: signalSymbol.decimals,
      initialStatus: 'pending',
    };

    const initState: SignalLifecycleState = {
      status: 'pending',
    };

    dispatchMessage({
      text: composerText.trim(),
      imageDataUrl: pendingImage || undefined,
      signal: signalPayload,
      signalState: initState,
    });

    usedLiveEntryRef.current = false;
    setSignalEntryInput('');
    setSignalSlInput('');
    setSignalTpInput('');
    setSignalPairSearch('');
    setIsSignalPairListOpen(false);
    setIsSignalComposerOpen(false);
  }, [
    parsedSignalDraft,
    signalSymbol,
    signalSide,
    dispatchMessage,
    composerText,
    pendingImage,
  ]);

  const handleSendMessage = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (isProcessingImage) return;
      if (isSignalComposerOpen && parsedSignalDraft.valid) {
        handlePostSignal();
        return;
      }
      const trimmed = composerText.trim();
      const imageToSend = pendingImage;
      if (!trimmed && !imageToSend) return;

      dispatchMessage({
        text: trimmed,
        imageDataUrl: imageToSend || undefined,
      });
    },
    [
      isProcessingImage,
      isSignalComposerOpen,
      parsedSignalDraft.valid,
      handlePostSignal,
      composerText,
      pendingImage,
      dispatchMessage,
    ]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendMessage();
      }
    },
    [handleSendMessage]
  );

  const handleFocus = useCallback(() => {
    lastFocusAtRef.current = Date.now();
    setIsComposerFocused(true);
    onComposerFocusChange?.(true);
  }, [onComposerFocusChange]);

  const handleBlur = useCallback(() => {
    setIsComposerFocused(false);
    onComposerFocusChange?.(false);
  }, [onComposerFocusChange]);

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

  return (
    <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] relative overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Subtle Institutional Ledger Texture */}

      {/* Sticky X.com-style Top Header (non-overlapping normal flex layout) */}
      <header className="shrink-0 z-30 bg-white/95 dark:bg-[#131722]/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-[#222631] select-none">
        <div className="max-w-2xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar
              src={user?.avatarUrl}
              name={currentDisplayName || 'MasterFX'}
              seed={currentUserId || 'masterfx'}
              size="sm"
              className="bg-white dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39]"
            />
            <div className="min-w-0">
              <h1 className="text-[16px] font-extrabold tracking-tight leading-tight truncate text-[#131722] dark:text-white">
                {showDmView
                  ? activeDmPeer
                    ? activeDmPeer.fullName
                    : 'Pesan'
                  : activeCommunityTab === 'announcements'
                    ? 'Pengumuman'
                    : 'Komunitas'}
              </h1>
              <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
                {showDmView
                  ? activeDmPeer
                    ? `@${activeDmPeer.username}`
                    : 'Pesan pribadi antar trader'
                  : activeCommunityTab === 'announcements'
                    ? 'Informasi resmi MasterFX'
                    : onlineCount > 0
                      ? `Diskusi & sinyal · ${onlineCount} online`
                      : 'Diskusi & sinyal trader'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!showDmView && isStaff &&
              (confirmClearAll ? (
                <div className="inline-flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    onClick={handleClearAllMessages}
                    className="h-7 px-2.5 rounded-full bg-rose-600 text-white text-[11px] font-bold cursor-pointer hover:opacity-90"
                  >
                    Hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="h-7 px-2 rounded-full text-[11px] font-semibold text-neutral-500 hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer active:scale-95 transition-colors shrink-0"
                  title="Bersihkan postingan di saluran ini"
                  aria-label="Bersihkan postingan di saluran ini"
                >
                  <Trash2 className="w-[17px] h-[17px]" />
                </button>
              ))}
            <button
              type="button"
              onClick={() => {
                if (showDmView) {
                  setDmRefreshSignal((n) => n + 1);
                } else {
                  void handleRefresh();
                }
              }}
              disabled={!showDmView && isRefreshing}
              className={`w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-[#1e222d] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:scale-95 transition-colors shrink-0 ${!showDmView && isRefreshing ? 'animate-spin text-[#ea580c]' : ''}`}
              title="Segarkan"
              aria-label="Segarkan"
            >
              <RefreshCw className="w-[17px] h-[17px]" />
            </button>
          </div>
        </div>

        {/* Full-width X.com Underline Tabs: Publik | Pengumuman | Pesan */}
        <div
          role="tablist"
          aria-label="Saluran Komunitas"
          className="max-w-2xl mx-auto grid grid-cols-3"
        >
          <button
            id="btn_community_tab_public"
            type="button"
            role="tab"
            aria-selected={!showDmView && activeCommunityTab === 'public'}
            onClick={() => handleSelectCommunityTab('public')}
            className={`relative h-11 px-1 flex items-center justify-center gap-1.5 text-[13.5px] transition-colors cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] ${
              !showDmView && activeCommunityTab === 'public'
                ? 'font-bold text-[#131722] dark:text-white'
                : 'font-medium text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <span>Publik</span>
            {unreadSnapshot.publicUnreadCount > 0 && (
              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-[#ea580c] text-white text-[9.5px] font-mono-num font-black inline-flex items-center justify-center leading-none">
                {unreadSnapshot.publicUnreadCount > 99 ? '99+' : unreadSnapshot.publicUnreadCount}
              </span>
            )}
            {!showDmView && activeCommunityTab === 'public' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]"
              />
            )}
          </button>

          <button
            id="btn_community_tab_announcements"
            type="button"
            role="tab"
            aria-selected={!showDmView && activeCommunityTab === 'announcements'}
            onClick={() => handleSelectCommunityTab('announcements')}
            className={`relative h-11 px-1 flex items-center justify-center gap-1.5 text-[13.5px] transition-colors cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] ${
              !showDmView && activeCommunityTab === 'announcements'
                ? 'font-bold text-[#131722] dark:text-white'
                : 'font-medium text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <span className="truncate">Pengumuman</span>
            {unreadSnapshot.announcementsUnreadCount > 0 && (
              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-[#ea580c] text-white text-[9.5px] font-mono-num font-black inline-flex items-center justify-center leading-none">
                {unreadSnapshot.announcementsUnreadCount > 99
                  ? '99+'
                  : unreadSnapshot.announcementsUnreadCount}
              </span>
            )}
            {!showDmView && activeCommunityTab === 'announcements' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-1/2 -translate-x-1/2 w-20 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]"
              />
            )}
          </button>

          <button
            id="btn_community_tab_dm"
            type="button"
            role="tab"
            aria-selected={showDmView}
            onClick={() => {
              setShowDmView(true);
              setErrorBanner(null);
            }}
            className={`relative h-11 px-1 flex items-center justify-center gap-1.5 text-[13.5px] transition-colors cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] ${
              showDmView
                ? 'font-bold text-[#131722] dark:text-white'
                : 'font-medium text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <span>Pesan</span>
            {showDmView && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]"
              />
            )}
          </button>
        </div>

        {/* Inline Error Recovery Banner */}
        <AnimatePresence>
          {errorBanner && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="max-w-2xl mx-auto px-3 sm:px-4 py-1.5 bg-orange-50/90 dark:bg-orange-950/35 border-t border-orange-200/70 dark:border-orange-900/40 text-[12px] text-[#ea580c] dark:text-[#fb923c] font-medium flex items-center justify-between gap-2"
            >
              <span className="truncate">{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="p-0.5 hover:opacity-70 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Direct Messages View OR Public/Announcements Feed */}
      {showDmView ? (
        <DirectMessagePanel
          currentUserId={currentUserId}
          currentUserName={currentDisplayName || 'Anda'}
          currentUserAvatar={user?.avatarUrl || null}
          currentUserIsAdmin={isStaff}
          isAuthenticated={isAuthenticated}
          activePeer={activeDmPeer}
          onSelectPeer={setActiveDmPeer}
          onViewProfile={setProfileModalTarget}
          onLightboxImage={setLightboxImage}
          refreshSignal={dmRefreshSignal}
        />
      ) : (
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onClick={(e) => {
          if (!isComposerFocused) return;
          if (Date.now() - lastFocusAtRef.current < 450) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a, input, textarea, select, form')) return;
          const sel = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
          if (sel && sel.length > 0) return;
          inputRef.current?.blur();
          if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          handleBlur();
        }}
        className="relative z-10 flex-1 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain flex flex-col"
      >
        <div className="w-full max-w-2xl mx-auto pt-1 pb-2 grow shrink-0 flex flex-col">
          {messagesWithDates.length === 0 ? (
            isRoomSyncing ? (
              <MessagesChatSkeleton count={5} />
            ) : (
              <div className="my-10 mx-auto max-w-sm p-6 rounded-2xl fintech-card text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-xl fintech-subcard text-[#ea580c] dark:text-[#fb923c] flex items-center justify-center">
                  {activeCommunityTab === 'announcements' ? (
                    <Megaphone className="w-5 h-5" />
                  ) : (
                    <MessageCircle className="w-5 h-5" />
                  )}
                </div>
                <h2 className="text-sm font-black uppercase tracking-tight">
                  {activeCommunityTab === 'announcements'
                    ? 'Belum Ada Pengumuman'
                    : 'Chat Siap Digunakan'}
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                  {activeCommunityTab === 'announcements'
                    ? 'Saluran resmi untuk pembaruan penting, info sistem, dan pengumuman dari Admin.'
                    : 'Kirim pesan, bagikan analisis, atau post signal trading pertama Anda bersama sesama trader secara langsung.'}
                </p>
              </div>
            )
          ) : (
            messagesWithDates.map((entry) => {
              if (entry.type === 'date') {
                return (
                  <div key={entry.key} className="flex items-center justify-center my-2">
                    <span className="px-3 py-0.5 rounded-md text-[10px] font-mono-num font-bold uppercase fintech-subcard text-[#737373] dark:text-[#8a8a8a]">
                      {entry.label}
                    </span>
                  </div>
                );
              }

              const msg = entry.msg;
              const isMine = Boolean(currentUserId && msg.senderId === currentUserId);
              const msgIdStr = String(msg.id);
              const isHighlighted = highlightedMsgId === msgIdStr;
              const hasSignal = Boolean(msg.signal);
              const hasSignalResult = Boolean(msg.signalResult);
              const hasRichCard = hasSignal || hasSignalResult;
              const isAnnouncementCard = activeCommunityTab === 'announcements';
              const rootKey = getAnnouncementRootKey(msg);
              const threadComments = isAnnouncementCard
                ? announcementStructure.commentsByRootKey.get(rootKey) || []
                : [];
              const isThreadOpen =
                isAnnouncementCard &&
                Boolean(openAnnouncementThreads[rootKey] || openAnnouncementThreads[msgIdStr]);
              const threadReplyTarget = threadReplyTargets[rootKey];
              const threadDraft = threadDrafts[rootKey] || '';

              const openSenderProfile = () => {
                if (!msg.senderId) return;
                setProfileModalTarget({
                  userId: msg.senderId,
                  displayName: msg.sender,
                  avatarUrl: isMine ? user?.avatarUrl || msg.avatarUrl : msg.avatarUrl,
                  isAdmin: msg.isAdmin,
                });
              };
              const bubbleAvatarSrc = isMine ? user?.avatarUrl || msg.avatarUrl : msg.avatarUrl;

              const isPostLiked = likedPostIds.includes(msgIdStr);
              const isPostBookmarked = bookmarkedPostIds.includes(msgIdStr);
              const isPostReposted = repostedPostIds.includes(msgIdStr);
              const isPostMenuOpen = openPostMenuId === msgIdStr;
              const postHandle = buildSocialHandle(msg.sender);
              const publicReplyCount = isAnnouncementCard
                ? threadComments.length
                : messages.reduce((acc, m) => {
                    if (m.replyTo && String(m.replyTo.id) === msgIdStr) return acc + 1;
                    return acc;
                  }, 0);

              return (
                <article
                  key={entry.key}
                  id={`chat_msg_${msgIdStr}`}
                  data-msg-client-id={msg.clientMsgId || undefined}
                  className={`px-4 py-3 border-b border-neutral-100 dark:border-[#222631] hover:bg-neutral-50/70 dark:hover:bg-[#1a1e29]/55 transition-colors select-text ${
                    isHighlighted ? 'bg-orange-50/60 dark:bg-orange-500/10' : ''
                  } ${msg.pending ? 'opacity-70' : ''}`}
                >
                  <div className="flex gap-3 min-w-0">
                    {/* Left Avatar Column */}
                    <div className="shrink-0 pt-0.5">
                      <UserAvatar
                        src={bubbleAvatarSrc}
                        name={msg.sender}
                        seed={msg.senderId}
                        size="md"
                        onClick={openSenderProfile}
                        title={`Lihat profil ${msg.sender}`}
                        className="bg-white dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39]"
                      />
                    </div>

                    {/* Right X.com Content Column */}
                    <div className="flex-1 min-w-0">
                      {/* Header Row: Display Name + Verified + @handle · Time + ••• Menu */}
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={openSenderProfile}
                          className="min-w-0 flex items-center flex-wrap gap-x-1 text-left leading-tight cursor-pointer group"
                          title={`Lihat profil ${msg.sender}`}
                        >
                          <span className="text-[14.5px] font-bold text-[#131722] dark:text-white group-hover:underline truncate max-w-[165px] sm:max-w-[240px]">
                            {msg.sender}
                          </span>
                          {msg.isAdmin && <TwitterVerifiedBadge className="w-[15px] h-[15px] shrink-0" />}
                          <span className="text-[13.5px] text-neutral-500 dark:text-neutral-400 truncate max-w-[115px] sm:max-w-[160px]">
                            @{postHandle}
                          </span>
                          <span className="text-[13.5px] text-neutral-400 dark:text-neutral-500">·</span>
                          <span className="text-[13px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                            {msg.pending
                              ? 'Mengirim…'
                              : msg.sendFailed
                                ? 'Gagal'
                                : formatXShortTime(msg.createdAt) || formatMessageTime(msg.createdAt)}
                          </span>
                        </button>

                        {/* ••• Options Dropdown */}
                        {!msg.pending && (
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenPostMenuId(isPostMenuOpen ? null : msgIdStr);
                              }}
                              aria-label="Opsi postingan"
                              className="w-7 h-7 -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-neutral-400 hover:text-[#ea580c] hover:bg-orange-50 dark:hover:bg-orange-500/10 transition-colors cursor-pointer"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                            {isPostMenuOpen && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-7 z-30 w-44 rounded-xl bg-white dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2e3342] shadow-lg py-1 overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenPostMenuId(null);
                                    openSenderProfile();
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#2a2e39] flex items-center gap-2.5 cursor-pointer"
                                >
                                  <UserIcon className="w-4 h-4 text-neutral-500" />
                                  Lihat profil
                                </button>
                                {canPostInActiveChannel && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenPostMenuId(null);
                                      if (isAnnouncementCard) {
                                        handleToggleAnnouncementThread(msg);
                                      } else {
                                        handleReplyTo(msg);
                                      }
                                    }}
                                    className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#2a2e39] flex items-center gap-2.5 cursor-pointer"
                                  >
                                    <Reply className="w-4 h-4 text-[#ea580c]" />
                                    Balas
                                  </button>
                                )}
                                {msg.text && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenPostMenuId(null);
                                      void handleCopyPostText(msg.text);
                                    }}
                                    className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#2a2e39] flex items-center gap-2.5 cursor-pointer"
                                  >
                                    <Copy className="w-4 h-4 text-neutral-500" />
                                    Salin teks
                                  </button>
                                )}
                                {(isMine || isStaff) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenPostMenuId(null);
                                      setConfirmDeleteMsgId(msg.clientMsgId || msgIdStr);
                                    }}
                                    className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    Hapus
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* X.com Reply Context */}
                      {msg.replyTo && (
                        <button
                          type="button"
                          onClick={() => handleJumpToMessage(msg.replyTo!.id)}
                          className="mt-0.5 text-left text-[13px] text-neutral-500 dark:text-neutral-400 hover:underline leading-snug cursor-pointer block max-w-full truncate"
                        >
                          Membalas{' '}
                          <span className="text-[#ea580c] dark:text-[#fb923c] font-medium">
                            @{buildSocialHandle(msg.replyTo.sender)}
                          </span>
                          {msg.replyTo.text ? (
                            <span className="opacity-75"> · {msg.replyTo.text.slice(0, 60)}</span>
                          ) : null}
                        </button>
                      )}

                      {/* Post Body Text with @mentions / #hashtags / links */}
                      {msg.text && !hasSignalResult && (
                        <p className="text-[14.5px] leading-[1.45] text-[#131722] dark:text-[#e5e5e5] whitespace-pre-wrap break-words mt-1">
                          {renderSocialText(msg.text)}
                        </p>
                      )}

                      {/* Attached Signal Card */}
                      {hasSignal && <div className="mt-2.5 max-w-md">{renderSignalCard(msg)}</div>}

                      {/* Attached Signal Result Card */}
                      {hasSignalResult && (
                        <div className="mt-2.5 max-w-md">{renderSignalResultCard(msg)}</div>
                      )}

                      {/* Attached Image Preview */}
                      {msg.imageDataUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxImage(msg.imageDataUrl || null)}
                          className="mt-2.5 block w-full overflow-hidden rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-100 dark:bg-[#1e222d] cursor-zoom-in group"
                          title="Lihat gambar penuh"
                        >
                          <img
                            src={msg.imageDataUrl}
                            alt={`Lampiran dari ${msg.sender}`}
                            loading="lazy"
                            className="w-full max-h-[340px] object-cover block group-hover:scale-[1.01] transition-transform duration-200"
                          />
                        </button>
                      )}

                      {/* Inline Delete Confirmation */}
                      {confirmDeleteMsgId === (msg.clientMsgId || msgIdStr) && (
                        <div className="mt-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-center justify-between gap-2 text-[12px]">
                          <span className="font-semibold text-rose-700 dark:text-rose-300">
                            Hapus postingan ini?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(msg)}
                              className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11.5px] font-bold cursor-pointer hover:opacity-90"
                            >
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMsgId(null)}
                              className="px-2.5 py-1 rounded-full border border-neutral-300 dark:border-[#3b4152] text-[11.5px] font-semibold cursor-pointer hover:bg-white dark:hover:bg-[#1e222d]"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Failed Retry Bar OR Exact X.com 5-Icon Action Bar */}
                      {msg.sendFailed ? (
                        <div className="mt-2 flex items-center gap-4 text-[12px] font-semibold">
                          <button
                            type="button"
                            onClick={() => handleRetryFailedMessage(msg)}
                            className="inline-flex items-center gap-1 text-rose-600 hover:underline cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Kirim ulang
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(msg)}
                            className="inline-flex items-center gap-1 text-neutral-500 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </div>
                      ) : !msg.pending ? (
                        <div className="mt-2.5 flex items-center justify-between max-w-[380px] text-neutral-500 dark:text-neutral-400 select-none">
                          <button
                            type="button"
                            onClick={() => {
                              if (isAnnouncementCard) {
                                handleToggleAnnouncementThread(msg);
                              } else if (canPostInActiveChannel) {
                                handleReplyTo(msg);
                              }
                            }}
                            title={isAnnouncementCard ? 'Buka komentar' : 'Balas'}
                            className={`flex items-center gap-1.5 -ml-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                              isThreadOpen
                                ? 'text-[#ea580c] dark:text-[#fb923c]'
                                : 'hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10'
                            }`}
                          >
                            <MessageCircle className="w-[16.5px] h-[16.5px]" strokeWidth={1.75} />
                            {publicReplyCount > 0 && (
                              <span className="text-[12px] font-mono-num">{publicReplyCount}</span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => togglePostEngagement('repost', msgIdStr)}
                            title="Posting ulang"
                            className={`flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                              isPostReposted
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'hover:text-emerald-600 hover:bg-emerald-500/10'
                            }`}
                          >
                            <Repeat2 className="w-[17px] h-[17px]" strokeWidth={1.75} />
                            {isPostReposted && <span className="text-[12px] font-mono-num">1</span>}
                          </button>

                          <button
                            type="button"
                            onClick={() => togglePostEngagement('like', msgIdStr)}
                            title="Suka"
                            className={`flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                              isPostLiked
                                ? 'text-rose-500'
                                : 'hover:text-rose-500 hover:bg-rose-500/10'
                            }`}
                          >
                            <Heart
                              className={`w-[16.5px] h-[16.5px] ${isPostLiked ? 'fill-rose-500' : ''}`}
                              strokeWidth={1.75}
                            />
                            {isPostLiked && <span className="text-[12px] font-mono-num">1</span>}
                          </button>

                          <button
                            type="button"
                            onClick={() => togglePostEngagement('bookmark', msgIdStr)}
                            title="Simpan marka"
                            className={`flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                              isPostBookmarked
                                ? 'text-[#ea580c] dark:text-[#fb923c]'
                                : 'hover:text-[#ea580c] hover:bg-orange-500/10'
                            }`}
                          >
                            <Bookmark
                              className={`w-[16.5px] h-[16.5px] ${
                                isPostBookmarked ? 'fill-[#ea580c] dark:fill-[#fb923c]' : ''
                              }`}
                              strokeWidth={1.75}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyPostText(
                                msg.text ||
                                  (msg.signal
                                    ? `${msg.signal.side} ${msg.signal.symbolCode} @ ${msg.signal.entry.toFixed(msg.signal.decimals)}`
                                    : `${msg.sender} (@${postHandle})`)
                              )
                            }
                            title="Bagikan"
                            className="flex items-center gap-1.5 -mr-1.5 px-1.5 py-1 rounded-full hover:text-[#ea580c] hover:bg-orange-500/10 transition-colors cursor-pointer"
                          >
                            <Share className="w-[16px] h-[16px]" strokeWidth={1.75} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Announcement Comment Dropdown (visible to all users including non-admin when opened) */}
                  {isAnnouncementCard && isThreadOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-[90%] sm:w-[74%] max-w-md mt-1.5 rounded-2xl fintech-subcard overflow-hidden select-text"
                    >
                      {/* Dropdown Header */}
                      <div className="px-3 py-1.5 border-b border-[#131722]/10 dark:border-[#d4d4d4]/10 flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 min-w-0">
                          <MessageSquare className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                          <span className="text-[10px] font-mono-num font-black uppercase tracking-tight text-[#131722] dark:text-[#e5e5e5] truncate">
                            Komentar ({threadComments.length})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleAnnouncementThread(msg)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[9.5px] font-mono-num font-bold uppercase text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer transition-colors"
                        >
                          <span>Tutup</span>
                          <ChevronDown className="w-3 h-3 rotate-180" />
                        </button>
                      </div>

                      {/* Comment Thread List (compact bounded internal scroll so feed doesn't stretch downward) */}
                      <div className="max-h-[160px] overflow-x-hidden overflow-y-auto overscroll-contain divide-y divide-[#131722]/10 dark:divide-[#d4d4d4]/10">
                        {threadComments.length === 0 ? (
                          <div className="px-3 py-2.5 text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                            Belum ada komentar. Tulis balasan untuk pesan Admin di bawah.
                          </div>
                        ) : (
                          threadComments.map((comment) => {
                            const isCommentMine = Boolean(currentUserId && comment.senderId === currentUserId);
                            const commentKey = comment.clientMsgId || String(comment.id);
                            const canDeleteComment = isCommentMine || isStaff;
                            const replyRefId =
                              comment.replyTo?.id !== undefined ? String(comment.replyTo.id).trim() : '';
                            const isReplyingToSubComment =
                              Boolean(replyRefId) &&
                              replyRefId !== String(msg.id) &&
                              replyRefId !== String(msg.clientMsgId || '');

                            return (
                              <div
                                key={commentKey}
                                id={`chat_msg_${String(comment.id)}`}
                                data-msg-client-id={comment.clientMsgId || undefined}
                                className={`px-3 py-2 ${comment.pending ? 'opacity-70' : ''}`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setProfileModalTarget({
                                        userId: comment.senderId,
                                        displayName: comment.sender,
                                        avatarUrl: isCommentMine
                                          ? user?.avatarUrl || comment.avatarUrl
                                          : comment.avatarUrl,
                                        isAdmin: comment.isAdmin,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 min-w-0 text-left cursor-pointer hover:underline decoration-[#ea580c]/60"
                                  >
                                    <UserAvatar
                                      src={
                                        isCommentMine
                                          ? user?.avatarUrl || comment.avatarUrl
                                          : comment.avatarUrl
                                      }
                                      name={comment.sender}
                                      seed={comment.senderId}
                                      size="xs"
                                    />
                                    <span className="text-[10px] font-mono-num font-black uppercase tracking-tight text-[#ea580c] dark:text-[#fb923c] truncate">
                                      {isCommentMine ? `${comment.sender} (Anda)` : comment.sender}
                                    </span>
                                    {comment.isAdmin && <TwitterVerifiedBadge className="w-3 h-3" />}
                                  </button>
                                  <span className="text-[9.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] shrink-0">
                                    {comment.pending
                                      ? 'Mengirim...'
                                      : comment.sendFailed
                                        ? 'Gagal terkirim'
                                        : formatMessageTime(comment.createdAt)}
                                  </span>
                                </div>

                                {isReplyingToSubComment && comment.replyTo && (
                                  <div className="mb-1 text-[10.5px] text-[#737373] dark:text-[#8a8a8a] truncate">
                                    Membalas{' '}
                                    <span className="font-bold text-[#131722] dark:text-[#e5e5e5]">
                                      @{comment.replyTo.sender}
                                    </span>
                                    : {comment.replyTo.text}
                                  </div>
                                )}

                                {comment.imageDataUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setLightboxImage(comment.imageDataUrl || null)}
                                    className="block w-full mb-1.5 rounded-xl overflow-hidden border border-[#e5e5e5] dark:border-[#2a2e39] cursor-zoom-in"
                                  >
                                    <img
                                      src={comment.imageDataUrl}
                                      alt={`Lampiran dari ${comment.sender}`}
                                      loading="lazy"
                                      className="max-h-44 w-full object-contain bg-black/5 dark:bg-black/25 block"
                                    />
                                  </button>
                                )}

                                {comment.text && (
                                  <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[#131722] dark:text-[#e5e5e5]">
                                    {comment.text}
                                  </p>
                                )}

                                {comment.sendFailed ? (
                                  <div className="mt-1 flex items-center justify-end gap-3">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteMessage(comment)}
                                      className="inline-flex items-center gap-1 text-[9.5px] font-mono-num font-bold uppercase cursor-pointer text-[#737373] hover:text-[#dc2626] dark:text-[#8a8a8a]"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Hapus</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRetryFailedMessage(comment)}
                                      className="inline-flex items-center gap-1 text-[9.5px] font-mono-num font-bold uppercase cursor-pointer text-[#dc2626] hover:underline"
                                    >
                                      <RefreshCw className="w-3 h-3" />
                                      <span>Kirim ulang</span>
                                    </button>
                                  </div>
                                ) : !comment.pending ? (
                                  <div className="mt-1 flex items-center justify-end gap-3">
                                    {canDeleteComment &&
                                      (confirmDeleteThreadCommentKey === commentKey ? (
                                        <div className="inline-flex items-center gap-1.5 text-[9.5px] font-mono-num font-bold uppercase">
                                          <span className="text-[#dc2626]">Hapus?</span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setConfirmDeleteThreadCommentKey(null);
                                              handleDeleteMessage(comment);
                                            }}
                                            className="px-1.5 py-0.5 rounded bg-[#dc2626] text-[#ffffff] cursor-pointer"
                                          >
                                            Ya
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteThreadCommentKey(null)}
                                            className="px-1.5 py-0.5 rounded border border-[#e5e5e5] dark:border-[#363a45] text-[#737373] dark:text-[#e5e5e5] cursor-pointer"
                                          >
                                            Batal
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteThreadCommentKey(commentKey)}
                                          className="inline-flex items-center gap-1 text-[9.5px] font-mono-num font-bold uppercase cursor-pointer text-[#737373] hover:text-[#dc2626] dark:text-[#8a8a8a] min-h-[24px]"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                          <span>Hapus</span>
                                        </button>
                                      ))}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenAnnouncementThread(msg, comment, true)}
                                      className="inline-flex items-center gap-1 text-[9.5px] font-mono-num font-bold uppercase cursor-pointer text-[#737373] hover:text-[#ea580c] dark:text-[#8a8a8a] dark:hover:text-[#fb923c] min-h-[24px]"
                                    >
                                      <Reply className="w-3 h-3" />
                                      <span>Balas</span>
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })
                        )}
                      </div>

                      {/* Inline Reply Composer inside Dropdown */}
                      {isAuthenticated ? (
                      <form
                        onSubmit={(e) => handleSendAnnouncementComment(msg, e)}
                        className="border-t border-[#131722]/10 dark:border-[#d4d4d4]/10 p-2 bg-[#ffffff]/65 dark:bg-black/25 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                          <span className="inline-flex items-center gap-1 truncate">
                            <span>
                              Membalas{' '}
                              <strong className="text-[#131722] dark:text-[#e5e5e5]">
                                {threadReplyTarget ? threadReplyTarget.sender : msg.sender}
                              </strong>
                            </span>
                            {(threadReplyTarget ? threadReplyTarget.senderIsAdmin : msg.isAdmin) && (
                              <TwitterVerifiedBadge className="w-3 h-3" />
                            )}
                          </span>
                          {threadReplyTarget &&
                            String(threadReplyTarget.id) !== String(msg.clientMsgId || msg.id) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setThreadReplyTargets((prev) => ({ ...prev, [rootKey]: null }))
                                }
                                className="text-[9.5px] font-bold uppercase text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer shrink-0"
                              >
                                Reset
                              </button>
                            )}
                        </div>
                        <div className="flex items-end gap-2">
                          <textarea
                            ref={(el) => {
                              threadInputRefs.current[rootKey] = el;
                            }}
                            rows={1}
                            value={threadDraft}
                            onChange={(e) =>
                              setThreadDrafts((prev) => ({
                                ...prev,
                                [rootKey]: e.target.value,
                              }))
                            }
                            onFocus={handleFocus}
                            onBlur={handleBlur}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleSendAnnouncementComment(msg);
                              }
                            }}
                            placeholder={`Tulis komentar untuk ${
                              threadReplyTarget ? threadReplyTarget.sender : msg.sender
                            }...`}
                            maxLength={1500}
                            className="flex-1 min-w-0 min-h-[36px] max-h-[80px] px-3 py-1.5 rounded-xl fintech-input text-[12px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#8a8a8a] focus:border-[#ea580c] dark:focus:border-[#fb923c] focus:outline-none resize-none leading-[18px]"
                          />
                          <button
                            type="submit"
                            onMouseDown={(e) => e.preventDefault()}
                            disabled={!threadDraft.trim()}
                            className={`h-[36px] w-[36px] sm:w-auto sm:px-3 rounded-xl ${BTN_PRIMARY_FINTECH} disabled:opacity-45 disabled:cursor-not-allowed text-[10.5px] font-mono-num font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all shrink-0`}
                            title="Kirim komentar"
                            aria-label="Kirim komentar"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Kirim</span>
                          </button>
                        </div>
                      </form>
                      ) : (
                        <div className="border-t border-[#131722]/10 dark:border-[#d4d4d4]/10 p-2 bg-[#ffffff]/65 dark:bg-black/25 flex items-center justify-between gap-2">
                          <span className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a] truncate">
                            Masuk ke akun untuk ikut berkomentar
                          </span>
                          <button
                            type="button"
                            onClick={() => void refreshAuth()}
                            className={`h-[32px] px-3 rounded-full text-[10px] font-bold uppercase ${BTN_PRIMARY_FINTECH} cursor-pointer shrink-0 inline-flex items-center gap-1`}
                          >
                            <LogIn className="w-3 h-3" />
                            <span>Masuk</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      {/* Docked Frosted X.com Composer Bar */}
      <div
        className="sticky bottom-0 z-30 shrink-0 w-full px-3 sm:px-4 pt-2 bg-white/95 dark:bg-[#131722]/95 backdrop-blur-md border-t border-neutral-200/70 dark:border-[#222631] pointer-events-auto"
        style={{
          paddingBottom: isComposerFocused
            ? 'max(10px, calc(env(safe-area-inset-bottom, 0px) + 6px))'
            : 'calc(68px + max(10px, calc(env(safe-area-inset-bottom, 0px) + 6px)))',
        }}
      >
        {/* Scroll to Bottom Button anchored cleanly above floating composer */}
        <AnimatePresence>
          {showScrollBottom && (() => {
            const activeTabUnread =
              activeCommunityTab === 'announcements'
                ? unreadSnapshot.announcementsUnreadCount
                : unreadSnapshot.publicUnreadCount;
            return (
              <motion.button
                initial={{ opacity: 0, scale: 0.85, y: 4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.85, y: 4 }}
                type="button"
                onClick={() => scrollToBottom(true)}
                className="pointer-events-auto absolute -top-11 right-4 sm:right-6 z-30 w-9 h-9 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] flex items-center justify-center cursor-pointer active:scale-95 transition-all"
                title="Gulir ke pesan terbaru"
              >
                <ArrowDown className="w-4 h-4" />
                {activeTabUnread > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#ea580c] text-[#ffffff] text-[9px] font-mono-num font-black inline-flex items-center justify-center leading-none border border-[#ffffff] dark:border-[#131722]">
                    {activeTabUnread > 99 ? '99+' : activeTabUnread}
                  </span>
                )}
              </motion.button>
            );
          })()}
        </AnimatePresence>

        {!isAuthenticated ? (
          <div className="pointer-events-auto max-w-4xl lg:max-w-5xl mx-auto h-[50px] rounded-full fintech-capsule pl-4 pr-1.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
              <span className="text-[11px] sm:text-xs font-semibold text-[#525252] dark:text-[#a3a3a3] truncate">
                Masuk untuk mengirim pesan &amp; sinyal
              </span>
            </div>
            <button
              type="button"
              onClick={() => void refreshAuth()}
              className={`h-[38px] px-4 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 ${BTN_PRIMARY_FINTECH} cursor-pointer shrink-0 active:scale-95 transition-transform whitespace-nowrap`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Masuk</span>
            </button>
          </div>
        ) : !canPostInActiveChannel ? (
          <div className="pointer-events-auto max-w-4xl lg:max-w-5xl mx-auto h-[50px] rounded-full fintech-capsule px-4 flex items-center justify-center gap-2 text-[#525252] dark:text-[#a3a3a3]">
            <Lock className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
            <span className="text-[11px] sm:text-xs font-semibold truncate">
              Pengumuman dari Admin • Tekan Balas untuk komentar
            </span>
          </div>
        ) : (
        <form
          onSubmit={handleSendMessage}
          onClick={(e) => e.stopPropagation()}
          className="max-w-2xl mx-auto flex flex-col gap-2"
        >
          {/* Compact centered dismiss hint when only focused without extra panels */}
          {isComposerFocused && !isSignalComposerOpen && !replyTarget && !pendingImage && !isProcessingImage && (
            <div className="flex justify-center">
              <button
                id="chat_compose_dismiss_hint"
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (Date.now() - lastFocusAtRef.current < 450) return;
                  inputRef.current?.blur();
                  handleBlur();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (Date.now() - lastFocusAtRef.current < 450) return;
                  inputRef.current?.blur();
                  handleBlur();
                }}
                className="pointer-events-auto px-3 py-1 rounded-full fintech-chip text-[10.5px] font-semibold tracking-tight text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer select-none transition-colors"
              >
                Ketuk dimanapun untuk kembali
              </button>
            </div>
          )}

          {/* Optional Signal Composer / Reply / Image Preview Card floating above split capsules */}
          {(isSignalComposerOpen || replyTarget || pendingImage || isProcessingImage) && (
            <div className="pointer-events-auto rounded-[22px] overflow-hidden fintech-sheet">
              {isComposerFocused && (
                <div
                  id="chat_compose_dismiss_hint"
                  role="button"
                  tabIndex={0}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (Date.now() - lastFocusAtRef.current < 450) return;
                    inputRef.current?.blur();
                    handleBlur();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (Date.now() - lastFocusAtRef.current < 450) return;
                    inputRef.current?.blur();
                    handleBlur();
                  }}
                  className="w-full py-1.5 px-3 bg-[#f0f0f0]/70 dark:bg-[#d4d4d4]/5 border-b border-[#131722]/10 dark:border-[#d4d4d4]/10 text-center text-[10.5px] font-semibold tracking-tight text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer select-none transition-colors"
                >
                  Ketuk dimanapun untuk kembali
                </div>
              )}

              {(isSignalComposerOpen || replyTarget || pendingImage || isProcessingImage) && (
                <div className="p-2.5 sm:p-3 space-y-2">
                  {/* Active Signal Composer Panel */}
                  <AnimatePresence>
                    {isSignalComposerOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 6 }}
                        className="p-2.5 sm:p-3 rounded-2xl fintech-subcard space-y-2"
                      >
                        {/* Row 1: Pair selector | BUY / SELL toggle | Close */}
                        <div className="flex items-stretch gap-2">
                          <button
                            type="button"
                            onClick={() => setIsSignalPairListOpen((prev) => !prev)}
                            className="flex-1 min-w-0 h-9 px-2.5 rounded-xl fintech-pill-inactive flex items-center justify-between gap-2 text-xs font-mono-num font-black text-[#131722] dark:text-[#e5e5e5] cursor-pointer transition-colors"
                          >
                            <span className="truncate">{signalSymbol.code}</span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] shrink-0 transition-transform ${
                                isSignalPairListOpen ? 'rotate-180 text-[#131722] dark:text-[#e5e5e5]' : ''
                              }`}
                            />
                          </button>

                          <div className="grid grid-cols-2 w-[124px] h-9 rounded-xl fintech-subcard divide-x divide-[#131722]/10 dark:divide-[#d4d4d4]/10 overflow-hidden shrink-0">
                            <button
                              type="button"
                              onClick={() => setSignalSide('BUY')}
                              className={`h-full text-[11px] font-mono-num font-black uppercase tracking-wider transition-colors cursor-pointer bg-transparent ${
                                signalSide === 'BUY'
                                  ? 'text-[#059669] dark:text-[#34d399]'
                                  : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                              }`}
                            >
                              BUY
                            </button>
                            <button
                              type="button"
                              onClick={() => setSignalSide('SELL')}
                              className={`h-full text-[11px] font-mono-num font-black uppercase tracking-wider transition-colors cursor-pointer bg-transparent ${
                                signalSide === 'SELL'
                                  ? 'text-[#dc2626] dark:text-[#f87171]'
                                  : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                              }`}
                            >
                              SELL
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setIsSignalComposerOpen(false);
                              setIsSignalPairListOpen(false);
                            }}
                            className="w-9 h-9 rounded-xl fintech-pill-inactive flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            title="Tutup Form Signal"
                            aria-label="Tutup Form Signal"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Row 2: Pair Search Input + Dropdown */}
                        <div className="relative">
                          <div className="flex items-center gap-2 h-9 px-2.5 rounded-xl fintech-input focus-within:border-[#ea580c]/55 dark:focus-within:border-[#fb923c]/55">
                            <Search className="w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] shrink-0" />
                            <input
                              type="text"
                              value={signalPairSearch}
                              onFocus={() => setIsSignalPairListOpen(true)}
                              onChange={(e) => {
                                setSignalPairSearch(e.target.value);
                                setIsSignalPairListOpen(true);
                              }}
                              placeholder="Cari pair: XAUUSD, EURUSD, BTCUSDT..."
                              className="w-full min-w-0 bg-transparent text-xs text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none"
                            />
                            {signalPairSearch && (
                              <button
                                type="button"
                                onClick={() => setSignalPairSearch('')}
                                className="text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {isSignalPairListOpen && (
                            <div className="mt-1.5 max-h-36 overflow-y-auto rounded-xl fintech-popover divide-y divide-[#131722]/10 dark:divide-[#d4d4d4]/10">
                              {filteredSignalPairs.length === 0 ? (
                                <div className="px-3 py-2 text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                                  Pair tidak ditemukan
                                </div>
                              ) : (
                                filteredSignalPairs.map((sym) => (
                                  <button
                                    key={sym.id}
                                    type="button"
                                    onClick={() => {
                                      usedLiveEntryRef.current = false;
                                      setSignalSymbol(sym);
                                      setSignalPairSearch('');
                                      setIsSignalPairListOpen(false);
                                    }}
                                    className={`w-full px-3 py-2 flex items-center justify-between text-left text-xs cursor-pointer bg-transparent ${
                                      sym.id === signalSymbol.id ? 'text-[#ea580c] dark:text-[#fb923c] font-bold' : ''
                                    }`}
                                  >
                                    <span className={`font-mono-num font-bold ${sym.id === signalSymbol.id ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#131722] dark:text-[#e5e5e5]'}`}>
                                      {sym.code}
                                    </span>
                                    <span className={`text-[11px] truncate ml-2 ${sym.id === signalSymbol.id ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                                      {sym.name}
                                    </span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>

                        {/* Row 3: 3 Equal Symmetrical Columns (Entry | SL [Harga/Pips] | TP [Harga/Pips]) */}
                        <div className="grid grid-cols-3 gap-2">
                          <div className="min-w-0 flex flex-col gap-1">
                            <div className="h-4 flex items-center justify-between gap-1">
                              <label className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
                                ENTRY
                              </label>
                            </div>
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
                                  : '0.00'
                              }
                              className="w-full min-w-0 h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none focus:border-[#ea580c]/60"
                            />
                          </div>
                          <div className="min-w-0 flex flex-col gap-1">
                            <div className="h-4 flex items-center justify-between gap-1">
                              <label className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#dc2626] dark:text-[#f87171] truncate">
                                SL
                              </label>
                              <button
                                type="button"
                                onClick={() => handleToggleSignalUnit('sl')}
                                className={`px-1.5 py-[1px] rounded-md border text-[8px] font-mono-num font-black tracking-tight cursor-pointer transition-colors shrink-0 leading-tight whitespace-nowrap ${
                                  signalSlUnit === 'pips'
                                    ? BTN_ACTIVE_FINTECH
                                    : 'fintech-pill-inactive'
                                }`}
                                title="Ubah satuan SL antara Harga dan Pips"
                              >
                                <span className="normal-case opacity-75 font-semibold mr-0.5">Ganti:</span>
                                <span className="uppercase">
                                  {signalSlUnit === 'pips' ? selectedSignalUnitLabel : 'HARGA'}
                                </span>
                              </button>
                            </div>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={signalSlInput}
                              onChange={(e) => setSignalSlInput(e.target.value)}
                              placeholder={
                                signalSlUnit === 'pips'
                                  ? selectedSignalUnitLabel === 'pts'
                                    ? 'Pts'
                                    : 'Pips'
                                  : 'SL'
                              }
                              className={`w-full min-w-0 h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none ${
                                parsedSignalDraft.isError
                                  ? 'border-[#dc2626]'
                                  : 'focus:border-[#dc2626]'
                              }`}
                            />
                          </div>
                          <div className="min-w-0 flex flex-col gap-1">
                            <div className="h-4 flex items-center justify-between gap-1">
                              <label className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#059669] dark:text-[#34d399] truncate">
                                TP
                              </label>
                              <button
                                type="button"
                                onClick={() => handleToggleSignalUnit('tp')}
                                className={`px-1.5 py-[1px] rounded-md border text-[8px] font-mono-num font-black tracking-tight cursor-pointer transition-colors shrink-0 leading-tight whitespace-nowrap ${
                                  signalTpUnit === 'pips'
                                    ? BTN_ACTIVE_FINTECH
                                    : 'fintech-pill-inactive'
                                }`}
                                title="Ubah satuan TP antara Harga dan Pips"
                              >
                                <span className="normal-case opacity-75 font-semibold mr-0.5">Ganti:</span>
                                <span className="uppercase">
                                  {signalTpUnit === 'pips' ? selectedSignalUnitLabel : 'HARGA'}
                                </span>
                              </button>
                            </div>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={signalTpInput}
                              onChange={(e) => setSignalTpInput(e.target.value)}
                              placeholder={
                                signalTpUnit === 'pips'
                                  ? selectedSignalUnitLabel === 'pts'
                                    ? 'Pts'
                                    : 'Pips'
                                  : 'TP'
                              }
                              className={`w-full min-w-0 h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none ${
                                parsedSignalDraft.isError
                                  ? 'border-[#dc2626]'
                                  : 'focus:border-[#059669]'
                              }`}
                            />
                          </div>
                        </div>

                        {/* Row 4: Symmetrical Action Buttons */}
                        <div className={`grid gap-2 ${selectedSignalLivePrice ? 'grid-cols-2' : 'grid-cols-1'}`}>
                          {selectedSignalLivePrice && (
                            <button
                              type="button"
                              onClick={() => {
                                usedLiveEntryRef.current = true;
                                setSignalEntryInput(
                                  formatSignalPrice(selectedSignalLivePrice, signalSymbol.decimals)
                                );
                              }}
                              className="h-9 px-2 rounded-xl fintech-pill-inactive text-[10.5px] font-mono-num font-black uppercase tracking-tight text-[#131722] dark:text-[#e5e5e5] cursor-pointer active:scale-[0.99] transition-all truncate"
                            >
                              Pakai Live: {formatSignalPrice(selectedSignalLivePrice, signalSymbol.decimals)}
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={!parsedSignalDraft.valid}
                            onClick={handlePostSignal}
                            className={`h-9 px-3 rounded-xl ${BTN_PRIMARY_FINTECH} disabled:opacity-45 disabled:cursor-not-allowed text-[11px] font-mono-num font-black uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all`}
                          >
                            Post Signal
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Active Reply Preview Banner */}
                  <AnimatePresence>
                    {replyTarget && (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        className="px-3 py-1.5 rounded-xl fintech-subcard flex items-center justify-between gap-2"
                      >
                        <div className="flex items-stretch gap-2 min-w-0">
                          <span className="w-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c] shrink-0" />
                          <div className="min-w-0">
                            <div className="inline-flex items-center gap-1 text-[10px] font-mono-num font-black uppercase text-[#131722] dark:text-[#e5e5e5] max-w-full">
                              <span className="truncate">Membalas {replyTarget.sender}</span>
                              {replyTarget.senderIsAdmin && <TwitterVerifiedBadge className="w-3 h-3" />}
                            </div>
                            <div className="text-[11px] text-[#525252] dark:text-[#e5e5e5] truncate">
                              {replyTarget.text}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setReplyTarget(null)}
                          className="p-1 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                          title="Batal balas"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Pending Image Attachment Preview */}
                  <AnimatePresence>
                    {(pendingImage || isProcessingImage) && (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        className="px-3 py-2 rounded-xl fintech-subcard flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {pendingImage ? (
                            <img
                              src={pendingImage}
                              alt="Pratinjau gambar"
                              className="w-11 h-11 rounded-lg object-cover border border-[#e5e5e5] dark:border-[#363a45] shrink-0 bg-black/5"
                            />
                          ) : (
                            <SkeletonBox className="w-11 h-11 rounded-lg shrink-0" accent />
                          )}
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono-num font-black uppercase text-[#131722] dark:text-[#e5e5e5] truncate">
                              {isProcessingImage ? 'Memproses gambar...' : 'Lampiran Gambar'}
                            </div>
                            <div className="text-[11px] text-[#525252] dark:text-[#e5e5e5] truncate">
                              {isProcessingImage
                                ? 'Mengoptimalkan ukuran gambar'
                                : 'Tambahkan keterangan atau langsung kirim'}
                            </div>
                          </div>
                        </div>
                        {!isProcessingImage && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setPendingImage(null)}
                            className="p-1 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                            title="Hapus gambar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleFileInputChange}
            className="hidden"
          />

          {/* Two Separate Minimalist Fintech Capsules: Left (Tools) + Right (Message Input & Send) */}
          <div className="flex items-end gap-2 sm:gap-2.5">
            {/* Left Capsule: Attachment & Signal Tools */}
            <div className="pointer-events-auto relative h-[50px] shrink-0 rounded-full overflow-hidden fintech-capsule p-[5px] flex items-center gap-1">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                disabled={isProcessingImage}
                className="h-[38px] w-[38px] rounded-full flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] cursor-pointer active:scale-95 transition-colors shrink-0 disabled:opacity-50"
                title="Kirim Gambar"
                aria-label="Kirim Gambar"
              >
                <ImagePlus className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsSignalComposerOpen((prev) => !prev);
                }}
                className={`h-[38px] w-[38px] sm:w-auto sm:px-3 rounded-full flex items-center justify-center sm:gap-1.5 border text-[11px] font-black uppercase cursor-pointer active:scale-95 transition-colors shrink-0 bg-transparent ${
                  isSignalComposerOpen
                    ? BTN_TAB_ACTIVE_FINTECH
                    : 'border-transparent text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                }`}
                title="Post Signal Trading"
                aria-label="Post Signal Trading"
              >
                <TrendingUp className="w-[18px] h-[18px]" />
                <span className="hidden sm:inline">Signal</span>
              </button>
            </div>

            {/* Right Capsule: Message Input & Send Button */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.focus();
              }}
              className="pointer-events-auto relative flex-1 min-w-0 min-h-[50px] rounded-[25px] overflow-hidden fintech-capsule pl-4 pr-[5px] py-[5px] flex items-end gap-2 cursor-text"
            >
              <textarea
                ref={inputRef}
                rows={1}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onPaste={handleComposerPaste}
                onKeyDown={handleKeyDown}
                placeholder={
                  isSignalComposerOpen
                    ? 'Catatan signal (opsional)...'
                    : pendingImage
                      ? 'Tambahkan keterangan gambar...'
                      : replyTarget
                        ? `Balas ${replyTarget.sender}...`
                        : 'Tulis pesan...'
                }
                maxLength={2000}
                className="flex-1 min-w-0 min-h-[38px] max-h-[110px] py-[9px] bg-transparent border-0 text-[13px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#8a8a8a] focus:outline-none resize-none leading-[20px]"
              />
              <button
                type="submit"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => e.stopPropagation()}
                disabled={
                  isProcessingImage ||
                  (isSignalComposerOpen
                    ? !parsedSignalDraft.valid
                    : !composerText.trim() && !pendingImage)
                }
                className={`h-[38px] w-[38px] sm:w-auto sm:px-4 rounded-full ${BTN_PRIMARY_FINTECH} disabled:opacity-45 disabled:cursor-not-allowed font-mono-num font-black text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors shrink-0 self-end`}
                title={isSignalComposerOpen ? 'Post Signal' : 'Kirim Pesan'}
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isSignalComposerOpen ? 'Post' : 'Kirim'}
                </span>
              </button>
            </div>
          </div>
        </form>
        )}
      </div>
    </div>
      )}

      {copyToast && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#131722] dark:bg-white text-white dark:text-[#131722] text-[12.5px] font-semibold shadow-lg pointer-events-none whitespace-nowrap">
          {copyToast}
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {typeof document !== 'undefined' &&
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

      {/* Trader Public Profile Modal */}
      {typeof document !== 'undefined' &&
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
