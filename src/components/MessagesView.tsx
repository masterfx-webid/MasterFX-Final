import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  Copy,
  ImagePlus,
  Loader2,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { PublicUserProfile } from '../types/auth';
import type { SymbolInfo } from '../types';
import { ALL_SYMBOLS, resolveCanonicalSymbolCode } from '../constants/symbols';
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  ChatMessageItem,
  ChatReplyRef,
  ChatSignalPayload,
  CommunityChatSession,
  CommunityTabMode,
  CommunityUnreadSnapshot,
  DEFAULT_PUBLIC_CHANNEL_ID,
  SignalLifecycleState,
  addDeletedMessageKeys,
  communityChatService,
  communityUnreadTracker,
  fetchCommunityRoomState,
  filterOutDeletedMessages,
  getMessageMatchKeys,
  getSavedCommunityTab,
  loadCachedMessages,
  loadDeletedMessageKeys,
  loadSignalLifecycleMap,
  mergeChatMessages,
  mergeSignalLifecycleMaps,
  saveCachedMessages,
  saveCommunityTab,
  saveSignalLifecycleMap,
} from '../services/communityChatService';
import { getSignalPipSize } from '../services/signalTracker';
import { MessagesChatSkeleton } from './SkeletonLoader';
import { UserAvatar } from './UserAvatar';
import { TradeSetupTicket } from './TradeSetupTicket';
import { TraderDossierSheet, type TraderDossierTarget } from './TraderDossierSheet';
import { DirectMessagePanel } from './DirectMessagePanel';
import { FloatingScrollButtons } from './FloatingScrollButtons';

export interface MessagesViewProps {
  isActive?: boolean;
  requestedTab?: { tab: CommunityTabMode; threadRootId?: string; nonce: number } | null;
  onComposerFocusChange?: (focused: boolean) => void;
  currentSymbol?: SymbolInfo;
  livePrice?: number | null;
}

type FloorViewTab = 'public' | 'announcements' | 'dm';
type FloorContentFilter = 'all' | 'signals' | 'charts' | 'text';

const KNOWN_PAIR_CODES = Array.from(
  new Set(ALL_SYMBOLS.map((s) => s.code.toUpperCase()))
).sort((a, b) => b.length - a.length);

