import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  BacktestAccountState,
  BacktestCurrency,
  BacktestOffsetUnit,
  BacktestOrderType,
  BacktestPosition,
  BrokerHmrStatus,
  BrokerSpreadInfo,
  JournalAccountSession,
  JournalAccountSummary,
  SymbolInfo,
  TradingAccountMode,
} from '../types';
import { BIQUOTE_SYMBOLS, findAnySymbol } from '../constants/symbols';
import {
  calculateOrderRequiredMargin,
  calculatePipsBetween,
  calculatePositionPnl,
  calculateTotalFloatingPnl,
  calculateUsedMargin,
  formatCurrencyCompact,
  formatCurrencyNumber,
  formatCurrencyWithCode,
  formatOffsetDisplayValue,
  getBacktestLivePrice,
  getSymbolSpec,
  getUsdToIdrRate,
  normalizeBacktestCurrency,
  refreshLiveUsdIdrRate,
  resolveTargetPriceFromOffset,
  roundCurrencyAmount,
} from '../services/backtestService';
import { marketPriceService } from '../services/marketPriceService';
import { formatPrice } from '../utils/formatters';
import { PairIcon } from './PairIcon';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { BacktestOffsetUnitSelect } from './BacktestOffsetUnitSelect';
import { getBrokerUnitInfo } from '../utils/brokerUnitMath';
import { BTN_ACTIVE_FINTECH, BTN_BADGE_FINTECH, BTN_PRIMARY_FINTECH, BTN_TAB_ACTIVE_FINTECH } from '../utils/buttonStyles';
import { MetaTraderIcon } from './MetaTraderIcon';
import { useUnifiedTradingState } from '../services/unifiedReconciliationClient';
import { UnifiedPositionCategoriesBar } from './SyncDiagnosticsCard';
import {
  CloseOrderConfirmPayload,
  CloseOrderConfirmSheet,
} from './CloseOrderConfirmSheet';
import {
  BacktestAccountSummarySkeleton,
  BacktestPositionListSkeleton,
  BacktestStatsSkeleton,
  SkeletonBox,
  SkeletonLine,
} from './SkeletonLoader';
import {
  ArrowDown,
  ArrowUpRight,
  BarChart3,
  ChevronLeft,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';

const TradingCandlesIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Left candle — split wicks stopping cleanly at body edges */}
    <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
    <rect x="6" y="7.5" width="5" height="7.5" rx="0.8" />
    <line x1="8.5" y1="15" x2="8.5" y2="19.5" />
    {/* Right candle — split wicks stopping cleanly at body edges */}
    <line x1="15.5" y1="5" x2="15.5" y2="9.5" />
    <rect x="13" y="9.5" width="5" height="6.5" rx="0.8" />
    <line x1="15.5" y1="16" x2="15.5" y2="20" />
  </svg>
);

type MainTab = 'open' | 'pending' | 'closed' | 'stats';
type ModalView = 'overview' | 'deposit' | 'withdraw' | 'new_order' | 'settings';
type OrderSheetTab = 'modify' | 'partial' | 'close_by';

interface BacktestModalProps {
  isOpen: boolean;
  initialView?: ModalView;
  onClose: () => void;
  account: BacktestAccountState;
  currentSymbol: SymbolInfo;
  activeLivePrice: number | null;
  brokerSpread?: BrokerSpreadInfo | null;
  brokerHmr?: BrokerHmrStatus | null;
  onOpenHmrModal?: () => void;
  isReplayActive: boolean;
  isDarkTheme?: boolean;
  tradingMode: TradingAccountMode;
  onChangeTradingMode: (mode: TradingAccountMode) => void;
  journalSession: JournalAccountSession | null;
  journalSummary?: JournalAccountSummary | null;
  onOpenMetaTraderConnect: () => void;
  onSyncMetaTrader?: () => Promise<void> | void;
  onDisconnectMetaTrader?: () => Promise<void> | void;
  isMetaTraderBusy?: boolean;
  isMtSummaryLoading?: boolean;
  isMtOpenTradesLoading?: boolean;
  isMtOrdersLoading?: boolean;
  isLoadingSymbols?: boolean;
  availableSymbols?: SymbolInfo[];
  onSelectSymbol: (symbol: SymbolInfo) => void;
  onPlaceMarketOrder: (
    symbol: SymbolInfo,
    side: 'BUY' | 'SELL',
    lots: number,
    sl?: number | null,
    tp?: number | null
  ) => Promise<boolean> | boolean;
  onPlacePendingOrder: (
    symbol: SymbolInfo,
    orderType: Exclude<BacktestOrderType, 'BUY' | 'SELL'>,
    lots: number,
    triggerPrice: number,
    sl?: number | null,
    tp?: number | null
  ) => Promise<boolean> | boolean;
  onModifyOrder: (
    positionId: string,
    updates: { stopLoss?: number | null; takeProfit?: number | null; entryPrice?: number }
  ) => Promise<void> | void;
  onClosePartial: (positionId: string, lots: number) => Promise<void> | void;
  onCloseBy: (primaryId: string, oppositeId: string) => Promise<void> | void;
  onCloseAll: () => Promise<void> | void;
  onCancelPending: (orderId: string) => Promise<void> | void;
  onDeposit: (amount: number) => void;
  onWithdraw: (amount: number) => void;
  onResetAccount: (startingBalance: number) => void;
  onUpdateSettings: (updates: {
    leverage?: number;
    defaultLots?: number;
    oneTapTrading?: boolean;
    showQuickTradeBar?: boolean;
    currency?: BacktestCurrency;
  }) => void;
  closeOnOrderPlaced?: boolean;
}

function formatSymbolCodeDisplay(code: string): string {
  const raw = (code || '').trim();
  if (!raw) return '';
  if (/^[A-Z]{6}$/.test(raw)) return `${raw.slice(0, 3)}/${raw.slice(3, 6)}`;
  if (/^[A-Z0-9]+USDT$/.test(raw) && raw.length > 4) return `${raw.slice(0, -4)}/USDT`;
  return raw;
}

function formatIndonesianDateHeader(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  const dateStr = `${d.getDate()} ${months[d.getMonth()]}`;
  return isToday ? `Hari ini, ${dateStr}` : `${dateStr} ${d.getFullYear()}`;
}

function formatDateTimeFull(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${min}:${ss}`;
}

function formatClosedDateTime(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  const dd = String(d.getDate()).padStart(2, '0');
  const mmm = months[d.getMonth()];
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd} ${mmm} ${yyyy} ${hh}.${min}.${ss}`;
}

function formatCloseReasonLabel(reason?: BacktestPosition['closeReason']): string {
  switch (reason) {
    case 'tp':
      return 'Take Profit';
    case 'sl':
      return 'Stop Loss';
    case 'stop_out':
      return 'Margin Call (Stop Out)';
    case 'partial':
      return 'Penutupan sebagian';
    case 'close_by':
      return 'Close by';
    case 'manual':
    default:
      return 'Manual';
  }
}

// Currency formatting helpers are imported from backtestService

