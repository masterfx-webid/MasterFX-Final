import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Bot,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Globe,
  Home,
  KeyRound,
  LineChart,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Pencil,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  compressAvatarImageFile,
  fetchPublicUserPosts,
  persistCommunityDelete,
  type UserProfilePostItem,
} from '../services/communityChatService';
import {
  formatCurrencyCompact,
  loadBacktestAccount,
} from '../services/backtestService';
import {
  getCurrentBridgeServerId,
  getPreloadingIframeServer,
  MASTERFX_SERVERS,
  type MasterFxServerItem,
  requestSwitchServer,
  subscribeActiveIframeServer,
  subscribePreloadingIframeServer,
} from '../services/serverBridgeService';
import { isAdminRole } from '../types/auth';
import type {
  BacktestAccountState,
  JournalAccountSession,
  JournalAccountSummary,
  NavigationTab,
  TradingAccountMode,
} from '../types';
import { USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import { UserAvatar } from './UserAvatar';
import { TradeSetupTicket } from './TradeSetupTicket';
import { FloatingScrollButtons } from './FloatingScrollButtons';

export interface UserPreferences {
  language: 'id' | 'en';
}

interface TraderPlaybook {
  tradingStyle: string;
  favoritePairs: string;
  primarySession: string;
  riskPerTrade: string;
}

type ProfileDeskTab = 'playbook' | 'signals' | 'charts';

const PREFS_STORAGE_KEY = 'masterfx_user_preferences';
const DEFAULT_PREFS: UserPreferences = { language: 'id' };

const DEFAULT_PLAYBOOK: TraderPlaybook = {
  tradingStyle: 'SMC / Intraday',
  favoritePairs: 'XAUUSD, EURUSD',
  primarySession: 'London & New York',
  riskPerTrade: '1%',
};

const STYLE_OPTIONS = ['Scalping', 'Intraday', 'SMC / Intraday', 'Swing Trading', 'Position'];
const SESSION_OPTIONS = ['Asia (Tokyo)', 'London', 'New York', 'London & New York', 'Full Session'];
const RISK_OPTIONS = ['0.25%', '0.5%', '1%', '1.5%', '2%', '3%'];

function loadUserPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return { language: parsed?.language === 'en' ? 'en' : 'id' };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadPlaybook(userId?: string | null): TraderPlaybook {
  if (typeof window === 'undefined' || !userId) return DEFAULT_PLAYBOOK;
  try {
    const raw = window.localStorage.getItem(`masterfx_trader_playbook_${userId}`);
    if (!raw) return DEFAULT_PLAYBOOK;
    const parsed = JSON.parse(raw);
    return {
      tradingStyle:
        typeof parsed?.tradingStyle === 'string' && parsed.tradingStyle.trim()
          ? parsed.tradingStyle.trim()
          : DEFAULT_PLAYBOOK.tradingStyle,
      favoritePairs:
        typeof parsed?.favoritePairs === 'string' && parsed.favoritePairs.trim()
          ? parsed.favoritePairs.trim()
          : DEFAULT_PLAYBOOK.favoritePairs,
      primarySession:
        typeof parsed?.primarySession === 'string' && parsed.primarySession.trim()
          ? parsed.primarySession.trim()
          : DEFAULT_PLAYBOOK.primarySession,
      riskPerTrade:
        typeof parsed?.riskPerTrade === 'string' && parsed.riskPerTrade.trim()
          ? parsed.riskPerTrade.trim()
          : DEFAULT_PLAYBOOK.riskPerTrade,
    };
  } catch {
    return DEFAULT_PLAYBOOK;
  }
}

function savePlaybook(userId: string, pb: TraderPlaybook): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`masterfx_trader_playbook_${userId}`, JSON.stringify(pb));
  } catch {
    // ignore quota errors
  }
}

interface MarketSessionStatus {
  id: string;
  name: string;
  hoursUtc: string;
  open: boolean;
}

function getMarketSessions(nowUtc: Date): MarketSessionStatus[] {
  const hour = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
  const day = nowUtc.getUTCDay(); // 0 Sun, 6 Sat
  const isWeekend =
    day === 6 || (day === 0 && hour < 22) || (day === 5 && hour >= 22);

  const inRange = (start: number, end: number) => {
    if (isWeekend) return false;
    if (start < end) return hour >= start && hour < end;
    return hour >= start || hour < end;
  };

  return [
    { id: 'sydney', name: 'Sydney', hoursUtc: '22–07 UTC', open: inRange(22, 7) },
    { id: 'tokyo', name: 'Tokyo', hoursUtc: '00–09 UTC', open: inRange(0, 9) },
    { id: 'london', name: 'London', hoursUtc: '08–17 UTC', open: inRange(8, 17) },
    { id: 'newyork', name: 'New York', hoursUtc: '13–22 UTC', open: inRange(13, 22) },
  ];
}