function formatMsgTime(iso: string): string {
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
    const now = new Date();
    if (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    ) {
      return 'Hari Ini';
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (
      d.getFullYear() === yesterday.getFullYear() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getDate() === yesterday.getDate()
    ) {
      return 'Kemarin';
    }
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function getDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function buildReplySnippet(msg: ChatMessageItem): string {
  if (msg.signalResult) {
    return `[Hasil ${msg.signalResult.symbolCode} ${msg.signalResult.side}: ${
      msg.signalResult.status === 'tp' ? 'Hit TP' : 'Hit SL'
    }]`;
  }
  if (msg.signal) {
    return `[Setup ${msg.signal.side} ${msg.signal.symbolCode} @ ${msg.signal.entry}]`;
  }
  if (msg.text.trim()) {
    return msg.text.slice(0, 140);
  }
  return '[Tangkapan Chart]';
}

function extractMentionedPair(msg: ChatMessageItem): string | null {
  if (msg.signal?.symbolCode) return resolveCanonicalSymbolCode(msg.signal.symbolCode);
  if (msg.signalResult?.symbolCode) return resolveCanonicalSymbolCode(msg.signalResult.symbolCode);
  const upper = (msg.text || '').toUpperCase();
  for (const code of KNOWN_PAIR_CODES) {
    if (code.length >= 5 && upper.includes(code)) return code;
  }
  return null;
}

async function compressChatImageFile(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes((file.type || '').toLowerCase())) {
    throw new Error('Format gambar harus PNG, JPG, atau WebP.');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Ukuran gambar maksimal 6 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Gagal membaca gambar.'));
    reader.onerror = () => reject(new Error('Gagal membaca gambar.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak valid.'));
    el.src = dataUrl;
  });

  const maxSide = 900;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung kompresi gambar.');
  ctx.drawImage(img, 0, 0, w, h);

  let out = canvas.toDataURL('image/webp', 0.8);
  if (!out.startsWith('data:image/webp;base64,')) {
    out = canvas.toDataURL('image/jpeg', 0.8);
  }
  if (out.length > 180_000) {
    out = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (out.length > 180_000) {
    throw new Error('Gambar masih terlalu besar setelah kompresi.');
  }
  return out;
}

export const MessagesView: React.FC<MessagesViewProps> = React.memo(({
  isActive = true,
  requestedTab = null,
  onComposerFocusChange,
  currentSymbol,
  livePrice,
}) => {
  const { user } = useAuth();
  const isAuthenticated = Boolean(user);
  const isAdmin = Boolean(user && user.role === 'admin');
  const currentUserId = user?.id || '';
  const currentDisplayName = (user?.fullName || user?.username || 'Trader').trim();

  // Tab & Filter State
  const [activeTab, setActiveTab] = useState<FloorViewTab>(() => {
    const saved = getSavedCommunityTab();
    return saved === 'announcements' ? 'announcements' : 'public';
  });
  const [contentFilter, setContentFilter] = useState<FloorContentFilter>('all');
  const [pairFilter, setPairFilter] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Room Data State
  const activeRoomId =
    activeTab === 'announcements' ? ANNOUNCEMENTS_CHANNEL_ID : DEFAULT_PUBLIC_CHANNEL_ID;
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, ChatMessageItem[]>>(() => ({
    [DEFAULT_PUBLIC_CHANNEL_ID]: loadCachedMessages(DEFAULT_PUBLIC_CHANNEL_ID),
    [ANNOUNCEMENTS_CHANNEL_ID]: loadCachedMessages(ANNOUNCEMENTS_CHANNEL_ID),
  }));
  const [signalStatesByRoom, setSignalStatesByRoom] = useState<
    Record<string, Record<string, SignalLifecycleState>>
  >(() => {
    const map = loadSignalLifecycleMap();
    return {
      [DEFAULT_PUBLIC_CHANNEL_ID]: map,
      [ANNOUNCEMENTS_CHANNEL_ID]: map,
    };
  });
  const [unreadSnapshot, setUnreadSnapshot] = useState<CommunityUnreadSnapshot>(() =>
    communityUnreadTracker.getSnapshot()
  );

  const [isLoadingRoom, setIsLoadingRoom] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  // Composer State
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatReplyRef | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Structured Trade Setup Builder inside Composer
  const [showSetupBuilder, setShowSetupBuilder] = useState(false);
  const [setupSide, setSetupSide] = useState<'BUY' | 'SELL'>('BUY');
  const [setupSymbolCode, setSetupSymbolCode] = useState<string>(
    () => currentSymbol?.code || 'XAUUSD'
  );
  const [setupEntry, setSetupEntry] = useState<string>('');
  const [setupSl, setSetupSl] = useState<string>('');
  const [setupTp, setSetupTp] = useState<string>('');

  // Dossier, DM & Lightbox
  const [dossierTarget, setDossierTarget] = useState<TraderDossierTarget | null>(null);
  const [activeDmPeer, setActiveDmPeer] = useState<PublicUserProfile | null>(null);
  const [dmRefreshSignal, setDmRefreshSignal] = useState(0);
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null);

  const sessionRef = useRef<CommunityChatSession | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    window.setTimeout(() => {
      setToastText((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  // Subscribe to unread counts
  useEffect(() => {
    return communityUnreadTracker.subscribe(setUnreadSnapshot);
  }, []);

  // Handle external requestedTab
  useEffect(() => {
    if (!requestedTab) return;
    setActiveTab(requestedTab.tab);
    saveCommunityTab(requestedTab.tab);
  }, [requestedTab]);

  // Keep setup symbol synced when user toggles builder
  useEffect(() => {
    if (showSetupBuilder && currentSymbol?.code) {
      setSetupSymbolCode(currentSymbol.code);
      if (!setupEntry && typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0) {
        const dec = currentSymbol.decimals ?? 2;
        setSetupEntry(livePrice.toFixed(dec));
      }
    }
  }, [showSetupBuilder, currentSymbol?.code, currentSymbol?.decimals, livePrice, setupEntry]);

  // Load room state from backend
  const syncRoom = useCallback(async (roomId: string, silent = false) => {
    if (!silent) setIsLoadingRoom(true);
    else setIsRefreshing(true);

    const state = await fetchCommunityRoomState(roomId);
    if (state) {
      if (state.deletedKeys.length > 0) {
        addDeletedMessageKeys(roomId, state.deletedKeys);
      }
      const deletedKeysSet = new Set(loadDeletedMessageKeys(roomId));
      const cached = loadCachedMessages(roomId);
      const merged = filterOutDeletedMessages(
        mergeChatMessages(cached, state.messages, true),
        deletedKeysSet
      );
      const prevSigMap = loadSignalLifecycleMap();
      const mergedSigMap = mergeSignalLifecycleMaps(prevSigMap, state.signalStates);

      saveCachedMessages(roomId, merged);
      saveSignalLifecycleMap(mergedSigMap);

      setMessagesByRoom((prev) => ({ ...prev, [roomId]: merged }));
      setSignalStatesByRoom((prev) => ({ ...prev, [roomId]: mergedSigMap }));

      const tabMode: CommunityTabMode =
        roomId === ANNOUNCEMENTS_CHANNEL_ID ? 'announcements' : 'public';
      communityUnreadTracker.updateRoomMessages(roomId, tabMode, merged, isActive && activeRoomId === roomId);
    }

    setIsLoadingRoom(false);
    setIsRefreshing(false);
  }, [isActive, activeRoomId]);

  // Sync both rooms on mount / activation
  useEffect(() => {
    if (activeTab === 'dm') return;
    void syncRoom(activeRoomId, (messagesByRoom[activeRoomId] || []).length > 0);
  }, [activeRoomId, activeTab, syncRoom]);

  // Also warm the other public room for unread badges
  useEffect(() => {
    if (!isActive) return;
    const otherRoom =
      activeRoomId === DEFAULT_PUBLIC_CHANNEL_ID
        ? ANNOUNCEMENTS_CHANNEL_ID
        : DEFAULT_PUBLIC_CHANNEL_ID;
    void syncRoom(otherRoom, true);
  }, [isActive, activeRoomId, syncRoom]);

  // Open real-time WebSocket session for active public/announcement room
  useEffect(() => {
    if (activeTab === 'dm') {
      sessionRef.current?.close();
      sessionRef.current = null;
      return;
    }

    const roomId = activeRoomId;
    const tabMode: CommunityTabMode =
      roomId === ANNOUNCEMENTS_CHANNEL_ID ? 'announcements' : 'public';

    const session = communityChatService.connectRoom(roomId, {
      onMessage: (incoming) => {
        setMessagesByRoom((prev) => {
          const deletedSet = new Set(loadDeletedMessageKeys(roomId));
          const merged = filterOutDeletedMessages(
            mergeChatMessages(prev[roomId] || [], [incoming], true),
            deletedSet
          );
          saveCachedMessages(roomId, merged);
          communityUnreadTracker.updateRoomMessages(roomId, tabMode, merged, isActive);
          return { ...prev, [roomId]: merged };
        });
      },
      onSignalStateSync: (states) => {
        setSignalStatesByRoom((prev) => {
          const roomMap = prev[roomId] || {};
          const merged = mergeSignalLifecycleMaps(roomMap, states);
          saveSignalLifecycleMap(merged);
          return { ...prev, [roomId]: merged };
        });
      },
      onDeleteMessages: (keys) => {
        addDeletedMessageKeys(roomId, keys);
        const delSet = new Set(keys);
        setMessagesByRoom((prev) => {
          const next = (prev[roomId] || []).filter(
            (m) => !getMessageMatchKeys(m).some((k) => delSet.has(k))
          );
          saveCachedMessages(roomId, next);
          return { ...prev, [roomId]: next };
        });
      },
      onSendFailed: (clientMsgId, errMsg) => {
        setMessagesByRoom((prev) => ({
          ...prev,
          [roomId]: (prev[roomId] || []).map((m) =>
            m.clientMsgId === clientMsgId ? { ...m, pending: false, sendFailed: true } : m
          ),
        }));
        if (errMsg) setErrorBanner(errMsg);
      },
    });

    sessionRef.current = session;
    return () => {
      session.close();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [activeRoomId, activeTab, isActive]);

  // Mark room read when viewing
  useEffect(() => {
    if (isActive && activeTab !== 'dm') {
      communityUnreadTracker.markChannelRead(activeRoomId);
    }
  }, [isActive, activeTab, activeRoomId]);

  const rawMessages = useMemo(
    () => messagesByRoom[activeRoomId] || [],
    [messagesByRoom, activeRoomId]
  );
  const roomSignalStates = useMemo(
    () => signalStatesByRoom[activeRoomId] || {},
    [signalStatesByRoom, activeRoomId]
  );

  // Real-time Community Sentiment Pulse & Top Discussed Pairs (Strictly derived from real messages)
  const floorInsights = useMemo(() => {
    const publicMsgs = messagesByRoom[DEFAULT_PUBLIC_CHANNEL_ID] || [];
    let buyCount = 0;
    let sellCount = 0;
    const pairCounts = new Map<string, number>();

    for (const m of publicMsgs) {
      if (m.signal?.side === 'BUY') buyCount += 1;
      if (m.signal?.side === 'SELL') sellCount += 1;
      const pair = extractMentionedPair(m);
      if (pair) {
        pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1);
      }
    }

    const totalSignals = buyCount + sellCount;
    const buyPct = totalSignals > 0 ? Math.round((buyCount / totalSignals) * 100) : 0;
    const sellPct = totalSignals > 0 ? 100 - buyPct : 0;
    const hotPairs = Array.from(pairCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([code, count]) => ({ code, count }));

    return { buyCount, sellCount, totalSignals, buyPct, sellPct, hotPairs };
  }, [messagesByRoom]);

  // Apply content, pair & search filters
  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawMessages.filter((m) => {
      if (contentFilter === 'signals' && !m.signal && !m.signalResult) return false;
      if (contentFilter === 'charts' && !m.imageDataUrl) return false;
      if (contentFilter === 'text' && (m.signal || m.imageDataUrl)) return false;

      if (pairFilter) {
        const pair = extractMentionedPair(m);
        if (pair !== pairFilter) return false;
      }

      if (q) {
        const hay = `${m.sender} ${m.text} ${m.signal?.symbolCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawMessages, contentFilter, pairFilter, searchQuery]);

  // Scroll to bottom on new messages if user is near bottom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || activeTab === 'dm') return;
    if (shouldAutoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [filteredMessages.length, activeTab, activeRoomId]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distFromBottom < 160;
  };

  const handleTabChange = (next: FloorViewTab) => {
    setActiveTab(next);
    setConfirmDeleteKey(null);
    setPairFilter(null);
    setContentFilter('all');
    if (next === 'public' || next === 'announcements') {
      saveCommunityTab(next);
      const roomId =
        next === 'announcements' ? ANNOUNCEMENTS_CHANNEL_ID : DEFAULT_PUBLIC_CHANNEL_ID;
      communityUnreadTracker.markChannelRead(roomId);
      shouldAutoScrollRef.current = true;
    }
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressChatImageFile(file);
      setPendingImage(compressed);
      setErrorBanner(null);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal memproses gambar.');
    }
  };

  const buildSetupPayload = (): { signal?: ChatSignalPayload; error?: string } => {
    if (!showSetupBuilder) return {};
    const entry = Number(setupEntry.replace(',', '.'));
    const sl = Number(setupSl.replace(',', '.'));
    const tp = Number(setupTp.replace(',', '.'));
    if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(sl) || sl <= 0 || !Number.isFinite(tp) || tp <= 0) {
      return { error: 'Isi harga Entry, SL, dan TP yang valid.' };
    }
    if (setupSide === 'BUY' && (sl >= entry || tp <= entry)) {
      return { error: 'Untuk BUY: SL harus di bawah Entry dan TP di atas Entry.' };
    }
    if (setupSide === 'SELL' && (sl <= entry || tp >= entry)) {
      return { error: 'Untuk SELL: SL harus di atas Entry dan TP di bawah Entry.' };
    }
    const symObj = ALL_SYMBOLS.find(
      (s) => s.code.toUpperCase() === setupSymbolCode.toUpperCase()
    );
    const decimals = symObj?.decimals ?? 2;
    const pipSize = getSignalPipSize(setupSymbolCode, symObj?.id, entry);
    const slPips = Math.max(1, Math.round(Math.abs(entry - sl) / pipSize));
    const tpPips = Math.max(1, Math.round(Math.abs(tp - entry) / pipSize));
    const symbolCode = resolveCanonicalSymbolCode(setupSymbolCode);

    return {
      signal: {
        symbolId: symObj?.id || symbolCode.toLowerCase(),
        symbolCode,
        side: setupSide,
        entry,
        sl,
        tp,
        slPips,
        tpPips,
        decimals,
      },
    };
  };

  const handleSend = () => {
    if (!isAuthenticated) {
      setErrorBanner('Silakan masuk ke akun MasterFX untuk mengirim pesan.');
      return;
    }
    if (activeTab === 'announcements' && !isAdmin) {
      setErrorBanner('Hanya Admin Desk yang dapat menerbitkan pengumuman.');
      return;
    }
    if (sending) return;

    const cleanText = draft.trim();
    const { signal, error: setupErr } = buildSetupPayload();
    if (setupErr) {
      setErrorBanner(setupErr);
      return;
    }
    if (!cleanText && !pendingImage && !signal) return;

    const roomId = activeRoomId;
    const clientMsgId = `mfx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();
    const optimistic: ChatMessageItem = {
      id: clientMsgId,
      room: roomId,
      createdAt: nowIso,
      sender: currentDisplayName,
      senderId: currentUserId,
      avatarUrl: user?.avatarUrl || undefined,
      isAdmin: isAdmin || undefined,
      text: cleanText,
      imageDataUrl: pendingImage || undefined,
      signal,
      replyTo: replyTarget || undefined,
      clientMsgId,
      pending: true,
    };

    shouldAutoScrollRef.current = true;
    setMessagesByRoom((prev) => ({
      ...prev,
      [roomId]: [...(prev[roomId] || []), optimistic],
    }));

    const sentImg = pendingImage;
    const sentReply = replyTarget;
    setDraft('');
    setPendingImage(null);
    setReplyTarget(null);
    if (showSetupBuilder) {
      setShowSetupBuilder(false);
      setSetupSl('');
      setSetupTp('');
    }
    setErrorBanner(null);
    setSending(true);

    const finalize = () => setSending(false);

    if (sessionRef.current) {
      sessionRef.current.sendMessage({
        text: cleanText,
        imageDataUrl: sentImg || undefined,
        signal,
        replyTo: sentReply || undefined,
        clientMsgId,
        createdAt: nowIso,
        onPersisted: (res) => {
          finalize();
          if (res?.message) {
            setMessagesByRoom((prev) => {
              const merged = mergeChatMessages(prev[roomId] || [], [res.message!], true);
              saveCachedMessages(roomId, merged);
              return { ...prev, [roomId]: merged };
            });
          } else if (res?.error) {
            setErrorBanner(res.error);
          }
        },
      });
    } else {
      finalize();
      void syncRoom(roomId, true);
    }
  };

  const handleDeleteMsg = async (msg: ChatMessageItem) => {
    const roomId = activeRoomId;
    const keys: string[] = [];
    if (msg.clientMsgId) keys.push(`cid:${msg.clientMsgId}`);
    if (msg.id) keys.push(`id:${String(msg.id)}`);
    setConfirmDeleteKey(null);
    addDeletedMessageKeys(roomId, keys);
    setMessagesByRoom((prev) => {
      const next = (prev[roomId] || []).filter(
        (m) => m.id !== msg.id && m.clientMsgId !== msg.clientMsgId
      );
      saveCachedMessages(roomId, next);
      return { ...prev, [roomId]: next };
    });
    if (msg.sendFailed) return;
    if (sessionRef.current) {
      await sessionRef.current.deleteMessages(keys);
    }
  };

  const handleCopyText = async (msg: ChatMessageItem) => {
    const key = msg.clientMsgId || String(msg.id);
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedKey(key);
      showToast('Pesan disalin');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      // ignore
    }
  };

  const canComposeInCurrentTab =
    activeTab === 'public' || (activeTab === 'announcements' && isAdmin);

  const floorUnread = unreadSnapshot.publicCount || 0;
  const annUnread = unreadSnapshot.announcementsCount || 0;

  return (
    <div className="relative w-full h-full flex flex-col bg-[#eef0f3] dark:bg-[#0d111a] text-[#131722] dark:text-[#e5e5e5] overflow-hidden select-none">
      {/* Native Floating Split-Capsule Header — matches other MasterFX menus */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-4xl mx-auto w-full flex items-center justify-between gap-2.5">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left shadow-sm">
            {activeTab === 'dm' && activeDmPeer ? (
              <button
                type="button"
                onClick={() => setActiveDmPeer(null)}
                aria-label="Kembali ke daftar pesan"
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] cursor-pointer shrink-0 active:scale-95 transition-all"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            ) : (
              <div className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                <TrendingUp className="w-[18px] h-[18px]" />
              </div>
            )}
            <div className="min-w-0 text-left">
              <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {activeTab === 'dm' && activeDmPeer
                  ? 'PESAN PRIBADI'
                  : currentSymbol?.code
                    ? `MASTERFX · ${currentSymbol.code}`
                    : 'MASTERFX'}
              </span>
              <h1 className="text-[13.5px] sm:text-[15px] font-black font-sans tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight whitespace-nowrap truncate">
                {activeTab === 'dm' && activeDmPeer ? activeDmPeer.fullName : 'TRADING FLOOR'}
              </h1>
            </div>
          </div>

          {/* Right Floating Capsule Action Group */}
          <div className="pointer-events-auto h-[50px] px-1.5 rounded-full fintech-capsule flex items-center gap-1 shrink-0 shadow-sm">
            {activeTab !== 'dm' && (
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen((v) => !v);
                  if (isSearchOpen) setSearchQuery('');
                }}
                aria-label="Cari diskusi"
                className={`w-[38px] h-[38px] rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                  isSearchOpen
                    ? 'bg-[#ea580c] text-white'
                    : 'text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-100 dark:hover:bg-[#1e222d]'
                }`}
              >
                <Search className="w-[17px] h-[17px]" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'dm') setDmRefreshSignal((n) => n + 1);
                else void syncRoom(activeRoomId, true);
              }}
              aria-label="Segarkan"
              className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-100 dark:hover:bg-[#1e222d] transition-all cursor-pointer active:scale-95"
            >
              <RefreshCw className={`w-[17px] h-[17px] ${isRefreshing ? 'animate-spin text-[#ea580c]' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Top Spacer to clear Floating Header */}
      <div className="shrink-0 h-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]" />

      {/* 3 Symmetrical Room Tabs: Floor | Pengumuman | Pesan */}
      {!(activeTab === 'dm' && activeDmPeer) && (
        <div className="shrink-0 px-3 sm:px-6 pb-2">
          <div className="max-w-4xl mx-auto rounded-2xl fintech-card px-1.5 grid grid-cols-3">
            {(
              [
                { id: 'public', label: 'Floor', icon: TrendingUp, unread: floorUnread },
                { id: 'announcements', label: 'Pengumuman', icon: Megaphone, unread: annUnread },
                { id: 'dm', label: 'Pesan', icon: MessageCircle, unread: 0 },
              ] as Array<{
                id: FloorViewTab;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
                unread: number;
              }>
            ).map((tab) => {
              const Icon = tab.icon;
              const isTabActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab.id)}
                  className={`relative py-2.5 px-1 text-[12.5px] sm:text-[13px] font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    isTabActive
                      ? 'text-[#131722] dark:text-white'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${isTabActive ? 'text-[#ea580c]' : ''}`} />
                  <span className="truncate">{tab.label}</span>
                  {tab.unread > 0 && !isTabActive && (
                    <span className="text-[10.5px] font-mono-num font-bold text-[#ea580c]">
                      {tab.unread > 99 ? '99+' : tab.unread}
                    </span>
                  )}
                  {isTabActive && (
                    <span className="absolute inset-x-3 bottom-0 h-[2.5px] bg-[#ea580c] rounded-full" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Search Bar */}
      <AnimatePresence>
        {isSearchOpen && activeTab !== 'dm' && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
            className="shrink-0 px-3 sm:px-6 pb-2"
          >
            <div className="max-w-4xl mx-auto px-3.5 py-2 rounded-2xl fintech-card flex items-center gap-2">
              <Search className="w-4 h-4 text-neutral-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pesan, nama trader, atau pair (mis. XAUUSD)..."
                className="flex-1 min-w-0 bg-transparent text-[13.5px] text-[#131722] dark:text-white placeholder:text-neutral-400 outline-none select-text"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-neutral-400 hover:text-[#131722] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error Banner */}
      {errorBanner && (
        <div className="shrink-0 px-4 sm:px-6 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200/70 dark:border-rose-900/50 text-[12.5px] text-[#f23645] flex items-center justify-between gap-2">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {activeTab === 'dm' ? (
        <DirectMessagePanel
          currentUserId={currentUserId}
          currentUserName={currentDisplayName}
          currentUserAvatar={user?.avatarUrl}
          currentUserIsAdmin={isAdmin}
          isAuthenticated={isAuthenticated}
          activePeer={activeDmPeer}
          onSelectPeer={setActiveDmPeer}
          onViewProfile={(t) => setDossierTarget(t)}
          onLightboxImage={(src) => setLightbox({ src })}
          refreshSignal={dmRefreshSignal}
          hideHeader={Boolean(activeDmPeer)}
        />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Live Sentiment Pulse & Filter Strip (Floor Tab Only) */}
          {activeTab === 'public' && (
            <div className="shrink-0 px-3 sm:px-6 pb-2 border-b border-neutral-200/70 dark:border-[#1e2433]">
              <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                {/* Symmetrical 4-Filter Control */}
                <div className="grid grid-cols-4 sm:flex sm:items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'signals', label: 'Sinyal' },
                      { id: 'charts', label: 'Chart' },
                      { id: 'text', label: 'Diskusi' },
                    ] as Array<{ id: FloorContentFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setContentFilter(f.id)}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[12px] font-semibold whitespace-nowrap text-center transition-colors cursor-pointer ${
                        contentFilter === f.id
                          ? 'bg-[#131722] dark:bg-white text-white dark:text-[#131722]'
                          : 'bg-white/80 dark:bg-[#1a202e] text-neutral-600 dark:text-neutral-400 border border-neutral-200/70 dark:border-[#2a3142] hover:text-[#131722] dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  {pairFilter && (
                    <button
                      type="button"
                      onClick={() => setPairFilter(null)}
                      className="col-span-4 sm:col-span-1 px-2.5 py-1.5 rounded-xl bg-[#ea580c] text-white text-[12px] font-mono-num font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{pairFilter}</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Real-Time Market Bias Meter & Active Pair Shortcuts */}
                {(floorInsights.totalSignals > 0 || floorInsights.hotPairs.length > 0) && (
                  <div className="flex items-center justify-between sm:justify-end gap-3 overflow-x-auto no-scrollbar text-[11px]">
                    {floorInsights.totalSignals > 0 && (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num font-semibold text-[#089981]">
                          BUY {floorInsights.buyPct}%
                        </span>
                        <div className="w-16 h-1.5 rounded-full bg-neutral-300/70 dark:bg-[#2a2e39] overflow-hidden flex">
                          <div
                            className="h-full bg-[#089981]"
                            style={{ width: `${floorInsights.buyPct}%` }}
                          />
                          <div
                            className="h-full bg-[#f23645]"
                            style={{ width: `${floorInsights.sellPct}%` }}
                          />
                        </div>
                        <span className="font-mono-num font-semibold text-[#f23645]">
                          SELL {floorInsights.sellPct}%
                        </span>
                      </div>
                    )}

                    {floorInsights.hotPairs.length > 0 && (
                      <div className="flex items-center gap-1 shrink-0">
                        {floorInsights.hotPairs.map((p) => (
                          <button
                            key={p.code}
                            type="button"
                            onClick={() =>
                              setPairFilter((cur) => (cur === p.code ? null : p.code))
                            }
                            className={`px-2 py-1 rounded-lg font-mono-num font-semibold transition-colors cursor-pointer ${
                              pairFilter === p.code
                                ? 'bg-[#ea580c]/15 text-[#ea580c]'
                                : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                            }`}
                          >
                            {p.code}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Real-Time Message Stream Wrapper (Scroll arrows anchored INSIDE so they NEVER overlap composer/setup card) */}
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
            >
              <div className="max-w-4xl mx-auto px-3 sm:px-6 py-3 space-y-1.5">
                {isLoadingRoom && rawMessages.length === 0 ? (
                  <MessagesChatSkeleton />
                ) : filteredMessages.length === 0 ? (
                  <div className="py-16 text-center max-w-sm mx-auto space-y-2 px-4">
                    <p className="text-[15px] font-bold text-[#131722] dark:text-white">
                      {activeTab === 'announcements'
                        ? 'Belum ada pengumuman resmi'
                        : pairFilter || contentFilter !== 'all' || searchQuery
                          ? 'Tidak ada pesan yang cocok'
                          : 'Ruang Trading Floor siap digunakan'}
                    </p>
                    <p className="text-[13px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      {activeTab === 'announcements'
                        ? 'Pembaruan sistem dan briefing pasar resmi MasterFX akan tampil di sini.'
                        : 'Bagikan analisis pasar, tangkapan chart SMC, atau setup Entry/SL/TP bersama trader lain.'}
                    </p>
                  </div>
                ) : (
                  filteredMessages.map((msg, idx) => {
                    const prev = idx > 0 ? filteredMessages[idx - 1] : null;
                    const dateKey = getDateKey(msg.createdAt);
                    const showDate = !prev || getDateKey(prev.createdAt) !== dateKey;
                    const msgKey = msg.clientMsgId || String(msg.id);
                    const sigKey = msg.clientMsgId ? `cid:${msg.clientMsgId}` : `id:${String(msg.id)}`;
                    const resolvedSignalState = msg.signalState || roomSignalStates[sigKey];
                    const isMine = Boolean(currentUserId && msg.senderId === currentUserId);
                    const canDelete = isMine || isAdmin;
                    const isGrouped =
                      !showDate &&
                      Boolean(prev) &&
                      prev!.senderId === msg.senderId &&
                      !msg.replyTo &&
                      !msg.signal &&
                      !prev!.signal;
                    const mentionedPair = extractMentionedPair(msg);

                    return (
                      <React.Fragment key={msgKey}>
                        {showDate && (
                          <div className="py-3 flex items-center justify-center">
                            <span className="px-3 py-1 rounded-full bg-white/85 dark:bg-[#1c212e]/90 border border-neutral-200/75 dark:border-[#2a3142] text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                              {formatDateDivider(msg.createdAt)}
                            </span>
                          </div>
                        )}

                        <article
                          className={`group flex items-end gap-2 ${
                            isMine ? 'justify-end' : 'justify-start'
                          } ${isGrouped ? 'mt-0.5' : 'mt-2'} ${msg.pending ? 'opacity-70' : ''}`}
                        >
                          {/* Peer Avatar Column (left side only, like WhatsApp) */}
                          {!isMine && (
                            <div className="w-8 shrink-0 flex justify-center self-start pt-0.5">
                              {!isGrouped && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDossierTarget({
                                      userId: msg.senderId,
                                      displayName: msg.sender,
                                      avatarUrl: msg.avatarUrl,
                                      isAdmin: msg.isAdmin,
                                    })
                                  }
                                  className="rounded-full overflow-hidden cursor-pointer hover:opacity-85 transition-opacity"
                                  aria-label={`Lihat kartu trader ${msg.sender}`}
                                >
                                  <UserAvatar
                                    src={msg.avatarUrl}
                                    name={msg.sender}
                                    seed={msg.senderId}
                                    size="sm"
                                    className="w-8 h-8 rounded-full"
                                  />
                                </button>
                              )}
                            </div>
                          )}

                          {/* WhatsApp-Style Chat Bubble: Own = Translucent Gray (Right) | Peer = White Card (Left) */}
                          <div
                            className={`min-w-[116px] max-w-[85%] sm:max-w-[70%] px-3.5 py-2.5 space-y-1.5 transition-colors ${
                              isMine
                                ? 'bg-neutral-400/20 dark:bg-white/[0.11] backdrop-blur-md border border-neutral-400/30 dark:border-white/[0.16] text-[#131722] dark:text-[#f1f3f5] rounded-2xl rounded-tr-[5px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                                : 'bg-white dark:bg-[#1c212e] border border-neutral-200/80 dark:border-[#2a3142] text-[#131722] dark:text-[#eceef2] rounded-2xl rounded-tl-[5px] shadow-[0_1px_3px_rgba(15,23,42,0.06)]'
                            }`}
                          >
                            {/* Peer Sender Header */}
                            {!isMine && !isGrouped && (
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDossierTarget({
                                      userId: msg.senderId,
                                      displayName: msg.sender,
                                      avatarUrl: msg.avatarUrl,
                                      isAdmin: msg.isAdmin,
                                    })
                                  }
                                  className="text-[12.5px] font-bold text-[#131722] dark:text-white hover:text-[#ea580c] transition-colors truncate cursor-pointer"
                                >
                                  {msg.sender}
                                </button>
                                {msg.isAdmin && (
                                  <>
                                    <ShieldCheck
                                      className="w-3.5 h-3.5 text-[#ea580c] shrink-0"
                                      aria-label="Admin Desk"
                                    />
                                    <span className="text-[10.5px] font-semibold text-[#ea580c]">
                                      Admin Desk
                                    </span>
                                  </>
                                )}
                                {mentionedPair && !msg.signal && (
                                  <button
                                    type="button"
                                    onClick={() => setPairFilter(mentionedPair)}
                                    className="text-[10.5px] font-mono-num font-semibold text-[#ea580c] hover:underline cursor-pointer"
                                  >
                                    #{mentionedPair}
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Own pair shortcut if mentioned */}
                            {isMine && mentionedPair && !msg.signal && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setPairFilter(mentionedPair)}
                                  className="text-[10.5px] font-mono-num font-semibold text-[#ea580c] hover:underline cursor-pointer"
                                >
                                  #{mentionedPair}
                                </button>
                              </div>
                            )}

                            {/* Reply Reference */}
                            {msg.replyTo && (
                              <div
                                className={`rounded-xl px-2.5 py-1.5 text-[11.5px] flex items-center gap-1.5 min-w-0 ${
                                  isMine
                                    ? 'bg-black/[0.06] dark:bg-black/25 text-[#131722]/85 dark:text-neutral-200'
                                    : 'bg-neutral-100 dark:bg-[#141824] text-neutral-600 dark:text-neutral-300'
                                }`}
                              >
                                <Reply className="w-3 h-3 text-[#ea580c] shrink-0" />
                                <span className="font-semibold shrink-0">{msg.replyTo.sender}:</span>
                                <span className="truncate">{msg.replyTo.text}</span>
                              </div>
                            )}

                            {/* Chart Screenshot */}
                            {msg.imageDataUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightbox({ src: msg.imageDataUrl!, caption: msg.text || undefined })
                                }
                                className="block w-full max-w-sm rounded-xl overflow-hidden border border-black/10 dark:border-white/10 bg-black/5 dark:bg-black/30 cursor-zoom-in"
                              >
                                <img
                                  src={msg.imageDataUrl}
                                  alt="Tangkapan chart komunitas"
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="max-h-72 w-full object-cover block"
                                />
                              </button>
                            )}

                            {/* Structured Trade Setup Ticket */}
                            {msg.signal && (
                              <div className="pt-0.5">
                                <TradeSetupTicket
                                  signal={msg.signal}
                                  signalState={resolvedSignalState}
                                  signalResult={msg.signalResult}
                                  onSelectSymbol={(sym) => setPairFilter(sym)}
                                />
                              </div>
                            )}

                            {/* Message Text */}
                            {msg.text && (
                              <p className="text-[13.5px] sm:text-[14px] leading-relaxed whitespace-pre-wrap break-words select-text">
                                {msg.text}
                              </p>
                            )}

                            {/* Bubble Footer: Actions (left) + Timestamp (right) */}
                            <div className="pt-0.5 flex items-center justify-between gap-4 text-[10.5px] text-neutral-500 dark:text-neutral-400">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {!msg.pending && canComposeInCurrentTab && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplyTarget({
                                        id: msg.id,
                                        sender: msg.sender,
                                        senderIsAdmin: msg.isAdmin,
                                        text: buildReplySnippet(msg),
                                      });
                                      composerInputRef.current?.focus();
                                    }}
                                    className="inline-flex items-center gap-1 hover:text-[#ea580c] transition-colors cursor-pointer"
                                  >
                                    <Reply className="w-3 h-3" />
                                    <span>Balas</span>
                                  </button>
                                )}

                                {!msg.pending && msg.text && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyText(msg)}
                                    className="inline-flex items-center gap-1 hover:text-[#131722] dark:hover:text-white transition-colors cursor-pointer"
                                  >
                                    {copiedKey === msgKey ? (
                                      <Check className="w-3 h-3 text-[#089981]" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>Salin</span>
                                  </button>
                                )}

                                {!msg.pending &&
                                  canDelete &&
                                  (confirmDeleteKey === msgKey ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteMsg(msg)}
                                        className="px-1.5 py-0.5 rounded bg-[#f23645] text-white font-semibold cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(null)}
                                        className="hover:text-[#131722] dark:hover:text-white cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteKey(msgKey)}
                                      aria-label="Hapus pesan"
                                      className="inline-flex items-center gap-1 hover:text-[#f23645] transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span className="hidden sm:inline">Hapus</span>
                                    </button>
                                  ))}
                              </div>

                              <span
                                className={`font-mono-num shrink-0 whitespace-nowrap ${
                                  msg.sendFailed ? 'text-[#f23645] font-semibold' : ''
                                }`}
                              >
                                {msg.pending
                                  ? 'Mengirim...'
                                  : msg.sendFailed
                                    ? 'Gagal'
                                    : formatMsgTime(msg.createdAt)}
                              </span>
                            </div>
                          </div>
                        </article>
                      </React.Fragment>
                    );
                  })
                )}
                <div className="h-3" />
              </div>
            </div>

            {/* Scroll Arrows anchored inside the message stream wrapper — NEVER overlaps setup builder or composer */}
            <FloatingScrollButtons
              containerRef={scrollContainerRef}
              idPrefix="floor"
              isActive={isActive && activeTab !== 'dm'}
              bottomOffset="12px"
            />
          </div>

          {/* Floating Capsule Composer Dock (sits cleanly above bottom nav bar) */}
          <div className="shrink-0 px-3 sm:px-6 pt-2 pb-[calc(76px+max(8px,env(safe-area-inset-bottom,0px)))] bg-gradient-to-t from-[#eef0f3] via-[#eef0f3]/95 to-transparent dark:from-[#0d111a] dark:via-[#0d111a]/95">
            <div className="max-w-4xl mx-auto space-y-2">
              {!canComposeInCurrentTab ? (
                <div className="py-2.5 px-4 rounded-2xl fintech-capsule text-center text-[12.5px] text-neutral-500 dark:text-neutral-400">
                  Saluran Pengumuman resmi hanya dapat diterbitkan oleh Admin Desk.
                </div>
              ) : (
                <>
                  {/* Reply Preview */}
                  {replyTarget && (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-[#1e222d] text-[12px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <Reply className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                        <span className="font-semibold text-[#131722] dark:text-white shrink-0">
                          Membalas {replyTarget.sender}:
                        </span>
                        <span className="text-neutral-500 dark:text-neutral-400 truncate">
                          {replyTarget.text}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyTarget(null)}
                        className="p-1 text-neutral-400 hover:text-[#131722] dark:hover:text-white cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Collapsible Structured Trade Setup Builder */}
                  <AnimatePresence>
                    {showSetupBuilder && (
                      <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 8 }}
                        transition={{ duration: 0.16 }}
                        className="p-3.5 rounded-2xl fintech-card shadow-md space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-bold text-[#131722] dark:text-white">
                            Lampirkan Setup Trading
                          </span>
                          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-neutral-100 dark:bg-[#141824]">
                            <button
                              type="button"
                              onClick={() => setSetupSide('BUY')}
                              className={`px-2.5 py-1 rounded-md text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                setupSide === 'BUY'
                                  ? 'bg-[#089981] text-white'
                                  : 'text-neutral-600 dark:text-neutral-400'
                              }`}
                            >
                              <ArrowUpRight className="w-3 h-3" />
                              BUY
                            </button>
                            <button
                              type="button"
                              onClick={() => setSetupSide('SELL')}
                              className={`px-2.5 py-1 rounded-md text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                setupSide === 'SELL'
                                  ? 'bg-[#f23645] text-white'
                                  : 'text-neutral-600 dark:text-neutral-400'
                              }`}
                            >
                              <ArrowDownRight className="w-3 h-3" />
                              SELL
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <select
                            value={setupSymbolCode}
                            onChange={(e) => setSetupSymbolCode(e.target.value)}
                            className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12.5px] font-mono-num font-semibold outline-none"
                          >
                            {ALL_SYMBOLS.slice(0, 24).map((sym) => (
                              <option key={sym.id} value={sym.code}>
                                {sym.code}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={setupEntry}
                            onChange={(e) => setSetupEntry(e.target.value)}
                            placeholder="Entry"
                            className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12.5px] font-mono-num outline-none focus:border-[#ea580c] select-text"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            value={setupSl}
                            onChange={(e) => setSetupSl(e.target.value)}
                            placeholder="Stop Loss"
                            className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12.5px] font-mono-num outline-none focus:border-[#f23645] select-text"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            value={setupTp}
                            onChange={(e) => setSetupTp(e.target.value)}
                            placeholder="Take Profit"
                            className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12.5px] font-mono-num outline-none focus:border-[#089981] select-text"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Pending Image Preview */}
                  {pendingImage && (
                    <div className="inline-flex items-center gap-2 p-1.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c]">
                      <img
                        src={pendingImage}
                        alt="Pratinjau chart"
                        className="w-12 h-12 rounded-lg object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPendingImage(null)}
                        aria-label="Hapus gambar"
                        className="p-1.5 rounded-lg text-neutral-500 hover:text-[#f23645] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Floating Capsule Input Row */}
                  <div className="flex items-end gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handlePickImage(e)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Lampirkan tangkapan chart"
                      aria-label="Lampirkan gambar"
                      className="w-[46px] h-[46px] rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] shrink-0 cursor-pointer transition-all active:scale-95 shadow-sm"
                    >
                      <ImagePlus className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSetupBuilder((v) => !v)}
                      title="Lampirkan setup BUY/SELL"
                      aria-label="Buat setup trading"
                      className={`w-[46px] h-[46px] rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-all active:scale-95 shadow-sm ${
                        showSetupBuilder
                          ? 'bg-[#ea580c] border border-[#ea580c] text-white'
                          : 'fintech-capsule hover:border-[#ea580c]/50 text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c]'
                      }`}
                    >
                      <SlidersHorizontal className="w-[18px] h-[18px]" />
                    </button>

                    <div className="flex-1 min-w-0 min-h-[46px] rounded-[23px] fintech-capsule pl-4 pr-1.5 py-1.5 flex items-end gap-2 focus-within:border-[#ea580c]/70 transition-colors shadow-sm">
                      <textarea
                        ref={composerInputRef}
                        rows={1}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onFocus={() => onComposerFocusChange?.(true)}
                        onBlur={() => onComposerFocusChange?.(false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSend();
                          }
                        }}
                        placeholder={
                          isAuthenticated
                            ? activeTab === 'announcements'
                              ? 'Tulis pengumuman...'
                              : 'Tulis pesan...'
                            : 'Masuk untuk diskusi...'
                        }
                        maxLength={2000}
                        className="flex-1 min-w-0 max-h-24 py-1.5 bg-transparent text-[14px] leading-[1.35] text-[#131722] dark:text-white placeholder:text-neutral-400 outline-none resize-none no-scrollbar select-text"
                      />
                      <button
                        type="button"
                        disabled={sending || (!draft.trim() && !pendingImage && !showSetupBuilder)}
                        onClick={handleSend}
                        aria-label="Kirim pesan"
                        className="w-[34px] h-[34px] rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white flex items-center justify-center shrink-0 disabled:opacity-40 transition-all cursor-pointer active:scale-95"
                      >
                        {sending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Copy Toast */}
      <AnimatePresence>
        {toastText && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-xl bg-[#131722] dark:bg-white text-white dark:text-[#131722] text-[12.5px] font-semibold shadow-lg pointer-events-none"
          >
            {toastText}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Trader Dossier Sheet */}
      <TraderDossierSheet
        target={dossierTarget}
        currentUserId={currentUserId}
        isAuthenticated={isAuthenticated}
        onClose={() => setDossierTarget(null)}
        onStartDm={(peer) => {
          setActiveDmPeer(peer);
          setActiveTab('dm');
        }}
        onLightboxImage={(src, caption) => setLightbox({ src, caption })}
      />

      {/* Chart Lightbox */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {lightbox && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setLightbox(null)}
                className="fixed inset-0 z-[140] bg-black/90 flex flex-col items-center justify-center p-4 cursor-zoom-out"
              >
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
                <img
                  src={lightbox.src}
                  alt={lightbox.caption || 'Lampiran chart'}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[82vh] rounded-xl object-contain"
                  onClick={(e) => e.stopPropagation()}
                />
                {lightbox.caption && (
                  <p className="mt-3 text-center max-w-lg text-white/90 text-[13px]">
                    {lightbox.caption}
                  </p>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
});

MessagesView.displayName = 'MessagesView';