export const BacktestModal: React.FC<BacktestModalProps> = ({
  isOpen,
  initialView = 'overview',
  onClose,
  account,
  currentSymbol,
  activeLivePrice,
  brokerSpread = null,
  brokerHmr = null,
  onOpenHmrModal,
  isReplayActive,
  isDarkTheme = false,
  tradingMode,
  onChangeTradingMode,
  journalSession,
  journalSummary,
  onOpenMetaTraderConnect,
  onSyncMetaTrader,
  onDisconnectMetaTrader,
  isMetaTraderBusy = false,
  isMtSummaryLoading = false,
  isMtOpenTradesLoading = false,
  isMtOrdersLoading = false,
  isLoadingSymbols = false,
  availableSymbols,
  onSelectSymbol,
  onPlaceMarketOrder,
  onPlacePendingOrder,
  onModifyOrder,
  onClosePartial,
  onCloseBy,
  onCloseAll,
  onCancelPending,
  onDeposit,
  onWithdraw,
  onResetAccount,
  onUpdateSettings,
  closeOnOrderPlaced = false,
}) => {
  const unifiedState = useUnifiedTradingState();
  const isMtMode = tradingMode === 'metatrader';
  const isMtConnected = isMtMode && Boolean(journalSession);
  const isMtInvestor: boolean | undefined =
    typeof journalSummary?.isInvestor === 'boolean'
      ? journalSummary.isInvestor
      : typeof journalSession?.isInvestor === 'boolean'
      ? journalSession.isInvestor
      : undefined;
  const mtTradeMode: 'REAL' | 'DEMO' | 'CONTEST' =
    journalSummary?.tradeMode ||
    journalSession?.tradeMode ||
    (/demo|trial/i.test(journalSession?.serverName || journalSession?.host || '')
      ? 'DEMO'
      : /contest/i.test(journalSession?.serverName || journalSession?.host || '')
      ? 'CONTEST'
      : 'REAL');
  const cleanMtStr = (v?: string | null): string => {
    const s = String(v ?? '').trim();
    return !s || s.toLowerCase() === 'undefined' || s.toLowerCase() === 'null' ? '' : s;
  };
  const mtServerLabel =
    cleanMtStr(journalSession?.serverName) ||
    cleanMtStr(journalSummary?.companyName) ||
    cleanMtStr(journalSession?.host) ||
    'Server MT';
  const mtAccountLabel =
    cleanMtStr(journalSession?.accountName) ||
    cleanMtStr(journalSummary?.accountName) ||
    (journalSession ? `Akun #${journalSession.accountNumber}` : 'MetaTrader');
  const accountCurrency = normalizeBacktestCurrency(account.currency);
  const formatMoneySigned = (val: number) =>
    formatCurrencyWithCode(val, accountCurrency, { signed: true });

  const [view, setView] = useState<ModalView>(initialView);
  const [activeTab, setActiveTab] = useState<MainTab>('open');
  const [visibleOpenLimit, setVisibleOpenLimit] = useState<number>(5);
  const [visiblePendingLimit, setVisiblePendingLimit] = useState<number>(5);
  const [visibleClosedLimit, setVisibleClosedLimit] = useState<number>(5);
  const overviewScrollRef = useRef<HTMLDivElement | null>(null);
  const openSentinelRef = useRef<HTMLDivElement | null>(null);
  const pendingSentinelRef = useRef<HTMLDivElement | null>(null);
  const closedSentinelRef = useRef<HTMLDivElement | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderSheetTab, setOrderSheetTab] = useState<OrderSheetTab>('modify');
  const [closeConfirm, setCloseConfirm] = useState<{
    payload: CloseOrderConfirmPayload;
    closeSelectedSheet?: boolean;
  } | null>(null);
  const [liveUsdIdrRate, setLiveUsdIdrRate] = useState<number>(() => getUsdToIdrRate());

  // Subscribe to real-time BiQuote USD/IDR exchange rate while modal is open
  useEffect(() => {
    if (!isOpen) return;
    setLiveUsdIdrRate(getUsdToIdrRate());
    const unsub = marketPriceService.subscribeUsdIdr((rate) => {
      setLiveUsdIdrRate(rate);
    });
    refreshLiveUsdIdrRate()
      .then((rate) => setLiveUsdIdrRate(rate))
      .catch(() => {});
    return () => unsub();
  }, [isOpen]);

  // Sync initialView when modal opens and reset list pagination to 5 items
  useEffect(() => {
    if (isOpen) {
      setView(initialView);
      setSelectedOrderId(null);
      setCloseConfirm(null);
      setVisibleOpenLimit(5);
      setVisiblePendingLimit(5);
      setVisibleClosedLimit(5);
      if (initialView === 'new_order') {
        setOrderMode('market');
      }
    }
  }, [isOpen, initialView]);

  // Reset visible list limit to 5 when switching tabs or trading mode
  useEffect(() => {
    setVisibleOpenLimit(5);
    setVisiblePendingLimit(5);
    setVisibleClosedLimit(5);
  }, [activeTab, tradingMode]);

  // Deposit & Withdraw states
  const [depositInput, setDepositInput] = useState<string>('');
  const [withdrawInput, setWithdrawInput] = useState<string>('');
  const [txError, setTxError] = useState<string | null>(null);

  // New Order states
  const [orderSymbol, setOrderSymbol] = useState<SymbolInfo>(currentSymbol);
  const [isSymbolPickerOpen, setIsSymbolPickerOpen] = useState(false);
  const [symbolSearch, setSymbolSearch] = useState('');
  const [orderMode, setOrderMode] = useState<'market' | 'pending'>('market');
  const [pendingType, setPendingType] = useState<Exclude<BacktestOrderType, 'BUY' | 'SELL'>>('BUY_LIMIT');
  const [newOrderLots, setNewOrderLots] = useState<number>(account.defaultLots || 0.1);
  const [newOrderLotsInput, setNewOrderLotsInput] = useState<string>(
    (account.defaultLots || 0.1).toFixed(2)
  );
  const [newTriggerPrice, setNewTriggerPrice] = useState<string>('');
  const [newTpInput, setNewTpInput] = useState<string>('');
  const [newSlInput, setNewSlInput] = useState<string>('');

  // Order Detail Bottom Sheet states
  const [modTpUnit, setModTpUnit] = useState<BacktestOffsetUnit>('price');
  const [modSlUnit, setModSlUnit] = useState<BacktestOffsetUnit>('price');
  const [modTpInput, setModTpInput] = useState<string>('');
  const [modSlInput, setModSlInput] = useState<string>('');
  const [modEntryInput, setModEntryInput] = useState<string>('');
  const [partialLots, setPartialLots] = useState<number>(0.01);
  const [partialLotsInput, setPartialLotsInput] = useState<string>('0.01');
  const [selectedOppositeId, setSelectedOppositeId] = useState<string | null>(null);

  // Settings & Reset states
  const [resetBalanceInput, setResetBalanceInput] = useState<string>(String(account.initialBalance ?? 1000));
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const parseAmountInput = (raw: string): number => {
    const cleaned = raw.trim().replace(/\s+/g, '');
    if (!cleaned) return NaN;
    // Normalize single Indonesian comma decimal (e.g. "50,5") without breaking dot-decimals
    const normalized =
      cleaned.includes(',') && !cleaned.includes('.')
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');
    return parseFloat(normalized);
  };

  // Keep resetBalanceInput synced when currency or initialBalance changes in settings
  useEffect(() => {
    setResetBalanceInput(String(account.initialBalance ?? 1000));
    setResetError(null);
  }, [account.currency, account.initialBalance]);

  // Sync New Order defaults ONLY when opening the new_order view (never on live price ticks)
  useEffect(() => {
    if (isOpen && view === 'new_order') {
      const defLots = Math.max(0.01, Math.min(100, Number((account.defaultLots || 0.1).toFixed(2))));
      setOrderSymbol(currentSymbol);
      setNewOrderLots(defLots);
      setNewOrderLotsInput(defLots.toFixed(2));
      const px = getBacktestLivePrice(currentSymbol.id, currentSymbol.id, activeLivePrice);
      setNewTriggerPrice(px.toFixed(currentSymbol.decimals));
      setNewTpInput('');
      setNewSlInput('');
      setIsSymbolPickerOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, view]);

  // Selected order lookup
  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    return (
      account.openPositions.find((p) => p.id === selectedOrderId) ||
      account.pendingOrders.find((p) => p.id === selectedOrderId) ||
      account.closedTrades.find((c) => c.id === selectedOrderId) ||
      null
    );
  }, [selectedOrderId, account.openPositions, account.pendingOrders, account.closedTrades]);

  // Sync Order Detail sheet state when selectedOrderId changes
  useEffect(() => {
    if (!selectedOrder || selectedOrder.status === 'closed') return;
    setOrderSheetTab('modify');
    setModTpUnit('price');
    setModSlUnit('price');
    setModTpInput(
      selectedOrder.takeProfit ? selectedOrder.takeProfit.toFixed(selectedOrder.decimals) : ''
    );
    setModSlInput(
      selectedOrder.stopLoss ? selectedOrder.stopLoss.toFixed(selectedOrder.decimals) : ''
    );
    setModEntryInput(selectedOrder.entryPrice.toFixed(selectedOrder.decimals));
    const initPartial =
      selectedOrder.lots >= 0.02
        ? Math.max(0.01, Math.min(selectedOrder.lots, Math.round((selectedOrder.lots / 2) * 100) / 100))
        : selectedOrder.lots;
    setPartialLots(initPartial);
    setPartialLotsInput(initPartial.toFixed(2));
    setSelectedOppositeId(null);
  }, [selectedOrder?.id]);

  // Account metrics (prefer authoritative MetaTrader terminal metrics when connected)
  const calculatedFloatingPnl = useMemo(
    () => calculateTotalFloatingPnl(account, currentSymbol.id, activeLivePrice),
    [account, currentSymbol.id, activeLivePrice, liveUsdIdrRate]
  );
  const floatingPnl =
    isMtConnected && journalSummary && typeof journalSummary.profit === 'number'
      ? roundCurrencyAmount(journalSummary.profit, accountCurrency)
      : calculatedFloatingPnl;
  const equity =
    isMtConnected && journalSummary && typeof journalSummary.equity === 'number'
      ? Math.max(0, roundCurrencyAmount(journalSummary.equity, accountCurrency))
      : Math.max(0, roundCurrencyAmount(account.balance + floatingPnl, accountCurrency));
  const calculatedUsedMargin = useMemo(() => calculateUsedMargin(account), [account, liveUsdIdrRate]);
  const usedMargin =
    isMtConnected && journalSummary && typeof journalSummary.margin === 'number'
      ? Math.max(0, roundCurrencyAmount(journalSummary.margin, accountCurrency))
      : calculatedUsedMargin;
  const freeMargin =
    isMtConnected && journalSummary && typeof journalSummary.freeMargin === 'number'
      ? Math.max(0, roundCurrencyAmount(journalSummary.freeMargin, accountCurrency))
      : Math.max(0, roundCurrencyAmount(equity - usedMargin, accountCurrency));
  const maxWithdraw = Math.max(0, roundCurrencyAmount(Math.min(account.balance, freeMargin), accountCurrency));
  const hasInferredOpenPositions =
    isMtConnected &&
    account.openPositions.length === 0 &&
    (Math.abs(floatingPnl) >= 0.01 ||
      (Boolean(journalSummary) &&
        ((typeof journalSummary?.margin === 'number' && journalSummary.margin > 0.01) ||
          (typeof journalSummary?.equity === 'number' &&
            typeof journalSummary?.balance === 'number' &&
            Math.abs(journalSummary.equity - journalSummary.balance) >= 0.05))));
  const isOpenPositionsSyncing = isMtConnected && (isMtOpenTradesLoading || hasInferredOpenPositions);

  // O(N) daily realized P/L totals across all closed trades so date headers stay accurate during progressive loading
  const closedDateTotalPnlMap = useMemo(() => {
    const totals = new Map<string, number>();
    for (const tr of account.closedTrades) {
      const label = formatIndonesianDateHeader(tr.closeTime || tr.openTime);
      totals.set(
        label,
        roundCurrencyAmount((totals.get(label) || 0) + (tr.realizedPnl || 0), accountCurrency)
      );
    }
    return totals;
  }, [account.closedTrades, accountCurrency]);

  const displayedOpenPositions = useMemo(
    () => account.openPositions.slice(0, visibleOpenLimit),
    [account.openPositions, visibleOpenLimit]
  );

  const displayedPendingOrders = useMemo(
    () => account.pendingOrders.slice(0, visiblePendingLimit),
    [account.pendingOrders, visiblePendingLimit]
  );

  // Only group the currently visible slice of closed trades (5 initially, expanding on scroll)
  const groupedClosedTrades = useMemo(() => {
    const groups: Array<{ dateLabel: string; totalPnl: number; trades: BacktestPosition[] }> = [];
    const map = new Map<string, { dateLabel: string; totalPnl: number; trades: BacktestPosition[] }>();
    const slice = account.closedTrades.slice(0, visibleClosedLimit);
    for (const tr of slice) {
      const label = formatIndonesianDateHeader(tr.closeTime || tr.openTime);
      let grp = map.get(label);
      if (!grp) {
        grp = {
          dateLabel: label,
          totalPnl: closedDateTotalPnlMap.get(label) ?? 0,
          trades: [],
        };
        map.set(label, grp);
        groups.push(grp);
      }
      grp.trades.push(tr);
    }
    return groups;
  }, [account.closedTrades, visibleClosedLimit, closedDateTotalPnlMap]);

  const hasMoreOpen = visibleOpenLimit < account.openPositions.length;
  const hasMorePending = visiblePendingLimit < account.pendingOrders.length;
  const hasMoreClosed = visibleClosedLimit < account.closedTrades.length;

  const handleLoadMoreActiveTab = useCallback(() => {
    if (activeTab === 'open') {
      setVisibleOpenLimit((prev) => Math.min(prev + 10, account.openPositions.length));
    } else if (activeTab === 'pending') {
      setVisiblePendingLimit((prev) => Math.min(prev + 10, account.pendingOrders.length));
    } else if (activeTab === 'closed') {
      setVisibleClosedLimit((prev) => Math.min(prev + 10, account.closedTrades.length));
    }
  }, [
    activeTab,
    account.openPositions.length,
    account.pendingOrders.length,
    account.closedTrades.length,
  ]);

  // Progressive scroll loading via IntersectionObserver + scroll fallback on modal body
  useEffect(() => {
    if (!isOpen || view !== 'overview') return;
    const hasMore =
      (activeTab === 'open' && hasMoreOpen) ||
      (activeTab === 'pending' && hasMorePending) ||
      (activeTab === 'closed' && hasMoreClosed);
    if (!hasMore) return;

    const rootEl = overviewScrollRef.current;
    const targetEl =
      activeTab === 'open'
        ? openSentinelRef.current
        : activeTab === 'pending'
        ? pendingSentinelRef.current
        : closedSentinelRef.current;
    if (!rootEl) return;

    let throttled = false;
    let timerId: number | null = null;
    const triggerLoadMore = () => {
      if (throttled) return;
      throttled = true;
      handleLoadMoreActiveTab();
      timerId = window.setTimeout(() => {
        throttled = false;
      }, 150);
    };

    const observer =
      typeof IntersectionObserver !== 'undefined' && targetEl
        ? new IntersectionObserver(
            (entries) => {
              if (entries[0]?.isIntersecting) {
                triggerLoadMore();
              }
            },
            {
              root: rootEl,
              rootMargin: '260px',
              threshold: 0,
            }
          )
        : null;

    if (observer && targetEl) {
      observer.observe(targetEl);
    }

    const onScroll = () => {
      if (rootEl.scrollHeight - rootEl.scrollTop - rootEl.clientHeight <= 260) {
        triggerLoadMore();
      }
    };

    rootEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (observer) observer.disconnect();
      rootEl.removeEventListener('scroll', onScroll);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    isOpen,
    view,
    activeTab,
    hasMoreOpen,
    hasMorePending,
    hasMoreClosed,
    handleLoadMoreActiveTab,
  ]);

  // Backtest Performance Statistics
  const stats = useMemo(() => {
    const trades = account.closedTrades;
    const total = trades.length;
    if (total === 0) {
      return {
        totalTrades: 0,
        winCount: 0,
        lossCount: 0,
        winRate: 0,
        profitFactor: 0,
        netPnl: 0,
        avgWin: 0,
        avgLoss: 0,
        bestTrade: 0,
        worstTrade: 0,
        equityPoints: [account.initialBalance, account.balance],
      };
    }

    let winCount = 0;
    let lossCount = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let bestTrade = -Infinity;
    let worstTrade = Infinity;

    const chronological = [...trades].reverse();
    const equityPoints: number[] = [account.initialBalance];
    let running = account.initialBalance;

    for (const t of chronological) {
      const pnl = t.realizedPnl || 0;
      running += pnl;
      equityPoints.push(roundCurrencyAmount(running, accountCurrency));
      if (pnl >= 0) {
        winCount++;
        grossProfit += pnl;
      } else {
        lossCount++;
        grossLoss += Math.abs(pnl);
      }
      if (pnl > bestTrade) bestTrade = pnl;
      if (pnl < worstTrade) worstTrade = pnl;
    }

    const netPnl = roundCurrencyAmount(grossProfit - grossLoss, accountCurrency);
    const winRate = Number(((winCount / total) * 100).toFixed(1));
    const profitFactor =
      grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99.9 : 0;

    return {
      totalTrades: total,
      winCount,
      lossCount,
      winRate,
      profitFactor,
      netPnl,
      avgWin: winCount > 0 ? roundCurrencyAmount(grossProfit / winCount, accountCurrency) : 0,
      avgLoss: lossCount > 0 ? roundCurrencyAmount(grossLoss / lossCount, accountCurrency) : 0,
      bestTrade: bestTrade === -Infinity ? 0 : roundCurrencyAmount(bestTrade, accountCurrency),
      worstTrade: worstTrade === Infinity ? 0 : roundCurrencyAmount(worstTrade, accountCurrency),
      equityPoints,
    };
  }, [account.closedTrades, account.initialBalance, account.balance, accountCurrency]);

  const symbolCatalog = useMemo(
    () => (availableSymbols !== undefined ? availableSymbols : BIQUOTE_SYMBOLS),
    [availableSymbols]
  );

  const filteredSymbols = useMemo(() => {
    const q = symbolSearch.trim().toLowerCase();
    if (!q) return symbolCatalog.slice(0, 40);
    return symbolCatalog
      .filter(
        (s) =>
          s.code.toLowerCase().includes(q) ||
          (s.brokerSymbol && s.brokerSymbol.toLowerCase().includes(q)) ||
          s.name.toLowerCase().includes(q) ||
          s.nameId.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [symbolCatalog, symbolSearch]);

  if (!isOpen) return null;

  // Theme tokens (TradingView-inspired flat fintech surfaces)
  const surfaceBg = isDarkTheme ? 'bg-[#131722]' : 'bg-[#ffffff]';
  const cardBg = isDarkTheme ? 'bg-[#1e222d]' : 'bg-[#ffffff]';
  const subtleBg = isDarkTheme ? 'bg-[#2a2e39]' : 'bg-[#f0f0f0]';
  const borderCol = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#f0f0f0]';
  const textPrimary = isDarkTheme ? 'text-[#e5e5e5]' : 'text-[#131722]';
  const textMuted = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';

  // Selected Order helpers for Modifikasi tab
  const selectedOrderLivePrice = selectedOrder
    ? getBacktestLivePrice(selectedOrder.symbolId, currentSymbol.id, activeLivePrice)
    : 0;

  const resolvedModTp =
    selectedOrder && modTpInput.trim() !== ''
      ? resolveTargetPriceFromOffset(
          selectedOrder.symbolCode,
          selectedOrder.entryPrice,
          selectedOrder.side,
          selectedOrder.lots,
          account.balance,
          modTpUnit,
          parseFloat(modTpInput),
          true,
          selectedOrder.decimals,
          accountCurrency
        )
      : null;

  const resolvedModSl =
    selectedOrder && modSlInput.trim() !== ''
      ? resolveTargetPriceFromOffset(
          selectedOrder.symbolCode,
          selectedOrder.entryPrice,
          selectedOrder.side,
          selectedOrder.lots,
          account.balance,
          modSlUnit,
          parseFloat(modSlInput),
          false,
          selectedOrder.decimals,
          accountCurrency
        )
      : null;

  const stepTargetInput = (
    currentStr: string,
    unit: BacktestOffsetUnit,
    delta: number,
    isTp: boolean
  ): string => {
    if (!selectedOrder) return currentStr;
    const spec = getSymbolSpec(selectedOrder.symbolCode, selectedOrder.entryPrice);
    if (unit === 'price') {
      const base =
        parseFloat(currentStr) ||
        selectedOrderLivePrice ||
        selectedOrder.entryPrice;
      const step = spec.pipSize * 10;
      const next = Math.max(spec.pipSize, base + delta * step);
      return next.toFixed(selectedOrder.decimals);
    }
    if (unit === 'pips') {
      const base = parseFloat(currentStr) || 0;
      return String(Number((base + delta * 10).toFixed(1)));
    }
    if (unit === 'usd') {
      const moneyStep = accountCurrency === 'IDR' ? 50000 : accountCurrency === 'CENT' ? 500 : 5;
      const defaultBase = accountCurrency === 'IDR' ? 100000 : accountCurrency === 'CENT' ? 1000 : 10;
      const base = parseFloat(currentStr) || (isTp ? defaultBase : -defaultBase);
      return String(roundCurrencyAmount(base + delta * moneyStep, accountCurrency));
    }
    const base = parseFloat(currentStr) || (isTp ? 2 : -2);
    return String(Number((base + delta * 0.5).toFixed(2)));
  };

  const handleUnitChange = (
    nextUnit: BacktestOffsetUnit,
    isTp: boolean
  ) => {
    if (!selectedOrder) return;
    const currentResolved = isTp ? resolvedModTp : resolvedModSl;
    if (isTp) {
      setModTpUnit(nextUnit);
      setModTpInput(
        currentResolved
          ? formatOffsetDisplayValue(
              selectedOrder.symbolCode,
              selectedOrder.entryPrice,
              currentResolved,
              selectedOrder.side,
              selectedOrder.lots,
              account.balance,
              nextUnit,
              selectedOrder.decimals,
              accountCurrency
            )
          : ''
      );
    } else {
      setModSlUnit(nextUnit);
      setModSlInput(
        currentResolved
          ? formatOffsetDisplayValue(
              selectedOrder.symbolCode,
              selectedOrder.entryPrice,
              currentResolved,
              selectedOrder.side,
              selectedOrder.lots,
              account.balance,
              nextUnit,
              selectedOrder.decimals,
              accountCurrency
            )
          : ''
      );
    }
  };

  const oppositeOrders = selectedOrder
    ? account.openPositions.filter(
        (p) =>
          p.id !== selectedOrder.id &&
          p.symbolId === selectedOrder.symbolId &&
          p.side !== selectedOrder.side
      )
    : [];

  return (
    <div
      id="account_menu_view"
      className={`relative w-full h-full flex flex-col ${surfaceBg} ${textPrimary} overflow-hidden select-none font-['Plus_Jakarta_Sans',sans-serif]`}
    >
      {/* Subtle Institutional Ledger Grid Texture */}

      <div className="relative z-10 w-full h-full flex flex-col overflow-hidden">
        {/* ================= VIEW: OVERVIEW ================= */}
        {view === 'overview' && (
          <>
            {/* Top Floating Split-Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto w-full flex items-center justify-between gap-2">
                {/* Left Floating Capsule */}
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <MasterFxBrandLogo
                    size="md"
                    rounded="full"
                    className="w-[38px] h-[38px] shrink-0"
                  />
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      {isMtMode
                        ? journalSession
                          ? `${journalSession.platform.toUpperCase()} · ${mtTradeMode} · METATRADER`
                          : 'AKUN METATRADER'
                        : isReplayActive
                        ? 'SIMULASI · MODE REPLAY'
                        : 'SIMULASI TRADING'}
                    </span>
                    <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      AKUN TRADING
                    </h1>
                  </div>
                </div>

                {/* Right Floating Capsule (Single Button) */}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    setResetError(null);
                    setResetBalanceInput(String(account.initialBalance ?? 1000));
                    setView('settings');
                  }}
                  title={isMtMode ? 'Pengaturan Akun MetaTrader' : 'Pengaturan Akun Simulasi'}
                  aria-label={isMtMode ? 'Pengaturan Akun MetaTrader' : 'Pengaturan Akun Simulasi'}
                  className={`pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule flex items-center justify-center cursor-pointer transition-colors hover:bg-[#ea580c] hover:text-[#ffffff] hover:border-[#ea580c] active:scale-95 shrink-0 ${textMuted}`}
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Scrollable Body */}
            <div
              ref={overviewScrollRef}
              className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-5 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] pb-24 sm:pb-24"
            >
              <div className="max-w-3xl lg:max-w-5xl mx-auto w-full space-y-3">
              {/* Dual Mode Segmented Switcher: Backtest | MetaTrader */}
              <div className="grid grid-cols-2 p-1 rounded-full fintech-capsule max-w-2xl mx-auto lg:max-w-none">
                <button
                  id="btn_mode_backtest"
                  type="button"
                  onClick={() => onChangeTradingMode('backtest')}
                  className={`py-1.5 rounded-full text-xs font-bold cursor-pointer transition-all active:scale-[0.97] ${
                    !isMtMode ? BTN_ACTIVE_FINTECH : textMuted
                  }`}
                >
                  Backtest
                </button>
                <button
                  id="btn_mode_metatrader"
                  type="button"
                  onClick={() => onChangeTradingMode('metatrader')}
                  className={`py-1.5 rounded-full text-xs font-bold cursor-pointer transition-all active:scale-[0.97] flex items-center justify-center ${
                    isMtMode ? BTN_ACTIVE_FINTECH : textMuted
                  }`}
                >
                  <span>MetaTrader</span>
                </button>
              </div>

              {isMtMode && !journalSession ? (
                <div className="rounded-2xl fintech-card p-5 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-[#ea580c]/10 border border-[#ea580c]/25 mx-auto flex items-center justify-center">
                    <MetaTraderIcon className="w-5 h-5 text-[#ea580c]" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-black font-sans tracking-tight uppercase">
                      Akun MetaTrader Belum Terhubung
                    </h3>
                    <p className={`text-xs leading-relaxed ${textMuted}`}>
                      Hubungkan akun MT4 atau MT5 Anda untuk melihat saldo real-time, pasangan pair broker, harga live, serta eksekusi order langsung.
                    </p>
                  </div>
                  <button
                    id="btn_backtest_connect_mt"
                    type="button"
                    onClick={onOpenMetaTraderConnect}
                    className={`w-full h-11 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-black uppercase tracking-wider cursor-pointer transition-all`}
                  >
                    Hubungkan Akun MetaTrader
                  </button>
                </div>
              ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-start">
              <div className="lg:col-span-5 space-y-3">
              {/* Account Summary Card — Direct Balance & Leverage */}
              <div className={`rounded-2xl border p-3.5 sm:p-4 ${cardBg} ${borderCol}`}>
                {/* Big Balance Display & Leverage Info */}
                {isMtConnected && isMtSummaryLoading ? (
                  <BacktestAccountSummarySkeleton />
                ) : (() => {
                  const balanceStr = formatCurrencyNumber(account.balance, accountCurrency);
                  const totalLen = balanceStr.length + 1 + accountCurrency.length;
                  const balanceSizeClass =
                    totalLen >= 20
                      ? 'text-[15px] min-[400px]:text-lg sm:text-2xl'
                      : totalLen >= 15
                      ? 'text-lg min-[400px]:text-xl sm:text-2xl'
                      : 'text-2xl sm:text-3xl';
                  const unitSizeClass =
                    totalLen >= 20
                      ? 'text-[11px] min-[400px]:text-xs sm:text-base'
                      : totalLen >= 15
                      ? 'text-xs min-[400px]:text-sm sm:text-base'
                      : 'text-base sm:text-lg';

                  const safeIdrRate = liveUsdIdrRate >= 1000 ? liveUsdIdrRate : getUsdToIdrRate();
                  const effectiveRate = safeIdrRate > 0 ? safeIdrRate : 16800;
                  const balanceUsd =
                    accountCurrency === 'IDR'
                      ? account.balance / effectiveRate
                      : accountCurrency === 'CENT'
                      ? account.balance / 100
                      : account.balance;
                  const balanceIdr =
                    accountCurrency === 'IDR' ? account.balance : balanceUsd * effectiveRate;
                  const balanceCent =
                    accountCurrency === 'CENT' ? account.balance : balanceUsd * 100;

                  return (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className={`min-w-0 flex-1 font-black font-mono-num tabular-nums tracking-tight leading-tight whitespace-nowrap truncate ${balanceSizeClass}`}
                        >
                          {balanceStr}{' '}
                          <span className={`font-extrabold ${unitSizeClass}`}>
                            {accountCurrency}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (isMtConnected) return;
                            setConfirmReset(false);
                            setResetError(null);
                            setResetBalanceInput(String(account.initialBalance ?? 1000));
                            setView('settings');
                          }}
                          title={isMtConnected ? 'Leverage Akun Broker' : 'Ubah Leverage Simulasi'}
                          className={`px-2 py-0.5 rounded-md border text-[9.5px] sm:text-[10px] font-mono-num font-bold tabular-nums leading-tight whitespace-nowrap shrink-0 transition-colors ${
                            isMtConnected ? 'cursor-default' : 'cursor-pointer hover:border-[#ea580c]'
                          } ${subtleBg} ${borderCol} ${textMuted}`}
                        >
                          Leverage 1:{account.leverage}
                        </button>
                      </div>
                      <div className={`text-[10.5px] font-mono-num tabular-nums leading-tight mt-0.5 truncate ${textMuted}`}>
                        {isMtConnected && journalSession
                          ? `${mtAccountLabel} · ${mtServerLabel}${isMtInvestor === true ? ' · Read-Only' : isMtInvestor === false ? ' · Trading Aktif' : ''}`
                          : accountCurrency === 'CENT'
                          ? `≈ ${formatCurrencyWithCode(balanceUsd, 'USD')} · ${formatCurrencyWithCode(balanceIdr, 'IDR')}`
                          : accountCurrency === 'IDR'
                          ? `≈ ${formatCurrencyWithCode(balanceUsd, 'USD')} · ${formatCurrencyCompact(balanceCent, 'CENT')}`
                          : `≈ ${formatCurrencyWithCode(balanceIdr, 'IDR')} · ${formatCurrencyCompact(balanceCent, 'CENT')}`}
                      </div>
                      <div className={`mt-2.5 space-y-1 text-[11px] font-mono-num tabular-nums ${textMuted}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span>Ekuitas</span>
                          <strong className={`${textPrimary} text-right`}>
                            {formatCurrencyWithCode(equity, accountCurrency)}
                          </strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span>Margin Bebas</span>
                          <strong className={`${textPrimary} text-right`}>
                            {formatCurrencyWithCode(freeMargin, accountCurrency)}
                          </strong>
                        </div>
                        {isMtConnected && brokerHmr && (
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="truncate">HMR ({brokerHmr.profile.displayName})</span>
                            <button
                              type="button"
                              onClick={() => onOpenHmrModal?.()}
                              title={brokerHmr.summaryText}
                              className={`px-2 py-0.5 rounded-md border text-[9.5px] font-mono-num font-black uppercase leading-none shrink-0 cursor-pointer transition-opacity hover:opacity-85 ${
                                brokerHmr.severity === 'active'
                                  ? 'fintech-badge-red'
                                  : brokerHmr.severity === 'imminent' || brokerHmr.severity === 'upcoming'
                                    ? 'fintech-badge-amber'
                                    : 'fintech-badge-green'
                              }`}
                            >
                              {brokerHmr.severity === 'active'
                                ? `AKTIF · 1:${brokerHmr.hmrCapLeverage} (${brokerHmr.marginMultiplier}×)`
                                : brokerHmr.severity === 'imminent'
                                  ? `SEGERA ${brokerHmr.countdownLabel}`
                                  : brokerHmr.severity === 'upcoming'
                                    ? `JADWAL ${brokerHmr.countdownLabel}`
                                    : brokerHmr.severity === 'exempt'
                                      ? 'KEBAL HMR'
                                      : 'NORMAL'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* 3 Circular Action Buttons */}
                {isMtConnected ? (
                  <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-dashed border-[#e5e5e5]/60 dark:border-[#2a2e39]">
                    <button
                      id="btn_backtest_action_trading"
                      type="button"
                      onClick={() => setView('new_order')}
                      className="flex flex-col items-center gap-1.5 py-1 cursor-pointer group"
                    >
                      <div className={`w-11 h-11 rounded-full ${BTN_PRIMARY_FINTECH} flex items-center justify-center transition-all group-active:scale-95`}>
                        <TradingCandlesIcon className="w-5 h-5" />
                      </div>
                      <span className="text-[11.5px] font-bold">Trading</span>
                    </button>

                    <button
                      id="btn_mt_action_sync"
                      type="button"
                      disabled={isMetaTraderBusy}
                      onClick={() => onSyncMetaTrader?.()}
                      className="flex flex-col items-center gap-1.5 py-1 cursor-pointer group disabled:opacity-80"
                    >
                      <div className={`w-11 h-11 rounded-full border ${subtleBg} ${borderCol} flex items-center justify-center transition-transform group-active:scale-95 group-hover:border-[#ea580c] ${isMetaTraderBusy ? 'mfx-btn-skeleton !opacity-95' : ''}`}>
                        <RefreshCw className={`w-5 h-5 ${isMetaTraderBusy ? 'text-[#ea580c]' : ''}`} />
                      </div>
                      <span className="text-[11.5px] font-bold">Sinkronkan</span>
                    </button>

                    <button
                      id="btn_mt_action_switch"
                      type="button"
                      onClick={onOpenMetaTraderConnect}
                      className="flex flex-col items-center gap-1.5 py-1 cursor-pointer group"
                    >
                      <div className={`w-11 h-11 rounded-full border ${subtleBg} ${borderCol} flex items-center justify-center transition-transform group-active:scale-95 group-hover:border-[#ea580c]`}>
                        <MetaTraderIcon className="w-5 h-5" />
                      </div>
                      <span className="text-[11.5px] font-bold">Ganti Akun</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-dashed border-[#e5e5e5]/60 dark:border-[#2a2e39]">
                    <button
                      id="btn_backtest_action_trading"
                      type="button"
                      onClick={() => setView('new_order')}
                      className="flex flex-col items-center gap-1.5 py-1 cursor-pointer group"
                    >
                      <div className={`w-11 h-11 rounded-full ${BTN_PRIMARY_FINTECH} flex items-center justify-center transition-all group-active:scale-95`}>
                        <TradingCandlesIcon className="w-5 h-5" />
                      </div>
                      <span className="text-[11.5px] font-bold">Trading</span>
                    </button>

                    <button
                      id="btn_backtest_action_deposit"
                      type="button"
                      onClick={() => {
                        setDepositInput('');
                        setTxError(null);
                        setView('deposit');
                      }}
                      className="flex flex-col items-center gap-1.5 py-1 cursor-pointer group"
                    >
                      <div className={`w-11 h-11 rounded-full border ${subtleBg} ${borderCol} flex items-center justify-center transition-transform group-active:scale-95 group-hover:border-[#ea580c]`}>
                        <ArrowDown className="w-5 h-5" />
                      </div>
                      <span className="text-[11.5px] font-bold">Deposit</span>
                    </button>

                    <button
                      id="btn_backtest_action_withdraw"
                      type="button"
                      onClick={() => {
                        setWithdrawInput('');
                        setTxError(null);
                        setView('withdraw');
                      }}
                      className="flex flex-col items-center gap-1.5 py-1 cursor-pointer group"
                    >
                      <div className={`w-11 h-11 rounded-full border ${subtleBg} ${borderCol} flex items-center justify-center transition-transform group-active:scale-95 group-hover:border-[#ea580c]`}>
                        <ArrowUpRight className="w-5 h-5" />
                      </div>
                      <span className="text-[11.5px] font-bold">Tarik</span>
                    </button>
                  </div>
                )}
              </div>

              {/* ON / OFF Switch: Tampilkan Tombol Buy / Sell di Atas Chart */}
              <div className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${cardBg} ${borderCol}`}>
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight">
                    Tombol Buy / Sell di Chart
                  </div>
                  <p className={`text-[10.5px] leading-snug mt-0.5 ${textMuted}`}>
                    {account.showQuickTradeBar
                      ? 'Panel Sell & Buy aktif tampil di atas chart.'
                      : 'Aktifkan untuk menampilkan panel Sell & Buy di atas chart.'}
                  </p>
                </div>
                <button
                  id="btn_toggle_quick_trade_bar"
                  type="button"
                  role="switch"
                  aria-checked={Boolean(account.showQuickTradeBar)}
                  aria-label="Toggle tombol Buy Sell di atas chart"
                  onClick={() =>
                    onUpdateSettings({ showQuickTradeBar: !account.showQuickTradeBar })
                  }
                  className={`shrink-0 inline-flex items-stretch rounded-lg overflow-hidden border font-mono-num text-[10.5px] font-black uppercase cursor-pointer transition-colors ${borderCol}`}
                >
                  <span
                    className={`px-2.5 py-1.5 transition-colors ${
                      !account.showQuickTradeBar
                        ? 'text-[#ea580c] dark:text-[#fb923c] bg-transparent'
                        : `${subtleBg} ${textMuted}`
                    }`}
                  >
                    OFF
                  </span>
                  <span
                    className={`px-2.5 py-1.5 border-l transition-colors ${borderCol} ${
                      account.showQuickTradeBar
                        ? BTN_ACTIVE_FINTECH
                        : `${subtleBg} ${textMuted}`
                    }`}
                  >
                    ON
                  </span>
                </button>
              </div>
              </div>

              <div className="lg:col-span-7 space-y-3">
              {/* Navigation Tabs: Terbuka | Tertunda | Tertutup | Statistik */}
              <div className={`flex items-center border-b ${borderCol}`}>
                {[
                  { id: 'open' as MainTab, label: 'Terbuka', count: account.openPositions.length, isLoading: isOpenPositionsSyncing },
                  { id: 'pending' as MainTab, label: 'Tertunda', count: account.pendingOrders.length, isLoading: isMtConnected && (isMtOpenTradesLoading || isMtOrdersLoading) },
                  { id: 'closed' as MainTab, label: 'Tertutup', count: account.closedTrades.length, isLoading: isMtConnected && isMtOrdersLoading },
                  { id: 'stats' as MainTab, label: 'Statistik', count: null, isLoading: false },
                ].map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative flex-1 py-2.5 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 ${
                        isActive ? 'text-[#ea580c] dark:text-[#fb923c]' : `${textMuted} hover:text-[#131722] dark:hover:text-[#e5e5e5]`
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== null && tab.isLoading ? (
                        <SkeletonBox className="h-4 w-5 rounded-full" />
                      ) : (
                        tab.count !== null &&
                        tab.count > 0 && (
                          <span
                            className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded-full ${
                              isActive
                                ? 'bg-[#ea580c]/10 border border-[#ea580c]/25 text-[#ea580c] dark:text-[#fb923c]'
                                : `${subtleBg} ${textMuted}`
                            }`}
                          >
                            {tab.count}
                          </span>
                        )
                      )}
                      {isActive && (
                        <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c]" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: TERBUKA (Screenshot 2) */}
              {activeTab === 'open' && (
                <div className="space-y-2.5">
                  {isMtConnected && isMtOpenTradesLoading && !hasInferredOpenPositions ? (
                    <BacktestPositionListSkeleton count={2} withHeaderBar />
                  ) : (
                    <>
                  {isMtConnected &&
                    (account.openPositions.length > 0 ||
                      unifiedState.reconciliation.categories.brokerTotalCount > 0 ||
                      unifiedState.authority.activeExecutor === 'paused_disconnected') && (
                      <UnifiedPositionCategoriesBar
                        compact
                        reconciliation={unifiedState.reconciliation}
                        isSyncing={isMetaTraderBusy}
                        onSyncNow={() => onSyncMetaTrader?.()}
                      />
                    )}

                  <div className="flex items-center justify-between gap-2 px-1.5 sm:px-2 py-1 min-w-0">
                    <span className={`text-xs font-semibold shrink-0 whitespace-nowrap ${textMuted}`}>Total P/L</span>
                    <div className="flex items-center justify-end gap-2.5 sm:gap-3 shrink-0 min-w-0">
                      <span
                        className={`text-sm font-black font-mono-num tabular-nums whitespace-nowrap shrink-0 ${
                          floatingPnl > 0
                            ? 'text-[#089981]'
                            : floatingPnl < 0
                            ? 'text-[#f23645]'
                            : textPrimary
                        }`}
                      >
                        {formatMoneySigned(floatingPnl)}
                      </span>
                      {account.openPositions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCloseConfirm({ payload: { kind: 'all' } })}
                          className="text-[10.5px] font-bold uppercase px-2.5 py-1 rounded-lg border border-[#f23645]/40 text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {account.openPositions.length === 1 ? 'Tutup Order' : 'Tutup Semua'}
                        </button>
                      )}
                    </div>
                  </div>

                  {hasInferredOpenPositions ? (
                    <BacktestPositionListSkeleton count={2} withHeaderBar={false} />
                  ) : account.openPositions.length === 0 ? (
                    <div className={`rounded-2xl border p-6 text-center space-y-2.5 ${cardBg} ${borderCol}`}>
                      <p className={`text-xs ${textMuted}`}>
                        Belum ada posisi terbuka.{' '}
                        {account.showQuickTradeBar ? (
                          <>
                            Gunakan tombol <strong>BUY / SELL</strong> di atas chart atau tekan{' '}
                            <strong>Trading</strong> untuk {isMtConnected ? 'order baru' : 'entry simulasi'}.
                          </>
                        ) : (
                          <>
                            Aktifkan tombol <strong>Buy / Sell di Chart (ON)</strong> di atas atau tekan{' '}
                            <strong>Trading</strong> untuk {isMtConnected ? 'order baru' : 'entry simulasi'}.
                          </>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => setView('new_order')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                      >
                        {isMtConnected ? 'Buat Order Baru' : 'Buat Entry Simulasi'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {displayedOpenPositions.map((pos) => {
                        const livePx = getBacktestLivePrice(
                          pos.symbolId,
                          currentSymbol.id,
                          activeLivePrice
                        );
                        const pnl =
                          isMtConnected && typeof pos.unrealizedPnl === 'number'
                            ? pos.unrealizedPnl
                            : calculatePositionPnl(pos, livePx, accountCurrency);
                        const isBuy = pos.side === 'BUY';
                        const posTicketKey = String(pos.brokerTicket ?? pos.ticket ?? '').trim();
                        const reconciledMatch = isMtConnected
                          ? unifiedState.reconciliation.positions.find((rp) =>
                              [rp.positionTicket, rp.orderTicket, rp.dealTicket].some(
                                (t) => t && String(t).trim() === posTicketKey
                              )
                            )
                          : undefined;

                        return (
                          <div
                            key={pos.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedOrderId(pos.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedOrderId(pos.id);
                              }
                            }}
                            className={`w-full text-left rounded-xl border p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:border-[#ea580c] ${cardBg} ${borderCol}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <PairIcon symbol={pos.symbolCode} size="md" variant="dual" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs sm:text-sm font-black tracking-tight">
                                    {formatSymbolCodeDisplay(pos.symbolCode)}
                                  </span>
                                  {pos.takeProfit && (
                                    <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#089981]`}>
                                      TP
                                    </span>
                                  )}
                                  {pos.stopLoss && (
                                    <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#f23645]`}>
                                      SL
                                    </span>
                                  )}
                                  {reconciledMatch && (
                                    <span
                                      className={`text-[9px] font-mono-num font-bold uppercase px-1.5 py-0.5 rounded-md border ${
                                        reconciledMatch.ownership === 'robot'
                                          ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                                          : reconciledMatch.ownership === 'unidentified'
                                            ? 'fintech-badge-amber'
                                            : `${subtleBg} ${borderCol} ${textMuted}`
                                      }`}
                                    >
                                      {reconciledMatch.ownership === 'robot'
                                        ? `Robot${reconciledMatch.strategyId ? ` · ${reconciledMatch.strategyId.toUpperCase()}` : ''}`
                                        : reconciledMatch.ownership === 'unidentified'
                                          ? 'Blm Dikenal'
                                          : 'Manual'}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-medium truncate mt-0.5">
                                  <span className={isBuy ? 'text-[#089981] font-bold' : 'text-[#f23645] font-bold'}>
                                    {isBuy ? 'Beli' : 'Jual'} {pos.lots.toFixed(2)} lot
                                  </span>{' '}
                                  <span className={textMuted}>
                                    pada {formatPrice(pos.entryPrice, pos.decimals)}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right font-mono-num tabular-nums">
                                <div
                                  className={`text-xs sm:text-sm font-black ${
                                    pnl > 0
                                      ? 'text-[#089981]'
                                      : pnl < 0
                                      ? 'text-[#f23645]'
                                      : textPrimary
                                  }`}
                                >
                                  {formatMoneySigned(pnl)}
                                </div>
                                <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                                  {formatPrice(livePx, pos.decimals)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCloseConfirm({
                                    payload: { kind: 'single_close', order: pos, lots: pos.lots },
                                  });
                                }}
                                title="Tutup order"
                                aria-label="Tutup order"
                                className="w-7 h-7 rounded-lg border border-[#f23645]/35 text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] active:scale-95 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {hasMoreOpen && (
                        <div ref={openSentinelRef} className="pt-1.5 flex justify-center">
                          <button
                            type="button"
                            onClick={handleLoadMoreActiveTab}
                            className={`px-3.5 py-1.5 rounded-full border text-[11px] font-bold transition-colors cursor-pointer hover:border-[#ea580c] ${subtleBg} ${borderCol} ${textMuted}`}
                          >
                            Tampilkan lebih banyak ({displayedOpenPositions.length}/{account.openPositions.length})
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                    </>
                  )}
                </div>
              )}

              {/* TAB 2: TERTUNDA (Screenshot 1) */}
              {activeTab === 'pending' && (
                <div className="space-y-2">
                  {isMtConnected && (isMtOpenTradesLoading || isMtOrdersLoading) ? (
                    <BacktestPositionListSkeleton count={2} withHeaderBar={false} />
                  ) : account.pendingOrders.length === 0 ? (
                    <div className={`rounded-2xl border p-6 text-center space-y-2.5 ${cardBg} ${borderCol}`}>
                      <p className={`text-xs ${textMuted}`}>
                        Tidak ada pending order (Buy Limit, Sell Limit, Buy Stop, Sell Stop).
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOrderMode('pending');
                          setView('new_order');
                        }}
                        className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                      >
                        Pasang Pending Order
                      </button>
                    </div>
                  ) : (
                    <>
                    {displayedPendingOrders.map((ord) => {
                      const livePx = getBacktestLivePrice(
                        ord.symbolId,
                        currentSymbol.id,
                        activeLivePrice
                      );
                      const isBuy = ord.side === 'BUY';
                      const typeLabel = ord.orderType.replace('_', ' ');

                      return (
                        <div
                          key={ord.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedOrderId(ord.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedOrderId(ord.id);
                            }
                          }}
                          className={`w-full text-left rounded-xl border p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:border-[#ea580c] ${cardBg} ${borderCol}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <PairIcon symbol={ord.symbolCode} size="md" variant="dual" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-black tracking-tight">
                                  {formatSymbolCodeDisplay(ord.symbolCode)}
                                </span>
                                {ord.takeProfit && (
                                  <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#089981]`}>
                                    TP
                                  </span>
                                )}
                                {ord.stopLoss && (
                                  <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#f23645]`}>
                                    SL
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-medium truncate mt-0.5">
                                <span className={isBuy ? 'text-[#089981] font-bold' : 'text-[#f23645] font-bold'}>
                                  {typeLabel} {ord.lots.toFixed(2)} lot
                                </span>{' '}
                                <span className={textMuted}>
                                  pada {formatPrice(ord.entryPrice, ord.decimals)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right font-mono-num tabular-nums">
                              <div className={`text-xs font-bold ${textMuted}`}>—</div>
                              <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                                {formatPrice(livePx, ord.decimals)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCloseConfirm({
                                  payload: { kind: 'cancel_pending', order: ord },
                                });
                              }}
                              title="Batalkan pending order"
                              aria-label="Batalkan pending order"
                              className="w-7 h-7 rounded-lg border border-[#f23645]/35 text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] active:scale-95 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {hasMorePending && (
                      <div ref={pendingSentinelRef} className="pt-1.5 flex justify-center">
                        <button
                          type="button"
                          onClick={handleLoadMoreActiveTab}
                          className={`px-3.5 py-1.5 rounded-full border text-[11px] font-bold transition-colors cursor-pointer hover:border-[#ea580c] ${subtleBg} ${borderCol} ${textMuted}`}
                        >
                          Tampilkan lebih banyak ({displayedPendingOrders.length}/{account.pendingOrders.length})
                        </button>
                      </div>
                    )}
                    </>
                  )}
                </div>
              )}

              {/* TAB 3: TERTUTUP (Screenshot 3) */}
              {activeTab === 'closed' && (
                <div className="space-y-3">
                  {isMtConnected && isMtOrdersLoading ? (
                    <BacktestPositionListSkeleton count={3} withHeaderBar />
                  ) : groupedClosedTrades.length === 0 ? (
                    <div className={`rounded-2xl border p-6 text-center ${cardBg} ${borderCol}`}>
                      <p className={`text-xs ${textMuted}`}>
                        {isMtConnected
                          ? 'Belum ada histori transaksi tertutup pada akun MetaTrader ini.'
                          : 'Belum ada histori transaksi tertutup pada simulasi ini.'}
                      </p>
                    </div>
                  ) : (
                    groupedClosedTrades.map((grp) => (
                      <div key={grp.dateLabel} className="space-y-1.5">
                        <div className="flex items-center justify-between px-1 py-1">
                          <span className={`text-xs font-bold ${textMuted}`}>{grp.dateLabel}</span>
                          <span
                            className={`text-xs font-black font-mono-num tabular-nums ${
                              grp.totalPnl > 0
                                ? 'text-[#089981]'
                                : grp.totalPnl < 0
                                ? 'text-[#f23645]'
                                : textPrimary
                            }`}
                          >
                            {formatMoneySigned(grp.totalPnl)}
                          </span>
                        </div>
                        {grp.trades.map((tr) => {
                          const isBuy = tr.side === 'BUY';
                          const pnl = tr.realizedPnl || 0;
                          return (
                            <div
                              key={tr.id}
                              onClick={() => setSelectedOrderId(tr.id)}
                              className={`rounded-xl border p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:border-[#ea580c] ${cardBg} ${borderCol}`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <PairIcon symbol={tr.symbolCode} size="md" variant="dual" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs sm:text-sm font-black tracking-tight">
                                      {formatSymbolCodeDisplay(tr.symbolCode)}
                                    </span>
                                    {tr.closeReason === 'tp' && (
                                      <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#089981]`}>
                                        TP
                                      </span>
                                    )}
                                    {tr.closeReason === 'sl' && (
                                      <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#f23645]`}>
                                        SL
                                      </span>
                                    )}
                                    {tr.closeReason === 'stop_out' && (
                                      <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#f23645]`}>
                                        MC
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-medium truncate mt-0.5">
                                    <span className={isBuy ? 'text-[#089981] font-bold' : 'text-[#f23645] font-bold'}>
                                      {isBuy ? 'Beli' : 'Jual'} {tr.lots.toFixed(2)} lot
                                    </span>{' '}
                                    <span className={textMuted}>
                                      pada {formatPrice(tr.entryPrice, tr.decimals)}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="text-right shrink-0 font-mono-num tabular-nums">
                                <div
                                  className={`text-xs sm:text-sm font-black ${
                                    pnl > 0
                                      ? 'text-[#089981]'
                                      : pnl < 0
                                      ? 'text-[#f23645]'
                                      : textPrimary
                                  }`}
                                >
                                  {formatMoneySigned(pnl)}
                                </div>
                                <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                                  {tr.closePrice ? formatPrice(tr.closePrice, tr.decimals) : '—'}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))
                  )}
                  {hasMoreClosed && groupedClosedTrades.length > 0 && (
                    <div ref={closedSentinelRef} className="pt-1.5 pb-1 flex flex-col items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleLoadMoreActiveTab}
                        className={`px-3.5 py-1.5 rounded-full border text-[11px] font-bold transition-colors cursor-pointer hover:border-[#ea580c] ${subtleBg} ${borderCol} ${textMuted}`}
                      >
                        Tampilkan lebih banyak ({Math.min(visibleClosedLimit, account.closedTrades.length)}/{account.closedTrades.length})
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: STATISTIK BACKTEST */}
              {activeTab === 'stats' && (
                isMtConnected && isMtOrdersLoading ? (
                  <BacktestStatsSkeleton />
                ) : (
                <div className="space-y-3">
                  {/* Equity Curve Sparkline */}
                  <div className={`rounded-2xl border p-3.5 ${cardBg} ${borderCol}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <BarChart3 className="w-3.5 h-3.5 text-[#ea580c]" />
                        <span>{isMtConnected ? 'Kurva Ekuitas Akun' : 'Kurva Ekuitas Simulasi'}</span>
                      </div>
                      <span
                        className={`text-xs font-mono-num font-black ${
                          stats.netPnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'
                        }`}
                      >
                        {formatMoneySigned(stats.netPnl)}
                      </span>
                    </div>
                    {stats.equityPoints.length >= 2 ? (
                      (() => {
                        const pts = stats.equityPoints;
                        const min = Math.min(...pts);
                        const max = Math.max(...pts);
                        const range = Math.max(1, max - min);
                        const w = 320;
                        const h = 72;
                        const pathD = pts
                          .map((v, idx) => {
                            const x = (idx / (pts.length - 1)) * w;
                            const y = h - 6 - ((v - min) / range) * (h - 12);
                            return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                          })
                          .join(' ');
                        const stroke = stats.netPnl >= 0 ? '#089981' : '#f23645';
                        return (
                          <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-20 overflow-visible">
                            <path
                              d={pathD}
                              fill="none"
                              stroke={stroke}
                              strokeWidth="2"
                              strokeLinejoin="round"
                            />
                          </svg>
                        );
                      })()
                    ) : null}
                  </div>

                  {/* Metrics Grid */}
                  <div
                    className={`rounded-2xl overflow-hidden border grid grid-cols-2 gap-px ${borderCol} ${
                      isDarkTheme ? 'bg-[#2a2e39]' : 'bg-[#e5e5e5]'
                    }`}
                  >
                    <div className={`p-3 sm:p-3.5 flex flex-col justify-between min-w-0 ${cardBg}`}>
                      <div className={`text-[11px] font-medium ${textMuted}`}>Total Trade</div>
                      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm sm:text-base font-black font-mono-num tabular-nums mt-1">
                        <span>{stats.totalTrades}</span>
                        <span className={`text-[11px] font-medium whitespace-nowrap ${textMuted}`}>
                          ({stats.winCount}W / {stats.lossCount}L)
                        </span>
                      </div>
                    </div>
                    <div className={`p-3 sm:p-3.5 flex flex-col justify-between min-w-0 ${cardBg}`}>
                      <div className={`text-[11px] font-medium ${textMuted}`}>Win Rate</div>
                      <div className="text-sm sm:text-base font-black font-mono-num tabular-nums mt-1">
                        {stats.winRate}%
                      </div>
                    </div>
                    <div className={`p-3 sm:p-3.5 flex flex-col justify-between min-w-0 ${cardBg}`}>
                      <div className={`text-[11px] font-medium ${textMuted}`}>Profit Factor</div>
                      <div className="text-sm sm:text-base font-black font-mono-num tabular-nums mt-1">
                        {stats.profitFactor.toFixed(2)}
                      </div>
                    </div>
                    <div className={`p-3 sm:p-3.5 flex flex-col justify-between min-w-0 ${cardBg}`}>
                      <div className={`text-[11px] font-medium ${textMuted}`}>Rata-rata Win / Loss</div>
                      <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 text-xs sm:text-sm font-black font-mono-num tabular-nums mt-1">
                        <span className="text-[#089981] whitespace-nowrap">
                          {formatCurrencyCompact(stats.avgWin, accountCurrency, { signed: true })}
                        </span>
                        <span className={textMuted}>/</span>
                        <span className="text-[#f23645] whitespace-nowrap">
                          {formatCurrencyCompact(-Math.abs(stats.avgLoss), accountCurrency, { signed: true })}
                        </span>
                      </div>
                    </div>
                    <div className={`p-3 sm:p-3.5 flex flex-col justify-between min-w-0 ${cardBg}`}>
                      <div className={`text-[11px] font-medium ${textMuted}`}>Trade Terbaik</div>
                      <div className="text-sm font-black font-mono-num tabular-nums text-[#089981] whitespace-nowrap truncate mt-1">
                        {formatCurrencyCompact(stats.bestTrade, accountCurrency, { signed: true })}
                      </div>
                    </div>
                    <div className={`p-3 sm:p-3.5 flex flex-col justify-between min-w-0 ${cardBg}`}>
                      <div className={`text-[11px] font-medium ${textMuted}`}>Trade Terburuk</div>
                      <div className="text-sm font-black font-mono-num tabular-nums text-[#f23645] whitespace-nowrap truncate mt-1">
                        {formatCurrencyCompact(stats.worstTrade, accountCurrency, { signed: stats.worstTrade < 0 })}
                      </div>
                    </div>
                  </div>
                </div>
                )
              )}
              </div>
              </div>
              )}
              </div>
            </div>
          </>
        )}

        {/* ================= VIEW: DEPOSIT (Screenshot 4) ================= */}
        {view === 'deposit' && (
          <div className="relative flex flex-col h-full">
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <button
                    type="button"
                    onClick={() => setView('overview')}
                    title="Kembali"
                    className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors hover:border-[#ea580c] shrink-0 ${subtleBg} ${borderCol}`}
                  >
                    <ChevronLeft className="w-4 h-4 text-[#ea580c]" />
                  </button>
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      MANAJEMEN DANA
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      DEPOSIT
                    </h2>
                  </div>
                </div>
              </div>
            </header>

            <div className="flex-1 px-4 sm:px-5 pb-[148px] pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] overflow-y-auto no-scrollbar">
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full space-y-4 mt-4">
                <p className="text-center text-sm font-medium">Masukkan jumlah deposit</p>
                <div className={`flex items-center justify-between border-b pb-2 ${borderCol}`}>
                  <input
                    type="number"
                    min="0"
                    max={accountCurrency === 'IDR' ? 100000000000000 : accountCurrency === 'CENT' ? 1000000000000 : 10000000000}
                    step="any"
                    placeholder="0"
                    value={depositInput}
                    onChange={(e) => {
                      setDepositInput(e.target.value);
                      setTxError(null);
                    }}
                    className={`w-full bg-transparent text-2xl font-mono-num font-bold focus:outline-none ${textPrimary}`}
                    autoFocus
                  />
                  <span className="text-sm font-bold shrink-0 ml-2">{accountCurrency}</span>
                </div>
                <div className={`text-xs font-mono-num ${textMuted}`}>
                  {accountCurrency === 'IDR'
                    ? '0 – 100,000,000,000,000 IDR'
                    : accountCurrency === 'CENT'
                    ? '0.00 – 1,000,000,000,000.00 CENT'
                    : '0.00 – 10,000,000,000.00 USD'}
                </div>

                {/* Quick presets */}
                <div className="flex flex-wrap gap-2 pt-2">
                  {(accountCurrency === 'IDR'
                    ? [100000, 500000, 1000000, 5000000, 10000000]
                    : accountCurrency === 'CENT'
                    ? [1000, 5000, 10000, 50000, 100000]
                    : [100, 300, 1000, 5000, 10000]
                  ).map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setDepositInput(String(amt));
                        setTxError(null);
                      }}
                      className={`px-3 py-1.5 rounded-full border text-xs font-mono-num font-bold cursor-pointer transition-colors hover:border-[#ea580c] ${cardBg} ${borderCol}`}
                    >
                      +{amt.toLocaleString('en-US')}
                    </button>
                  ))}
                </div>

                {txError && (
                  <p className="text-xs font-semibold text-[#f23645]">{txError}</p>
                )}
              </div>
            </div>

            <footer
              className="pointer-events-none absolute inset-x-0 z-30 px-3 sm:px-5 pt-2 bg-transparent select-none"
              style={{ bottom: 'calc(68px + env(safe-area-inset-bottom, 8px))' }}
            >
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full">
                <button
                  type="button"
                  onClick={() => {
                    const amt = roundCurrencyAmount(parseAmountInput(depositInput), accountCurrency);
                    const maxDeposit =
                      accountCurrency === 'IDR'
                        ? 100000000000000
                        : accountCurrency === 'CENT'
                        ? 1000000000000
                        : 10000000000;
                    if (!Number.isFinite(amt) || amt <= 0) {
                      setTxError('Masukkan jumlah deposit yang valid.');
                      return;
                    }
                    if (amt > maxDeposit) {
                      setTxError(`Maksimum deposit ${formatCurrencyWithCode(maxDeposit, accountCurrency)}.`);
                      return;
                    }
                    onDeposit(amt);
                    setView('overview');
                  }}
                  className={`pointer-events-auto w-full h-[48px] sm:h-[50px] rounded-full ${BTN_PRIMARY_FINTECH} active:scale-[0.98] text-xs sm:text-sm font-extrabold uppercase tracking-wider cursor-pointer transition-all`}
                >
                  Lanjutkan
                </button>
              </div>
            </footer>
          </div>
        )}

        {/* ================= VIEW: PENARIKAN / WITHDRAW (Screenshot 7) ================= */}
        {view === 'withdraw' && (
          <div className="relative flex flex-col h-full">
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <button
                    type="button"
                    onClick={() => setView('overview')}
                    title="Kembali"
                    className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors hover:border-[#ea580c] shrink-0 ${subtleBg} ${borderCol}`}
                  >
                    <ChevronLeft className="w-4 h-4 text-[#ea580c]" />
                  </button>
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      MANAJEMEN DANA
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      PENARIKAN
                    </h2>
                  </div>
                </div>
              </div>
            </header>

            <div className="flex-1 px-4 sm:px-5 pb-[148px] pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] overflow-y-auto no-scrollbar">
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full space-y-4 mt-4">
                <p className="text-center text-sm font-medium">Masukkan jumlah penarikan</p>
                <div className={`flex items-center justify-between border-b pb-2 ${borderCol}`}>
                  <input
                    type="number"
                    min="0"
                    max={maxWithdraw}
                    step="any"
                    placeholder="0"
                    value={withdrawInput}
                    onChange={(e) => {
                      setWithdrawInput(e.target.value);
                      setTxError(null);
                    }}
                    className={`w-full bg-transparent text-2xl font-mono-num font-bold focus:outline-none ${textPrimary}`}
                    autoFocus
                  />
                  <span className="text-sm font-bold shrink-0 ml-2">{accountCurrency}</span>
                </div>
                <div className={`text-xs font-mono-num ${textMuted}`}>
                  {formatCurrencyNumber(0, accountCurrency)} – {formatCurrencyWithCode(maxWithdraw, accountCurrency)}
                </div>

                {/* Quick percentages */}
                <div className="flex flex-wrap gap-2 pt-2">
                  {[0.25, 0.5, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        const val = roundCurrencyAmount(maxWithdraw * pct, accountCurrency);
                        setWithdrawInput(String(val));
                        setTxError(null);
                      }}
                      className={`px-3 py-1.5 rounded-full border text-xs font-mono-num font-bold cursor-pointer transition-colors hover:border-[#ea580c] ${cardBg} ${borderCol}`}
                    >
                      {Math.round(pct * 100)}%
                    </button>
                  ))}
                </div>

                {txError && (
                  <p className="text-xs font-semibold text-[#f23645]">{txError}</p>
                )}
              </div>
            </div>

            <footer
              className="pointer-events-none absolute inset-x-0 z-30 px-3 sm:px-5 pt-2 bg-transparent select-none"
              style={{ bottom: 'calc(68px + env(safe-area-inset-bottom, 8px))' }}
            >
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full">
                <button
                  type="button"
                  onClick={() => {
                    const amt = roundCurrencyAmount(parseAmountInput(withdrawInput), accountCurrency);
                    if (!Number.isFinite(amt) || amt <= 0) {
                      setTxError('Masukkan jumlah penarikan yang valid.');
                      return;
                    }
                    if (amt > maxWithdraw + (accountCurrency === 'IDR' ? 1 : 0.001)) {
                      setTxError(`Maksimum penarikan yang tersedia adalah ${formatCurrencyWithCode(maxWithdraw, accountCurrency)}.`);
                      return;
                    }
                    onWithdraw(amt);
                    setView('overview');
                  }}
                  className={`pointer-events-auto w-full h-[48px] sm:h-[50px] rounded-full ${BTN_PRIMARY_FINTECH} active:scale-[0.98] text-xs sm:text-sm font-extrabold uppercase tracking-wider cursor-pointer transition-all`}
                >
                  Lanjutkan
                </button>
              </div>
            </footer>
          </div>
        )}

        {/* ================= VIEW: NEW ORDER (TRADING) ================= */}
        {view === 'new_order' && (
          <div className="relative flex flex-col h-full">
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <button
                    type="button"
                    onClick={() => setView('overview')}
                    title="Kembali"
                    className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors hover:border-[#ea580c] shrink-0 ${subtleBg} ${borderCol}`}
                  >
                    <ChevronLeft className="w-4 h-4 text-[#ea580c]" />
                  </button>
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      {isMtConnected ? 'AKUN METATRADER' : 'SIMULASI ORDER'}
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      ENTRY TRADING
                    </h2>
                  </div>
                </div>

                <div className="pointer-events-auto relative h-[50px] px-3.5 rounded-full fintech-capsule flex items-center gap-1.5 shrink-0">
                  <div className="text-[11px] font-bold font-mono-num tabular-nums whitespace-nowrap">
                    {isMtConnected && isMtSummaryLoading ? (
                      <SkeletonLine className="h-3.5 w-16" accent />
                    ) : (
                      formatCurrencyCompact(account.balance, accountCurrency)
                    )}
                  </div>
                </div>
              </div>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-5 pb-[176px] pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]">
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full space-y-4">
              {isMtConnected && isMtInvestor === true && (
                <div className={`rounded-2xl border p-3 flex items-start gap-2.5 text-[11px] leading-relaxed ${subtleBg} border-[#ea580c]/40`}>
                  <ShieldCheck className="w-4 h-4 text-[#ea580c] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Mode Investor (Read-Only):</span>{' '}
                    <span className={textMuted}>
                      Akun terhubung hanya-baca. Hubungkan dengan Trading Password untuk eksekusi order real-time.
                    </span>
                  </div>
                </div>
              )}
              {/* Symbol Picker Button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsSymbolPickerOpen((p) => !p)}
                  className={`w-full rounded-xl border p-3 flex items-center justify-between cursor-pointer transition-colors hover:border-[#ea580c] ${cardBg} ${borderCol}`}
                >
                  <div className="flex items-center gap-2.5">
                    <PairIcon symbol={orderSymbol} size="md" variant="dual" />
                    <div className="text-left">
                      <div className="text-sm font-black">{formatSymbolCodeDisplay(orderSymbol.code)}</div>
                      <div className={`text-[11px] ${textMuted}`}>{orderSymbol.nameId || orderSymbol.name}</div>
                    </div>
                  </div>
                  <div className="text-right font-mono-num tabular-nums">
                    {(() => {
                      const orderLivePx = getBacktestLivePrice(orderSymbol.id, currentSymbol.id, activeLivePrice);
                      if (isLoadingSymbols || orderLivePx <= 0) {
                        return <SkeletonLine className="h-4 w-16" />;
                      }
                      const hasMatchingSpread = Boolean(
                        orderSymbol.id === currentSymbol.id &&
                          brokerSpread &&
                          brokerSpread.bid > 0 &&
                          brokerSpread.ask >= brokerSpread.bid
                      );
                      const sellPx = orderLivePx;
                      const buyPx = hasMatchingSpread
                        ? sellPx + Math.max(0, brokerSpread!.spreadPrice)
                        : orderLivePx;
                      return hasMatchingSpread && brokerSpread ? (
                        <div>
                          <div className="text-xs sm:text-sm font-black">
                            <span className="text-[#f23645]">{formatPrice(sellPx, orderSymbol.decimals)}</span>
                            <span className={`mx-1 ${textMuted}`}>/</span>
                            <span className="text-[#089981]">{formatPrice(buyPx, orderSymbol.decimals)}</span>
                          </div>
                          <div className="text-[10px] font-bold text-[#ea580c]">
                            Spread {brokerSpread.spreadFormatted}
                          </div>
                        </div>
                      ) : (
                        <div className="text-sm font-black">
                          {formatPrice(orderLivePx, orderSymbol.decimals)}
                        </div>
                      );
                    })()}
                  </div>
                </button>

                {isSymbolPickerOpen && (
                  <div className="mt-1.5 rounded-xl fintech-popover p-2 max-h-56 overflow-y-auto space-y-1">
                    <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ${subtleBg} ${borderCol}`}>
                      <Search className={`w-3.5 h-3.5 ${textMuted}`} />
                      <input
                        type="text"
                        placeholder="Cari simbol (XAUUSD, EURUSD, BTC)..."
                        value={symbolSearch}
                        onChange={(e) => setSymbolSearch(e.target.value)}
                        className="w-full bg-transparent text-xs focus:outline-none"
                      />
                    </div>
                    {filteredSymbols.map((sym) => (
                      <button
                        key={sym.id}
                        type="button"
                        onClick={() => {
                          setOrderSymbol(sym);
                          const px = getBacktestLivePrice(sym.id, currentSymbol.id, activeLivePrice);
                          setNewTriggerPrice(px.toFixed(sym.decimals));
                          setIsSymbolPickerOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between text-xs cursor-pointer ${
                          sym.id === orderSymbol.id ? subtleBg : ''
                        } hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]`}
                      >
                        <span className="font-bold">{sym.code}</span>
                        <span className={textMuted}>{sym.nameId || sym.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Order Mode Tabs */}
              <div className={`grid grid-cols-2 p-1 rounded-full border ${subtleBg} ${borderCol}`}>
                <button
                  type="button"
                  onClick={() => setOrderMode('market')}
                  className={`py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    orderMode === 'market' ? BTN_ACTIVE_FINTECH : textMuted
                  }`}
                >
                  Eksekusi Pasar
                </button>
                <button
                  type="button"
                  onClick={() => setOrderMode('pending')}
                  className={`py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                    orderMode === 'pending' ? BTN_ACTIVE_FINTECH : textMuted
                  }`}
                >
                  Pending Order
                </button>
              </div>

              {/* Pending Order Type Selector */}
              {orderMode === 'pending' && (
                <div className="space-y-2">
                  <label className={`text-xs font-bold ${textMuted}`}>Tipe Pending Order</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'BUY_LIMIT', label: 'Buy Limit', isBuy: true },
                        { id: 'SELL_LIMIT', label: 'Sell Limit', isBuy: false },
                        { id: 'BUY_STOP', label: 'Buy Stop', isBuy: true },
                        { id: 'SELL_STOP', label: 'Sell Stop', isBuy: false },
                      ] as const
                    ).map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => setPendingType(pt.id)}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                          pendingType === pt.id
                            ? pt.isBuy
                              ? 'bg-[#089981] text-[#ffffff] border-[#089981]'
                              : 'bg-[#f23645] text-[#ffffff] border-[#f23645]'
                            : `${cardBg} ${borderCol} ${textPrimary}`
                        }`}
                      >
                        {pt.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1 pt-1">
                    <label className={`text-xs font-bold ${textMuted}`}>Harga Trigger</label>
                    <div className={`flex items-center rounded-xl overflow-hidden border ${cardBg} ${borderCol}`}>
                      <button
                        type="button"
                        onClick={() => {
                          const spec = getSymbolSpec(orderSymbol.code, parseFloat(newTriggerPrice) || 100);
                          const cur = parseFloat(newTriggerPrice) || getBacktestLivePrice(orderSymbol.id, currentSymbol.id, activeLivePrice);
                          setNewTriggerPrice(Math.max(spec.pipSize, cur - spec.pipSize * 10).toFixed(orderSymbol.decimals));
                        }}
                        className="w-10 h-10 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        step="any"
                        value={newTriggerPrice}
                        onChange={(e) => setNewTriggerPrice(e.target.value)}
                        className="flex-1 bg-transparent text-center font-mono-num text-sm font-bold focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const spec = getSymbolSpec(orderSymbol.code, parseFloat(newTriggerPrice) || 100);
                          const cur = parseFloat(newTriggerPrice) || getBacktestLivePrice(orderSymbol.id, currentSymbol.id, activeLivePrice);
                          setNewTriggerPrice((cur + spec.pipSize * 10).toFixed(orderSymbol.decimals));
                        }}
                        className="w-10 h-10 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Volume (Lot) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className={`text-xs font-bold ${textMuted}`}>Volume (Lot)</label>
                  <span className={`text-[11px] font-mono-num ${textMuted}`}>0.01 – 100.00 lot</span>
                </div>
                <div className={`flex items-center rounded-xl overflow-hidden border ${cardBg} ${borderCol}`}>
                  <button
                    type="button"
                    onClick={() => {
                      const step = newOrderLots <= 0.1 ? 0.01 : 0.05;
                      const next = Math.max(0.01, Number((newOrderLots - step).toFixed(2)));
                      setNewOrderLots(next);
                      setNewOrderLotsInput(next.toFixed(2));
                    }}
                    className="w-11 h-10 flex items-center justify-center cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newOrderLotsInput}
                    onChange={(e) => {
                      const raw = e.target.value.replace(',', '.');
                      if (raw === '' || /^\d*\.?\d{0,2}$/.test(raw)) {
                        setNewOrderLotsInput(e.target.value);
                        const v = parseFloat(raw);
                        if (Number.isFinite(v) && v >= 0.01) {
                          setNewOrderLots(Math.min(100, Number(v.toFixed(2))));
                        }
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseFloat(newOrderLotsInput.replace(',', '.'));
                      const safe = Number.isFinite(parsed)
                        ? Math.max(0.01, Math.min(100, Number(parsed.toFixed(2))))
                        : Math.max(0.01, Math.min(100, Number((newOrderLots || 0.1).toFixed(2))));
                      setNewOrderLots(safe);
                      setNewOrderLotsInput(safe.toFixed(2));
                    }}
                    className="flex-1 bg-transparent text-center font-mono-num text-sm font-black focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const step = newOrderLots < 0.1 ? 0.01 : 0.05;
                      const next = Math.min(100, Number((newOrderLots + step).toFixed(2)));
                      setNewOrderLots(next);
                      setNewOrderLotsInput(next.toFixed(2));
                    }}
                    className="w-11 h-10 flex items-center justify-center cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex gap-1.5">
                  {[0.01, 0.05, 0.1, 0.25, 0.5, 1.0].map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => {
                        setNewOrderLots(l);
                        setNewOrderLotsInput(l.toFixed(2));
                      }}
                      className={`flex-1 py-1 rounded-lg border text-[11px] font-mono-num font-bold cursor-pointer transition-colors ${
                        Math.abs(newOrderLots - l) < 0.001
                          ? BTN_ACTIVE_FINTECH
                          : `${cardBg} ${borderCol} ${textMuted} hover:border-[#ea580c]/50`
                      }`}
                    >
                      {l.toFixed(2)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional TP & SL */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className={`text-xs font-bold ${textMuted}`}>Batas Untung (TP)</label>
                    {newTpInput && (
                      <button
                        type="button"
                        onClick={() => setNewTpInput('')}
                        className="text-[11px] text-[#ea580c] hover:text-[#c2410c] font-bold cursor-pointer"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    placeholder="Opsional"
                    value={newTpInput}
                    onChange={(e) => setNewTpInput(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border font-mono-num text-xs font-bold focus:outline-none focus:border-[#089981] ${cardBg} ${borderCol}`}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className={`text-xs font-bold ${textMuted}`}>Batas Rugi (SL)</label>
                    {newSlInput && (
                      <button
                        type="button"
                        onClick={() => setNewSlInput('')}
                        className="text-[11px] text-[#ea580c] hover:text-[#c2410c] font-bold cursor-pointer"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    placeholder="Opsional"
                    value={newSlInput}
                    onChange={(e) => setNewSlInput(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border font-mono-num text-xs font-bold focus:outline-none focus:border-[#f23645] ${cardBg} ${borderCol}`}
                  />
                </div>
              </div>
              </div>
            </div>

            {/* Floating Bottom Submit Action */}
            <footer
              className="pointer-events-none absolute inset-x-0 z-30 px-3 sm:px-5 pt-2 bg-transparent select-none"
              style={{ bottom: 'calc(68px + env(safe-area-inset-bottom, 8px))' }}
            >
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full space-y-1.5">
                {(() => {
                  const parsedLots = parseFloat(newOrderLotsInput.replace(',', '.'));
                  const previewLots = Math.max(
                    0.01,
                    Math.min(100, Number((Number.isFinite(parsedLots) ? parsedLots : newOrderLots).toFixed(2)))
                  );
                  const previewPx =
                    orderMode === 'pending' && Number.isFinite(parseFloat(newTriggerPrice)) && parseFloat(newTriggerPrice) > 0
                      ? parseFloat(newTriggerPrice)
                      : getBacktestLivePrice(orderSymbol.id, currentSymbol.id, activeLivePrice);
                  const effectiveOrderLev =
                    isMtConnected &&
                    brokerHmr &&
                    brokerHmr.isHmrWindowNow &&
                    brokerHmr.isAccountAffected
                      ? brokerHmr.effectiveLeverage
                      : account.leverage;
                  const estMargin = calculateOrderRequiredMargin(
                    orderSymbol.code,
                    previewLots,
                    previewPx,
                    effectiveOrderLev,
                    accountCurrency
                  );
                  const hmrUpcomingEst =
                    isMtConnected &&
                    brokerHmr &&
                    brokerHmr.isAccountAffected &&
                    !brokerHmr.isHmrWindowNow &&
                    brokerHmr.severity === 'imminent'
                      ? calculateOrderRequiredMargin(
                          orderSymbol.code,
                          previewLots,
                          previewPx,
                          brokerHmr.hmrCapLeverage,
                          accountCurrency
                        )
                      : null;
                  const insufficient = account.balance <= 0 || equity <= 0 || freeMargin < estMargin;
                  return (
                    <div className="space-y-1.5">
                      <div className="pointer-events-auto px-3.5 py-1.5 rounded-full fintech-capsule flex items-center justify-between gap-2 text-[10.5px] font-mono-num tabular-nums">
                        <span className={textMuted}>
                          {isMtConnected && brokerHmr?.isHmrWindowNow && brokerHmr.isAccountAffected
                            ? `Margin HMR (1:${effectiveOrderLev}): `
                            : 'Margin: '}
                          <strong className={insufficient ? 'text-[#f23645]' : textPrimary}>
                            {formatCurrencyWithCode(estMargin, accountCurrency)}
                          </strong>
                        </span>
                        <span className={insufficient ? 'text-[#f23645] font-bold' : textMuted}>
                          {account.balance <= 0 || equity <= 0
                            ? 'Saldo habis (0)'
                            : `Bebas: ${formatCurrencyWithCode(freeMargin, accountCurrency)}`}
                        </span>
                      </div>
                      {isMtConnected &&
                        brokerHmr &&
                        brokerHmr.isAccountAffected &&
                        (brokerHmr.severity === 'active' || brokerHmr.severity === 'imminent') && (
                          <button
                            type="button"
                            onClick={() => onOpenHmrModal?.()}
                            className={`pointer-events-auto w-full px-3 py-1 rounded-full border text-[10px] font-mono-num font-bold flex items-center justify-between gap-2 cursor-pointer transition-opacity hover:opacity-90 ${
                              brokerHmr.severity === 'active'
                                ? 'fintech-badge-red'
                                : 'fintech-badge-amber'
                            }`}
                          >
                            <span className="truncate">
                              {brokerHmr.severity === 'active'
                                ? `HMR ${brokerHmr.profile.displayName} Aktif (${brokerHmr.marginMultiplier}×)`
                                : `HMR ${brokerHmr.profile.displayName} dalam ${brokerHmr.countdownLabel}`}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              {hmrUpcomingEst !== null
                                ? `Est. HMR: ${formatCurrencyWithCode(hmrUpcomingEst, accountCurrency)}`
                                : `Maks 1:${brokerHmr.effectiveLeverage}`}
                            </span>
                          </button>
                        )}
                    </div>
                  );
                })()}
                {orderMode === 'market' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const parsedLots = parseFloat(newOrderLotsInput.replace(',', '.'));
                        const finalLots = Math.max(
                          0.01,
                          Math.min(100, Number((Number.isFinite(parsedLots) ? parsedLots : newOrderLots).toFixed(2)))
                        );
                        const sl = parseFloat(newSlInput);
                        const tp = parseFloat(newTpInput);
                        const ok = await onPlaceMarketOrder(
                          orderSymbol,
                          'SELL',
                          finalLots,
                          Number.isFinite(sl) && sl > 0 ? sl : null,
                          Number.isFinite(tp) && tp > 0 ? tp : null
                        );
                        if (!ok) return;
                        if (closeOnOrderPlaced) {
                          onClose();
                        } else {
                          setView('overview');
                          setActiveTab('open');
                        }
                      }}
                      className="pointer-events-auto h-[46px] sm:h-[48px] px-3 rounded-full bg-[#f23645] hover:bg-[#d92d3b] active:scale-[0.98] text-[#ffffff] font-mono-num font-black text-xs uppercase tracking-wider tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all"
                    >
                      <span>SELL</span>
                      {(() => {
                        const orderLivePx = getBacktestLivePrice(orderSymbol.id, currentSymbol.id, activeLivePrice);
                        return isLoadingSymbols || orderLivePx <= 0 ? (
                          <SkeletonLine className="h-3.5 w-14 opacity-80" />
                        ) : (
                          <span>{formatPrice(orderLivePx, orderSymbol.decimals)}</span>
                        );
                      })()}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const parsedLots = parseFloat(newOrderLotsInput.replace(',', '.'));
                        const finalLots = Math.max(
                          0.01,
                          Math.min(100, Number((Number.isFinite(parsedLots) ? parsedLots : newOrderLots).toFixed(2)))
                        );
                        const sl = parseFloat(newSlInput);
                        const tp = parseFloat(newTpInput);
                        const ok = await onPlaceMarketOrder(
                          orderSymbol,
                          'BUY',
                          finalLots,
                          Number.isFinite(sl) && sl > 0 ? sl : null,
                          Number.isFinite(tp) && tp > 0 ? tp : null
                        );
                        if (!ok) return;
                        if (closeOnOrderPlaced) {
                          onClose();
                        } else {
                          setView('overview');
                          setActiveTab('open');
                        }
                      }}
                      className="pointer-events-auto h-[46px] sm:h-[48px] px-3 rounded-full bg-[#089981] hover:bg-[#07826e] active:scale-[0.98] text-[#ffffff] font-mono-num font-black text-xs uppercase tracking-wider tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all"
                    >
                      <span>BUY</span>
                      {(() => {
                        const orderLivePx = getBacktestLivePrice(orderSymbol.id, currentSymbol.id, activeLivePrice);
                        const hasMatchingSpread = Boolean(
                          orderSymbol.id === currentSymbol.id &&
                            brokerSpread &&
                            brokerSpread.bid > 0 &&
                            brokerSpread.ask >= brokerSpread.bid
                        );
                        const buyPx = hasMatchingSpread
                          ? orderLivePx + Math.max(0, brokerSpread!.spreadPrice)
                          : orderLivePx;
                        return isLoadingSymbols || buyPx <= 0 ? (
                          <SkeletonLine className="h-3.5 w-14 opacity-80" />
                        ) : (
                          <span>{formatPrice(buyPx, orderSymbol.decimals)}</span>
                        );
                      })()}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const trig = parseFloat(newTriggerPrice);
                      if (!Number.isFinite(trig) || trig <= 0) return;
                      const parsedLots = parseFloat(newOrderLotsInput.replace(',', '.'));
                      const finalLots = Math.max(
                        0.01,
                        Math.min(100, Number((Number.isFinite(parsedLots) ? parsedLots : newOrderLots).toFixed(2)))
                      );
                      const sl = parseFloat(newSlInput);
                      const tp = parseFloat(newTpInput);
                      const ok = await onPlacePendingOrder(
                        orderSymbol,
                        pendingType,
                        finalLots,
                        trig,
                        Number.isFinite(sl) && sl > 0 ? sl : null,
                        Number.isFinite(tp) && tp > 0 ? tp : null
                      );
                      if (!ok) return;
                      if (closeOnOrderPlaced) {
                        onClose();
                      } else {
                        setView('overview');
                        setActiveTab('pending');
                      }
                    }}
                    className={`pointer-events-auto w-full h-[46px] sm:h-[48px] px-4 rounded-full ${BTN_PRIMARY_FINTECH} active:scale-[0.98] font-mono-num font-black text-xs uppercase tracking-wider tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all`}
                  >
                    <span>Pasang {pendingType.replace('_', ' ')}</span>
                    <span>{newTriggerPrice}</span>
                  </button>
                )}
              </div>
            </footer>
          </div>
        )}

        {/* ================= VIEW: SETTINGS & RESET ACCOUNT ================= */}
        {view === 'settings' && (
          <div className="relative flex flex-col h-full">
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <button
                    type="button"
                    onClick={() => setView('overview')}
                    title="Kembali"
                    className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors hover:border-[#ea580c] shrink-0 ${subtleBg} ${borderCol}`}
                  >
                    <ChevronLeft className="w-4 h-4 text-[#ea580c]" />
                  </button>
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      {isMtMode ? 'AKUN METATRADER' : 'AKUN SIMULASI'}
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      PENGATURAN
                    </h2>
                  </div>
                </div>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto no-scrollbar px-3 sm:px-5 pb-24 sm:pb-24 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]">
              <div className="max-w-3xl lg:max-w-4xl mx-auto w-full space-y-4">
              {isMtMode ? (
                <div className={`rounded-2xl border p-3.5 space-y-3 ${cardBg} ${borderCol}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold">Koneksi Akun MetaTrader</div>
                    <span className={`text-[10.5px] font-mono-num font-bold uppercase ${journalSession ? 'text-[#089981]' : textMuted}`}>
                      {journalSession ? `${journalSession.platform} Terhubung` : 'Belum Terhubung'}
                    </span>
                  </div>
                  {journalSession ? (
                    <div className={`space-y-1.5 text-[11px] font-mono-num ${textMuted}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span>Akun</span>
                        <strong className={textPrimary}>
                          {mtAccountLabel} ({journalSession.accountNumber})
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Server</span>
                        <strong className={textPrimary}>{mtServerLabel}</strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Leverage &amp; Mata Uang</span>
                        <strong className={textPrimary}>
                          1:{account.leverage} · {accountCurrency}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Hak Akses</span>
                        <strong
                          className={
                            isMtInvestor === true
                              ? 'text-[#ea580c]'
                              : isMtInvestor === false
                              ? 'text-[#089981]'
                              : textMuted
                          }
                        >
                          {isMtInvestor === true
                            ? 'Investor (Read-Only)'
                            : isMtInvestor === false
                            ? 'Trading Aktif'
                            : 'Memeriksa Akses...'}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <p className={`text-[11px] leading-relaxed ${textMuted}`}>
                      Hubungkan akun MT4/MT5 untuk sinkronisasi pair, harga live broker, dan order.
                    </p>
                  )}
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setView('overview');
                        onOpenMetaTraderConnect();
                      }}
                      className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase cursor-pointer transition-colors ${BTN_PRIMARY_FINTECH}`}
                    >
                      {journalSession ? 'Ganti Akun' : 'Hubungkan Akun'}
                    </button>
                    {journalSession && onDisconnectMetaTrader && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDisconnectMetaTrader();
                          setView('overview');
                        }}
                        className="px-3.5 py-2.5 rounded-xl border border-[#f23645]/45 text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] text-xs font-black uppercase cursor-pointer transition-colors flex items-center gap-1.5"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Putus</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
              {/* Mata Uang Akun (USD, IDR, CENT) */}
              <div className={`rounded-2xl border p-3.5 space-y-2 ${cardBg} ${borderCol}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold">Mata Uang Akun</div>
                  <span className={`text-[10.5px] font-mono-num ${textMuted}`}>
                    {accountCurrency === 'IDR'
                      ? `1 USD ≈ ${Math.round(liveUsdIdrRate).toLocaleString('en-US')} IDR`
                      : accountCurrency === 'CENT'
                      ? '1 USD = 100 CENT'
                      : 'Standar USD'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'USD' as BacktestCurrency, label: 'USD', sub: 'Dolar ($)' },
                      { id: 'IDR' as BacktestCurrency, label: 'IDR', sub: 'Rupiah (Rp)' },
                      { id: 'CENT' as BacktestCurrency, label: 'CENT', sub: 'Sen (¢)' },
                    ] as const
                  ).map((cur) => {
                    const isSelected = accountCurrency === cur.id;
                    return (
                      <button
                        key={cur.id}
                        id={`btn_backtest_currency_${cur.id.toLowerCase()}`}
                        type="button"
                        onClick={() => onUpdateSettings({ currency: cur.id })}
                        className={`py-2 px-2 rounded-xl border text-center cursor-pointer transition-colors ${
                          isSelected
                            ? BTN_ACTIVE_FINTECH
                            : `${subtleBg} ${borderCol} hover:border-[#ea580c]`
                        }`}
                      >
                        <div className="text-xs font-mono-num font-black leading-tight">{cur.label}</div>
                        <div
                          className={`text-[10px] mt-0.5 leading-tight ${
                            isSelected ? 'opacity-80' : textMuted
                          }`}
                        >
                          {cur.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className={`text-[11px] leading-relaxed ${textMuted}`}>
                  Saldo, ekuitas, margin, dan P/L otomatis dikonversi ke mata uang terpilih.
                </p>
              </div>

              {/* Leverage */}
              <div className={`rounded-2xl border p-3.5 space-y-2 ${cardBg} ${borderCol}`}>
                <div className="text-xs font-bold">Leverage Simulasi</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[100, 200, 500, 1000].map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => onUpdateSettings({ leverage: lev })}
                      className={`py-2 rounded-xl border text-xs font-mono-num font-bold cursor-pointer transition-colors ${
                        account.leverage === lev
                          ? BTN_ACTIVE_FINTECH
                          : `${subtleBg} ${borderCol} hover:border-[#ea580c]/50`
                      }`}
                    >
                      1:{lev}
                    </button>
                  ))}
                </div>
              </div>
                </>
              )}

              {/* Trading Sekali Ketuk (One-Tap Trading) */}
              <div className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${cardBg} ${borderCol}`}>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Trading Sekali Ketuk</div>
                  <p className={`text-[11px] leading-relaxed mt-0.5 ${textMuted}`}>
                    Eksekusi langsung tombol Beli/Jual cepat di chart tanpa dialog konfirmasi.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(account.oneTapTrading)}
                  onClick={() => onUpdateSettings({ oneTapTrading: !account.oneTapTrading })}
                  className={`shrink-0 px-3 py-1.5 rounded-lg border text-[11px] font-mono-num font-bold uppercase cursor-pointer transition-colors ${
                    account.oneTapTrading
                      ? BTN_ACTIVE_FINTECH
                      : `${subtleBg} ${borderCol}`
                  }`}
                >
                  {account.oneTapTrading ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>

              {/* Tampilkan Tombol Buy / Sell di Atas Chart */}
              <div className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${cardBg} ${borderCol}`}>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Tombol Buy / Sell di Atas Chart</div>
                  <p className={`text-[11px] leading-relaxed mt-0.5 ${textMuted}`}>
                    Hanya tampilkan bar order cepat SELL / Lot / BUY di atas chart ketika status ON.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(account.showQuickTradeBar)}
                  onClick={() =>
                    onUpdateSettings({ showQuickTradeBar: !account.showQuickTradeBar })
                  }
                  className={`shrink-0 inline-flex items-stretch rounded-lg overflow-hidden border font-mono-num text-[10.5px] font-black uppercase cursor-pointer transition-colors ${borderCol}`}
                >
                  <span
                    className={`px-2.5 py-1.5 transition-colors ${
                      !account.showQuickTradeBar
                        ? 'bg-[#f0f0f0] text-[#131722] dark:bg-[#2a2e39] dark:text-[#e5e5e5]'
                        : `${subtleBg} ${textMuted}`
                    }`}
                  >
                    OFF
                  </span>
                  <span
                    className={`px-2.5 py-1.5 border-l transition-colors ${borderCol} ${
                      account.showQuickTradeBar
                        ? BTN_ACTIVE_FINTECH
                        : `${subtleBg} ${textMuted}`
                    }`}
                  >
                    ON
                  </span>
                </button>
              </div>

              {/* Reset Account (Backtest Only) */}
              {!isMtMode && (
              <div className={`rounded-2xl border p-3.5 space-y-3 ${cardBg} ${borderCol}`}>
                <div className="flex items-center gap-2 text-xs font-bold">
                  <RotateCcw className="w-3.5 h-3.5 text-[#ea580c]" />
                  <span>Reset Akun & Modal Awal Simulasi</span>
                </div>
                <p className={`text-[11px] leading-relaxed ${textMuted}`}>
                  Menghapus semua posisi terbuka, pending order, dan histori trade tertutup, lalu mengatur ulang saldo awal backtest Anda.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(accountCurrency === 'IDR'
                    ? [1000000, 5000000, 10000000, 50000000, 100000000]
                    : accountCurrency === 'CENT'
                    ? [1000, 5000, 10000, 50000, 100000]
                    : [300, 1000, 5000, 10000, 100000]
                  ).map((bal) => (
                    <button
                      key={bal}
                      type="button"
                      onClick={() => {
                        setResetBalanceInput(String(bal));
                        setResetError(null);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-mono-num font-bold cursor-pointer transition-colors ${
                        parseAmountInput(resetBalanceInput) === bal
                          ? BTN_ACTIVE_FINTECH
                          : `${subtleBg} ${borderCol} hover:border-[#ea580c]/50`
                      }`}
                    >
                      {formatCurrencyCompact(bal, accountCurrency)}
                    </button>
                  ))}
                </div>
                <div className={`flex items-center rounded-xl border px-3 py-2 ${subtleBg} ${borderCol}`}>
                  <input
                    type="number"
                    min={accountCurrency === 'IDR' ? 1 : 0.01}
                    step="any"
                    value={resetBalanceInput}
                    onChange={(e) => {
                      setResetBalanceInput(e.target.value);
                      setResetError(null);
                    }}
                    className="w-full bg-transparent font-mono-num text-sm font-bold focus:outline-none"
                  />
                  <span className="text-xs font-bold ml-2">{accountCurrency}</span>
                </div>

                {resetError && (
                  <p className="text-xs font-semibold text-[#f23645]">{resetError}</p>
                )}

                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResetError(null);
                      setConfirmReset(true);
                    }}
                    className="w-full py-2.5 rounded-xl border border-[#f23645] text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] text-xs font-black uppercase cursor-pointer transition-colors"
                  >
                    Reset Akun Backtest
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmReset(false);
                        setResetError(null);
                      }}
                      className={`flex-1 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${subtleBg} ${borderCol}`}
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const rawVal = parseAmountInput(resetBalanceInput);
                        const minBal = accountCurrency === 'IDR' ? 1 : 0.01;
                        const maxBal =
                          accountCurrency === 'IDR'
                            ? 100000000000000
                            : accountCurrency === 'CENT'
                            ? 1000000000000
                            : 10000000000;
                        const exactVal = roundCurrencyAmount(rawVal, accountCurrency);
                        if (!Number.isFinite(rawVal) || exactVal < minBal) {
                          setResetError(`Masukkan jumlah saldo minimal ${formatCurrencyCompact(minBal, accountCurrency)}.`);
                          return;
                        }
                        if (exactVal > maxBal) {
                          setResetError(`Maksimum saldo ${formatCurrencyWithCode(maxBal, accountCurrency)}.`);
                          return;
                        }
                        onResetAccount(exactVal);
                        setResetError(null);
                        setConfirmReset(false);
                        setView('overview');
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-[#f23645] hover:bg-[#d92d3b] text-[#ffffff] text-xs font-black uppercase cursor-pointer transition-colors"
                    >
                      Konfirmasi Reset
                    </button>
                  </div>
                )}
              </div>
              )}
              </div>
            </div>
          </div>
        )}

        {/* ================= ORDER MANAGEMENT BOTTOM SHEET ================= */}
        {typeof document !== 'undefined' &&
          createPortal(
            <AnimatePresence>
              {selectedOrder && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className={`fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center ${textPrimary} select-none font-['Plus_Jakarta_Sans',sans-serif]`}
                  onClick={() => setSelectedOrderId(null)}
                >
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="relative w-full sm:max-w-[540px] max-h-[88%] flex flex-col rounded-t-2xl sm:rounded-2xl fintech-sheet overflow-hidden"
              >
                {/* Subtle Institutional Micro-Grid */}

                {/* Floating Split-Capsule Header + Floating Tabs */}
                <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-header select-none">
                  {/* Grab Handle */}
                  <div className="flex justify-center pb-1.5">
                    <div className={`w-10 h-1 rounded-full ${isDarkTheme ? 'bg-[#363a45]' : 'bg-[#e5e5e5]'}`} />
                  </div>

                  {/* Top Split Capsules */}
                  <div className="pointer-events-none flex items-center justify-between gap-2">
                    <div className="pointer-events-auto relative h-[50px] pl-2.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                      <PairIcon symbol={selectedOrder.symbolCode} size="sm" variant="dual" />
                      <div className="min-w-0 text-left">
                        <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                          TIKET #{selectedOrder.ticket}
                        </span>
                        <h3 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                          {formatSymbolCodeDisplay(selectedOrder.symbolCode)}
                        </h3>
                      </div>
                    </div>

                    <div className="pointer-events-auto relative h-[50px] p-[5px] pl-3.5 rounded-full fintech-capsule flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono-num tabular-nums leading-tight">
                        {selectedOrder.status === 'closed' ? (
                          (() => {
                            const pnl = selectedOrder.realizedPnl || 0;
                            return (
                              <span
                                className={`text-xs font-black whitespace-nowrap ${
                                  pnl > 0 ? 'text-[#089981]' : pnl < 0 ? 'text-[#f23645]' : textPrimary
                                }`}
                              >
                                {formatMoneySigned(pnl)}
                              </span>
                            );
                          })()
                        ) : selectedOrder.status === 'open' ? (
                          (() => {
                            const pnl =
                              isMtConnected && typeof selectedOrder.unrealizedPnl === 'number'
                                ? selectedOrder.unrealizedPnl
                                : calculatePositionPnl(selectedOrder, selectedOrderLivePrice, accountCurrency);
                            return (
                              <span
                                className={`text-xs font-black whitespace-nowrap ${
                                  pnl > 0 ? 'text-[#089981]' : pnl < 0 ? 'text-[#f23645]' : textPrimary
                                }`}
                              >
                                {formatMoneySigned(pnl)}
                              </span>
                            );
                          })()
                        ) : (
                          <span className={`text-[11px] font-bold ${textMuted}`}>Pending</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(null)}
                        title="Tutup Detail Order"
                        aria-label="Tutup Detail Order"
                        className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors hover:bg-[#ea580c] hover:text-[#ffffff] hover:border-[#ea580c] shrink-0 ${subtleBg} ${borderCol} ${textMuted}`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                </header>

                {/* Menu-Akun Style Underline Tabs for Open Orders */}
                {selectedOrder.status === 'open' && (
                  <div className="relative z-20 shrink-0 px-3.5 sm:px-4 pt-[72px] select-none">
                    <div className={`flex items-center border-b ${borderCol}`}>
                      {[
                        { id: 'modify' as OrderSheetTab, label: 'Modifikasi' },
                        { id: 'partial' as OrderSheetTab, label: 'Sebagian' },
                        { id: 'close_by' as OrderSheetTab, label: 'Close by' },
                      ].map((t) => {
                        const active = orderSheetTab === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setOrderSheetTab(t.id)}
                            className={`relative flex-1 py-2.5 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center ${
                              active
                                ? 'text-[#ea580c] dark:text-[#fb923c]'
                                : `${textMuted} hover:text-[#131722] dark:hover:text-[#e5e5e5]`
                            }`}
                          >
                            <span>{t.label}</span>
                            {active && (
                              <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sheet Body */}
                <div
                  className={`relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 sm:px-4 pb-[84px] space-y-4 ${
                    selectedOrder.status === 'open' ? 'pt-3.5' : 'pt-[84px]'
                  }`}
                >
                  {/* Compact Order Summary Card */}
                  <div className={`rounded-2xl border p-3 flex items-center justify-between gap-2 ${cardBg} ${borderCol}`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-xs font-bold ${selectedOrder.side === 'BUY' ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                          {selectedOrder.status === 'pending'
                            ? selectedOrder.orderType.replace('_', ' ')
                            : selectedOrder.side === 'BUY'
                            ? 'Beli'
                            : 'Jual'}{' '}
                          {selectedOrder.lots.toFixed(2)} lot
                        </span>
                        {selectedOrder.takeProfit && (
                          <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#089981]`}>
                            TP
                          </span>
                        )}
                        {selectedOrder.stopLoss && (
                          <span className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${subtleBg} ${borderCol} text-[#f23645]`}>
                            SL
                          </span>
                        )}
                      </div>
                      <div className={`text-[11px] font-mono-num mt-0.5 ${textMuted}`}>
                        Entry {formatPrice(selectedOrder.entryPrice, selectedOrder.decimals)}
                      </div>
                    </div>
                    <div className="text-right font-mono-num tabular-nums shrink-0">
                      <div className={`text-[10px] uppercase tracking-wider ${textMuted}`}>
                        {selectedOrder.status === 'closed' ? 'Harga Tutup' : 'Harga Pasar'}
                      </div>
                      <div className="text-xs font-bold mt-0.5">
                        {selectedOrder.status === 'closed'
                          ? selectedOrder.closePrice
                            ? formatPrice(selectedOrder.closePrice, selectedOrder.decimals)
                            : '—'
                          : formatPrice(selectedOrderLivePrice, selectedOrder.decimals)}
                      </div>
                    </div>
                  </div>

                  {/* CLOSED ORDER DETAILS */}
                  {selectedOrder.status === 'closed' && (
                    <div className={`rounded-2xl border p-3.5 space-y-3 text-[13px] ${cardBg} ${borderCol}`}>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Harga Pembukaan</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {formatPrice(selectedOrder.entryPrice, selectedOrder.decimals)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Harga Penutupan</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {selectedOrder.closePrice
                            ? formatPrice(selectedOrder.closePrice, selectedOrder.decimals)
                            : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Waktu buka</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {formatClosedDateTime(selectedOrder.openTime)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Waktu penutupan</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {selectedOrder.closeTime
                            ? formatClosedDateTime(selectedOrder.closeTime)
                            : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Ditutup oleh</span>
                        <span className={`font-medium ${textMuted}`}>
                          {formatCloseReasonLabel(selectedOrder.closeReason)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Komisi</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {formatCurrencyWithCode(selectedOrder.commission ?? 0, accountCurrency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Batas Rugi</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {selectedOrder.stopLoss
                            ? formatPrice(selectedOrder.stopLoss, selectedOrder.decimals)
                            : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className={`font-medium ${textPrimary}`}>Batas Untung</span>
                        <span className={`font-mono-num tabular-nums ${textMuted}`}>
                          {selectedOrder.takeProfit
                            ? formatPrice(selectedOrder.takeProfit, selectedOrder.decimals)
                            : '—'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* SUB-TAB 1: MODIFIKASI */}
                  {selectedOrder.status !== 'closed' &&
                    (orderSheetTab === 'modify' || selectedOrder.status === 'pending') && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs px-0.5">
                        <span className={textMuted}>Waktu Buka</span>
                        <span className="font-mono-num font-bold tabular-nums">
                          {formatDateTimeFull(selectedOrder.openTime)}
                        </span>
                      </div>

                      {selectedOrder.status === 'pending' && (
                        <div className="space-y-1.5">
                          <label className={`text-xs font-medium ${textMuted}`}>Harga Trigger</label>
                          <input
                            type="number"
                            step="any"
                            value={modEntryInput}
                            onChange={(e) => setModEntryInput(e.target.value)}
                            className={`w-full px-3 py-2 rounded-xl border font-mono-num text-sm font-bold focus:outline-none focus:border-[#ea580c] ${surfaceBg} ${borderCol}`}
                          />
                        </div>
                      )}

                      {/* Batas Untung (Take Profit) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className={textMuted}>Batas Untung</span>
                          <button
                            type="button"
                            onClick={() => setModTpInput('')}
                            className="text-[#ea580c] hover:text-[#c2410c] font-semibold cursor-pointer"
                          >
                            Hapus
                          </button>
                        </div>
                        <div className={`grid grid-cols-12 rounded-xl overflow-hidden border h-10 ${surfaceBg} ${borderCol}`}>
                          <div className={`col-span-8 flex items-center border-r ${borderCol}`}>
                            <button
                              type="button"
                              onClick={() =>
                                setModTpInput((v) => stepTargetInput(v, modTpUnit, -1, true))
                              }
                              aria-label="Kurangi batas untung"
                              className="w-10 h-full shrink-0 flex items-center justify-center cursor-pointer hover:text-[#089981] transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              step="any"
                              placeholder="Belum diatur"
                              value={modTpInput}
                              onChange={(e) => setModTpInput(e.target.value)}
                              className="w-full min-w-0 bg-transparent text-center font-mono-num text-xs font-bold focus:outline-none tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setModTpInput((v) => stepTargetInput(v, modTpUnit, 1, true))
                              }
                              aria-label="Tambah batas untung"
                              className="w-10 h-full shrink-0 flex items-center justify-center cursor-pointer hover:text-[#089981] transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="col-span-4 h-full">
                            <BacktestOffsetUnitSelect
                              value={modTpUnit}
                              currency={accountCurrency}
                              onChange={(unit) => handleUnitChange(unit, true)}
                              isDarkTheme={isDarkTheme}
                              ariaLabel="Satuan batas untung"
                              pipUnitLabel={getBrokerUnitInfo({ symbol: selectedOrder.symbolCode, decimals: selectedOrder.decimals, referencePrice: selectedOrder.entryPrice }).pipLabel}
                            />
                          </div>
                        </div>
                        {resolvedModTp && (
                          <div className={`text-[11px] font-mono-num tabular-nums ${textMuted}`}>
                            {(() => {
                              const money = calculatePositionPnl(selectedOrder, resolvedModTp, accountCurrency);
                              const pct = account.balance > 0 ? (money / account.balance) * 100 : 0;
                              const pips = calculatePipsBetween(
                                selectedOrder.symbolCode,
                                selectedOrder.entryPrice,
                                resolvedModTp,
                                selectedOrder.side
                              );
                              const unitLbl = getBrokerUnitInfo({
                                symbol: selectedOrder.symbolCode,
                                decimals: selectedOrder.decimals,
                                referencePrice: selectedOrder.entryPrice,
                              }).pipLabel;
                              return `${formatMoneySigned(money)} | ${pct.toFixed(2)} % | ${pips} ${unitLbl}`;
                            })()}
                          </div>
                        )}
                      </div>

                      {/* Batas Rugi (Stop Loss) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className={textMuted}>Batas Rugi</span>
                          <button
                            type="button"
                            onClick={() => setModSlInput('')}
                            className="text-[#ea580c] hover:text-[#c2410c] font-semibold cursor-pointer"
                          >
                            Hapus
                          </button>
                        </div>
                        <div className={`grid grid-cols-12 rounded-xl overflow-hidden border h-10 ${surfaceBg} ${borderCol}`}>
                          <div className={`col-span-8 flex items-center border-r ${borderCol}`}>
                            <button
                              type="button"
                              onClick={() =>
                                setModSlInput((v) => stepTargetInput(v, modSlUnit, -1, false))
                              }
                              aria-label="Kurangi batas rugi"
                              className="w-10 h-full shrink-0 flex items-center justify-center cursor-pointer hover:text-[#f23645] transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              step="any"
                              placeholder="Belum diatur"
                              value={modSlInput}
                              onChange={(e) => setModSlInput(e.target.value)}
                              className="w-full min-w-0 bg-transparent text-center font-mono-num text-xs font-bold focus:outline-none tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setModSlInput((v) => stepTargetInput(v, modSlUnit, 1, false))
                              }
                              aria-label="Tambah batas rugi"
                              className="w-10 h-full shrink-0 flex items-center justify-center cursor-pointer hover:text-[#f23645] transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="col-span-4 h-full">
                            <BacktestOffsetUnitSelect
                              value={modSlUnit}
                              currency={accountCurrency}
                              onChange={(unit) => handleUnitChange(unit, false)}
                              isDarkTheme={isDarkTheme}
                              ariaLabel="Satuan batas rugi"
                              pipUnitLabel={getBrokerUnitInfo({ symbol: selectedOrder.symbolCode, decimals: selectedOrder.decimals, referencePrice: selectedOrder.entryPrice }).pipLabel}
                            />
                          </div>
                        </div>
                        {resolvedModSl && (
                          <div className={`text-[11px] font-mono-num tabular-nums ${textMuted}`}>
                            {(() => {
                              const money = calculatePositionPnl(selectedOrder, resolvedModSl, accountCurrency);
                              const pct = account.balance > 0 ? (money / account.balance) * 100 : 0;
                              const pips = calculatePipsBetween(
                                selectedOrder.symbolCode,
                                selectedOrder.entryPrice,
                                resolvedModSl,
                                selectedOrder.side
                              );
                              const unitLbl = getBrokerUnitInfo({
                                symbol: selectedOrder.symbolCode,
                                decimals: selectedOrder.decimals,
                                referencePrice: selectedOrder.entryPrice,
                              }).pipLabel;
                              return `${formatMoneySigned(money)} | ${pct.toFixed(2)} % | ${pips} ${unitLbl}`;
                            })()}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const parsedEntry = parseFloat(modEntryInput);
                          const targetId = selectedOrder.id;
                          const isPend = selectedOrder.status === 'pending';
                          setSelectedOrderId(null);
                          void onModifyOrder(targetId, {
                            takeProfit: resolvedModTp,
                            stopLoss: resolvedModSl,
                            entryPrice:
                              isPend && Number.isFinite(parsedEntry) && parsedEntry > 0
                                ? parsedEntry
                                : undefined,
                          });
                        }}
                        className={`w-full h-11 rounded-full ${BTN_PRIMARY_FINTECH} active:scale-[0.98] text-xs font-black uppercase tracking-wider cursor-pointer transition-all`}
                      >
                        Simpan Modifikasi
                      </button>
                    </div>
                  )}

                  {/* SUB-TAB 2: PENUTUPAN SEBAGIAN */}
                  {selectedOrder.status === 'open' && orderSheetTab === 'partial' && (() => {
                    const maxLots = Math.round(selectedOrder.lots * 10000) / 10000;
                    const minLot = Math.min(0.01, maxLots);
                    const canSplit = maxLots >= 0.02 - 0.0001;
                    const remainingLots = Math.max(0, Math.round((maxLots - partialLots) * 10000) / 10000);
                    const isPartialActive = partialLots < maxLots - 0.0001;
                    const applyPartialLots = (val: number) => {
                      const clamped = Math.max(minLot, Math.min(maxLots, Math.round(val * 100) / 100));
                      setPartialLots(clamped);
                      setPartialLotsInput(clamped.toFixed(2));
                    };
                    const estPnl =
                      isMtConnected && typeof selectedOrder.unrealizedPnl === 'number' && maxLots > 0
                        ? selectedOrder.unrealizedPnl * Math.max(0, Math.min(1, partialLots / maxLots))
                        : calculatePositionPnl(
                            { ...selectedOrder, lots: partialLots },
                            selectedOrderLivePrice,
                            accountCurrency
                          );

                    return (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className={`text-xs font-medium ${textMuted}`}>
                            Volume Penutupan (Lot)
                          </label>
                          {isPartialActive && (
                            <span className={`text-[11px] font-mono-num font-semibold ${textMuted}`}>
                              Sisa terbuka: {remainingLots.toFixed(2)} lot
                            </span>
                          )}
                        </div>
                        <div className={`flex items-center rounded-xl overflow-hidden border ${surfaceBg} ${borderCol}`}>
                          <button
                            type="button"
                            disabled={partialLots <= minLot + 0.0001}
                            onClick={() => applyPartialLots(partialLots - 0.01)}
                            className="w-11 h-10 flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={partialLotsInput}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (!/^[0-9.,]*$/.test(raw)) return;
                              setPartialLotsInput(raw);
                              const v = parseAmountInput(raw);
                              if (Number.isFinite(v) && v >= minLot) {
                                setPartialLots(Math.min(maxLots, Math.round(v * 100) / 100));
                              }
                            }}
                            onBlur={() => {
                              const v = parseAmountInput(partialLotsInput);
                              if (Number.isFinite(v) && v > 0) {
                                applyPartialLots(v);
                              } else {
                                setPartialLotsInput(partialLots.toFixed(2));
                              }
                            }}
                            className="flex-1 bg-transparent text-center font-mono-num text-sm font-black focus:outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={partialLots >= maxLots - 0.0001}
                            onClick={() => applyPartialLots(partialLots + 0.01)}
                            className="w-11 h-10 flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>

                        {canSplit ? (
                          <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                            {[
                              { label: '25%', pct: 0.25 },
                              { label: '50%', pct: 0.5 },
                              { label: '75%', pct: 0.75 },
                              { label: '100%', pct: 1 },
                            ].map((opt) => {
                              const targetLot =
                                opt.pct === 1
                                  ? maxLots
                                  : Math.max(minLot, Math.min(maxLots, Math.round(maxLots * opt.pct * 100) / 100));
                              const isSelected = Math.abs(partialLots - targetLot) < 0.0001;
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  onClick={() => applyPartialLots(targetLot)}
                                  className={`h-8 rounded-lg border text-[11px] font-mono-num font-bold cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                                      : `${surfaceBg} ${borderCol} ${textMuted} hover:text-[#131722] dark:hover:text-[#e5e5e5]`
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className={`text-[11px] leading-snug ${textMuted}`}>
                            Minimum lot broker ({minLot.toFixed(2)} lot). Posisi ini hanya dapat ditutup penuh.
                          </div>
                        )}

                        <div className={`text-xs font-mono-num ${textMuted}`}>
                          {minLot.toFixed(2)} – {maxLots.toFixed(2)} lot
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-dashed border-[#e5e5e5]/60 dark:border-[#2a2e39]">
                        <span className={`text-xs ${textMuted}`}>
                          {estPnl >= 0 ? 'Perkiraan Keuntungan:' : 'Perkiraan Kerugian:'}
                        </span>
                        <span
                          className={`text-sm font-black font-mono-num tabular-nums ${
                            estPnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'
                          }`}
                        >
                          {formatMoneySigned(estPnl)}
                        </span>
                      </div>
                    </div>
                    );
                  })()}

                  {/* SUB-TAB 3: CLOSE BY */}
                  {selectedOrder.status === 'open' && orderSheetTab === 'close_by' && (
                    <div className="space-y-3">
                      {oppositeOrders.length === 0 ? (
                        <div className={`py-6 text-center text-xs ${textMuted}`}>
                          Anda tidak memiliki order yang berlawanan
                        </div>
                      ) : (
                        <>
                          <div className="space-y-2">
                            {oppositeOrders.map((opp) => {
                              const oppPnl = calculatePositionPnl(opp, selectedOrderLivePrice, accountCurrency);
                              const isSelected = selectedOppositeId === opp.id;
                              return (
                                <button
                                  key={opp.id}
                                  type="button"
                                  onClick={() => setSelectedOppositeId(opp.id)}
                                  className={`w-full text-left p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                    isSelected ? 'border-[#ea580c]' : borderCol
                                  } ${surfaceBg}`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    <div
                                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                                        isSelected
                                          ? 'border-[#131722] dark:border-[#ea580c]'
                                          : 'border-[#8a8a8a]'
                                      }`}
                                    >
                                      {isSelected && (
                                        <span className="w-2 h-2 rounded-full bg-[#131722] dark:bg-[#ea580c]" />
                                      )}
                                    </div>
                                    <span className="text-xs font-medium">
                                      <strong
                                        className={
                                          opp.side === 'BUY' ? 'text-[#089981]' : 'text-[#f23645]'
                                        }
                                      >
                                        {opp.side === 'BUY' ? 'Beli' : 'Jual'} {opp.lots.toFixed(2)} lot
                                      </strong>{' '}
                                      <span className={textMuted}>
                                        pada {formatPrice(opp.entryPrice, opp.decimals)}
                                      </span>
                                    </span>
                                  </div>
                                  <span
                                    className={`text-xs font-mono-num font-bold tabular-nums ${
                                      oppPnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'
                                    }`}
                                  >
                                    {formatMoneySigned(oppPnl)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {selectedOppositeId &&
                            (() => {
                              const opp = oppositeOrders.find((o) => o.id === selectedOppositeId);
                              if (!opp) return null;
                              const matchedLots = Math.min(selectedOrder.lots, opp.lots);
                              const p1 = calculatePositionPnl(
                                { ...selectedOrder, lots: matchedLots },
                                selectedOrderLivePrice,
                                accountCurrency
                              );
                              const p2 = calculatePositionPnl(
                                { ...opp, lots: matchedLots },
                                selectedOrderLivePrice,
                                accountCurrency
                              );
                              const combined = p1 + p2;
                              return (
                                <div className="flex items-center justify-between pt-2 border-t border-dashed border-[#e5e5e5]/60 dark:border-[#2a2e39]">
                                  <span className={`text-xs ${textMuted}`}>
                                    {combined >= 0 ? 'Perkiraan Keuntungan:' : 'Perkiraan Kerugian:'}
                                  </span>
                                  <span
                                    className={`text-sm font-black font-mono-num tabular-nums ${
                                      combined >= 0 ? 'text-[#089981]' : 'text-[#f23645]'
                                    }`}
                                  >
                                    {formatMoneySigned(combined)}
                                  </span>
                                </div>
                              );
                            })()}
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Floating Split-Capsule Bottom Actions: Lihat chart | Tutup order */}
                <footer
                  className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
                  style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
                >
                  <div className="pointer-events-none flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const sym =
                          findAnySymbol(selectedOrder.symbolId, symbolCatalog) ||
                          findAnySymbol(selectedOrder.symbolCode, symbolCatalog);
                        if (sym) onSelectSymbol(sym);
                        setSelectedOrderId(null);
                        onClose();
                      }}
                      className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040] font-bold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0"
                    >
                      Lihat chart
                    </button>

                    {selectedOrder.status === 'closed' ? (
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(null)}
                        className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule hover:bg-[#ea580c] hover:text-[#ffffff] hover:border-[#ea580c] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 cursor-pointer rounded-full active:scale-[0.98] transition-colors font-mono-num whitespace-nowrap shrink-0"
                      >
                        <span>Tutup</span>
                      </button>
                    ) : selectedOrder.status === 'pending' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCloseConfirm({
                            payload: { kind: 'cancel_pending', order: selectedOrder },
                            closeSelectedSheet: true,
                          });
                        }}
                        className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule border-[#f23645]/45 text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] hover:border-[#f23645] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 cursor-pointer rounded-full active:scale-[0.98] transition-colors font-mono-num whitespace-nowrap shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Batalkan order</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={orderSheetTab === 'close_by' && !selectedOppositeId}
                        onClick={() => {
                          if (orderSheetTab === 'close_by' && selectedOppositeId) {
                            const oppOrder = account.openPositions.find(
                              (p) => p.id === selectedOppositeId
                            );
                            if (oppOrder) {
                              setCloseConfirm({
                                payload: {
                                  kind: 'close_by',
                                  order: selectedOrder,
                                  oppositeOrder: oppOrder,
                                },
                                closeSelectedSheet: true,
                              });
                              return;
                            }
                          }
                          const maxLots = Math.round(selectedOrder.lots * 10000) / 10000;
                          const minLot = Math.min(0.01, maxLots);
                          const parsedInput = parseAmountInput(partialLotsInput);
                          const effectivePartialLots =
                            orderSheetTab === 'partial'
                              ? Math.max(
                                  minLot,
                                  Math.min(
                                    maxLots,
                                    Math.round((Number.isFinite(parsedInput) && parsedInput > 0 ? parsedInput : partialLots) * 100) / 100
                                  )
                                )
                              : maxLots;
                          setCloseConfirm({
                            payload: {
                              kind: 'single_close',
                              order: selectedOrder,
                              lots: effectivePartialLots,
                            },
                            closeSelectedSheet: true,
                          });
                        }}
                        className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule border-[#f23645]/45 text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] hover:border-[#f23645] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 cursor-pointer rounded-full active:scale-[0.98] transition-colors disabled:opacity-40 disabled:cursor-not-allowed font-mono-num whitespace-nowrap shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {orderSheetTab === 'partial'
                            ? `Menutup ${partialLots.toFixed(2)} lot`
                            : orderSheetTab === 'close_by' && selectedOppositeId
                            ? 'Menutup order'
                            : 'Tutup order'}
                        </span>
                      </button>
                    )}
                  </div>
                </footer>
              </motion.div>
            </motion.div>
          )}
            </AnimatePresence>,
            document.body
          )}

        {/* ================= CONFIRM CLOSE / CANCEL ORDER SHEET ================= */}
        <CloseOrderConfirmSheet
          payload={closeConfirm?.payload ?? null}
          account={account}
          currentSymbol={currentSymbol}
          activeLivePrice={activeLivePrice}
          isMtConnected={isMtConnected}
          floatingPnl={floatingPnl}
          isDarkTheme={isDarkTheme}
          onCancel={() => setCloseConfirm(null)}
          onConfirm={(payload) => {
            const shouldCloseSheet = Boolean(closeConfirm?.closeSelectedSheet);
            setCloseConfirm(null);
            if (shouldCloseSheet) {
              setSelectedOrderId(null);
            }
            if (payload.kind === 'all') {
              void onCloseAll();
            } else if (payload.kind === 'cancel_pending') {
              void onCancelPending(payload.order.id);
            } else if (payload.kind === 'close_by') {
              void onCloseBy(payload.order.id, payload.oppositeOrder.id);
            } else {
              void onClosePartial(payload.order.id, payload.lots);
            }
          }}
        />
      </div>
    </div>
  );
};