function formatDateShort(tsMs: number, isEn: boolean): string {
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(isEn ? 'en-US' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

interface ProfileViewProps {
  onBack: () => void;
  onNavigate: (tab: NavigationTab) => void;
  appTheme: 'light' | 'dark';
  onToggleAppTheme: () => void;
  tradingMode?: TradingAccountMode;
  activeAccount?: BacktestAccountState | null;
  journalSession?: JournalAccountSession | null;
  journalSummary?: JournalAccountSummary | null;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onBack: _onBack,
  onNavigate,
  appTheme,
  onToggleAppTheme,
  tradingMode = 'backtest',
  activeAccount = null,
  journalSession = null,
  journalSummary = null,
}) => {
  const { user, setUser, logout, isLoading } = useAuth();
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [activeTab, setActiveTab] = useState<ProfileDeskTab>('playbook');
  const [showNavMenu, setShowNavMenu] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showPasswordSheet, setShowPasswordSheet] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string; date?: string } | null>(null);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  // Server bridge state
  const [activeServerId, setActiveServerId] = useState<string | null>(() => getCurrentBridgeServerId());
  const [preloadServer, setPreloadServer] = useState<MasterFxServerItem | null>(() =>
    getPreloadingIframeServer()
  );

  // Fallback backtest account state (when activeAccount prop is not passed)
  const [fallbackAccountState, setFallbackAccountState] = useState<BacktestAccountState | null>(() => {
    try {
      return loadBacktestAccount();
    } catch {
      return null;
    }
  });

  // Real community activity
  const [setups, setSetups] = useState<UserProfilePostItem[]>([]);
  const [charts, setCharts] = useState<UserProfilePostItem[]>([]);
  const [activityCounts, setActivityCounts] = useState({ posts: 0, setups: 0, replies: 0, media: 0, total: 0 });
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Edit profile form
  const [playbook, setPlaybook] = useState<TraderPlaybook>(() => loadPlaybook(user?.id));
  const [editName, setEditName] = useState(user?.fullName || '');
  const [editBio, setEditBio] = useState(user?.bio || '');
  const [editAvatar, setEditAvatar] = useState<string | null>(user?.avatarUrl || null);
  const [editPlaybook, setEditPlaybook] = useState<TraderPlaybook>(() => loadPlaybook(user?.id));
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const isEn = prefs.language === 'en';
  const isAdmin = Boolean(user && isAdminRole(user.role));
  const displayName = (user?.fullName || user?.username || 'Trader').trim();

  // Keep market session clock fresh every 60s
  useEffect(() => {
    const t = window.setInterval(() => setNowTick(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // Subscribe to server switcher updates
  useEffect(() => {
    const unsub1 = subscribeActiveIframeServer((srv) => {
      setActiveServerId(srv ? srv.id : getCurrentBridgeServerId());
    });
    const unsub2 = subscribePreloadingIframeServer((srv) => {
      setPreloadServer(srv);
    });
    return () => {
      unsub1();
      unsub2();
    };
  }, []);

  // Sync fallback account & playbook on user state hydration
  useEffect(() => {
    const reload = () => {
      try {
        setFallbackAccountState(loadBacktestAccount());
      } catch {
        // ignore
      }
      setPlaybook(loadPlaybook(user?.id));
    };
    reload();
    window.addEventListener(USER_STATE_HYDRATED_EVENT, reload);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, reload);
  }, [user?.id]);

  // Load real community setups & chart screenshots
  const loadActivity = useCallback(async (userId: string) => {
    setFeedLoading(true);
    setFeedError(null);
    const res = await fetchPublicUserPosts(userId);
    if (res.error) {
      setFeedError(res.error);
    }
    setSetups(res.setups || res.posts.filter((p) => Boolean(p.signal)));
    setCharts(res.media || []);
    setActivityCounts(res.counts);
    setFeedLoading(false);
  }, []);

  useEffect(() => {
    if (user?.id) {
      void loadActivity(user.id);
    } else {
      setSetups([]);
      setCharts([]);
      setActivityCounts({ posts: 0, setups: 0, replies: 0, media: 0, total: 0 });
    }
  }, [user?.id, loadActivity]);

  const marketSessions = useMemo(() => getMarketSessions(nowTick), [nowTick]);

  const isMetaTraderMode = tradingMode === 'metatrader' && Boolean(journalSession);
  const resolvedAccount = activeAccount || fallbackAccountState;

  const performance = useMemo(() => {
    const balance = isMetaTraderMode
      ? (journalSummary?.balance ?? resolvedAccount?.balance ?? 0)
      : (resolvedAccount ? resolvedAccount.balance : 0);
    const equity = isMetaTraderMode
      ? (journalSummary?.equity ?? resolvedAccount?.equity ?? balance)
      : (resolvedAccount ? resolvedAccount.equity : balance);
    const currency = isMetaTraderMode
      ? (resolvedAccount?.currency || 'USD')
      : (resolvedAccount ? resolvedAccount.currency : 'USD');
    const openCount = resolvedAccount ? resolvedAccount.openPositions.length : 0;
    const closedTrades = resolvedAccount ? resolvedAccount.closedTrades : [];
    const closedCount = closedTrades.length;
    const wins = closedTrades.filter((t) => (t.realizedPnl ?? 0) > 0).length;
    const winRate = closedCount > 0 ? Math.round((wins / closedCount) * 100) : null;
    const totalPnl = closedTrades.reduce((sum, t) => sum + (Number(t.realizedPnl) || 0), 0);
    const hasBalance = isMetaTraderMode ? Boolean(journalSummary || resolvedAccount) : Boolean(resolvedAccount);
    const accountLabel = isMetaTraderMode
      ? `${journalSession?.platform || 'MT5'} · ${journalSession?.tradeMode || 'LIVE'}`
      : isEn
        ? 'Backtest Account'
        : 'Akun Backtest';
    const brokerSubtitle = isMetaTraderMode
      ? [journalSession?.brokerName || journalSession?.companyName, journalSession?.accountNumber ? `#${journalSession.accountNumber}` : '']
          .filter(Boolean)
          .join(' · ')
      : isEn
        ? 'Simulation Mode'
        : 'Mode Simulasi';
    return {
      balanceFormatted: hasBalance ? formatCurrencyCompact(balance, currency) : '—',
      equityFormatted: hasBalance ? formatCurrencyCompact(equity, currency) : '—',
      balanceLabel: isMetaTraderMode
        ? (isEn ? 'MT Balance' : 'Saldo MetaTrader')
        : (isEn ? 'Sim Balance' : 'Saldo Simulasi'),
      openCount,
      closedCount,
      winRate,
      totalPnl,
      currency,
      accountLabel,
      brokerSubtitle,
    };
  }, [isMetaTraderMode, journalSummary, journalSession, resolvedAccount, isEn]);

  const activeServerLabel = useMemo(() => {
    if (!activeServerId) return isEn ? 'Home' : 'Utama';
    const found = MASTERFX_SERVERS.find((s) => s.id === activeServerId);
    return found ? found.label : activeServerId;
  }, [activeServerId, isEn]);

  const updatePref = <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const openEditSheet = () => {
    if (!user) return;
    setEditName(user.fullName || '');
    setEditBio(user.bio || '');
    setEditAvatar(user.avatarUrl || null);
    setEditPlaybook(loadPlaybook(user.id));
    setSaveFeedback(null);
    setIsEditing(true);
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressAvatarImageFile(file);
      setEditAvatar(compressed);
      setSaveFeedback(null);
    } catch (err: any) {
      setSaveFeedback({ type: 'err', text: err?.message || 'Gagal memproses foto.' });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saveBusy) return;
    const cleanName = editName.trim();
    if (cleanName.length < 2) {
      setSaveFeedback({
        type: 'err',
        text: isEn ? 'Name must be at least 2 characters.' : 'Nama minimal 2 karakter.',
      });
      return;
    }
    setSaveBusy(true);
    setSaveFeedback(null);
    try {
      const res = await authApi.updateProfile({
        fullName: cleanName,
        bio: editBio.trim() || null,
        avatarUrl: editAvatar,
      });
      if (res?.user) {
        setUser(res.user);
      }
      savePlaybook(user.id, editPlaybook);
      setPlaybook(editPlaybook);
      setIsEditing(false);
    } catch (err: any) {
      setSaveFeedback({
        type: 'err',
        text: err?.message || (isEn ? 'Failed to save profile.' : 'Gagal menyimpan profil.'),
      });
    } finally {
      setSaveBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdBusy) return;
    if (newPassword.length < 8) {
      setPwdFeedback({
        type: 'err',
        text: isEn ? 'New password must be at least 8 characters.' : 'Password baru minimal 8 karakter.',
      });
      return;
    }
    setPwdBusy(true);
    setPwdFeedback(null);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPwdFeedback({
        type: 'ok',
        text: isEn ? 'Password updated.' : 'Password berhasil diperbarui.',
      });
      window.setTimeout(() => {
        setShowPasswordSheet(false);
        setPwdFeedback(null);
      }, 900);
    } catch (err: any) {
      setPwdFeedback({
        type: 'err',
        text: err?.message || (isEn ? 'Failed to update password.' : 'Gagal memperbarui password.'),
      });
    } finally {
      setPwdBusy(false);
    }
  };

  const handleDeleteSetup = async (item: UserProfilePostItem) => {
    setConfirmDeleteId(null);
    const prevSetups = setups;
    const prevCharts = charts;
    setSetups((cur) => cur.filter((x) => x.id !== item.id));
    setCharts((cur) => cur.filter((x) => x.id !== item.id));
    const res = await persistCommunityDelete(item.room, [`id:${item.id}`]);
    if (!res.ok) {
      setSetups(prevSetups);
      setCharts(prevCharts);
    } else if (user?.id) {
      void loadActivity(user.id);
    }
  };

  const utcTimeStr = useMemo(() => {
    const h = String(nowTick.getUTCHours()).padStart(2, '0');
    const m = String(nowTick.getUTCMinutes()).padStart(2, '0');
    return `${h}:${m} UTC`;
  }, [nowTick]);

  return (
    <div className="relative w-full h-full flex flex-col bg-[#f6f7f9] dark:bg-[#0e121a] text-[#131722] dark:text-[#e5e5e5] overflow-hidden select-none">
      {/* Native Floating Split-Capsule Header — matches other MasterFX menus */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-4xl mx-auto w-full flex items-center justify-between gap-2.5">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left shadow-sm">
            <div className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <UserIcon className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {user ? (isMetaTraderMode ? `${journalSession?.platform || 'MT5'} TERHUBUNG` : 'MASTERFX') : 'MASTERFX'}
              </span>
              <h1 className="text-[13.5px] sm:text-[15px] font-black font-sans tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight whitespace-nowrap truncate">
                {isEn ? 'TRADER DESK' : 'IDENTITAS TRADER'}
              </h1>
            </div>
          </div>

          {/* Right Floating Capsule Buttons */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {user && (
              <button
                type="button"
                onClick={openEditSheet}
                aria-label={isEn ? 'Edit profile' : 'Ubah profil'}
                className="h-[50px] px-4 rounded-full fintech-capsule hover:border-[#ea580c]/50 text-[12.5px] font-bold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer active:scale-95 shadow-sm"
              >
                <Pencil className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                <span>{isEn ? 'Edit' : 'Ubah'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowNavMenu(true)}
              aria-label={isEn ? 'Open settings & servers' : 'Buka pengaturan & server'}
              className="w-[50px] h-[50px] rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm"
            >
              <Menu className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main
        ref={mainScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[calc(98px+env(safe-area-inset-bottom,0px))]"
      >
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 pt-[calc(66px+max(10px,env(safe-area-inset-top,10px)))] space-y-4 sm:space-y-5">
          {isLoading ? (
            <div className="py-20 flex items-center justify-center gap-2.5 text-[13.5px] text-neutral-500">
              <Loader2 className="w-4.5 h-4.5 animate-spin text-[#ea580c]" />
              <span>{isEn ? 'Loading trader profile...' : 'Memuat identitas trader...'}</span>
            </div>
          ) : !user ? (
            <div className="py-16 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl fintech-card flex items-center justify-center text-[#ea580c]">
                <UserIcon className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-[20px] font-bold text-[#131722] dark:text-white">
                  {isEn ? 'Sign in to your Trader Desk' : 'Masuk ke Ruang Kerja Trader'}
                </h2>
                <p className="text-[14px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  {isEn
                    ? 'Save your trading playbook, monitor shared setups, and sync preferences across devices.'
                    : 'Simpan playbook trading, pantau jejak sinyal Anda, dan sinkronkan preferensi antar perangkat.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('account')}
                className="min-h-[44px] px-6 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
              >
                {isEn ? 'Go to Account' : 'Buka Akun'}
              </button>
            </div>
          ) : (
            <>
              {/* Trader Passport Card (Symmetric Horizontal Layout) */}
              <section className="rounded-2xl fintech-card p-4 sm:p-5">
                <div className="flex items-start sm:items-center gap-3.5 sm:gap-5">
                  <button
                    type="button"
                    onClick={openEditSheet}
                    aria-label={isEn ? 'Change avatar' : 'Ubah foto'}
                    className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-neutral-100 dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] shrink-0 cursor-pointer group"
                  >
                    <UserAvatar
                      src={user.avatarUrl}
                      name={displayName}
                      seed={user.id}
                      size="lg"
                      className="w-full h-full rounded-none"
                    />
                    <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                      <Camera className="w-4.5 h-4.5" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="text-[19px] sm:text-[22px] font-bold tracking-tight text-[#131722] dark:text-white leading-tight truncate">
                        {displayName}
                      </h2>
                      {isAdmin && (
                        <ShieldCheck
                          className="w-4.5 h-4.5 text-[#ea580c] shrink-0"
                          aria-label="Admin MasterFX"
                        />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-neutral-600 dark:text-neutral-400">
                      <span className={isAdmin ? 'font-semibold text-[#ea580c]' : 'font-medium'}>
                        {isAdmin ? 'Admin Desk' : 'Trader Member'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{playbook.tradingStyle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{playbook.favoritePairs}</span>
                    </div>

                    {user.bio ? (
                      <p className="text-[13px] text-neutral-700 dark:text-neutral-300 leading-relaxed pt-1">
                        {user.bio}
                      </p>
                    ) : (
                      <p className="text-[12.5px] text-neutral-400 dark:text-neutral-500 pt-1">
                        {isEn
                          ? 'Add your strategy notes in Edit to complete your trader desk.'
                          : 'Tambahkan catatan strategi Anda melalui tombol Ubah untuk melengkapi profil trader.'}
                      </p>
                    )}
                  </div>
                </div>

                {/* Active Trading Account Mode Strip (Adapts to MetaTrader vs Backtest) */}
                <button
                  type="button"
                  onClick={() => onNavigate('account')}
                  className="mt-4 w-full rounded-xl fintech-subcard px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-[#ea580c]/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isMetaTraderMode ? 'bg-[#089981]' : 'bg-[#ea580c]'
                        }`}
                      />
                      <span className="text-[12.5px] font-bold text-[#131722] dark:text-white truncate">
                        {performance.accountLabel}
                      </span>
                    </div>
                    {performance.brokerSubtitle && (
                      <p className="text-[11px] font-mono-num text-neutral-500 dark:text-neutral-400 truncate mt-0.5 pl-4">
                        {performance.brokerSubtitle}
                      </p>
                    )}
                  </div>
                  <span className="text-[11.5px] font-semibold text-[#ea580c] shrink-0 inline-flex items-center gap-0.5">
                    {isEn ? 'Manage' : 'Kelola'}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                {/* Live Global Market Sessions Strip */}
                <div className="mt-4 pt-4 border-t border-neutral-200/70 dark:border-[#252a37]">
                  <div className="flex items-center justify-between gap-2 mb-2.5 text-[12px] text-neutral-500 dark:text-neutral-400">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Clock className="w-3.5 h-3.5" />
                      {isEn ? 'Global Forex Sessions' : 'Sesi Pasar Global'}
                    </span>
                    <span className="font-mono-num tabular-nums">{utcTimeStr}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {marketSessions.map((s) => (
                      <div
                        key={s.id}
                        className={`rounded-xl px-3 py-2.5 border transition-colors ${
                          s.open
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-[#089981]/35'
                            : 'fintech-subcard'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-semibold text-[#131722] dark:text-white">
                            {s.name}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              s.open
                                ? 'text-[#089981] dark:text-[#22c55e]'
                                : 'text-neutral-400 dark:text-neutral-500'
                            }`}
                          >
                            {s.open ? (isEn ? 'Open' : 'Buka') : isEn ? 'Closed' : 'Tutup'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                          {s.hoursUtc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* 4-Tile Symmetrical Real Performance Grid (Adapts to Backtest vs MetaTrader) */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="rounded-2xl fintech-card p-3.5 sm:p-4 flex flex-col justify-between min-h-[82px]">
                  <div className="text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                    {performance.balanceLabel}
                  </div>
                  <div className="mt-1.5 text-[18px] sm:text-[19px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-white truncate">
                    {performance.balanceFormatted}
                  </div>
                  {isMetaTraderMode && (
                    <div className="text-[10.5px] font-mono-num text-neutral-400 dark:text-neutral-500 truncate mt-0.5">
                      Eq {performance.equityFormatted}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl fintech-card p-3.5 sm:p-4 flex flex-col justify-between min-h-[82px]">
                  <div className="text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                    {isEn ? 'Recorded Trades' : 'Riwayat Trade'}
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1.5 text-[18px] sm:text-[19px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-white">
                    <span>{performance.closedCount}</span>
                    {performance.openCount > 0 && (
                      <span className="text-[11.5px] font-semibold text-[#ea580c] whitespace-nowrap">
                        +{performance.openCount} aktif
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl fintech-card p-3.5 sm:p-4 flex flex-col justify-between min-h-[82px]">
                  <div className="text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                    Win Rate
                  </div>
                  <div
                    className={`mt-1.5 text-[18px] sm:text-[19px] font-bold font-mono-num tabular-nums ${
                      performance.winRate === null
                        ? 'text-[#131722] dark:text-white'
                        : performance.winRate >= 50
                          ? 'text-[#089981] dark:text-[#22c55e]'
                          : 'text-[#f23645]'
                    }`}
                  >
                    {performance.winRate !== null ? `${performance.winRate}%` : '—'}
                  </div>
                </div>

                <div className="rounded-2xl fintech-card p-3.5 sm:p-4 flex flex-col justify-between min-h-[82px]">
                  <div className="text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                    {isEn ? 'Shared Setups' : 'Setup Dibagikan'}
                  </div>
                  <div className="mt-1.5 text-[18px] sm:text-[19px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-white">
                    {activityCounts.setups}
                  </div>
                </div>
              </section>

              {/* 3 Symmetrical Underline Tabs */}
              <div className="rounded-2xl fintech-card px-2 grid grid-cols-3">
                {(
                  [
                    { id: 'playbook', label: 'Playbook' },
                    {
                      id: 'signals',
                      label: isEn ? 'Signals' : 'Jejak Sinyal',
                      count: activityCounts.setups,
                    },
                    {
                      id: 'charts',
                      label: isEn ? 'Charts' : 'Arsip Chart',
                      count: activityCounts.media,
                    },
                  ] as Array<{ id: ProfileDeskTab; label: string; count?: number }>
                ).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative py-3 px-1 text-[13px] font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isActive
                          ? 'text-[#131722] dark:text-white'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                      }`}
                    >
                      <span className="truncate">{tab.label}</span>
                      {typeof tab.count === 'number' && tab.count > 0 && (
                        <span className="text-[11.5px] font-mono-num text-neutral-400 dark:text-neutral-500">
                          {tab.count}
                        </span>
                      )}
                      {isActive && (
                        <span className="absolute inset-x-4 bottom-0 h-[2.5px] bg-[#ea580c] rounded-full" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tab Body */}
              {activeTab === 'playbook' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Trading Playbook Specs */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-[14.5px] font-bold text-[#131722] dark:text-white">
                        {isEn ? 'Trading Blueprint' : 'Parameter Trading'}
                      </h3>
                      <button
                        type="button"
                        onClick={openEditSheet}
                        className="text-[12.5px] font-semibold text-[#ea580c] hover:underline cursor-pointer"
                      >
                        {isEn ? 'Customize' : 'Sesuaikan'}
                      </button>
                    </div>
                    <div className="rounded-2xl fintech-card divide-y divide-neutral-100 dark:divide-[#222735] overflow-hidden">
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                          {isEn ? 'Trading Style' : 'Gaya Trading'}
                        </span>
                        <span className="text-[13.5px] font-semibold text-[#131722] dark:text-white text-right">
                          {playbook.tradingStyle}
                        </span>
                      </div>
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                          {isEn ? 'Primary Pairs' : 'Pair Favorit'}
                        </span>
                        <span className="text-[13.5px] font-semibold font-mono-num text-[#131722] dark:text-white text-right">
                          {playbook.favoritePairs}
                        </span>
                      </div>
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                          {isEn ? 'Focus Session' : 'Sesi Utama'}
                        </span>
                        <span className="text-[13.5px] font-semibold text-[#131722] dark:text-white text-right">
                          {playbook.primarySession}
                        </span>
                      </div>
                      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                        <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
                          {isEn ? 'Risk per Trade' : 'Risiko per Trade'}
                        </span>
                        <span className="text-[13.5px] font-semibold font-mono-num text-[#ea580c] text-right">
                          {playbook.riskPerTrade}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Workspace Shortcuts */}
                  <div className="space-y-3">
                    <h3 className="text-[14.5px] font-bold text-[#131722] dark:text-white px-0.5">
                      {isEn ? 'Workspace Shortcuts' : 'Pintasan Ruang Kerja'}
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                      {(
                        [
                          { tab: 'chart', icon: LineChart, title: 'Chart SMC', desc: isEn ? 'Open live chart' : 'Analisis grafik' },
                          { tab: 'journal', icon: BookOpen, title: isEn ? 'Journal' : 'Jurnal', desc: isEn ? 'Trade history' : 'Evaluasi trade' },
                          { tab: 'signals', icon: Bot, title: 'Robot', desc: isEn ? 'Signals & auto' : 'Sinyal otomatis' },
                          { tab: 'messages', icon: MessageSquare, title: 'Trading Floor', desc: isEn ? 'Live community' : 'Diskusi trader' },
                        ] as Array<{ tab: NavigationTab; icon: React.ComponentType<{ className?: string }>; title: string; desc: string }>
                      ).map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.tab}
                            type="button"
                            onClick={() => onNavigate(item.tab)}
                            className="p-4 rounded-2xl fintech-card hover:border-[#ea580c]/50 text-left transition-colors cursor-pointer group"
                          >
                            <Icon className="w-5 h-5 text-[#ea580c] mb-2.5" />
                            <div className="text-[13.5px] font-bold text-[#131722] dark:text-white group-hover:text-[#ea580c] transition-colors">
                              {item.title}
                            </div>
                            <div className="text-[12px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                              {item.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'signals' && (
                <div>
                  {feedLoading ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-[13px] text-neutral-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                      <span>{isEn ? 'Loading signal ledger...' : 'Memuat jejak sinyal...'}</span>
                    </div>
                  ) : feedError ? (
                    <div className="py-10 text-center space-y-2.5">
                      <p className="text-[13.5px] text-[#f23645]">{feedError}</p>
                      <button
                        type="button"
                        onClick={() => void loadActivity(user.id)}
                        className="min-h-[40px] px-4 rounded-xl border border-neutral-200 dark:border-[#2a2e39] text-[13px] font-semibold cursor-pointer"
                      >
                        {isEn ? 'Retry' : 'Coba Lagi'}
                      </button>
                    </div>
                  ) : setups.length === 0 ? (
                    <div className="py-14 text-center max-w-sm mx-auto space-y-3">
                      <TrendingUp className="w-7 h-7 mx-auto text-neutral-400" />
                      <div className="text-[15px] font-bold text-[#131722] dark:text-white">
                        {isEn ? 'No trade setups yet' : 'Belum ada setup sinyal'}
                      </div>
                      <p className="text-[13px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        {isEn
                          ? 'Share a structured Entry, SL, and TP setup inside Trading Floor and it will be logged automatically here.'
                          : 'Bagikan setup terstruktur (Entry, SL, TP) di ruang Trading Floor agar tercatat otomatis di sini.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate('messages')}
                        className="min-h-[42px] px-5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13px] font-semibold cursor-pointer"
                      >
                        {isEn ? 'Open Trading Floor' : 'Buka Trading Floor'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {setups.map((item) => (
                        <div key={item.id} className="space-y-2">
                          {item.signal && (
                            <TradeSetupTicket
                              signal={item.signal}
                              signalState={item.signalState}
                            />
                          )}
                          <div className="flex items-center justify-between gap-3 px-1">
                            <div className="min-w-0 text-[12.5px] text-neutral-600 dark:text-neutral-400 truncate">
                              {item.text || (isEn ? 'Structured trade setup' : 'Setup trading terstruktur')}
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              <span className="font-mono-num text-[11.5px]">
                                {formatDateShort(item.createdAt, isEn)}
                              </span>
                            </div>
                            {confirmDeleteId === item.id ? (
                              <div className="flex items-center gap-2 shrink-0 text-[12px]">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSetup(item)}
                                  className="px-2.5 py-1 rounded-lg bg-[#f23645] text-white font-semibold cursor-pointer"
                                >
                                  {isEn ? 'Delete' : 'Hapus'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-neutral-500 font-medium cursor-pointer"
                                >
                                  {isEn ? 'Cancel' : 'Batal'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                aria-label={isEn ? 'Delete setup' : 'Hapus setup'}
                                className="p-1.5 rounded-lg text-neutral-400 hover:text-[#f23645] transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'charts' && (
                <div>
                  {feedLoading ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-[13px] text-neutral-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                      <span>{isEn ? 'Loading chart archive...' : 'Memuat arsip chart...'}</span>
                    </div>
                  ) : charts.length === 0 ? (
                    <div className="py-14 text-center max-w-sm mx-auto space-y-3">
                      <Camera className="w-7 h-7 mx-auto text-neutral-400" />
                      <div className="text-[15px] font-bold text-[#131722] dark:text-white">
                        {isEn ? 'No chart screenshots yet' : 'Belum ada arsip chart'}
                      </div>
                      <p className="text-[13px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        {isEn
                          ? 'Chart screenshots you share in Trading Floor will build your visual archive here.'
                          : 'Tangkapan layar chart yang Anda bagikan di Trading Floor akan tersimpan rapi di sini.'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {charts.map((item) =>
                        item.imageDataUrl ? (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              setLightbox({
                                src: item.imageDataUrl!,
                                caption: item.text || undefined,
                                date: formatDateShort(item.createdAt, isEn),
                              })
                            }
                            className="relative aspect-[4/3] rounded-xl overflow-hidden bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] cursor-pointer group"
                          >
                            <img
                              src={item.imageDataUrl}
                              alt={item.text ? item.text.slice(0, 48) : 'Chart'}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                            <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/75 to-transparent text-left">
                              {item.signal?.symbolCode && (
                                <div className="text-[11px] font-mono-num font-bold text-white">
                                  {item.signal.symbolCode}
                                </div>
                              )}
                              <div className="text-[10.5px] font-mono-num text-white/80">
                                {formatDateShort(item.createdAt, isEn)}
                              </div>
                            </div>
                          </button>
                        ) : null
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Scroll Buttons — cleanly docked right above bottom nav */}
      <FloatingScrollButtons
        containerRef={mainScrollRef}
        idPrefix="profile"
        bottomOffset="calc(86px + max(10px, env(safe-area-inset-bottom, 0px)))"
      />

      {/* Edit Trader Identity & Playbook Modal */}
      <AnimatePresence>
        {isEditing && user && (
          <div className="fixed inset-0 z-[110] flex flex-col justify-end sm:items-center sm:justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditing(false)}
              className="fixed inset-0 bg-[#131722]/60 backdrop-blur-[2px] cursor-pointer"
            />
            <motion.form
              onSubmit={(e) => void handleSaveProfile(e)}
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full sm:max-w-lg max-h-[88dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131722] border-t sm:border border-neutral-200 dark:border-[#2a2e39] flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-neutral-100 dark:border-[#222735] flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-[#131722] dark:text-white">
                  {isEn ? 'Edit Trader Identity' : 'Ubah Identitas & Playbook'}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-neutral-500 hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
                {saveFeedback && (
                  <div
                    className={`px-3.5 py-2.5 rounded-xl text-[12.5px] font-medium ${
                      saveFeedback.type === 'err'
                        ? 'bg-rose-50 dark:bg-rose-950/40 text-[#f23645]'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#089981]'
                    }`}
                  >
                    {saveFeedback.text}
                  </div>
                )}

                <div className="flex items-center gap-4">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleAvatarChange(e)}
                  />
                  <div className="w-16 h-16 rounded-2xl overflow-hidden bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] shrink-0">
                    <UserAvatar
                      src={editAvatar}
                      name={editName || displayName}
                      seed={user.id}
                      size="lg"
                      className="w-full h-full rounded-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="min-h-[40px] px-3.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] text-[12.5px] font-semibold hover:bg-neutral-50 dark:hover:bg-[#1e222d] cursor-pointer"
                    >
                      {isEn ? 'Change Photo' : 'Ganti Foto'}
                    </button>
                    {editAvatar && (
                      <button
                        type="button"
                        onClick={() => setEditAvatar(null)}
                        className="min-h-[40px] px-3 rounded-xl text-[12.5px] font-semibold text-neutral-500 hover:text-[#f23645] cursor-pointer"
                      >
                        {isEn ? 'Remove' : 'Hapus'}
                      </button>
                    )}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                    {isEn ? 'Trader Name' : 'Nama Trader'}
                  </span>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={80}
                    className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[14px] text-[#131722] dark:text-white outline-none focus:border-[#ea580c]"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block space-y-1.5">
                    <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                      {isEn ? 'Trading Style' : 'Gaya Trading'}
                    </span>
                    <select
                      value={editPlaybook.tradingStyle}
                      onChange={(e) =>
                        setEditPlaybook((p) => ({ ...p, tradingStyle: e.target.value }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[13.5px] text-[#131722] dark:text-white outline-none focus:border-[#ea580c]"
                    >
                      {STYLE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                      {isEn ? 'Risk per Trade' : 'Risiko per Trade'}
                    </span>
                    <select
                      value={editPlaybook.riskPerTrade}
                      onChange={(e) =>
                        setEditPlaybook((p) => ({ ...p, riskPerTrade: e.target.value }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[13.5px] text-[#131722] dark:text-white outline-none focus:border-[#ea580c]"
                    >
                      {RISK_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block space-y-1.5">
                    <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                      {isEn ? 'Primary Pairs' : 'Pair Favorit'}
                    </span>
                    <input
                      type="text"
                      value={editPlaybook.favoritePairs}
                      onChange={(e) =>
                        setEditPlaybook((p) => ({ ...p, favoritePairs: e.target.value }))
                      }
                      placeholder="XAUUSD, EURUSD"
                      maxLength={40}
                      className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[13.5px] font-mono-num text-[#131722] dark:text-white outline-none focus:border-[#ea580c]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                      {isEn ? 'Focus Session' : 'Sesi Utama'}
                    </span>
                    <select
                      value={editPlaybook.primarySession}
                      onChange={(e) =>
                        setEditPlaybook((p) => ({ ...p, primarySession: e.target.value }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[13.5px] text-[#131722] dark:text-white outline-none focus:border-[#ea580c]"
                    >
                      {SESSION_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                    {isEn ? 'Strategy Notes' : 'Catatan Strategi'}
                  </span>
                  <textarea
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    rows={3}
                    maxLength={280}
                    placeholder={
                      isEn
                        ? 'Example: Focus on London liquidity sweep + M15 BOS on XAUUSD.'
                        : 'Contoh: Fokus pada sweep likuiditas sesi London + BOS M15 pada XAUUSD.'
                    }
                    className="w-full p-3.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[13.5px] text-[#131722] dark:text-white outline-none focus:border-[#ea580c] resize-none select-text"
                  />
                </label>
              </div>

              <div className="px-5 py-3.5 border-t border-neutral-100 dark:border-[#222735] flex items-center justify-end gap-2.5 pb-[max(14px,env(safe-area-inset-bottom,0px))]">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-neutral-200 dark:border-[#2a2e39] text-[13px] font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Batal'}
                </button>
                <button
                  type="submit"
                  disabled={saveBusy}
                  className="min-h-[42px] px-5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13px] font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {saveBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isEn ? 'Save Changes' : 'Simpan'}</span>
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Settings & Server Switcher Sheet */}
      <AnimatePresence>
        {showNavMenu && (
          <div className="fixed inset-0 z-[105] flex flex-col justify-end sm:items-center sm:justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowNavMenu(false)}
              className="fixed inset-0 bg-[#131722]/60 backdrop-blur-[2px] cursor-pointer"
            />
            <motion.nav
              role="dialog"
              aria-modal="true"
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full sm:max-w-md max-h-[85dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131722] border-t sm:border border-neutral-200 dark:border-[#2a2e39] overflow-hidden flex flex-col"
            >
              <div className="px-5 py-4 border-b border-neutral-100 dark:border-[#222735] flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-[#131722] dark:text-white">
                  {isEn ? 'Servers & Settings' : 'Server & Pengaturan'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowNavMenu(false)}
                  className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-neutral-500 hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 pb-[max(20px,env(safe-area-inset-bottom,0px))]">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      onNavigate('admin');
                    }}
                    className="w-full px-4 py-3.5 rounded-2xl border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/50 flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-5 h-5 text-[#ea580c] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-bold text-[#131722] dark:text-white">
                        {isEn ? 'Admin Console' : 'Panel Admin'}
                      </div>
                      <div className="text-[12px] text-neutral-500 dark:text-neutral-400">
                        {isEn ? 'Manage users, signals & platform' : 'Kelola pengguna, sinyal & sistem'}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[12px] text-neutral-500 dark:text-neutral-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Server className="w-3.5 h-3.5 text-[#ea580c]" />
                      {isEn ? 'Active Server' : 'Pilih Server'}
                    </span>
                    <span className="font-semibold text-[#ea580c]">{activeServerLabel}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {MASTERFX_SERVERS.map((srv) => {
                      const isSrvActive = activeServerId === srv.id;
                      const isPreloading = preloadServer?.id === srv.id;
                      const shortLabel = srv.label.replace(/^Server\s*/i, '') || srv.label;
                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => {
                            requestSwitchServer(srv);
                            setShowNavMenu(false);
                          }}
                          className={`relative h-12 rounded-xl font-bold font-mono-num text-[14px] border flex items-center justify-center transition-colors cursor-pointer ${
                            isSrvActive
                              ? 'bg-[#ea580c] border-[#ea580c] text-white'
                              : isPreloading
                                ? 'border-[#ea580c] text-[#ea580c]'
                                : 'border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-white hover:border-[#ea580c]/50'
                          }`}
                        >
                          {shortLabel}
                          {isSrvActive && <Check className="w-3 h-3 absolute top-1.5 right-1.5" />}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={!activeServerId}
                    onClick={() => {
                      requestSwitchServer(null);
                      setShowNavMenu(false);
                    }}
                    className="w-full h-10 rounded-xl border border-neutral-200 dark:border-[#2a2e39] text-[12.5px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50 hover:border-[#ea580c]/50 cursor-pointer"
                  >
                    <Home className="w-3.5 h-3.5 text-[#ea580c]" />
                    <span>{isEn ? 'Primary Server (Home)' : 'Server Utama (Home)'}</span>
                  </button>
                </div>

                <div className="rounded-2xl border border-neutral-200 dark:border-[#2a2e39] divide-y divide-neutral-100 dark:divide-[#222735] overflow-hidden">
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2.5 text-[13.5px] font-semibold">
                      <Globe className="w-4 h-4 text-[#ea580c]" />
                      {isEn ? 'Language' : 'Bahasa'}
                    </span>
                    <div className="flex items-center p-0.5 rounded-lg bg-neutral-100 dark:bg-[#1e222d]">
                      {(['id', 'en'] as const).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => updatePref('language', lang)}
                          className={`px-3 py-1 rounded-md text-[12px] font-bold uppercase cursor-pointer transition-colors ${
                            prefs.language === lang
                              ? 'bg-white dark:bg-[#131722] text-[#ea580c] shadow-sm'
                              : 'text-neutral-500'
                          }`}
                        >
                          {lang}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onToggleAppTheme}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1a1f2c] cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-2.5 text-[13.5px] font-semibold">
                      {appTheme === 'dark' ? (
                        <Moon className="w-4 h-4 text-[#ea580c]" />
                      ) : (
                        <Sun className="w-4 h-4 text-[#ea580c]" />
                      )}
                      {isEn ? 'Appearance' : 'Tampilan'}
                    </span>
                    <span className="text-[12.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                      {appTheme === 'dark' ? (isEn ? 'Dark' : 'Gelap') : isEn ? 'Light' : 'Terang'}
                    </span>
                  </button>

                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNavMenu(false);
                        setPwdFeedback(null);
                        setCurrentPassword('');
                        setNewPassword('');
                        setShowPasswordSheet(true);
                      }}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1a1f2c] cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-2.5 text-[13.5px] font-semibold">
                        <KeyRound className="w-4 h-4 text-[#ea580c]" />
                        {isEn ? 'Security & Password' : 'Keamanan & Password'}
                      </span>
                      <ChevronRight className="w-4 h-4 text-neutral-400" />
                    </button>
                  )}
                </div>

                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      void logout();
                    }}
                    className="w-full h-11 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-[#f23645] text-[13.5px] font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{isEn ? 'Log out' : 'Keluar Akun'}</span>
                  </button>
                )}
              </div>
            </motion.nav>
          </div>
        )}
      </AnimatePresence>

      {/* Change Password Sheet */}
      <AnimatePresence>
        {showPasswordSheet && (
          <div className="fixed inset-0 z-[115] flex flex-col justify-end sm:items-center sm:justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowPasswordSheet(false)}
              className="fixed inset-0 bg-[#131722]/60 backdrop-blur-[2px] cursor-pointer"
            />
            <motion.form
              onSubmit={(e) => void handleChangePassword(e)}
              initial={{ y: 32, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 32, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131722] border-t sm:border border-neutral-200 dark:border-[#2a2e39] p-5 space-y-4 pb-[max(20px,env(safe-area-inset-bottom,0px))]"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-[#131722] dark:text-white">
                  {isEn ? 'Update Password' : 'Ubah Password'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowPasswordSheet(false)}
                  className="p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>
              {pwdFeedback && (
                <div
                  className={`px-3.5 py-2.5 rounded-xl text-[12.5px] font-medium ${
                    pwdFeedback.type === 'err'
                      ? 'bg-rose-50 dark:bg-rose-950/40 text-[#f23645]'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#089981]'
                  }`}
                >
                  {pwdFeedback.text}
                </div>
              )}
              <label className="block space-y-1.5">
                <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                  {isEn ? 'Current Password' : 'Password Saat Ini'}
                </span>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[14px] outline-none focus:border-[#ea580c]"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                  {isEn ? 'New Password (min. 8 chars)' : 'Password Baru (min. 8 karakter)'}
                </span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                  className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1a1f2c] text-[14px] outline-none focus:border-[#ea580c]"
                />
              </label>
              <button
                type="submit"
                disabled={pwdBusy}
                className="w-full min-h-[44px] rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {pwdBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isEn ? 'Update Password' : 'Simpan Password'}</span>
              </button>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Chart Lightbox */}
      <AnimatePresence>
        {lightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(null)}
            className="fixed inset-0 z-[130] bg-black/90 flex flex-col items-center justify-center p-4 cursor-zoom-out"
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
              alt={lightbox.caption || 'Chart'}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[82vh] rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
            {(lightbox.caption || lightbox.date) && (
              <div className="mt-3 text-center max-w-lg text-white/90 text-[13px] space-y-0.5">
                {lightbox.caption && <p>{lightbox.caption}</p>}
                {lightbox.date && (
                  <p className="text-[11.5px] text-white/60 font-mono-num">{lightbox.date}</p>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
