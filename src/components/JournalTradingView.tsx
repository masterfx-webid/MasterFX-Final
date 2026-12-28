import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BrokerHmrStatus,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  JournalPerformanceStats,
} from '../types';
import { journalService } from '../services/journalService';
import { evaluateBrokerHmrStatus } from '../services/brokerHmrService';
import { getInitialEconomicEvents } from '../services/economicCalendarService';
import { DEFAULT_SYMBOL, findSymbolById } from '../constants/symbols';
import { useUnifiedTradingState } from '../services/unifiedReconciliationClient';
import { UnifiedPositionCategoriesBar } from './SyncDiagnosticsCard';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_BADGE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  BookOpen,
  Calendar as CalendarIcon,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  LogOut,
  ShieldCheck,
  Search,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Filter,
  DollarSign,
  Activity,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  BarChart3,
  ListFilter,
  Check,
  Percent,
  X,
} from 'lucide-react';
import {
  SkeletonLine,
  SkeletonBox,
  JournalCalendarSkeleton,
  JournalTableSkeleton,
} from './SkeletonLoader';

type JournalSubTab = 'dashboard' | 'calendar' | 'trades' | 'open_positions';
type PeriodFilter = 'all' | 'today' | 'week' | 'month';
type ResultFilter = 'all' | 'win' | 'loss';

// Helper to detect private internal IPs (10.x.x.x, 192.168.x.x, 172.16-31.x.x, 127.x.x.x, localhost)
export function isPrivateIp(ipOrHost: string): boolean {
  if (!ipOrHost) return true;
  const clean = ipOrHost.split(':')[0].trim().toLowerCase();
  if (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '0.0.0.0' ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.')
  ) {
    return true;
  }
  if (clean.startsWith('172.')) {
    const parts = clean.split('.');
    const second = parseInt(parts[1], 10);
    if (!isNaN(second) && second >= 16 && second <= 31) return true;
  }
  return false;
}

// Helper to select the most reliable public routable host from access points
export function getBestServerHost(accessArr: string[] = []): string {
  if (!accessArr || accessArr.length === 0) return 'Default';
  const publicOne = accessArr.find((a) => !isPrivateIp(a));
  return publicOne || accessArr[0];
}

function parseTradeDate(rawTime?: string | number | null): Date | null {
  if (rawTime === undefined || rawTime === null || rawTime === '') return null;
  if (typeof rawTime === 'number') {
    if (!Number.isFinite(rawTime) || rawTime <= 0) return null;
    const ms = rawTime > 1e11 ? rawTime : rawTime * 1000;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? null : d;
  }
  const trimmed = String(rawTime).trim();
  if (!trimmed || trimmed.startsWith('0001-01-01') || trimmed.startsWith('1970-01-01')) {
    return null;
  }
  if (/^\d{9,13}$/.test(trimmed)) {
    const n = Number(trimmed);
    const ms = n > 1e11 ? n : n * 1000;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? null : d;
  }
  // Normalize MT4/MT5 dot dates ("2026.12.27 15:30:00" -> "2026-12-27T15:30:00")
  const normalized = /^\d{4}\.\d{2}\.\d{2}/.test(trimmed)
    ? trimmed.replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3').replace(' ', 'T')
    : trimmed.includes(' ') && !trimmed.includes('T')
      ? trimmed.replace(' ', 'T')
      : trimmed;
  const d = new Date(normalized);
  if (!isNaN(d.getTime())) return d;
  return null;
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function extractTradeDateKey(rawTime?: string): string {
  const d = parseTradeDate(rawTime);
  if (d) {
    return toLocalDateKey(d);
  }
  if (!rawTime) return '';
  const trimmed = String(rawTime).trim();
  const match = trimmed.match(/^(\d{4})[-./](\d{2})[-./](\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

interface JournalTradingViewProps {
  isActive?: boolean;
  onOpenConnectSheet?: () => void;
  brokerHmr?: BrokerHmrStatus | null;
  onOpenHmrModal?: () => void;
}

export const JournalTradingView: React.FC<JournalTradingViewProps> = React.memo(({
  isActive = true,
  onOpenConnectSheet,
  brokerHmr: propBrokerHmr,
  onOpenHmrModal,
}) => {
  const unifiedState = useUnifiedTradingState();
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const hiddenSyncDirtyRef = useRef<boolean>(false);
  // Session & Connection State
  const [session, setSession] = useState<JournalAccountSession | null>(() => journalService.getSession());
  const [accountSummary, setAccountSummary] = useState<JournalAccountSummary | null>(() => {
    const active = journalService.getSession();
    return active && journalService.hasVerifiedSummary(active.accountNumber)
      ? journalService.getCachedSummary(active.accountNumber)
      : null;
  });
  const [closedTrades, setClosedTrades] = useState<JournalTrade[]>(() => {
    const active = journalService.getSession();
    return active && journalService.hasVerifiedOrders(active.accountNumber)
      ? journalService.getCachedTrades(active.accountNumber)
      : [];
  });
  const [openTrades, setOpenTrades] = useState<JournalTrade[]>(() => {
    const active = journalService.getSession();
    return active && journalService.hasVerifiedOpenTrades(active.accountNumber)
      ? journalService.getCachedOpenTrades(active.accountNumber)
      : [];
  });
  const [isSummaryLoading, setIsSummaryLoading] = useState<boolean>(() => {
    const active = journalService.getSession();
    return active ? !journalService.hasVerifiedSummary(active.accountNumber) : false;
  });
  const [isOrdersLoading, setIsOrdersLoading] = useState<boolean>(() => {
    const active = journalService.getSession();
    return active ? !journalService.hasVerifiedOrders(active.accountNumber) : false;
  });
  const [isOpenTradesLoading, setIsOpenTradesLoading] = useState<boolean>(() => {
    const active = journalService.getSession();
    return active ? !journalService.hasVerifiedOpenTrades(active.accountNumber) : false;
  });
  const isFetchingOrdersRef = useRef<boolean>(false);
  const lastSyncedAccountRef = useRef<string>(session?.accountNumber || '');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // Active Sub-Tab
  const [activeSubTab, setActiveSubTab] = useState<JournalSubTab>('dashboard');

  // Disconnect Confirmation Modal
  const [showDisconnectModal, setShowDisconnectModal] = useState<boolean>(false);

  // Filters for Dashboard & Trades
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [symbolFilter, setSymbolFilter] = useState<string>('all');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');

  // Custom Symbol Dropdown State (Symmetrical inline popover, no native OS popup)
  const [isSymbolDropdownOpen, setIsSymbolDropdownOpen] = useState<boolean>(false);
  const [symbolFilterSearch, setSymbolFilterSearch] = useState<string>('');
  const symbolDropdownRef = useRef<HTMLDivElement>(null);

  // Close symbol dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (!isSymbolDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (symbolDropdownRef.current && !symbolDropdownRef.current.contains(e.target as Node)) {
        setIsSymbolDropdownOpen(false);
        setSymbolFilterSearch('');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSymbolDropdownOpen(false);
        setSymbolFilterSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSymbolDropdownOpen]);

  // Calendar State
  const [calendarDate, setCalendarDate] = useState<Date>(() => new Date());
  const [selectedCalendarDayTrades, setSelectedCalendarDayTrades] = useState<{
    dateStr: string;
    trades: JournalTrade[];
    netPnl: number;
  } | null>(null);

  // Note: Broker search is purely on-demand, no auto-fetching on mount

  // Load account data when session is active with seamless auto-reconnect
  const loadAccountData = useCallback(async () => {
    if (isFetchingOrdersRef.current) return;
    isFetchingOrdersRef.current = true;

    try {
      if (!journalService.isConnected()) {
        if (journalService.getSavedCredentials()) {
          const renewed = await journalService.autoRenewSession(false);
          if (renewed) {
            const freshSession = journalService.getSession();
            if (freshSession) setSession(freshSession);
          } else {
            return;
          }
        } else {
          return;
        }
      }

      const [summaryRes, ordersRes] = await Promise.all([
        journalService.fetchAccountSummary(false),
        journalService.fetchOrders(undefined, undefined, false),
      ]);

      const active = journalService.getSession();

      if (summaryRes.summary && !summaryRes.fromCache && !summaryRes.error) {
        setAccountSummary(summaryRes.summary);
        setIsSummaryLoading(false);
        setConnectionError(null);
        if (active) setSession({ ...active });
      } else if (active && journalService.hasVerifiedSummary(active.accountNumber)) {
        setIsSummaryLoading(false);
      }

      if (!ordersRes.error && !ordersRes.fromCache && Array.isArray(ordersRes.trades)) {
        setClosedTrades(ordersRes.trades);
        setIsOrdersLoading(false);
      } else if (active && journalService.hasVerifiedOrders(active.accountNumber)) {
        setIsOrdersLoading(false);
      }

      if (!ordersRes.error && !ordersRes.fromCache && Array.isArray(ordersRes.openTrades)) {
        setOpenTrades(ordersRes.openTrades);
        setIsOpenTradesLoading(false);
      } else if (active && journalService.hasVerifiedOpenTrades(active.accountNumber)) {
        setIsOpenTradesLoading(false);
      }

    } catch {
      // Keep loading spinners active until real server data succeeds
    } finally {
      isFetchingOrdersRef.current = false;
    }
  }, []);

  // Ultra-fast live tick to sync floating P/L, equity, and open positions directly from mtapi without delay (0ms)
  const syncLiveTick = useCallback(async () => {
    if (!journalService.isConnected()) return;
    try {
      const liveData = await journalService.fetchLiveState(true);
      const active = journalService.getSession();
      if (liveData.summary) {
        setAccountSummary(liveData.summary);
        if (active && journalService.hasVerifiedSummary(active.accountNumber)) {
          setIsSummaryLoading(false);
        }
        setConnectionError(null);
      }
      if (!liveData.error && Array.isArray(liveData.openTrades)) {
        if (active && journalService.hasVerifiedOpenTrades(active.accountNumber)) {
          setIsOpenTradesLoading(false);
        }
        setOpenTrades((prev) => {
          // If open trades count changed, an order was closed or opened -> trigger full orders sync immediately
          if (prev.length !== liveData.openTrades!.length) {
            loadAccountData();
          }
          return liveData.openTrades!;
        });
      }

      // If closedTrades hasn't been verified yet, immediately trigger background reload
      if (active && !journalService.hasVerifiedOrders(active.accountNumber) && !isFetchingOrdersRef.current) {
        loadAccountData();
      }
    } catch {
      // ignore
    }
  }, [loadAccountData]);

  // Persistent live streaming pipeline (ultra-low latency real-time data push)
  useEffect(() => {
    if (!session) return;

    // 1. Initial snapshot fetch so data is available immediately
    loadAccountData();

    // 2. Start persistent streaming pipeline
    journalService.startLiveStream();

    // 3. Subscribe to real-time live stream updates
    const unsubscribeLive = journalService.onLiveStream((summary, freshOpenTrades, isNewTradeEvent) => {
      const active = journalService.getSession();
      if (summary) {
        setAccountSummary(summary);
        if (active && journalService.hasVerifiedSummary(active.accountNumber)) {
          setIsSummaryLoading(false);
        }
        setConnectionError(null);
      }
      if (Array.isArray(freshOpenTrades)) {
        if (active && journalService.hasVerifiedOpenTrades(active.accountNumber)) {
          setIsOpenTradesLoading(false);
        }
        setOpenTrades((prev) => {
          if (prev.length !== freshOpenTrades.length) {
            loadAccountData();
          }
          return freshOpenTrades;
        });
      }

      // If a trade event occurred (e.g. order opened or closed), update closed trade history
      if (isNewTradeEvent) {
        loadAccountData();
      }
    });

    // 4. Background safety sync for trade history (every 30s while active & visible)
    const historyIntervalId = setInterval(() => {
      if (isActiveRef.current && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
        loadAccountData();
      }
    }, 30000);

    return () => {
      unsubscribeLive();
      clearInterval(historyIntervalId);
    };
  }, [session, loadAccountData]);

  // Keep Journal synced whenever MetaTrader account connects/disconnects from other views
  useEffect(() => {
    const syncSessionFromService = () => {
      const nextSess = journalService.getSession();
      setSession((prev) => {
        if (prev?.sessionId === nextSess?.sessionId && prev?.accountNumber === nextSess?.accountNumber) {
          return prev;
        }
        return nextSess;
      });
      if (!nextSess) {
        lastSyncedAccountRef.current = '';
        setAccountSummary(null);
        setClosedTrades([]);
        setOpenTrades([]);
        setIsSummaryLoading(false);
        setIsOrdersLoading(false);
        setIsOpenTradesLoading(false);
      } else {
        const switchedAccount =
          lastSyncedAccountRef.current !== '' &&
          lastSyncedAccountRef.current !== nextSess.accountNumber;
        lastSyncedAccountRef.current = nextSess.accountNumber;
        const loadingState = journalService.getLoadingState(nextSess.accountNumber);

        if (switchedAccount) {
          setAccountSummary(
            loadingState.hasVerifiedSummary
              ? journalService.getCachedSummary(nextSess.accountNumber)
              : null
          );
          setOpenTrades(
            loadingState.hasVerifiedOpenTrades
              ? journalService.getCachedOpenTrades(nextSess.accountNumber)
              : []
          );
          setClosedTrades(
            loadingState.hasVerifiedOrders
              ? journalService.getCachedTrades(nextSess.accountNumber)
              : []
          );
        } else {
          if (loadingState.hasVerifiedSummary) {
            const verifiedSum =
              journalService.getCachedSummary(nextSess.accountNumber) ||
              journalService.getLatestSummary();
            if (verifiedSum) setAccountSummary(verifiedSum);
          }
          if (loadingState.hasVerifiedOpenTrades) {
            setOpenTrades(journalService.getCachedOpenTrades(nextSess.accountNumber));
          }
          if (loadingState.hasVerifiedOrders) {
            setClosedTrades(journalService.getCachedTrades(nextSess.accountNumber));
          }
        }

        setIsSummaryLoading(!loadingState.hasVerifiedSummary);
        setIsOpenTradesLoading(!loadingState.hasVerifiedOpenTrades);
        setIsOrdersLoading(!loadingState.hasVerifiedOrders);
      }
    };
    const wrappedSync = () => {
      if (!isActiveRef.current) {
        hiddenSyncDirtyRef.current = true;
        return;
      }
      syncSessionFromService();
    };
    const unsub = journalService.subscribeState(wrappedSync);
    return unsub;
  }, []);

  // Flush deferred journal updates when returning to the Journal tab
  useEffect(() => {
    if (!isActive || !hiddenSyncDirtyRef.current) return;
    hiddenSyncDirtyRef.current = false;
    const nextSess = journalService.getSession();
    setSession(nextSess);
    if (nextSess) {
      const loadingState = journalService.getLoadingState(nextSess.accountNumber);
      if (loadingState.hasVerifiedSummary) {
        const verifiedSum =
          journalService.getCachedSummary(nextSess.accountNumber) ||
          journalService.getLatestSummary();
        if (verifiedSum) setAccountSummary(verifiedSum);
      }
      if (loadingState.hasVerifiedOpenTrades) {
        setOpenTrades(journalService.getCachedOpenTrades(nextSess.accountNumber));
      }
      if (loadingState.hasVerifiedOrders) {
        setClosedTrades(journalService.getCachedTrades(nextSess.accountNumber));
      }
      setIsSummaryLoading(!loadingState.hasVerifiedSummary);
      setIsOpenTradesLoading(!loadingState.hasVerifiedOpenTrades);
      setIsOrdersLoading(!loadingState.hasVerifiedOrders);
    }
  }, [isActive]);

  // Automatic retry loop while any section still hasn't successfully loaded data (only while tab is active)
  useEffect(() => {
    if (!isActive || !session) return;
    if (!isSummaryLoading && !isOrdersLoading && !isOpenTradesLoading) return;

    const retryId = setTimeout(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadAccountData();
      }
    }, 3000);

    return () => clearTimeout(retryId);
  }, [isActive, session, isSummaryLoading, isOrdersLoading, isOpenTradesLoading, loadAccountData]);

  // Disconnect handler
  const handleDisconnect = async () => {
    await journalService.disconnectAccount();
    setSession(null);
    setAccountSummary(null);
    setClosedTrades([]);
    setOpenTrades([]);
    setIsSummaryLoading(false);
    setIsOrdersLoading(false);
    setIsOpenTradesLoading(false);
    setShowDisconnectModal(false);
    setSelectedCalendarDayTrades(null);
  };

  // Extract distinct symbols from closed trades for filter dropdown
  const availableSymbols = useMemo(() => {
    if (!isActive) return [];
    const set = new Set<string>();
    closedTrades.forEach((t) => {
      if (t.symbol) set.add(t.symbol);
    });
    return Array.from(set).sort();
  }, [isActive, closedTrades]);

  // Count trades per symbol for badge indicators
  const symbolCounts = useMemo(() => {
    if (!isActive) return {} as Record<string, number>;
    const counts: Record<string, number> = {};
    closedTrades.forEach((t) => {
      if (t.symbol) {
        counts[t.symbol] = (counts[t.symbol] || 0) + 1;
      }
    });
    return counts;
  }, [isActive, closedTrades]);

  // Filtered symbols based on in-dropdown search
  const filteredSymbolsList = useMemo(() => {
    const q = symbolFilterSearch.trim().toUpperCase();
    if (!q) return availableSymbols;
    return availableSymbols.filter((sym) => sym.toUpperCase().includes(q));
  }, [availableSymbols, symbolFilterSearch]);

  // Filter closed trades based on Period, Symbol, and Result
  const filteredClosedTrades = useMemo(() => {
    if (!isActive) return [];
    let list = [...closedTrades];
    const now = new Date();

    // 1. Period filter — strictly aligned to user's local timezone calendar boundaries
    // (fixes UTC date leakage where yesterday's trades appeared in "Hari Ini")
    if (periodFilter === 'today') {
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      list = list.filter((t) => {
        const d = parseTradeDate(t.closeTime || t.openTime);
        return d !== null && d >= startOfToday && d <= endOfToday;
      });
    } else if (periodFilter === 'week') {
      // Calendar week starting Monday 00:00:00 through Sunday 23:59:59 (matches Journal Calendar)
      const daysSinceMonday = (now.getDay() + 6) % 7;
      const startOfWeek = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - daysSinceMonday,
        0,
        0,
        0,
        0
      );
      const endOfWeek = new Date(
        startOfWeek.getFullYear(),
        startOfWeek.getMonth(),
        startOfWeek.getDate() + 6,
        23,
        59,
        59,
        999
      );
      list = list.filter((t) => {
        const d = parseTradeDate(t.closeTime || t.openTime);
        return d !== null && d >= startOfWeek && d <= endOfWeek;
      });
    } else if (periodFilter === 'month') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      list = list.filter((t) => {
        const d = parseTradeDate(t.closeTime || t.openTime);
        return d !== null && d >= startOfMonth && d <= endOfMonth;
      });
    }

    // 2. Symbol filter
    if (symbolFilter !== 'all') {
      list = list.filter((t) => t.symbol === symbolFilter);
    }

    // 3. Result filter
    if (resultFilter === 'win') {
      list = list.filter((t) => t.netProfit > 0);
    } else if (resultFilter === 'loss') {
      list = list.filter((t) => t.netProfit < 0);
    }

    return list;
  }, [isActive, closedTrades, periodFilter, symbolFilter, resultFilter]);

  // Progressive trades display limit (starts with 5 to eliminate menu lag when hundreds of trades exist)
  const [visibleTradesLimit, setVisibleTradesLimit] = useState<number>(5);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Reset to 5 when user switches tab or applies filters
  useEffect(() => {
    setVisibleTradesLimit(5);
  }, [activeSubTab, symbolFilter, resultFilter, periodFilter]);

  // Sliced trades array for instant DOM rendering
  const displayedClosedTrades = useMemo(() => {
    return filteredClosedTrades.slice(0, visibleTradesLimit);
  }, [filteredClosedTrades, visibleTradesLimit]);

  // Infinite scroll listener / IntersectionObserver for progressive loading
  useEffect(() => {
    if (activeSubTab !== 'trades') return;
    if (visibleTradesLimit >= filteredClosedTrades.length) return;

    let isThrottled = false;
    const handleLoadMore = () => {
      if (isThrottled) return;
      isThrottled = true;
      setVisibleTradesLimit((prev) => Math.min(prev + 10, filteredClosedTrades.length));
      setTimeout(() => {
        isThrottled = false;
      }, 150);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0] && entries[0].isIntersecting) {
          handleLoadMore();
        }
      },
      {
        root: null,
        rootMargin: '300px',
        threshold: 0,
      }
    );

    const target = loadMoreSentinelRef.current;
    if (target) observer.observe(target);

    // Fallback scroll listener on window
    const onScroll = () => {
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 300) {
        handleLoadMore();
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      if (target) observer.unobserve(target);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, [activeSubTab, visibleTradesLimit, filteredClosedTrades.length]);

  // Calculate full statistical performance metrics
  const stats: JournalPerformanceStats = useMemo(() => {
    return journalService.calculateStats(filteredClosedTrades);
  }, [filteredClosedTrades]);

  // Group trades by date (YYYY-MM-DD) for monthly calendar
  const tradesByDate = useMemo(() => {
    const map = new Map<string, { trades: JournalTrade[]; netPnl: number; winCount: number; lossCount: number }>();
    if (!isActive) return map;
    closedTrades.forEach((trade) => {
      const dateStr = extractTradeDateKey(trade.closeTime || trade.openTime);
      if (!dateStr) return;
      const existing = map.get(dateStr) || { trades: [], netPnl: 0, winCount: 0, lossCount: 0 };
      existing.trades.push(trade);
      existing.netPnl += trade.netProfit;
      if (trade.netProfit > 0) existing.winCount++;
      else if (trade.netProfit < 0) existing.lossCount++;
      map.set(dateStr, existing);
    });
    return map;
  }, [isActive, closedTrades]);

  // Calendar month days calculation
  const calendarDays = useMemo(() => {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 is Sunday
    // Adjust so Monday is 0, Sunday is 6
    const startingOffset = (firstDayIndex + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const days: Array<{
      dayNumber: number;
      dateStr: string;
      isCurrentMonth: boolean;
      data?: { trades: JournalTrade[]; netPnl: number; winCount: number; lossCount: number };
    }> = [];

    // Preceding blanks
    for (let i = 0; i < startingOffset; i++) {
      days.push({
        dayNumber: 0,
        dateStr: '',
        isCurrentMonth: false,
      });
    }

    // Month days
    for (let d = 1; d <= daysInMonth; d++) {
      const monthStr = String(month + 1).padStart(2, '0');
      const dayStr = String(d).padStart(2, '0');
      const dateStr = `${year}-${monthStr}-${dayStr}`;
      days.push({
        dayNumber: d,
        dateStr,
        isCurrentMonth: true,
        data: tradesByDate.get(dateStr),
      });
    }

    // Trailing blanks to complete the last week row symmetrically (always 7 columns per row)
    const remainder = days.length % 7;
    if (remainder > 0) {
      const trailingCount = 7 - remainder;
      for (let i = 0; i < trailingCount; i++) {
        days.push({
          dayNumber: 0,
          dateStr: '',
          isCurrentMonth: false,
        });
      }
    }

    return days;
  }, [calendarDate, tradesByDate]);

  // Format currency helper
  const fmtMoney = (val: number, cur = accountSummary?.currency || 'USD') => {
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    const abs = Math.abs(val);
    const formatted = abs.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `${sign}${formatted}`;
  };

  // Compact currency for tight grid cells (e.g. calendar)
  const fmtCompactMoney = (val: number) => {
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    const abs = Math.abs(val);
    if (abs >= 1_000_000) {
      return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
    }
    if (abs >= 10_000) {
      return `${sign}${(abs / 1_000).toFixed(0)}k`;
    }
    if (abs >= 1_000) {
      return `${sign}${(abs / 1_000).toFixed(1)}k`;
    }
    if (abs >= 10) {
      return `${sign}${Math.round(abs)}`;
    }
    if (abs >= 1) {
      return `${sign}${abs.toFixed(1)}`;
    }
    return `${sign}${abs.toFixed(2)}`;
  };

  const todayDateStr = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const currentMonthStats = useMemo(() => {
    let totalPnl = 0;
    let totalTrades = 0;
    let winCount = 0;
    let lossCount = 0;
    calendarDays.forEach((cd) => {
      if (cd.isCurrentMonth && cd.data) {
        totalPnl += cd.data.netPnl;
        totalTrades += cd.data.trades.length;
        winCount += cd.data.winCount;
        lossCount += cd.data.lossCount;
      }
    });
    return { totalPnl, totalTrades, winCount, lossCount };
  }, [calendarDays]);

  const fmtPercent = (val: number) => {
    return `${val.toFixed(1)}%`;
  };

  // Adaptive typography scale so large balances/profits never wrap or overflow cards
  const getAdaptiveHeroSizeClass = (formatted: string) => {
    const len = formatted.length;
    if (len >= 18) return 'text-lg sm:text-xl';
    if (len >= 15) return 'text-[19px] sm:text-2xl';
    return 'text-xl sm:text-2xl';
  };

  const getAdaptiveKpiSizeClass = (formatted: string) => {
    const len = formatted.length;
    if (len >= 17) return 'text-[11.5px] sm:text-[14.5px] lg:text-[11.5px] xl:text-[13.5px]';
    if (len >= 14) return 'text-[13px] sm:text-base lg:text-[13px] xl:text-[15px]';
    if (len >= 11) return 'text-[15px] sm:text-lg lg:text-[14.5px] xl:text-base';
    return 'text-lg sm:text-xl';
  };

  return (
    <div className="relative w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Subtle Institutional Ledger Grid Texture */}

      {/* FLOATING SPLIT-CAPSULE HEADER BAR */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header text-left select-none">
        <div className="pointer-events-none max-w-7xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <BookOpen className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                INSTITUTIONAL LEDGER &amp; ANALYTICS
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                JURNAL TRADING
              </h1>
            </div>
          </div>

          {/* Right Floating Capsule (Status & Account Actions when connected) */}
          {session ? (() => {
            const hdrAccountName = (
              accountSummary?.accountName ||
              session.accountName ||
              session.brokerName ||
              `Akun ${session.platform.toUpperCase()}`
            ).trim();
            const hdrTradeMode =
              accountSummary?.tradeMode ||
              session.tradeMode ||
              (/demo|trial/i.test(session.serverName || '') ? 'DEMO' : 'REAL');
            const hdrModeBadgeClass =
              hdrTradeMode === 'DEMO'
                ? 'fintech-badge-amber'
                : 'fintech-badge-green';
            return (
              <div className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule p-0 md:p-[5px] flex items-center md:gap-1.5">
                {/* Account Identity Tag */}
                <div className="hidden md:flex items-center gap-2 h-[38px] bg-[#ffffff]/75 dark:bg-[#2a2e39]/80 border border-[#e5e5e5] dark:border-[#2a2e39] px-3 text-xs rounded-full">
                  <span className="font-black uppercase text-[#131722] dark:text-[#e5e5e5] max-w-[150px] truncate">
                    {hdrAccountName}
                  </span>
                  <span className="font-mono-num text-[#737373] dark:text-[#8a8a8a] font-semibold">
                    #{session.accountNumber}
                  </span>
                  <span className="text-[9.5px] px-1.5 py-0.5 bg-[#f0f0f0] dark:bg-[#1e222d] text-[#525252] dark:text-[#e5e5e5] font-black border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md font-mono-num uppercase leading-none">
                    {session.platform.toUpperCase()}
                  </span>
                  <span className={`text-[9.5px] px-1.5 py-0.5 font-extrabold border rounded-md font-mono-num uppercase leading-none ${hdrModeBadgeClass}`}>
                    {hdrTradeMode}
                  </span>
                </div>

                {/* Disconnect Button */}
                <button
                  type="button"
                  onClick={() => setShowDisconnectModal(true)}
                  className="h-[50px] w-[50px] sm:w-auto sm:px-4 md:h-[38px] md:px-3 rounded-full hover:bg-black/5 dark:hover:bg-[#d4d4d4]/10 text-[#131722] dark:text-[#e5e5e5] text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
                  title="Ganti atau putuskan akun"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#dc2626]" />
                  <span className="hidden sm:inline">Putuskan</span>
                </button>
              </div>
            );
          })() : null}
        </div>
      </header>

      {/* SCROLLABLE BODY */}
      <div className="relative z-10 flex-1 overflow-y-auto no-scrollbar pt-[calc(58px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]">
        {/* ERROR NOTICE IF ANY */}
        {connectionError && (
          <div className="relative z-20 mx-3 sm:mx-6 mt-2 p-3.5 fintech-badge-red rounded-xl flex items-start gap-2.5 text-xs max-w-7xl lg:mx-auto">
            <AlertCircle className="w-4 h-4 text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold text-[#dc2626] dark:text-[#f87171]">Status Koneksi Broker:</p>
              <p className="mt-0.5 text-[#525252] dark:text-[#e5e5e5]">{connectionError}</p>
            </div>
            <button
              onClick={() => setConnectionError(null)}
              className="text-[#dc2626] dark:text-[#f87171] hover:underline text-[11px] font-bold cursor-pointer px-2 py-0.5 rounded-md"
            >
              Tutup
            </button>
          </div>
        )}

        {/* MAIN CONTENT AREA */}
        <main className="relative z-10 px-3 sm:px-6 pt-1 sm:pt-2 pb-24 sm:pb-24 max-w-7xl mx-auto w-full">
        {!session ? (
          /* ======================================================== */
          /* DISCONNECTED STATE — ONLY HUBUNGKAN CTA BUTTON           */
          /* ======================================================== */
          <div className="max-w-md mx-auto py-8 sm:py-14 mb-24">
            <div className="fintech-card rounded-3xl p-6 sm:p-8 text-center space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-[#fff7ed] dark:bg-[#ea580c]/15 border border-[#fed7aa] dark:border-[#ea580c]/30 flex items-center justify-center mx-auto">
                <BookOpen className="w-7 h-7 text-[#ea580c] dark:text-[#fb923c]" />
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-black uppercase tracking-[0.14em] text-[#ea580c] dark:text-[#fb923c] block">
                  JURNAL TRADING METATRADER
                </span>
                <h2 className="text-lg sm:text-xl font-black text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                  Belum Ada Akun Terhubung
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                  Hubungkan akun MT4 atau MT5 Anda untuk menyinkronkan saldo, kalender profit, riwayat transaksi, dan analitik performa secara otomatis.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onOpenConnectSheet?.()}
                className={`w-full py-3.5 px-5 rounded-xl ${BTN_PRIMARY_FINTECH} font-extrabold text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Hubungkan</span>
              </button>
            </div>
          </div>
        ) : (
          /* ======================================================== */
          /* CONNECTED MASTERFX JURNAL DASHBOARD & VIEWS              */
          /* ======================================================== */
          <div className="space-y-5">
            {/* ACCOUNT BALANCE & EQUITY BANNER */}
            {(() => {
              const showSummarySpinner = isSummaryLoading || !accountSummary;
              const balanceText = (accountSummary?.balance || 0).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
              const equityText = (accountSummary?.equity || 0).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
              const floatingText = fmtMoney(accountSummary?.profit || 0);
              const freeMarginText = (accountSummary?.freeMargin || 0).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
              const resolvedAccountName = (
                accountSummary?.accountName ||
                session.accountName ||
                session.brokerName ||
                `Akun ${session.platform.toUpperCase()}`
              ).trim();
              const resolvedTradeMode =
                accountSummary?.tradeMode ||
                session.tradeMode ||
                (/demo|trial/i.test(session.serverName || '') ? 'DEMO' : 'REAL');
              const tradeModeBadgeClass =
                resolvedTradeMode === 'DEMO'
                  ? 'fintech-badge-amber'
                  : 'fintech-badge-green';
              const resolvedIsInvestor =
                typeof accountSummary?.isInvestor === 'boolean'
                  ? accountSummary.isInvestor
                  : typeof session.isInvestor === 'boolean'
                  ? session.isInvestor
                  : undefined;
              const leverageDisplay = accountSummary?.leverage ? `1:${accountSummary.leverage}` : '1:100';

              return (
                <div className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-3.5 min-w-0">
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold uppercase text-[#737373] dark:text-[#8a8a8a] tracking-wider block">
                        {accountSummary ? `Saldo Akun (${accountSummary.currency || 'USD'})` : 'Saldo Akun'}
                      </span>
                      {showSummarySpinner ? (
                        <div className="h-7 sm:h-8 flex items-center mt-0.5">
                          <SkeletonLine className="h-6 sm:h-7 w-28" accent />
                        </div>
                      ) : (
                        <span
                          className={`${getAdaptiveHeroSizeClass(balanceText)} font-black font-mono-num tracking-tight tabular-nums text-[#131722] dark:text-[#e5e5e5] block whitespace-nowrap`}
                        >
                          {balanceText}
                        </span>
                      )}
                    </div>

                    <div className="hidden sm:block h-8 w-px bg-[#e5e5e5] dark:bg-[#2a2e39]" />

                    <div className="min-w-0">
                      <span className="text-[11px] font-bold uppercase text-[#737373] dark:text-[#8a8a8a] tracking-wider block">
                        Ekuitas (Equity)
                      </span>
                      {showSummarySpinner ? (
                        <div className="h-7 sm:h-8 flex items-center mt-0.5">
                          <SkeletonLine className="h-6 sm:h-7 w-28" />
                        </div>
                      ) : (
                        <span
                          className={`${getAdaptiveHeroSizeClass(equityText)} font-black font-mono-num tracking-tight tabular-nums text-[#131722] dark:text-[#e5e5e5] block whitespace-nowrap`}
                        >
                          {equityText}
                        </span>
                      )}
                    </div>

                    <div className="hidden sm:block h-8 w-px bg-[#e5e5e5] dark:bg-[#2a2e39]" />

                    <div className="min-w-0">
                      <span className="text-[11px] font-bold uppercase text-[#737373] dark:text-[#8a8a8a] tracking-wider block">
                        Floating P/L
                      </span>
                      {showSummarySpinner ? (
                        <div className="h-7 sm:h-8 flex items-center mt-0.5">
                          <SkeletonLine className="h-6 sm:h-7 w-24" />
                        </div>
                      ) : (
                        <span
                          className={`${getAdaptiveHeroSizeClass(floatingText)} font-black font-mono-num tracking-tight tabular-nums block whitespace-nowrap ${
                            (accountSummary?.profit || 0) >= 0 ? 'text-[#059669] dark:text-emerald-400' : 'text-[#dc2626]'
                          }`}
                        >
                          {floatingText}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Account Identity, Server, Leverage & Free Margin */}
                  <div className="border-t md:border-t-0 md:border-l border-[#e5e5e5] dark:border-[#2a2e39] pt-3.5 md:pt-0 md:pl-5 min-w-0 md:max-w-[360px]">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs sm:text-sm font-black uppercase tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-snug break-words">
                          {resolvedAccountName}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] px-1.5 py-0.5 fintech-badge text-[#525252] dark:text-[#e5e5e5] font-black rounded-md font-mono-num uppercase leading-none">
                            {session.platform.toUpperCase()}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 font-extrabold uppercase border rounded-md font-mono-num leading-none ${tradeModeBadgeClass}`}
                          >
                            {resolvedTradeMode}
                          </span>
                          {typeof resolvedIsInvestor === 'boolean' && (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 font-extrabold uppercase border rounded-md font-mono-num leading-none ${
                                resolvedIsInvestor ? 'fintech-badge-amber' : 'fintech-badge-green'
                              }`}
                            >
                              {resolvedIsInvestor ? 'INVESTOR' : 'TRADING'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5]">#{session.accountNumber}</span>
                        <span>•</span>
                        <span className="break-words">
                          {session.serverName || session.host}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                        <span>
                          Lev{' '}
                          <strong className="font-bold text-[#131722] dark:text-[#e5e5e5] inline-block align-middle">
                            {showSummarySpinner ? <SkeletonLine className="h-3 w-10 inline-block align-middle" /> : leverageDisplay}
                          </strong>
                        </span>
                        <span className="text-[#8a8a8a]">•</span>
                        <span>
                          Free Margin:{' '}
                          <strong className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums inline-block align-middle">
                            {showSummarySpinner ? <SkeletonLine className="h-3.5 w-16 inline-block align-middle" /> : freeMarginText}
                          </strong>
                        </span>
                        {(() => {
                          const defaultSym = findSymbolById(DEFAULT_SYMBOL);
                          const hmr =
                            propBrokerHmr ||
                            (session && defaultSym
                              ? evaluateBrokerHmrStatus({
                                  session,
                                  summary: accountSummary,
                                  openTrades,
                                  currentSymbol: defaultSym,
                                  economicEvents: getInitialEconomicEvents(),
                                })
                              : null);
                          if (!hmr) return null;
                          const badgeCls =
                            hmr.severity === 'active'
                              ? 'fintech-badge-red'
                              : hmr.severity === 'imminent' || hmr.severity === 'upcoming'
                                ? 'fintech-badge-amber'
                                : 'fintech-badge-green';
                          const label =
                            hmr.severity === 'active'
                              ? `HMR AKTIF · 1:${hmr.hmrCapLeverage}`
                              : hmr.severity === 'imminent'
                                ? `HMR ${hmr.countdownLabel}`
                                : hmr.severity === 'upcoming'
                                  ? `HMR ${hmr.countdownLabel}`
                                  : hmr.severity === 'exempt'
                                    ? 'HMR KEBAL'
                                    : 'HMR AMAN';
                          return (
                            <>
                              <span className="text-[#8a8a8a]">•</span>
                              <button
                                type="button"
                                onClick={() => onOpenHmrModal?.()}
                                title={`${hmr.profile.displayName} · ${hmr.headline}`}
                                className={`text-[9.5px] px-1.5 py-0.5 font-extrabold uppercase border rounded-md font-mono-num leading-none ${badgeCls} ${
                                  onOpenHmrModal ? 'cursor-pointer hover:opacity-85' : 'cursor-default'
                                }`}
                              >
                                {label}
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* SUB-TABS NAVIGATION & FILTERS BAR */}
            <div className="space-y-3">
              {/* Menu-Akun Style Underline Sub-Tabs */}
              <div className="flex items-center border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('dashboard');
                    syncLiveTick();
                  }}
                  className={`relative flex-1 py-2.5 px-1 text-[11px] sm:text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1 sm:gap-1.5 min-w-0 ${
                    activeSubTab === 'dashboard'
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                  title="Dashboard Statistik"
                >
                  <BarChart3 className="w-3.5 h-3.5 shrink-0 hidden min-[380px]:inline-block" />
                  <span className="truncate">Dashboard</span>
                  {activeSubTab === 'dashboard' && (
                    <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('calendar');
                    syncLiveTick();
                  }}
                  className={`relative flex-1 py-2.5 px-1 text-[11px] sm:text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1 sm:gap-1.5 min-w-0 ${
                    activeSubTab === 'calendar'
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                  title="Kalender MasterFX"
                >
                  <CalendarIcon className="w-3.5 h-3.5 shrink-0 hidden min-[380px]:inline-block" />
                  <span className="truncate">Kalender</span>
                  {activeSubTab === 'calendar' && (
                    <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('trades');
                    syncLiveTick();
                  }}
                  className={`relative flex-1 py-2.5 px-1 text-[11px] sm:text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1 sm:gap-1.5 min-w-0 ${
                    activeSubTab === 'trades'
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                  title="Riwayat Transaksi"
                >
                  <ListFilter className="w-3.5 h-3.5 shrink-0 hidden min-[380px]:inline-block" />
                  <span className="truncate">Transaksi</span>
                  {isOrdersLoading ? (
                    <SkeletonLine className="h-3 w-5 hidden sm:inline-block shrink-0" />
                  ) : (
                    closedTrades.length > 0 && (
                      <span
                        className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded-full hidden sm:inline-block ${
                          activeSubTab === 'trades'
                            ? 'bg-[#ea580c]/10 border border-[#ea580c]/25 text-[#ea580c] dark:text-[#fb923c]'
                            : 'bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#737373] dark:text-[#8a8a8a]'
                        }`}
                      >
                        {closedTrades.length}
                      </span>
                    )
                  )}
                  {activeSubTab === 'trades' && (
                    <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('open_positions');
                    syncLiveTick();
                  }}
                  className={`relative flex-1 py-2.5 px-1 text-[11px] sm:text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1 sm:gap-1.5 min-w-0 ${
                    activeSubTab === 'open_positions'
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                  title="Posisi Terbuka"
                >
                  <Activity className="w-3.5 h-3.5 shrink-0 hidden min-[380px]:inline-block" />
                  <span className="truncate">Posisi</span>
                  {isOpenTradesLoading ? (
                    <SkeletonBox className="h-3.5 w-5 rounded-md shrink-0" accent />
                  ) : (
                    openTrades.length > 0 && (
                      <span
                        className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded-full leading-none shrink-0 ${
                          activeSubTab === 'open_positions'
                            ? 'bg-[#ea580c]/10 border border-[#ea580c]/25 text-[#ea580c] dark:text-[#fb923c]'
                            : 'bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#737373] dark:text-[#8a8a8a]'
                        }`}
                      >
                        {openTrades.length}
                      </span>
                    )
                  )}
                  {activeSubTab === 'open_positions' && (
                    <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                  )}
                </button>
              </div>

              {/* Period Quick Filter (Hari Ini, Minggu, Bulan, Semua) */}
              {(activeSubTab === 'dashboard' || activeSubTab === 'trades') && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase text-[#737373] dark:text-[#8a8a8a] tracking-wider whitespace-nowrap shrink-0">
                    Filter Periode:
                  </span>
                  <div className="grid grid-cols-4 items-center fintech-subcard p-0.5 rounded-xl text-xs flex-1 max-w-[236px] sm:max-w-[300px]">
                    {(['all', 'month', 'week', 'today'] as PeriodFilter[]).map((p) => {
                      const labels: Record<PeriodFilter, string> = {
                        all: 'Semua',
                        month: 'Bulan',
                        week: 'Minggu',
                        today: 'Hari Ini',
                      };
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPeriodFilter(p)}
                          className={`px-1.5 sm:px-2.5 py-1 text-center rounded-lg text-[10px] sm:text-[11px] font-bold border transition-all cursor-pointer whitespace-nowrap bg-transparent ${
                            periodFilter === p
                              ? BTN_TAB_ACTIVE_FINTECH
                              : 'border-transparent text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                          }`}
                        >
                          {labels[p]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* TAB 1: DASHBOARD STATISTIK */}
            {activeSubTab === 'dashboard' && (
              <div className="space-y-5">
                {/* KPI METRIC CARDS */}
                {(() => {
                  const netPlText = fmtMoney(stats.netProfit);
                  const avgProfitText = fmtMoney(stats.averageProfit);
                  const avgLossText = fmtMoney(-Math.abs(stats.averageLoss));
                  const totalTradesText = String(stats.totalTrades);
                  const profitFactorText = `${stats.profitFactor.toFixed(2)}x`;

                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      {/* Total Net P/L */}
                      <div className="fintech-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                          Total Net P/L
                        </span>
                        {isOrdersLoading ? (
                          <div className="h-7 flex items-center mt-1">
                            <SkeletonLine className="h-5 w-24" accent />
                          </div>
                        ) : (
                          <span
                            className={`${getAdaptiveKpiSizeClass(netPlText)} leading-7 font-black font-mono-num tabular-nums tracking-tight whitespace-nowrap block mt-1 ${
                              stats.netProfit >= 0 ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
                            }`}
                          >
                            {netPlText}
                          </span>
                        )}
                        <span className="text-[10px] text-[#525252] dark:text-[#8a8a8a] font-medium block mt-1">
                          {isOrdersLoading ? <SkeletonLine className="h-2.5 w-20" /> : stats.netProfit >= 0 ? 'Surplus Bersih' : 'Defisit Bersih'}
                        </span>
                      </div>

                      {/* Win Rate */}
                      <div className="fintech-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                          Win Rate
                        </span>
                        {isOrdersLoading ? (
                          <div className="h-7 flex items-center mt-1">
                            <SkeletonLine className="h-5 w-16" />
                          </div>
                        ) : (
                          <span className="text-lg sm:text-xl leading-7 font-black font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-1 whitespace-nowrap">
                            {fmtPercent(stats.winRate)}
                          </span>
                        )}
                        <div className="w-full bg-[#e5e5e5] dark:bg-[#2a2e39] h-1.5 rounded-full mt-2 overflow-hidden">
                          {isOrdersLoading ? (
                            <SkeletonBox className="h-full w-full rounded-full" />
                          ) : (
                            <div
                              className="bg-[#059669] h-full rounded-full transition-all duration-500"
                              style={{ width: `${Math.min(100, Math.max(0, stats.winRate))}%` }}
                            />
                          )}
                        </div>
                      </div>

                      {/* Total Trades */}
                      <div className="fintech-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                          Total Transaksi
                        </span>
                        {isOrdersLoading ? (
                          <div className="h-7 flex items-center mt-1">
                            <SkeletonLine className="h-5 w-14" />
                          </div>
                        ) : (
                          <span
                            className={`${getAdaptiveKpiSizeClass(totalTradesText)} leading-7 font-black font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-1 whitespace-nowrap`}
                          >
                            {totalTradesText}
                          </span>
                        )}
                        <div className="flex items-center gap-1.5 text-[10px] font-mono-num mt-1">
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-2.5 w-16" />
                          ) : (
                            <>
                              <span className="text-[#059669] dark:text-[#34d399] font-bold">{stats.winCount} W</span>
                              <span className="text-[#737373] dark:text-[#8a8a8a]">/</span>
                              <span className="text-[#dc2626] dark:text-[#f87171] font-bold">{stats.lossCount} L</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Profit Factor */}
                      <div className="fintech-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                          Profit Factor
                        </span>
                        {isOrdersLoading ? (
                          <div className="h-7 flex items-center mt-1">
                            <SkeletonLine className="h-5 w-16" />
                          </div>
                        ) : (
                          <span
                            className={`${getAdaptiveKpiSizeClass(profitFactorText)} leading-7 font-black font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-1 whitespace-nowrap`}
                          >
                            {profitFactorText}
                          </span>
                        )}
                        <span className="text-[10px] text-[#525252] dark:text-[#8a8a8a] block mt-1">
                          Rasio Untung / Rugi
                        </span>
                      </div>

                      {/* Average Win */}
                      <div className="fintech-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                          Rata-Rata Profit
                        </span>
                        {isOrdersLoading ? (
                          <div className="h-7 flex items-center mt-1">
                            <SkeletonLine className="h-5 w-20" />
                          </div>
                        ) : (
                          <span
                            className={`${getAdaptiveKpiSizeClass(avgProfitText)} leading-7 font-black font-mono-num tabular-nums tracking-tight text-[#059669] dark:text-[#34d399] block mt-1 whitespace-nowrap`}
                          >
                            {avgProfitText}
                          </span>
                        )}
                        <span className="text-[10px] text-[#525252] dark:text-[#8a8a8a] block mt-1">Per trade menang</span>
                      </div>

                      {/* Average Loss */}
                      <div className="fintech-card rounded-2xl p-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                          Rata-Rata Loss
                        </span>
                        {isOrdersLoading ? (
                          <div className="h-7 flex items-center mt-1">
                            <SkeletonLine className="h-5 w-20" />
                          </div>
                        ) : (
                          <span
                            className={`${getAdaptiveKpiSizeClass(avgLossText)} leading-7 font-black font-mono-num tabular-nums tracking-tight text-[#dc2626] dark:text-[#f87171] block mt-1 whitespace-nowrap`}
                          >
                            {avgLossText}
                          </span>
                        )}
                        <span className="text-[10px] text-[#525252] dark:text-[#8a8a8a] block mt-1">Per trade kalah</span>
                      </div>
                    </div>
                  );
                })()}

                {/* EQUITY GROWTH CURVE & PERFORMANCE HIGHLIGHTS */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
                  {/* Equity Growth Line Chart */}
                  <div className="lg:col-span-2 fintech-card rounded-2xl p-4 sm:p-5 min-w-0">
                    <div className="flex items-start justify-between gap-2 mb-4">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm sm:text-base text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                          Kurva Pertumbuhan Profit & Ekuitas
                        </h3>
                        <p className="text-[11px] text-[#525252] dark:text-[#8a8a8a] mt-0.5">
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3 w-48 mt-1" />
                          ) : (
                            `Progres kumulatif laba bersih sepanjang waktu (${Math.max(0, stats.equityCurve.length - 1)} transaksi)`
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold fintech-badge font-mono-num">
                          {periodFilter.toUpperCase()}
                        </span>
                      </div>
                    </div>

                    {/* SVG Chart */}
                    <div className="w-full h-56 relative flex items-center justify-center fintech-subcard rounded-xl p-2 overflow-hidden">
                      {isOrdersLoading ? (
                        <div className="w-full h-full flex flex-col justify-between p-2">
                          <div className="flex items-end gap-1.5 flex-1 pt-2">
                            {[28, 36, 44, 41, 56, 62, 58, 71, 79, 86, 82, 94].map((h, i) => (
                              <div key={i} style={{ height: `${h}%` }} className="flex-1 mfx-skeleton rounded-t-md" />
                            ))}
                          </div>
                          <div className="flex items-center justify-between pt-2">
                            <SkeletonLine className="h-2.5 w-16" />
                            <SkeletonLine className="h-2.5 w-16" accent />
                            <SkeletonLine className="h-2.5 w-16" />
                          </div>
                        </div>
                      ) : stats.equityCurve.length > 1 ? (
                        <svg className="w-full h-full overflow-visible" viewBox="0 0 500 200" preserveAspectRatio="none">
                          <defs>
                            <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={stats.netProfit >= 0 ? '#059669' : '#dc2626'} stopOpacity="0.22" />
                              <stop offset="100%" stopColor={stats.netProfit >= 0 ? '#059669' : '#dc2626'} stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Zero Line */}
                          {(() => {
                            const values = stats.equityCurve.map((p) => p.cumulativeProfit);
                            const minVal = Math.min(0, ...values);
                            const maxVal = Math.max(0, ...values);
                            const range = maxVal - minVal || 1;
                            const zeroY = 190 - ((0 - minVal) / range) * 170;

                            const points = stats.equityCurve
                              .map((pt, idx) => {
                                const x = (idx / (stats.equityCurve.length - 1)) * 490 + 5;
                                const y = 190 - ((pt.cumulativeProfit - minVal) / range) * 170;
                                return `${x},${y}`;
                              })
                              .join(' ');

                            const areaPoints = `${points} 495,${zeroY} 5,${zeroY}`;

                            return (
                              <>
                                <line
                                  x1="0"
                                  y1={zeroY}
                                  x2="500"
                                  y2={zeroY}
                                  className="stroke-[#e5e5e5] dark:stroke-[#363a45]"
                                  strokeWidth="1.5"
                                  strokeDasharray="4 4"
                                />
                                <polygon points={areaPoints} fill="url(#equityGrad)" />
                                <polyline
                                  fill="none"
                                  stroke={stats.netProfit >= 0 ? '#059669' : '#dc2626'}
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={points}
                                />
                              </>
                            );
                          })()}
                        </svg>
                      ) : (
                        <div className="text-center text-xs text-[#737373] dark:text-[#8a8a8a]">
                          Belum ada riwayat transaksi yang cukup untuk menampilkan kurva pertumbuhan.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Performance Details & Highlights */}
                  <div className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
                    <div>
                      <h3 className="font-bold text-base text-[#131722] dark:text-[#e5e5e5] mb-3 tracking-tight">
                        Evaluasi & Rasio Trading
                      </h3>

                      <div className="space-y-3 text-xs">
                        <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Trade Terbaik (Best):</span>
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3.5 w-20" />
                          ) : (
                            <span className="font-mono-num font-bold text-[#059669] dark:text-[#34d399]">
                              {fmtMoney(stats.bestTrade)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Trade Terburuk (Worst):</span>
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3.5 w-20" />
                          ) : (
                            <span className="font-mono-num font-bold text-[#dc2626] dark:text-[#f87171]">
                              {fmtMoney(stats.worstTrade)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Beruntun Menang (Max Win):</span>
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3.5 w-24" />
                          ) : (
                            <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
                              {stats.maxConsecutiveWins} trade beruntun
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Beruntun Kalah (Max Loss):</span>
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3.5 w-24" />
                          ) : (
                            <span className="font-mono-num font-bold text-[#dc2626] dark:text-[#f87171]">
                              {stats.maxConsecutiveLosses} trade beruntun
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Total Komisi Broker:</span>
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3.5 w-16" />
                          ) : (
                            <span className="font-mono-num font-bold text-[#525252] dark:text-[#e5e5e5]">
                              {fmtMoney(
                                filteredClosedTrades.reduce((acc, t) => acc + (t.commission || 0), 0)
                              )}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Total Swap / Roll-Over:</span>
                          {isOrdersLoading ? (
                            <SkeletonLine className="h-3.5 w-16" />
                          ) : (
                            <span className="font-mono-num font-bold text-[#525252] dark:text-[#e5e5e5]">
                              {fmtMoney(
                                filteredClosedTrades.reduce((acc, t) => acc + (t.swap || 0), 0)
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 p-3 fintech-subcard rounded-xl text-[11px] text-[#525252] dark:text-[#8a8a8a]">
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mb-0.5">Catatan Psikologi Trading:</span>
                      Pertahankan kedisiplinan eksekusi lot dan batas kerugian harian sesuai kaidah institusional MasterFX.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: KALENDER MASTERFX JURNAL */}
            {activeSubTab === 'calendar' && (
              <div className="space-y-4">
                {/* Calendar Month Header & Navigation */}
                <div className="fintech-card rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 sm:gap-3">
                    <button
                      onClick={() => {
                        setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1));
                      }}
                      className="p-1.5 rounded-xl fintech-pill-inactive cursor-pointer transition-colors"
                      title="Bulan sebelumnya"
                    >
                      <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
                    </button>

                    <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-[#131722] dark:text-[#e5e5e5]">
                      {calendarDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
                    </h2>

                    <button
                      onClick={() => {
                        setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1));
                      }}
                      className="p-1.5 rounded-xl fintech-pill-inactive cursor-pointer transition-colors"
                      title="Bulan berikutnya"
                    >
                      <ChevronRight className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 sm:gap-3 ml-auto">
                    {isOrdersLoading ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl fintech-subcard">
                        <SkeletonLine className="h-3.5 w-24" accent />
                      </div>
                    ) : (
                      currentMonthStats.totalTrades > 0 && (
                        <div className="hidden xs:flex items-center gap-1.5 px-2.5 py-1 rounded-xl fintech-subcard text-xs font-mono-num">
                          <span className="text-[#525252] dark:text-[#8a8a8a]">Bulan Ini:</span>
                          <span
                            className={`font-black ${
                              currentMonthStats.totalPnl >= 0 ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
                            }`}
                          >
                            {fmtMoney(currentMonthStats.totalPnl)}
                          </span>
                          <span className="text-[#737373] dark:text-[#8a8a8a]">({currentMonthStats.totalTrades}T)</span>
                        </div>
                      )
                    )}

                    <button
                      onClick={() => setCalendarDate(new Date())}
                      className="px-3 py-1.5 text-xs font-bold fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5] rounded-xl transition-all cursor-pointer"
                    >
                      Bulan Ini
                    </button>
                  </div>
                </div>

                {/* Calendar Grid */}
                <div className="fintech-card rounded-2xl overflow-hidden relative">
                  {isOrdersLoading ? (
                    <div className="p-3 sm:p-4">
                      <JournalCalendarSkeleton />
                    </div>
                  ) : (
                    <>
                  {/* Day of Week Headers */}
                  <div className="grid grid-cols-7 bg-[#f0f0f0] dark:bg-[#d4d4d4]/[0.04] border-b border-[#131722]/10 dark:border-[#d4d4d4]/10 text-center text-xs font-black uppercase py-2.5 text-[#525252] dark:text-[#e5e5e5] tracking-wider">
                    <div>Sen</div>
                    <div>Sel</div>
                    <div>Rab</div>
                    <div>Kam</div>
                    <div>Jum</div>
                    <div className="text-[#737373] dark:text-[#8a8a8a]">Sab</div>
                    <div className="text-[#737373] dark:text-[#8a8a8a]">Min</div>
                  </div>

                  {/* Calendar Days Grid */}
                  <div className="grid grid-cols-7 bg-transparent">
                    {calendarDays.map((cd, index) => {
                      if (!cd.isCurrentMonth) {
                        return (
                          <div
                            key={`empty-${index}`}
                            className="h-[62px] sm:h-[76px] bg-black/[0.025] dark:bg-black/25 border-r border-b border-[#131722]/8 dark:border-[#d4d4d4]/8"
                          />
                        );
                      }

                      const hasData = !!cd.data && cd.data.trades.length > 0;
                      const net = cd.data?.netPnl || 0;
                      const isProfit = net > 0;
                      const isLoss = net < 0;
                      const isToday = cd.dateStr === todayDateStr;

                      return (
                        <div
                          key={cd.dateStr}
                          onClick={() => {
                            if (hasData && cd.data) {
                              setSelectedCalendarDayTrades({
                                dateStr: cd.dateStr,
                                trades: cd.data.trades,
                                netPnl: cd.data.netPnl,
                              });
                            }
                          }}
                          className={`h-[62px] sm:h-[76px] p-1 sm:p-1.5 flex flex-col justify-between transition-colors relative select-none border-r border-b border-[#131722]/8 dark:border-[#d4d4d4]/8 ${
                            isToday
                              ? 'bg-[#f0f0f0]/90 dark:bg-[#2a2e39] ring-1 ring-inset ring-[#ea580c]/60 dark:ring-[#fb923c]/60 z-10'
                              : hasData
                              ? 'bg-[#ffffff]/45 dark:bg-[#d4d4d4]/[0.03] hover:bg-[#ffffff]/75 dark:hover:bg-[#d4d4d4]/[0.07] cursor-pointer'
                              : 'bg-[#ffffff]/20 dark:bg-transparent'
                          }`}
                        >
                          {/* Day Header: Date Number & Trade Count */}
                          <div className="flex items-center justify-between w-full leading-none">
                            <span
                              className={`font-black font-mono-num ${
                                isToday
                                  ? `w-4.5 h-4.5 sm:w-5 sm:h-5 flex items-center justify-center rounded-md ${BTN_BADGE_FINTECH} text-[10px] sm:text-[11px]`
                                  : 'text-[11px] sm:text-xs text-[#131722] dark:text-[#e5e5e5]'
                              }`}
                            >
                              {cd.dayNumber}
                            </span>

                            {hasData && cd.data ? (
                              <span
                                className="text-[9px] sm:text-[9.5px] font-bold font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-none"
                                title={`${cd.data.trades.length} transaksi`}
                              >
                                {cd.data.trades.length}T
                              </span>
                            ) : null}
                          </div>

                          {/* Center: Clean PnL Text */}
                          <div className="flex-1 flex items-center justify-center py-0.5">
                            {hasData && cd.data ? (
                              <span
                                title={`Net: ${fmtMoney(cd.data.netPnl)} (${cd.data.trades.length} trade)`}
                                className={`text-[10px] sm:text-[11.5px] font-black font-mono-num tracking-tight whitespace-nowrap ${
                                  isProfit
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : isLoss
                                    ? 'text-[#dc2626] dark:text-[#f87171]'
                                    : 'text-[#525252] dark:text-[#8a8a8a]'
                                }`}
                              >
                                {fmtCompactMoney(cd.data.netPnl)}
                              </span>
                            ) : null}
                          </div>

                          {/* Bottom: Clean Win / Loss Breakdown */}
                          <div className="w-full flex items-center justify-center h-3">
                            {hasData && cd.data ? (
                              <div className="flex items-center justify-center gap-1 font-mono-num text-[8px] sm:text-[9px] font-bold leading-none">
                                <span className="text-[#059669] dark:text-[#34d399]">{cd.data.winCount}W</span>
                                <span className="text-[#8a8a8a]">·</span>
                                <span className="text-[#dc2626] dark:text-[#f87171]">{cd.data.lossCount}L</span>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                    </>
                  )}
                </div>

                {/* Day Detail Modal / Expanded View when a day is clicked */}
                <AnimatePresence>
                  {selectedCalendarDayTrades && (
                    <motion.div
                      initial={{ opacity: 0, y: 15 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 15 }}
                      className="fintech-card rounded-2xl p-4 sm:p-5 relative"
                    >
                      <div className="flex items-start sm:items-center justify-between gap-2 border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-3 mb-3">
                        <div className="min-w-0 flex-1">
                          <span className="text-[11px] font-bold uppercase text-[#737373] dark:text-[#8a8a8a] tracking-wider block">
                            Detail Transaksi Harian MasterFX
                          </span>
                          <h3 className="text-base sm:text-lg font-black text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                            {new Date(selectedCalendarDayTrades.dateStr).toLocaleDateString('id-ID', {
                              weekday: 'long',
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            })}
                          </h3>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-bold block uppercase whitespace-nowrap">
                              Net Profit/Loss
                            </span>
                            <span
                              className={`${getAdaptiveKpiSizeClass(fmtMoney(selectedCalendarDayTrades.netPnl))} font-black font-mono-num tabular-nums whitespace-nowrap ${
                                selectedCalendarDayTrades.netPnl >= 0 ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
                              }`}
                            >
                              {fmtMoney(selectedCalendarDayTrades.netPnl)}
                            </span>
                          </div>

                          <button
                            onClick={() => setSelectedCalendarDayTrades(null)}
                            className="p-1.5 rounded-xl text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] cursor-pointer transition-colors"
                            aria-label="Tutup detail transaksi"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Trades Table for Selected Day */}
                      <div className="overflow-x-auto w-full">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#e5e5e5] dark:border-[#2a2e39] text-[10px] font-black uppercase text-[#737373] dark:text-[#8a8a8a] font-mono-num whitespace-nowrap">
                              <th className="py-2 px-2">Tiket</th>
                              <th className="py-2 px-2">Simbol</th>
                              <th className="py-2 px-2">Aksi</th>
                              <th className="py-2 px-2 text-right">Lot</th>
                              <th className="py-2 px-2 text-right">Entry</th>
                              <th className="py-2 px-2 text-right">Exit</th>
                              <th className="py-2 px-2">Waktu Tutup</th>
                              <th className="py-2 px-2 text-right">Komisi</th>
                              <th className="py-2 px-2 text-right">Swap</th>
                              <th className="py-2 px-2 text-right">Net Profit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#e5e5e5]/60 dark:divide-[#2a2e39]/60">
                            {selectedCalendarDayTrades.trades.map((t, idx) => (
                              <tr key={`${t.ticket}-${idx}`} className="hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors">
                                <td className="py-2.5 px-2 font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                  #{t.ticket}
                                </td>
                                <td className="py-2.5 px-2 font-mono-num font-black uppercase text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                                  {t.symbol}
                                </td>
                                <td className="py-2.5 px-2 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase font-mono-num ${
                                      t.type === 'BUY'
                                        ? 'fintech-badge-green'
                                        : 'fintech-badge-red'
                                    }`}
                                  >
                                    {t.type}
                                  </span>
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                                  {t.lots.toFixed(2)}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono-num text-[#525252] dark:text-[#e5e5e5] whitespace-nowrap">
                                  {t.openPrice.toFixed(4)}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono-num text-[#525252] dark:text-[#e5e5e5] whitespace-nowrap">
                                  {t.closePrice.toFixed(4)}
                                </td>
                                <td className="py-2.5 px-2 font-mono-num text-[11px] text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap">
                                  {(() => {
                                    const dt = parseTradeDate(t.closeTime);
                                    return dt ? dt.toLocaleTimeString('id-ID') : '-';
                                  })()}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                  {fmtMoney(t.commission)}
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                  {fmtMoney(t.swap)}
                                </td>
                                <td
                                  className={`py-2.5 px-2 text-right font-mono-num font-black whitespace-nowrap ${
                                    t.netProfit >= 0 ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
                                  }`}
                                >
                                  {fmtMoney(t.netProfit)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* TAB 3: RIWAYAT TRANSAKSI LENGKAP */}
            {activeSubTab === 'trades' && (
              <div className="fintech-card rounded-2xl p-4 sm:p-5 space-y-4">
                {/* Filters Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Custom Symbol Dropdown */}
                    <div className="relative" ref={symbolDropdownRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsSymbolDropdownOpen((prev) => !prev);
                          setSymbolFilterSearch('');
                        }}
                        className={`h-8 sm:h-8.5 px-3 fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] font-mono-num flex items-center justify-between gap-2.5 transition-colors cursor-pointer select-none rounded-xl ${
                          isSymbolDropdownOpen ? 'ring-2 ring-[#ea580c]/20 border-[#ea580c] dark:border-[#fb923c]' : ''
                        }`}
                        title="Pilih simbol instrumen"
                        aria-expanded={isSymbolDropdownOpen}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Filter className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                          <span className="truncate max-w-[120px] sm:max-w-[150px] font-mono-num">
                            {symbolFilter === 'all' ? 'Semua Simbol' : symbolFilter}
                          </span>
                        </div>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] transition-transform duration-200 shrink-0 ${
                            isSymbolDropdownOpen ? 'rotate-180 text-[#ea580c] dark:text-[#fb923c]' : ''
                          }`}
                        />
                      </button>

                      {/* Dropdown Menu List */}
                      {isSymbolDropdownOpen && (
                        <div className="absolute top-full left-0 mt-1.5 w-60 max-w-[calc(100vw-2rem)] fintech-popover rounded-xl z-50 overflow-hidden flex flex-col">
                          {/* Search bar inside dropdown if symbols count > 4 */}
                          {availableSymbols.length > 4 && (
                            <div className="p-2 border-b border-[#131722]/10 dark:border-[#d4d4d4]/10">
                              <div className="relative flex items-center">
                                <Search className="w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] absolute left-2.5 pointer-events-none" />
                                <input
                                  type="text"
                                  value={symbolFilterSearch}
                                  onChange={(e) => setSymbolFilterSearch(e.target.value)}
                                  placeholder="Cari simbol..."
                                  className="w-full pl-8 pr-7 py-1.5 fintech-input text-xs text-[#131722] dark:text-[#e5e5e5] placeholder:text-[#737373] dark:placeholder:text-[#8a8a8a] outline-none font-mono-num focus:border-[#ea580c] dark:focus:border-[#fb923c] rounded-xl"
                                  autoFocus
                                />
                                {symbolFilterSearch && (
                                  <button
                                    type="button"
                                    onClick={() => setSymbolFilterSearch('')}
                                    className="absolute right-2 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] p-0.5 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Options List */}
                          <div className="max-h-56 overflow-y-auto no-scrollbar p-1 space-y-0.5">
                            {/* Option: Semua Simbol */}
                            <button
                              type="button"
                              onClick={() => {
                                setSymbolFilter('all');
                                setIsSymbolDropdownOpen(false);
                                setSymbolFilterSearch('');
                              }}
                              className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors cursor-pointer rounded-lg bg-transparent ${
                                symbolFilter === 'all'
                                  ? 'font-black text-[#ea580c] dark:text-[#fb923c]'
                                  : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                              }`}
                            >
                              <span className="font-medium">Semua Simbol</span>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                                  {closedTrades.length}T
                                </span>
                                {symbolFilter === 'all' && (
                                  <Check className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                                )}
                              </div>
                            </button>

                            {/* Option: Individual Symbols */}
                            {filteredSymbolsList.map((sym) => {
                              const isSelected = symbolFilter === sym;
                              const count = symbolCounts[sym] || 0;
                              return (
                                <button
                                  key={sym}
                                  type="button"
                                  onClick={() => {
                                    setSymbolFilter(sym);
                                    setIsSymbolDropdownOpen(false);
                                    setSymbolFilterSearch('');
                                  }}
                                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors cursor-pointer rounded-lg bg-transparent ${
                                    isSelected
                                      ? 'font-black text-[#ea580c] dark:text-[#fb923c]'
                                      : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                                  }`}
                                >
                                  <span className="font-mono-num font-bold tracking-tight">
                                    {sym}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                                      {count}T
                                    </span>
                                    {isSelected && (
                                      <Check className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                                    )}
                                  </div>
                                </button>
                              );
                            })}

                            {filteredSymbolsList.length === 0 && (
                              <div className="py-3 px-3 text-center text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                                Simbol "{symbolFilterSearch}" tidak ditemukan
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Result Filter */}
                    <div className="flex items-center fintech-subcard p-0.5 rounded-xl h-8 sm:h-8.5">
                      <button
                        type="button"
                        onClick={() => setResultFilter('all')}
                        className={`h-full px-2.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center bg-transparent ${
                          resultFilter === 'all'
                            ? BTN_TAB_ACTIVE_FINTECH
                            : 'border-transparent text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                        }`}
                      >
                        Semua Hasil
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultFilter('win')}
                        className={`h-full px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center bg-transparent ${
                          resultFilter === 'win'
                            ? 'text-[#059669] dark:text-[#34d399]'
                            : 'text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                        }`}
                      >
                        Win Saja
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultFilter('loss')}
                        className={`h-full px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center bg-transparent ${
                          resultFilter === 'loss'
                            ? 'text-[#dc2626] dark:text-[#f87171]'
                            : 'text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                        }`}
                      >
                        Loss Saja
                      </button>
                    </div>

                    {/* Reset Active Symbol Filter Badge if filtered */}
                    {symbolFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSymbolFilter('all')}
                        className="h-8 sm:h-8.5 px-2.5 bg-transparent border border-transparent text-[#ea580c] dark:text-[#fb923c] hover:underline text-[11px] font-bold flex items-center gap-1 rounded-xl cursor-pointer transition-colors"
                        title="Hapus filter simbol"
                      >
                        <span>Reset</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <span className="text-xs text-[#525252] dark:text-[#8a8a8a] font-mono-num font-semibold flex items-center gap-1.5">
                    {isOrdersLoading ? (
                      <SkeletonLine className="h-3.5 w-36" />
                    ) : (
                      <>
                        Menampilkan <strong className="text-[#131722] dark:text-[#e5e5e5]">{displayedClosedTrades.length}</strong> dari{' '}
                        <strong className="text-[#131722] dark:text-[#e5e5e5]">{filteredClosedTrades.length}</strong> transaksi
                        {filteredClosedTrades.length < closedTrades.length && ` (total ${closedTrades.length})`}
                      </>
                    )}
                  </span>
                </div>

                {/* Table of Trades */}
                {isOrdersLoading ? (
                  <div className="py-2">
                    <JournalTableSkeleton rows={5} />
                  </div>
                ) : filteredClosedTrades.length > 0 ? (
                  <>
                    <div className="overflow-x-auto w-full">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#e5e5e5] dark:border-[#2a2e39] text-[10px] font-black uppercase text-[#737373] dark:text-[#8a8a8a] font-mono-num whitespace-nowrap">
                            <th className="py-2.5 px-2">Tiket</th>
                            <th className="py-2.5 px-2">Simbol</th>
                            <th className="py-2.5 px-2">Aksi</th>
                            <th className="py-2.5 px-2 text-right">Lot</th>
                            <th className="py-2.5 px-2 text-right">Entry</th>
                            <th className="py-2.5 px-2 text-right">Exit</th>
                            <th className="py-2.5 px-2">Waktu Buka</th>
                            <th className="py-2.5 px-2">Waktu Tutup</th>
                            <th className="py-2.5 px-2 text-right">Komisi</th>
                            <th className="py-2.5 px-2 text-right">Swap</th>
                            <th className="py-2.5 px-2 text-right">Net Profit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e5e5e5]/60 dark:divide-[#2a2e39]/60">
                          {displayedClosedTrades.map((t, idx) => (
                            <tr key={`${t.ticket}-${idx}`} className="hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors">
                              <td className="py-2.5 px-2 font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                #{t.ticket}
                              </td>
                              <td className="py-2.5 px-2 font-mono-num font-black uppercase text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                                {t.symbol}
                              </td>
                              <td className="py-2.5 px-2 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase font-mono-num ${
                                    t.type === 'BUY'
                                      ? 'fintech-badge-green'
                                      : 'fintech-badge-red'
                                  }`}
                                >
                                  {t.type}
                                </span>
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                                {t.lots.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-[#525252] dark:text-[#e5e5e5] whitespace-nowrap">
                                {t.openPrice.toFixed(4)}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-[#525252] dark:text-[#e5e5e5] whitespace-nowrap">
                                {t.closePrice.toFixed(4)}
                              </td>
                              <td className="py-2.5 px-2 font-mono-num text-[11px] text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap">
                                {(() => {
                                  const dt = parseTradeDate(t.openTime);
                                  return dt ? dt.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
                                })()}
                              </td>
                              <td className="py-2.5 px-2 font-mono-num text-[11px] text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap">
                                {(() => {
                                  const dt = parseTradeDate(t.closeTime);
                                  return dt ? dt.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
                                })()}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                {fmtMoney(t.commission)}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                {fmtMoney(t.swap)}
                              </td>
                              <td
                                className={`py-2.5 px-2 text-right font-mono-num font-black whitespace-nowrap ${
                                  t.netProfit >= 0 ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
                                }`}
                              >
                                {fmtMoney(t.netProfit)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Progressive loading controls & sentinel */}
                    {filteredClosedTrades.length > 5 && (
                      <div className="pt-3 pb-1 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2">
                        {/* Sentinel target for automatic scroll loading */}
                        {visibleTradesLimit < filteredClosedTrades.length && (
                          <div ref={loadMoreSentinelRef} className="h-4 w-full" />
                        )}

                        <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
                          <span className="text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                            Menampilkan <strong className="text-[#131722] dark:text-[#e5e5e5]">{displayedClosedTrades.length}</strong> dari{' '}
                            <strong className="text-[#131722] dark:text-[#e5e5e5]">{filteredClosedTrades.length}</strong> transaksi
                            {filteredClosedTrades.length < closedTrades.length && ` (total ${closedTrades.length})`}
                          </span>

                          <div className="flex items-center gap-2">
                            {visibleTradesLimit < filteredClosedTrades.length ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVisibleTradesLimit((prev) =>
                                      Math.min(prev + 10, filteredClosedTrades.length)
                                    )
                                  }
                                  className="px-3 py-1.5 text-xs font-bold rounded-xl fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer flex items-center gap-1.5"
                                >
                                  <span>Muat 10 Lagi</span>
                                  <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                                    (sisa {filteredClosedTrades.length - displayedClosedTrades.length})
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setVisibleTradesLimit(filteredClosedTrades.length)}
                                  className="px-2.5 py-1.5 text-xs font-bold rounded-xl fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] transition-all cursor-pointer"
                                >
                                  Tampilkan Semua
                                </button>
                              </>
                            ) : (
                              <div className="flex items-center gap-2 text-[11px]">
                                <span className="inline-flex items-center gap-1 text-[#059669] dark:text-[#34d399] font-bold font-mono-num">
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  <span>Semua {filteredClosedTrades.length} transaksi ditampilkan</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVisibleTradesLimit(5);
                                  }}
                                  className="text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer font-bold ml-1"
                                >
                                  Tampilkan 5 saja
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center py-8 text-xs text-[#737373] dark:text-[#8a8a8a]">
                    Tidak ada transaksi yang cocok dengan filter yang dipilih.
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: POSISI TERBUKA (LIVE OPEN TRADES) */}
            {activeSubTab === 'open_positions' && (
              <div className="fintech-card rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-3">
                  <div>
                    <h3 className="font-bold text-base text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                      Posisi Berjalan (Open Orders)
                    </h3>
                    <p className="text-[11px] text-[#525252] dark:text-[#8a8a8a]">
                      Posisi transaksi yang sedang aktif di terminal MetaTrader saat ini
                    </p>
                  </div>
                </div>

                <UnifiedPositionCategoriesBar
                  compact
                  reconciliation={unifiedState.reconciliation}
                  isSyncing={isOpenTradesLoading}
                  onSyncNow={() => void journalService.fetchLiveState(true)}
                />

                {isOpenTradesLoading ? (
                  <div className="py-2">
                    <JournalTableSkeleton rows={4} />
                  </div>
                ) : openTrades.length > 0 ? (
                  <div className="overflow-x-auto w-full">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#e5e5e5] dark:border-[#2a2e39] text-[10px] font-black uppercase text-[#737373] dark:text-[#8a8a8a] font-mono-num whitespace-nowrap">
                          <th className="py-2 px-2">Tiket</th>
                          <th className="py-2 px-2">Simbol</th>
                          <th className="py-2 px-2">Sumber</th>
                          <th className="py-2 px-2">Aksi</th>
                          <th className="py-2 px-2 text-right">Lot</th>
                          <th className="py-2 px-2 text-right">Harga Open</th>
                          <th className="py-2 px-2 text-right">Stop Loss</th>
                          <th className="py-2 px-2 text-right">Take Profit</th>
                          <th className="py-2 px-2 text-right">Floating P/L</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e5e5e5]/60 dark:divide-[#2a2e39]/60">
                        {openTrades.map((t, idx) => {
                          const ticketKey = String(t.positionTicket ?? t.ticket ?? '').trim();
                          const recon = unifiedState.reconciliation.positions.find((rp) =>
                            [rp.positionTicket, rp.orderTicket, rp.dealTicket].some(
                              (id) => id && String(id).trim() === ticketKey
                            )
                          );
                          return (
                          <tr key={`${t.ticket}-${idx}`} className="hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors">
                            <td className="py-2.5 px-2 font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                              #{t.ticket}
                            </td>
                            <td className="py-2.5 px-2 font-mono-num font-black uppercase text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                              {t.symbol}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span
                                className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold uppercase font-mono-num ${
                                  recon?.ownership === 'robot'
                                    ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                                    : recon?.ownership === 'unidentified'
                                      ? 'fintech-badge-amber'
                                      : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a]'
                                }`}
                              >
                                {recon?.ownership === 'robot'
                                  ? `Robot${recon.strategyId ? ` (${recon.strategyId.toUpperCase()})` : ''}`
                                  : recon?.ownership === 'unidentified'
                                    ? 'Blm Dikenal'
                                    : 'Manual'}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase font-mono-num ${
                                  t.type === 'BUY'
                                    ? 'fintech-badge-green'
                                    : 'fintech-badge-red'
                                }`}
                              >
                                {t.type}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                              {t.lots.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num text-[#525252] dark:text-[#e5e5e5] whitespace-nowrap">
                              {t.openPrice.toFixed(4)}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                              {t.stopLoss ? t.stopLoss.toFixed(4) : '-'}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                              {t.takeProfit ? t.takeProfit.toFixed(4) : '-'}
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-mono-num font-black whitespace-nowrap ${
                                t.profit >= 0 ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#dc2626] dark:text-[#f87171]'
                              }`}
                            >
                              {fmtMoney(t.profit)}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-center py-8 text-xs text-[#737373] dark:text-[#8a8a8a]">
                    Tidak ada posisi yang sedang berjalan saat ini di akun MetaTrader Anda.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="h-4 pointer-events-none shrink-0" />
        </main>
      </div>

      {/* DISCONNECT CONFIRMATION MODAL */}
      <AnimatePresence>
        {showDisconnectModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131722]/65">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="fintech-sheet rounded-2xl max-w-sm w-full p-5 space-y-4"
            >
              <div className="text-center">
                <div className="w-12 h-12 rounded-xl fintech-badge-red flex items-center justify-center mx-auto mb-2.5">
                  <LogOut className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-lg text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                  Putuskan Koneksi Akun?
                </h3>
                <p className="text-xs text-[#525252] dark:text-[#8a8a8a] mt-1">
                  Sesi Terhubung {session?.platform.toUpperCase()} LIVE akan ditutup. Anda dapat menghubungkan kembali akun kapan saja.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  onClick={() => setShowDisconnectModal(false)}
                  className="py-2 rounded-xl fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  onClick={handleDisconnect}
                  className="py-2 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-[#ffffff] text-xs font-bold cursor-pointer transition-colors"
                >
                  Ya, Putuskan
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
});
