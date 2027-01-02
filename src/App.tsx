import React, { useState, useEffect, useRef, useCallback, useMemo, startTransition, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Candle,
  SymbolInfo,
  ConnectionStatus,
  NavigationTab,
  EconomicEvent,
  ChartSettings,
  DEFAULT_CHART_SETTINGS,
  SmcMtfSettings,
  DEFAULT_SMC_MTF_SETTINGS,
  SmcCalculatedOutput,
  NewsArticleSummary,
  BacktestAccountState,
  BacktestCurrency,
  BacktestOrderType,
  BacktestPosition,
  CalendarImpactFilter,
  AutoSignalItem,
  TradingAccountMode,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  JournalPendingOrder,
  JournalBrokerSymbol,
  JournalQuote,
  BrokerSpreadInfo,
  BrokerHmrStatus,
} from './types';
import {
  BIQUOTE_SYMBOLS,
  findSymbolById,
  findAnySymbol,
  findCanonicalSymbolForBroker,
  buildBrokerSymbolInfo,
  DEFAULT_SYMBOL,
  DEFAULT_GRANULARITY,
  TIMEFRAMES,
} from './constants/symbols';
import { biquoteService } from './services/biquoteService';
import {
  CALENDAR_IMPACT_STORAGE_KEY,
  fetchEconomicEvents,
  getInitialEconomicEvents,
  getSavedCalendarImpactFilter,
  saveCalendarImpactFilter,
} from './services/economicCalendarService';
import { ChartHeaderOverlay, ChartTopHudLayout } from './components/ChartHeaderOverlay';
import { ReplayBar } from './components/ReplayBar';
import { BottomBar } from './components/BottomBar';
import { MobileBottomNav } from './components/MobileBottomNav';
const PairPage = lazy(() => import('./components/PairPage').then((m) => ({ default: m.PairPage })));
const TimeframeModal = lazy(() => import('./components/TimeframeModal').then((m) => ({ default: m.TimeframeModal })));
const IndicatorModal = lazy(() => import('./components/IndicatorModal').then((m) => ({ default: m.IndicatorModal })));
const PwaInstallModal = lazy(() => import('./components/PwaInstallModal').then((m) => ({ default: m.PwaInstallModal })));
import { ServerIframeOverlay } from './components/ServerIframeOverlay';
import {
  BRIDGE_STORAGE_UPDATED_EVENT,
  getActiveIframeServer,
  getHostCapabilities,
  getPreloadingIframeServer,
  installChildRightEdgeObstacleReporter,
  isRunningInHostBridgeIframe,
  MasterFxServerItem,
  notifyHostBridgeAppReady,
  subscribeActiveIframeServer,
  subscribePreloadingIframeServer,
} from './services/serverBridgeService';
import { usePWAInstall } from './hooks/usePWAInstall';
import type { NewsHubSubTab } from './components/NewsHubView';
import type { ChartSettingsTabKey } from './components/ChartSettingsPage';
import type { TabType } from './components/SmcMtfModal';
import type { ChartToolSheetMode } from './components/ChartToolsBottomModal';
import { MasterFxChart, PenStroke } from './components/MasterFxChart';
const EconomicCalendarModal = lazy(() => import('./components/EconomicCalendarModal').then((m) => ({ default: m.EconomicCalendarModal })));
const ChartEconomicEventSheet = lazy(() => import('./components/ChartEconomicEventSheet').then((m) => ({ default: m.ChartEconomicEventSheet })));
const NewsHubView = lazy(() => import('./components/NewsHubView').then((m) => ({ default: m.NewsHubView })));
const JournalTradingView = lazy(() => import('./components/JournalTradingView').then((m) => ({ default: m.JournalTradingView })));
const MessagesView = lazy(() => import('./components/MessagesView').then((m) => ({ default: m.MessagesView })));
const SignalsView = lazy(() => import('./components/SignalsView').then((m) => ({ default: m.SignalsView })));
const FeedMappingView = lazy(() => import('./components/FeedMappingView').then((m) => ({ default: m.FeedMappingView })));
const ChartSettingsPage = lazy(() => import('./components/ChartSettingsPage').then((m) => ({ default: m.ChartSettingsPage })));
const SmcMtfModal = lazy(() => import('./components/SmcMtfModal').then((m) => ({ default: m.SmcMtfModal })));
const ChartSnapshotModal = lazy(() => import('./components/ChartSnapshotModal').then((m) => ({ default: m.ChartSnapshotModal })));
const ChartToolsBottomModal = lazy(() => import('./components/ChartToolsBottomModal').then((m) => ({ default: m.ChartToolsBottomModal })));
const TodayNewsModal = lazy(() => import('./components/TodayNewsModal').then((m) => ({ default: m.TodayNewsModal })));
import { DrawingModeToolbar } from './components/DrawingModeToolbar';
import { MagnetMode } from './utils/drawingToolsEngine';
import { areSmcSettingsEqual, describeSmcSettingsChange } from './utils/chartHistory';
import { ChartCaptureOptions } from './utils/chartCapture';
import { smcWorkerClient } from './services/smcWorkerClient';
import { calculateSmcMtf } from './services/smcMtfEngine';
import {
  collectActiveMaTimeframesFromList,
  resolveMaPeriodList,
} from './services/movingAverageEngine';
import {
  saveCandlesCache,
  loadCandlesCache,
  getCachedCandlesInstant,
  subscribeCandlesCacheUpdated,
  getTimeframeBucket,
  isCandlesMatchingGranularity,
  deduplicateCollidingBarsClient,
  hasRecentIntraSessionGap,
  isScheduledMarketClosure,
  isWeekendMarketBreak,
  markCandlesVerifiedClean,
} from './utils/cache';
import { marketPriceService } from './services/marketPriceService';
import { journalService, buildMetaTraderBacktestAccount, JournalLoadingState } from './services/journalService';
import { historyPreloader } from './services/historyPreloader';
import { newsPreloader } from './services/newsPreloader';
import { autoSignalService } from './services/autoSignalService';
import { mtAutoTradeService } from './services/mtAutoTradeService';
import { ChartCanvasSkeleton } from './components/SkeletonLoader';
import { vpsAutoTradeService } from './services/vpsAutoTradeService';
import { vpsStreamService } from './services/vpsStreamService';
import { notificationService } from './services/notificationService';
import { speechService } from './services/speechService';
import { idleScheduler, TaskPriority } from './utils/idleScheduler';
const MasterFxAiModal = lazy(() => import('./components/MasterFxAiModal').then((m) => ({ default: m.MasterFxAiModal })));
const AiSettingsPage = lazy(() => import('./components/AiSettingsPage').then((m) => ({ default: m.AiSettingsPage })));
import { ChatMessage } from './services/aiChatService';
import {
  AI_PLAN_STROKE_ID_PREFIX,
  applyAiDrawingMutations,
  buildAiChartPenStrokes,
  formatGranularityShortLabel,
  getDrawingToolMeta,
  RawAiChartDrawingCommand,
  splitCommandsByTimeframe,
  type AiCandleThemePalette,
} from './utils/aiChartDrawingEngine';
import {
  AiUiActionCursor,
  type AiUiActionTask,
} from './components/AiUiActionCursor';
import type { FeedMappingItem } from './types/feedMapping';
import { fetchIsolatedLiveBars, resolveFeedSymbolInfo } from './services/feedMappingService';
const OnboardingLandingPage = lazy(() => import('./components/OnboardingLandingPage').then((m) => ({ default: m.OnboardingLandingPage })));
import { AlertCircle, ChevronLeft, Megaphone, RefreshCw, Users, X } from 'lucide-react';
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  CommunityTabMode,
  CommunityUnreadSnapshot,
  communityUnreadTracker,
} from './services/ittyChatService';
import {
  isChartMtfIndicatorActive,
  migrateLegacySmcTimeframes,
} from './utils/chartTimeframeUtils';
import { updateDocumentSEO, TAB_SEO_CONFIGS } from './utils/seo';
const NotFoundPage = lazy(() => import('./components/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
const DonationView = lazy(() => import('./components/DonationView').then((m) => ({ default: m.DonationView })));
import { CloudflareCreditExhaustedPopup } from './components/CloudflareCreditExhaustedPopup';
import {
  fetchCloudflareUsage,
  isCloudflareCreditExhausted,
  CLOUDFLARE_USAGE_UPDATED_EVENT,
  CloudflareUsageData,
} from './services/cloudflareAnalyticsService';
import { loadAllTvChannels } from './data/tvChannelsData';
import { tvHealthService } from './services/tvHealthService';
import { BacktestQuickTradeBar } from './components/BacktestQuickTradeBar';
const BacktestModal = lazy(() => import('./components/BacktestModal').then((m) => ({ default: m.BacktestModal })));
import { BacktestChartOrderSheet } from './components/BacktestChartOrderSheet';
import { BacktestQuickOrderSheet, QuickOrderChartDraft } from './components/BacktestQuickOrderSheet';
import {
  CloseOrderConfirmPayload,
  CloseOrderConfirmSheet,
} from './components/CloseOrderConfirmSheet';
const MetaTraderSettingsPage = lazy(() => import('./components/MetaTraderSettingsPage').then((m) => ({ default: m.MetaTraderSettingsPage })));
const BrokerHmrModal = lazy(() => import('./components/BrokerHmrModal').then((m) => ({ default: m.BrokerHmrModal })));
import { evaluateBrokerHmrStatus } from './services/brokerHmrService';
import { BTN_PRIMARY_FINTECH } from './utils/buttonStyles';
import { ChartOrderDraft } from './components/BacktestChartOrderOverlay';
import {
  BacktestExecutionEvent,
  calculatePositionPnl,
  cancelPendingOrder,
  closeAllPositions,
  closeByOppositeOrder,
  closePositionPartial,
  depositFunds,
  evaluateOrdersAgainstBar,
  formatCurrencyCompact,
  getBacktestLivePrice,
  getUsdToIdrRate,
  loadBacktestAccount,
  modifyOrderSlTp,
  normalizeBacktestCurrency,
  placeMarketOrder,
  placePendingOrder,
  refreshLiveUsdIdrRate,
  resetBacktestAccount,
  roundCurrencyAmount,
  saveBacktestAccount,
  switchAccountCurrency,
  validateOrderMargin,
  withdrawFunds,
} from './services/backtestService';
import { formatPrice, getSymbolPipInfo } from './utils/formatters';

const STORAGE_KEY_SYMBOL = 'masterfx_symbol_id';
const STORAGE_KEY_SYMBOL_INFO = 'masterfx_last_symbol_info_v1';
const STORAGE_KEY_GRANULARITY = 'masterfx_granularity';
const STORAGE_KEY_SETTINGS = 'masterfx_settings';
const STORAGE_KEY_PWA_ONBOARDING_COMPLETED = 'masterfx_pwa_onboarding_completed';

function persistLastSymbol(symbol: SymbolInfo): void {
  if (typeof window === 'undefined' || !symbol?.id) return;
  try {
    localStorage.setItem(STORAGE_KEY_SYMBOL, symbol.id);
    localStorage.setItem(STORAGE_KEY_SYMBOL_INFO, JSON.stringify(symbol));
  } catch {
    // ignore storage errors
  }
}

function resolveInitialSavedSymbol(): SymbolInfo {
  const fallback = BIQUOTE_SYMBOLS.find((s) => s.id === DEFAULT_SYMBOL) || BIQUOTE_SYMBOLS[0];
  if (typeof window === 'undefined') return fallback;
  try {
    const savedSymbolId =
      localStorage.getItem(STORAGE_KEY_SYMBOL) ||
      localStorage.getItem('master_scalping_symbol_id');

    let savedSnapshot: SymbolInfo | null = null;
    try {
      const rawInfo = localStorage.getItem(STORAGE_KEY_SYMBOL_INFO);
      if (rawInfo) {
        const parsed = JSON.parse(rawInfo) as SymbolInfo;
        if (parsed && typeof parsed.id === 'string' && typeof parsed.code === 'string') {
          savedSnapshot = parsed;
        }
      }
    } catch {
      // ignore malformed snapshot
    }

    const targetId = (savedSymbolId || savedSnapshot?.id || '').trim();
    if (!targetId) return fallback;

    const savedTradingMode = journalService.getTradingMode();
    const hasSession = Boolean(journalService.getSession());
    const cachedBrokerRaw = journalService.getBrokerSymbols();
    const cachedBrokerInfos =
      cachedBrokerRaw.length > 0
        ? cachedBrokerRaw.map((item) => buildBrokerSymbolInfo(item))
        : [];

    if (
      cachedBrokerInfos.length > 0 &&
      (savedTradingMode === 'metatrader' || targetId.startsWith('bq_broker_'))
    ) {
      const exactBroker = cachedBrokerInfos.find((s) => s.id === targetId);
      if (exactBroker) return exactBroker;

      if (savedTradingMode === 'metatrader') {
        const matchedBroker = findAnySymbol(targetId, cachedBrokerInfos);
        if (matchedBroker && matchedBroker.isBrokerLive) return matchedBroker;
        if (hasSession) return cachedBrokerInfos[0];
      }
    }

    if (!targetId.startsWith('bq_broker_') && savedTradingMode === 'backtest') {
      const directBq = findSymbolById(targetId);
      if (directBq) return directBq;
    }

    if (savedSnapshot && savedSnapshot.id === targetId) {
      if (savedTradingMode === 'backtest' && savedSnapshot.isBrokerLive) {
        return findCanonicalSymbolForBroker(savedSnapshot.code) || fallback;
      }
      if (savedTradingMode === 'metatrader' && !savedSnapshot.isBrokerLive) {
        const matchedBroker = findAnySymbol(savedSnapshot.code, cachedBrokerInfos);
        if (matchedBroker && matchedBroker.isBrokerLive) return matchedBroker;
      }
      return savedSnapshot;
    }

    if (targetId.startsWith('bq_broker_')) {
      const rawBrokerCode = targetId.slice('bq_broker_'.length).trim();
      if (rawBrokerCode) {
        if (savedTradingMode === 'backtest') {
          return findCanonicalSymbolForBroker(rawBrokerCode) || fallback;
        }
        return buildBrokerSymbolInfo({ symbol: rawBrokerCode });
      }
    }

    const canonical = findCanonicalSymbolForBroker(targetId);
    if (canonical) return canonical;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

// Helper untuk mendeteksi apakah aplikasi dibuka di mode PWA (Standalone / Home Screen) vs Browser
export function checkIsPwaStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isRunningInHostBridgeIframe()) {
      const caps = getHostCapabilities();
      if (caps) return Boolean(caps.isStandalonePwa);
    }
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    const isUrlPwa =
      search.includes('source=pwa') ||
      search.includes('mode=standalone') ||
      search.includes('pwa=1') ||
      hash.includes('source=pwa') ||
      hash.includes('mode=standalone');
    const isStandaloneMQ = window.matchMedia('(display-mode: standalone)').matches;
    const isIosStandalone = (window.navigator as any)?.standalone === true;
    const isWindowControls = window.matchMedia('(display-mode: window-controls-overlay)').matches;
    return isStandaloneMQ || isIosStandalone || isWindowControls || isUrlPwa;
  } catch {
    return false;
  }
}

// Calculate 24-hour daily open price for consistent percentage change metrics across chart and pair list
function calculate24hOpen(candlesList: Candle[], symbol: SymbolInfo, currentPrice: number | null): number {
  const ticker = marketPriceService.getTicker(symbol.id);
  if (ticker && ticker.open24h > 0) {
    return ticker.open24h;
  }

  const refPrice = currentPrice || symbol.defaultPrice || 100;
  const defChange = symbol.defaultChange ?? 0;
  const fallbackOpen = refPrice / (1 + defChange / 100);

  if (candlesList && candlesList.length > 0) {
    const nowEpoch = Math.floor(Date.now() / 1000);
    const oneDayAgo = nowEpoch - 86400;

    // Find the candle corresponding to ~24h ago
    for (let i = candlesList.length - 1; i >= 0; i--) {
      if (candlesList[i].time <= oneDayAgo) {
        const foundOpen = candlesList[i].open;
        if (refPrice > 0 && Math.abs((refPrice - foundOpen) / refPrice) < 0.08) {
          return foundOpen;
        }
        break;
      }
    }
  }

  return fallbackOpen;
}

export default function App() {
  // Navigation State with URL sync: 'chart' | 'news' (contains Berita, Kalender, TV tabs) | 'journal' | 'messages' | '404'
  const [activeTab, setActiveTab] = useState<NavigationTab>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      if (p === '/' || p === '/chart' || p === '/index.html') return 'chart';
      if (
        p.includes('/news') ||
        p.includes('/berita') ||
        p.includes('/calendar') ||
        p.includes('/kalender') ||
        p.includes('/tv') ||
        p.includes('/live')
      ) {
        return 'news';
      }
      if (p.includes('/signals') || p.includes('/sinyal')) return 'signals';
      if (p.includes('/journal') || p.includes('/jurnal')) return 'journal';
      if (p.includes('/messages') || p.includes('/pesan')) return 'messages';
      if (p.includes('/account') || p.includes('/akun')) return 'account';
      if (p.includes('/donasi') || p.includes('/donation')) return 'donation';
      if (p.length > 1 && !p.startsWith('/api') && !p.startsWith('/assets') && !p.startsWith('/public') && !p.startsWith('/src')) {
        return '404';
      }
    }
    return 'chart';
  });
  const activeTabRef = useRef<NavigationTab>(activeTab);
  activeTabRef.current = activeTab;
  const pendingBrokerQuoteRef = useRef<{
    symbol: string;
    bid: number;
    ask: number;
    digits?: number;
    updatedAtMs: number;
  } | null>(null);
  const brokerQuoteFlushTimerRef = useRef<number | null>(null);
  const lastBrokerQuoteFlushAtRef = useRef<number>(0);
  const pendingLivePriceFlushRef = useRef<{
    price: number;
    prevPrice: number | null;
    symbolId: string;
  } | null>(null);
  const livePriceFlushTimerRef = useRef<number | null>(null);
  const lastLivePriceFlushAtRef = useRef<number>(0);
  const lastCandleCommitAtRef = useRef<number>(0);


  const [newsSubTab, setNewsSubTab] = useState<NewsHubSubTab>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      if (p.includes('/calendar') || p.includes('/kalender')) return 'calendar';
      if (p.includes('/tv') || p.includes('/live')) return 'tv';
    }
    return 'news';
  });

  const [currentSymbol, setCurrentSymbol] = useState<SymbolInfo>(() => resolveInitialSavedSymbol());

  const [granularity, setGranularity] = useState<number>(() => {
    try {
      const savedGranularity = localStorage.getItem(STORAGE_KEY_GRANULARITY) || localStorage.getItem('master_scalping_granularity');
      if (savedGranularity) {
        const parsed = parseInt(savedGranularity, 10);
        if (!isNaN(parsed) && TIMEFRAMES.some((t) => t.value === parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_GRANULARITY;
  });

  // Initial data initialization from local cache (stale-while-revalidate: instant display if any valid bars exist)
  const initialBootState = useRef<{ candles: Candle[]; ready: boolean }>(
    (() => {
      try {
        const initSym = currentSymbol;
        const initGran = granularity;

        const instantCached = getCachedCandlesInstant(initSym.id, initGran);
        if (instantCached && instantCached.length >= 10) {
          return { candles: instantCached, ready: true };
        }
      } catch {
        // ignore
      }
      return { candles: [], ready: false };
    })()
  ).current;
  const initialData = initialBootState.candles;

  const [candles, setCandles] = useState<Candle[]>(() => initialData);
  const [livePrice, setLivePrice] = useState<number | null>(() => {
    if (initialData && initialData.length > 0) {
      const last = initialData[initialData.length - 1];
      if (last && typeof last.close === 'number') return last.close;
    }
    return currentSymbol.defaultPrice ?? 100;
  });
  const [livePriceSymbolId, setLivePriceSymbolId] = useState<string>(() => currentSymbol.id);
  const livePriceSymbolIdRef = useRef<string>(currentSymbol.id);
  livePriceSymbolIdRef.current = livePriceSymbolId;
  const livePriceRef = useRef<number | null>(livePrice);
  livePriceRef.current = livePrice;
  const [prevPrice, setPrevPrice] = useState<number | null>(() => {
    if (initialData && initialData.length > 0) {
      const last = initialData[initialData.length - 1];
      if (last && typeof last.open === 'number') return last.open;
    }
    return (currentSymbol.defaultPrice ?? 100) * 0.999;
  });
  const [dayOpenPrice, setDayOpenPrice] = useState<number | null>(() => {
    const last = initialData && initialData.length > 0 ? initialData[initialData.length - 1] : null;
    const p = last?.close ?? (currentSymbol.defaultPrice ?? 100);
    return calculate24hOpen(initialData, currentSymbol, p);
  });
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connected');
  const [lastLiveTickAtMs, setLastLiveTickAtMs] = useState<number>(0);
  const lastLiveTickStateSyncRef = useRef<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);

  // Data readiness tracking: only display chart when authentic TradingView candles and history are completely ready
  const [isHistoryReady, setIsHistoryReady] = useState<boolean>(() => initialBootState.ready);
  const isHistoryReadyRef = useRef<boolean>(initialBootState.ready);
  isHistoryReadyRef.current = isHistoryReady;

  // Active history network fetching indicators
  const [isHistoryLoading, setIsHistoryLoading] = useState<boolean>(() => !initialBootState.ready);
  const [isLoadingMoreHistory, setIsLoadingMoreHistory] = useState<boolean>(false);
  const isLoadingMoreHistoryRef = useRef<boolean>(false);
  const loadMoreMetaRef = useRef<{
    key: string;
    boundaryEpoch: number;
    startedAt: number;
    safetyTimer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  const exhaustedHistoryBoundsRef = useRef<Map<string, number>>(new Map());

  const currentSymbolRef = useRef<SymbolInfo>(currentSymbol);
  currentSymbolRef.current = currentSymbol;
  const granularityRef = useRef<number>(granularity);
  granularityRef.current = granularity;
  const candlesRef = useRef<Candle[]>(candles);
  candlesRef.current = candles;
  const lastCacheSaveTimeRef = useRef<number>(0);
  const lastVpsBrokerTickAtMsRef = useRef<number>(0);
  const [vpsConnected, setVpsConnected] = useState<boolean>(() => vpsStreamService.isConnected());
  const vpsConnectedRef = useRef<boolean>(vpsConnected);
  vpsConnectedRef.current = vpsConnected;
  const [vpsBootPending, setVpsBootPending] = useState<boolean>(() => !vpsStreamService.isConnected());
  const vpsBootPendingRef = useRef<boolean>(vpsBootPending);
  vpsBootPendingRef.current = vpsBootPending;
  const smcSettingsRef = useRef<SmcMtfSettings | null>(null);

  // Replay bar state
  const [isReplayActive, setIsReplayActive] = useState<boolean>(false);
  const isReplayActiveRef = useRef<boolean>(isReplayActive);
  isReplayActiveRef.current = isReplayActive;

  const [isCutMode, setIsCutMode] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replayIndex, setReplayIndex] = useState<number>(() => Math.max(0, initialData.length - 1));
  const replayIndexRef = useRef<number>(replayIndex);
  replayIndexRef.current = replayIndex;
  const [replaySpeed, setReplaySpeed] = useState<number>(1000); // 1s per bar default

  // View & Modal States
  const [isPairPageOpen, setIsPairPageOpen] = useState<boolean>(false);
  const [isTimeframeModalOpen, setIsTimeframeModalOpen] = useState<boolean>(false);
  const [aiUiTask, setAiUiTask] = useState<AiUiActionTask | null>(null);
  const aiTfSeqRef = useRef<number>(0);
  const aiSequenceRunningRef = useRef<boolean>(false);
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState<boolean>(false);
  const [isTodayNewsModalOpen, setIsTodayNewsModalOpen] = useState<boolean>(false);
  const [isAiAnalysisOpen, setIsAiAnalysisOpen] = useState<boolean>(false);
  const [hasOpenedAi, setHasOpenedAi] = useState<boolean>(false);
  useEffect(() => {
    if (isAiAnalysisOpen) setHasOpenedAi(true);
  }, [isAiAnalysisOpen]);
  const [isMessagesComposerFocused, setIsMessagesComposerFocused] = useState<boolean>(false);
  const [isMessagesSettingsOpen, setIsMessagesSettingsOpen] = useState<boolean>(false);
  const [communityTabRequest, setCommunityTabRequest] = useState<{
    tab: CommunityTabMode;
    threadRootId?: string;
    nonce: number;
  } | null>(null);
  const [communityUnread, setCommunityUnread] = useState<CommunityUnreadSnapshot>(() =>
    communityUnreadTracker.getSnapshot()
  );
  const [dismissedCommunityToastKey, setDismissedCommunityToastKey] = useState<string | null>(null);
  const [focusedAutoSignal, setFocusedAutoSignal] = useState<AutoSignalItem | null>(null);
  const [signalJumpNonce, setSignalJumpNonce] = useState<number>(0);

  // Pen Drawing Tool State (shared between BottomBar, DrawingModeToolbar, and MasterFxChart canvas)
  const [isPenMode, setIsPenMode] = useState<boolean>(false);
  const [isPenToolbarOpen, setIsPenToolbarOpen] = useState<boolean>(false);
  const [activeDrawingToolId, setActiveDrawingToolId] = useState<string>('brush');
  const [magnetMode, setMagnetMode] = useState<MagnetMode>(() => {
    try {
      const saved = localStorage.getItem('masterfx_pen_magnet_mode');
      if (saved === 'weak' || saved === 'strong' || saved === 'off') return saved;
    } catch {}
    return 'off';
  });
  const [stayInDrawingMode, setStayInDrawingMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('masterfx_stay_in_drawing_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [hideIndicators, setHideIndicators] = useState<boolean>(false);
  const [hidePositionsAndOrders, setHidePositionsAndOrders] = useState<boolean>(false);

  const handleSetMagnetMode = useCallback((next: MagnetMode) => {
    setMagnetMode(next);
    try {
      localStorage.setItem('masterfx_pen_magnet_mode', next);
    } catch {}
  }, []);

  const handleToggleStayInDrawingMode = useCallback(() => {
    setStayInDrawingMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('masterfx_stay_in_drawing_mode', String(next));
      } catch {}
      return next;
    });
  }, []);

  const handleTogglePenMode = useCallback(() => {
    setIsPenToolbarOpen((prev) => !prev);
  }, []);

  // Pen Undo / Redo / Clear / Remove / Object Tree Actions (registered by MasterFxChart, triggered from BottomBar / Objek)
  const feedAddChartRunRef = useRef<number>(0);
  const penHistoryActionsRef = useRef<{
    undo: () => void;
    redo: () => void;
    clearAll: () => void;
    removeById: (id: string) => void;
    removeManyByIds?: (ids: string[]) => void;
    toggleHiddenById?: (id: string) => void;
    setHiddenByIds?: (ids: string[], hidden: boolean) => void;
    toggleLockById?: (id: string) => void;
    setLockByIds?: (ids: string[], locked: boolean) => void;
    assignGroupByIds?: (ids: string[], groupId: string | null) => void;
    setAllHidden?: (hidden: boolean) => void;
    reorderStrokes?: (orderedStrokeIdsBackToFront: string[]) => void;
    openSettingsById?: (id: string) => void;
    selectById?: (id: string | null) => void;
    duplicateById?: (id: string) => void;
    replaceAiPlanStrokes?: (targetSymbolId: string, aiStrokes: PenStroke[], options?: { animate?: boolean; onAnimationComplete?: () => void }) => void;
    applyAllPenStrokes?: (targetSymbolId: string, nextStrokes: PenStroke[], options?: { animateIds?: string[]; label?: string; onAnimationComplete?: () => void }) => void;
    clearAiPlanStrokes?: (targetSymbolId: string) => void;
    replayAiDrawAnimation?: (targetSymbolId?: string) => void;
    recordSmcHistory?: (
      before: SmcMtfSettings,
      after: SmcMtfSettings,
      label: string,
      originalLabel: string,
      mergeKey?: string
    ) => void;
    clearHistory?: () => void;
  } | null>(null);
  const [penHistoryState, setPenHistoryState] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    undoText?: string;
    originalUndoText?: string;
    redoText?: string;
    originalRedoText?: string;
    strokesCount: number;
    strokes: PenStroke[];
    selectedStrokeId?: string | null;
  }>({
    canUndo: false,
    canRedo: false,
    undoText: '',
    originalUndoText: '',
    redoText: '',
    originalRedoText: '',
    strokesCount: 0,
    strokes: [],
    selectedStrokeId: null,
  });

  const handleRegisterPenHistoryActions = useCallback(
    (actions: {
      undo: () => void;
      redo: () => void;
      clearAll: () => void;
      removeById: (id: string) => void;
      removeManyByIds?: (ids: string[]) => void;
      toggleHiddenById?: (id: string) => void;
      setHiddenByIds?: (ids: string[], hidden: boolean) => void;
      toggleLockById?: (id: string) => void;
      setLockByIds?: (ids: string[], locked: boolean) => void;
      assignGroupByIds?: (ids: string[], groupId: string | null) => void;
      setAllHidden?: (hidden: boolean) => void;
      reorderStrokes?: (orderedStrokeIdsBackToFront: string[]) => void;
      openSettingsById?: (id: string) => void;
      selectById?: (id: string | null) => void;
      duplicateById?: (id: string) => void;
      replaceAiPlanStrokes?: (targetSymbolId: string, aiStrokes: PenStroke[], options?: { animate?: boolean; onAnimationComplete?: () => void }) => void;
      applyAllPenStrokes?: (targetSymbolId: string, nextStrokes: PenStroke[], options?: { animateIds?: string[]; label?: string }) => void;
      clearAiPlanStrokes?: (targetSymbolId: string) => void;
      replayAiDrawAnimation?: (targetSymbolId?: string) => void;
      recordSmcHistory?: (
        before: SmcMtfSettings,
        after: SmcMtfSettings,
        label: string,
        originalLabel: string,
        mergeKey?: string
      ) => void;
      clearHistory?: () => void;
    }) => {
      penHistoryActionsRef.current = actions;
    },
    []
  );

  const handleUndoChart = useCallback(() => {
    penHistoryActionsRef.current?.undo();
  }, []);

  const handleRedoChart = useCallback(() => {
    penHistoryActionsRef.current?.redo();
  }, []);

  const handleClearPenChart = useCallback(() => {
    penHistoryActionsRef.current?.clearAll();
  }, []);

  const handleRemovePenStrokeById = useCallback((id: string) => {
    penHistoryActionsRef.current?.removeById(id);
  }, []);

  const handleRemoveManyPenStrokesByIds = useCallback((ids: string[]) => {
    penHistoryActionsRef.current?.removeManyByIds?.(ids);
  }, []);

  const handleTogglePenStrokeHiddenById = useCallback((id: string) => {
    penHistoryActionsRef.current?.toggleHiddenById?.(id);
  }, []);

  const handleSetPenStrokesHiddenByIds = useCallback((ids: string[], hidden: boolean) => {
    penHistoryActionsRef.current?.setHiddenByIds?.(ids, hidden);
  }, []);

  const handleTogglePenStrokeLockById = useCallback((id: string) => {
    penHistoryActionsRef.current?.toggleLockById?.(id);
  }, []);

  const handleSetPenStrokesLockByIds = useCallback((ids: string[], locked: boolean) => {
    penHistoryActionsRef.current?.setLockByIds?.(ids, locked);
  }, []);

  const handleAssignPenStrokesGroupByIds = useCallback((ids: string[], groupId: string | null) => {
    penHistoryActionsRef.current?.assignGroupByIds?.(ids, groupId);
  }, []);

  const handleSetAllPenHidden = useCallback((hidden: boolean) => {
    penHistoryActionsRef.current?.setAllHidden?.(hidden);
  }, []);

  const handleReorderPenStrokes = useCallback((orderedStrokeIdsBackToFront: string[]) => {
    penHistoryActionsRef.current?.reorderStrokes?.(orderedStrokeIdsBackToFront);
  }, []);

  const handleOpenPenStrokeSettingsById = useCallback((id: string) => {
    penHistoryActionsRef.current?.openSettingsById?.(id);
  }, []);

  const handleSelectPenStrokeById = useCallback((id: string | null) => {
    penHistoryActionsRef.current?.selectById?.(id);
  }, []);

  const handleDuplicatePenStrokeById = useCallback((id: string) => {
    penHistoryActionsRef.current?.duplicateById?.(id);
  }, []);

  const handleApplyAiChartDrawings = useCallback(
    (
      symbolId: string,
      strokes: PenStroke[],
      options?: { animate?: boolean; isFinalStroke?: boolean; onAnimationComplete?: () => void }
    ) => {
      setIsAiAnalysisOpen(false);
      setActiveTab('chart');
      if (penHistoryActionsRef.current?.replaceAiPlanStrokes) {
        penHistoryActionsRef.current.replaceAiPlanStrokes(symbolId, strokes, {
          animate: options?.animate !== false,
          isFinalStroke: options?.isFinalStroke,
          onAnimationComplete: options?.onAnimationComplete,
        });
        return;
      }
      try {
        const key = `masterfx_pen_doodles_${symbolId}`;
        const raw = localStorage.getItem(key);
        const existing: PenStroke[] = raw ? JSON.parse(raw) : [];
        const preserved = Array.isArray(existing)
          ? existing.filter(
              (s) => !(typeof s.id === 'string' && s.id.startsWith(AI_PLAN_STROKE_ID_PREFIX))
            )
          : [];
        localStorage.setItem(key, JSON.stringify([...preserved, ...strokes]));
      } catch {}
      options?.onAnimationComplete?.();
    },
    []
  );

  const handleApplyAllChartDrawings = useCallback(
    (
      symbolId: string,
      nextStrokes: PenStroke[],
      options?: { animateIds?: string[]; label?: string; isFinalStroke?: boolean; onAnimationComplete?: () => void }
    ) => {
      setIsAiAnalysisOpen(false);
      setActiveTab('chart');
      if (penHistoryActionsRef.current?.applyAllPenStrokes) {
        penHistoryActionsRef.current.applyAllPenStrokes(symbolId, nextStrokes, options);
        return;
      }
      try {
        const key = `masterfx_pen_doodles_${symbolId}`;
        if (nextStrokes.length === 0) {
          localStorage.removeItem(key);
        } else {
          localStorage.setItem(key, JSON.stringify(nextStrokes));
        }
      } catch {}
      options?.onAnimationComplete?.();
    },
    []
  );

  const handleReplayAiChartDrawings = useCallback((symbolId: string) => {
    setIsAiAnalysisOpen(false);
    setActiveTab('chart');
    window.setTimeout(() => {
      penHistoryActionsRef.current?.replayAiDrawAnimation?.(symbolId);
    }, 160);
  }, []);

  const handleClearAiExecutionPlan = useCallback((symbolId: string) => {
    if (penHistoryActionsRef.current?.clearAiPlanStrokes) {
      penHistoryActionsRef.current.clearAiPlanStrokes(symbolId);
      return;
    }
    try {
      const key = `masterfx_pen_doodles_${symbolId}`;
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const existing: PenStroke[] = JSON.parse(raw);
      if (!Array.isArray(existing)) return;
      const preserved = existing.filter(
        (s) => !(typeof s.id === 'string' && s.id.startsWith(AI_PLAN_STROKE_ID_PREFIX))
      );
      if (preserved.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(preserved));
      }
    } catch {}
  }, []);

  // Chart Tools Bottom Modal (Objek, Tipe Chart)
  const [chartToolSheetMode, setChartToolSheetMode] = useState<ChartToolSheetMode | null>(null);
  const [chartSettingsInitialTab, setChartSettingsInitialTab] = useState<ChartSettingsTabKey>('simbol');

  // Chart Fullscreen Toggle (App-level Immersive Layout without Browser Fullscreen API)
  const [isChartFullscreen, setIsChartFullscreen] = useState<boolean>(false);

  const handleToggleChartFullscreen = useCallback(() => {
    setIsChartFullscreen((prev) => !prev);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !isChartFullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsChartFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isChartFullscreen]);

  useEffect(() => {
    if (activeTab !== 'chart' && isChartFullscreen) {
      setIsChartFullscreen(false);
    }
  }, [activeTab, isChartFullscreen]);

  // Backtest / Account View State
  const [backtestAccount, setBacktestAccount] = useState<BacktestAccountState>(() => loadBacktestAccount());
  const [backtestModalView, setBacktestModalView] = useState<'overview' | 'deposit' | 'withdraw' | 'new_order' | 'settings'>('overview');
  const [chartOrderCloseConfirm, setChartOrderCloseConfirm] = useState<CloseOrderConfirmPayload | null>(null);
  const [backtestToast, setBacktestToast] = useState<{ text: string; tone: 'neutral' | 'profit' | 'loss' } | null>(null);
  const backtestToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    saveBacktestAccount(backtestAccount);
  }, [backtestAccount]);

  const showBacktestToast = useCallback((text: string, tone: 'neutral' | 'profit' | 'loss' = 'neutral') => {
    if (backtestToastTimerRef.current) {
      clearTimeout(backtestToastTimerRef.current);
    }
    setBacktestToast({ text, tone });
    backtestToastTimerRef.current = setTimeout(() => {
      setBacktestToast(null);
      backtestToastTimerRef.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (backtestToastTimerRef.current) {
        clearTimeout(backtestToastTimerRef.current);
      }
    };
  }, []);

  // Dual Mode (Backtest vs Akun MetaTrader) + Live Broker State
  const [tradingMode, setTradingMode] = useState<TradingAccountMode>(() => journalService.getTradingMode());
  const tradingModeRef = useRef<TradingAccountMode>(tradingMode);
  tradingModeRef.current = tradingMode;

  const [journalSession, setJournalSession] = useState<JournalAccountSession | null>(() => journalService.getSession());
  const [journalSummary, setJournalSummary] = useState<JournalAccountSummary | null>(() => journalService.getLatestSummary());
  const [journalOpenTrades, setJournalOpenTrades] = useState<JournalTrade[]>(() => journalService.getLatestOpenTrades());
  const [journalPendingOrders, setJournalPendingOrders] = useState<JournalPendingOrder[]>(() => journalService.getLatestPendingOrders());
  const [journalClosedTrades, setJournalClosedTrades] = useState<JournalTrade[]>(() => journalService.getLatestClosedTrades());
  const [brokerRawSymbols, setBrokerRawSymbols] = useState<JournalBrokerSymbol[]>(() => journalService.getBrokerSymbols());
  const [liveBrokerQuote, setLiveBrokerQuote] = useState<{
    symbol: string;
    bid: number;
    ask: number;
    digits?: number;
    updatedAtMs: number;
  } | null>(null);
  const [journalLoadingState, setJournalLoadingState] = useState<JournalLoadingState>(() => journalService.getLoadingState());
  const [isLoadingBrokerSymbols, setIsLoadingBrokerSymbols] = useState<boolean>(false);
  const [isMetaTraderConnectOpen, setIsMetaTraderConnectOpen] = useState<boolean>(false);
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState<boolean>(false);
  const [isBrokerHmrModalOpen, setIsBrokerHmrModalOpen] = useState<boolean>(false);
  const [hmrClockSec, setHmrClockSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [deepLinkArticleRequest, setDeepLinkArticleRequest] = useState<{
    id?: string;
    storyPath?: string;
    title?: string;
    nonce: number;
  } | null>(null);
  const [signalsDeepLinkRequest, setSignalsDeepLinkRequest] = useState<{
    view?: 'vps' | 'main';
    signalId?: string;
    nonce: number;
  } | null>(null);
  const [metaTraderConnectPurpose, setMetaTraderConnectPurpose] = useState<'journal' | 'trading'>('journal');
  const [isMetaTraderSyncing, setIsMetaTraderSyncing] = useState<boolean>(false);
  const lastHydratedAccountRef = useRef<string>('');
  const brokerSymbolsFetchSeqRef = useRef<number>(0);

  const brokerSymbolInfos = useMemo(
    () => brokerRawSymbols.map((item) => buildBrokerSymbolInfo(item)),
    [brokerRawSymbols]
  );

  const syncActiveBrokerBidAsk = useCallback(
    (incomingSymbol: string, bidRaw?: number | null, askRaw?: number | null, digits?: number) => {
      const bid = typeof bidRaw === 'number' ? bidRaw : Number(bidRaw ?? 0);
      const ask = typeof askRaw === 'number' ? askRaw : Number(askRaw ?? 0);
      if (!Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ask) || ask < bid) return;
      if ((ask - bid) / bid > 0.15) return;

      const curSym = currentSymbolRef.current;
      const cleanIncoming = String(incomingSymbol || '').trim();
      if (!cleanIncoming) return;
      const incomingUpper = cleanIncoming.toUpperCase();
      const targetCodeUpper = (curSym.brokerSymbol || curSym.code).toUpperCase();
      const curCanon = findCanonicalSymbolForBroker(curSym.code)?.code?.toUpperCase();
      const incomingCanon = findCanonicalSymbolForBroker(cleanIncoming)?.code?.toUpperCase();
      const isMatch =
        incomingUpper === targetCodeUpper ||
        incomingUpper === curSym.code.toUpperCase() ||
        Boolean(curCanon && incomingCanon && curCanon === incomingCanon);
      if (!isMatch) return;

      const nowMs = Date.now();
      const nextQuote = {
        symbol: cleanIncoming,
        bid,
        ask,
        digits,
        updatedAtMs: nowMs,
      };
      pendingBrokerQuoteRef.current = nextQuote;

      const commitBrokerQuote = () => {
        brokerQuoteFlushTimerRef.current = null;
        const latest = pendingBrokerQuoteRef.current;
        if (!latest) return;
        if (idleScheduler.getIsInteracting()) {
          brokerQuoteFlushTimerRef.current = window.setTimeout(commitBrokerQuote, 90);
          return;
        }
        lastBrokerQuoteFlushAtRef.current = Date.now();
        setLiveBrokerQuote((prev) => {
          if (
            prev &&
            prev.symbol.toUpperCase() === latest.symbol.toUpperCase() &&
            prev.bid === latest.bid &&
            prev.ask === latest.ask &&
            prev.digits === latest.digits
          ) {
            return prev;
          }
          return latest;
        });
      };

      const minIntervalMs = activeTabRef.current === 'chart' ? 60 : 1500;
      const elapsed = nowMs - lastBrokerQuoteFlushAtRef.current;
      if (!idleScheduler.getIsInteracting() && brokerQuoteFlushTimerRef.current === null && elapsed >= minIntervalMs) {
        commitBrokerQuote();
      } else if (brokerQuoteFlushTimerRef.current === null) {
        brokerQuoteFlushTimerRef.current = window.setTimeout(
          commitBrokerQuote,
          idleScheduler.getIsInteracting() ? 90 : Math.max(16, minIntervalMs - elapsed)
        );
      }
    },
    []
  );

  // Immediately flush buffered live price & quote when returning to the Chart tab
  useEffect(() => {
    if (activeTab !== 'chart') return;
    if (pendingBrokerQuoteRef.current) {
      const latest = pendingBrokerQuoteRef.current;
      setLiveBrokerQuote((prev) =>
        prev &&
        prev.symbol.toUpperCase() === latest.symbol.toUpperCase() &&
        prev.bid === latest.bid &&
        prev.ask === latest.ask &&
        prev.digits === latest.digits
          ? prev
          : latest
      );
    }
    if (pendingLivePriceFlushRef.current) {
      const p = pendingLivePriceFlushRef.current;
      pendingLivePriceFlushRef.current = null;
      if (p.prevPrice !== null && p.prevPrice !== p.price) {
        setPrevPrice(p.prevPrice);
      }
      setLivePrice(p.price);
      setLivePriceSymbolId(p.symbolId);
    }
  }, [activeTab]);

  const activeAvailableSymbols = useMemo(
    () =>
      tradingMode === 'metatrader'
        ? journalSession
          ? brokerSymbolInfos
          : []
        : BIQUOTE_SYMBOLS,
    [tradingMode, journalSession, brokerSymbolInfos]
  );
  const activeAvailableSymbolsRef = useRef(activeAvailableSymbols);
  activeAvailableSymbolsRef.current = activeAvailableSymbols;

  const refreshBrokerSymbols = useCallback(async (force = true) => {
    if (!journalService.getSession()) return;
    const seq = ++brokerSymbolsFetchSeqRef.current;
    setIsLoadingBrokerSymbols(true);
    try {
      await journalService.fetchBrokerSymbols(force);
    } finally {
      if (brokerSymbolsFetchSeqRef.current === seq) {
        setIsLoadingBrokerSymbols(false);
      }
    }
  }, []);

  useEffect(() => {
    if (brokerSymbolInfos.length > 0) {
      marketPriceService.registerBrokerSymbols(brokerSymbolInfos);
    }
  }, [brokerSymbolInfos]);

  useEffect(() => {
    autoSignalService.setTradingMode(tradingMode);
    autoSignalService.setAvailableSymbols(activeAvailableSymbols);
    autoSignalService.reconcileIndicatorSymbolsForTradingMode(tradingMode, activeAvailableSymbols);
    mtAutoTradeService.reconcileSignalScopeForTradingMode(tradingMode, activeAvailableSymbols);
  }, [activeAvailableSymbols, tradingMode]);

  useEffect(() => {
    autoSignalService.updateBackgroundPrimarySymbol(currentSymbol);
    marketPriceService.setActiveChartSymbol(currentSymbol.code);
    persistLastSymbol(currentSymbol);
  }, [currentSymbol]);

  useEffect(() => {
    const syncFromService = () => {
      const sess = journalService.getSession();
      const syms = journalService.getBrokerSymbols();
      setTradingMode(journalService.getTradingMode());
      setJournalSession(sess);
      setJournalSummary(journalService.getLatestSummary());
      setJournalOpenTrades(journalService.getLatestOpenTrades());
      setJournalPendingOrders(journalService.getLatestPendingOrders());
      setJournalClosedTrades(journalService.getLatestClosedTrades());
      setBrokerRawSymbols(syms);
      setJournalLoadingState(journalService.getLoadingState(sess?.accountNumber));

      if (!sess) {
        lastHydratedAccountRef.current = '';
        brokerSymbolsFetchSeqRef.current += 1;
        setIsLoadingBrokerSymbols(false);
        marketPriceService.clearBrokerLiveQuotes();
      } else {
        journalService.startLiveStream();
        if (lastHydratedAccountRef.current !== sess.accountNumber) {
          lastHydratedAccountRef.current = sess.accountNumber;
          const seq = ++brokerSymbolsFetchSeqRef.current;
          setIsLoadingBrokerSymbols(true);
          journalService
            .fetchBrokerSymbols(syms.length === 0)
            .catch(() => {})
            .finally(() => {
              if (brokerSymbolsFetchSeqRef.current === seq) {
                setIsLoadingBrokerSymbols(false);
              }
            });
          journalService.syncAll(false).catch(() => {});
        }
      }
    };

    syncFromService();
    return journalService.subscribeState(syncFromService);
  }, []);

  useEffect(() => {
    const unsubMt = mtAutoTradeService.onNotification((msg, tone) => {
      showBacktestToast(msg, tone);
    });
    const unsubVps = vpsAutoTradeService.onNotification((msg, tone) => {
      showBacktestToast(msg, tone);
    });
    return () => {
      unsubMt();
      unsubVps();
    };
  }, [showBacktestToast]);

  // Modern Multi-Step Onboarding Landing Page state (Welcome → Fitur → Keunggulan → Terakhir)
  // Aturan Khusus: Hanya di aplikasi PWA (Standalone / Home Screen) landingpage muncul sekali lalu tersimpan agar tidak muncul lagi.
  // Sedangkan di Browser reguler, tetap aktif / muncul seperti biasa.
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (isRunningInHostBridgeIframe()) return false;
    try {
      const isPwa = checkIsPwaStandalone();
      // Khusus jika sedang berjalan di Aplikasi PWA (Standalone / Home Screen App)
      if (isPwa) {
        const hasCompletedPwa =
          localStorage.getItem(STORAGE_KEY_PWA_ONBOARDING_COMPLETED) === 'true' ||
          localStorage.getItem('masterfx_pwa_launched_once') === 'true';

        if (hasCompletedPwa) {
          return false; // Di aplikasi PWA: sudah tersimpan, tidak muncul lagi
        }
        return true; // Di aplikasi PWA: baru pertama kali, muncul sekali
      }

      // Di Browser biasa: tetap aktif / muncul seperti biasa
      return true;
    } catch {
      return true;
    }
  });

  const [activeIframeServer, setActiveIframeServerState] = useState<MasterFxServerItem | null>(() =>
    isRunningInHostBridgeIframe() ? null : getActiveIframeServer()
  );
  const activeIframeServerRef = useRef<MasterFxServerItem | null>(activeIframeServer);
  activeIframeServerRef.current = activeIframeServer;

  const [preloadingIframeServer, setPreloadingIframeServerState] = useState<MasterFxServerItem | null>(() =>
    isRunningInHostBridgeIframe() ? null : getPreloadingIframeServer()
  );

  useEffect(() => {
    const hostPaused = Boolean(activeIframeServer);
    autoSignalService.setHostPaused(hostPaused);
    newsPreloader.setPaused(hostPaused || (activeTab !== 'news' && !isTodayNewsModalOpen));
    if (hostPaused) {
      historyPreloader.pause();
    }
  }, [activeIframeServer, activeTab, isTodayNewsModalOpen]);

  useEffect(() => {
    if (isRunningInHostBridgeIframe()) return;
    const unsubActive = subscribeActiveIframeServer(setActiveIframeServerState);
    const unsubPreload = subscribePreloadingIframeServer(setPreloadingIframeServerState);
    return () => {
      unsubActive();
      unsubPreload();
    };
  }, []);

  useEffect(() => {
    if (!isRunningInHostBridgeIframe()) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        notifyHostBridgeAppReady();
      });
    });
    const stopObstacleReporter = installChildRightEdgeObstacleReporter();
    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      stopObstacleReporter();
    };
  }, []);

  const pwa = usePWAInstall();

  const handleCompleteOnboarding = useCallback(() => {
    setIsOnboardingOpen(false);
    try {
      // Simpan flag khusus untuk aplikasi PWA sehingga tidak muncul lagi di PWA
      localStorage.setItem(STORAGE_KEY_PWA_ONBOARDING_COMPLETED, 'true');
      localStorage.setItem('masterfx_pwa_launched_once', 'true');
    } catch {
      // ignore
    }
    // After completing onboarding in browser, slide up PWA install modal automatically
    if (!checkIsPwaStandalone() && !sessionStorage.getItem('masterfx_pwa_modal_dismissed')) {
      setTimeout(() => {
        pwa.openModal();
      }, 600);
    }
  }, [pwa]);


  // Background TV Channels Health Check: deferred cleanly and paused while a server iframe covers host
  useEffect(() => {
    if (activeIframeServer) return;
    const timer = window.setTimeout(() => {
      idleScheduler.enqueue(
        'tv_health_background_scanner',
        TaskPriority.LOW,
        () => {
          if (activeIframeServerRef.current) return;
          loadAllTvChannels()
            .then((channels) => {
              tvHealthService.registerChannelsForBackgroundChecking(channels);
            })
            .catch(() => {});
        },
        'Background TV Channels Verifier'
      );
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [activeIframeServer]);

  // Keep focused chart signal synchronized if its live status or RR levels update
  useEffect(() => {
    if (!focusedAutoSignal) return;
    const focusedId = focusedAutoSignal.id;
    return autoSignalService.subscribe((snap) => {
      const latest = snap.signals.find((s) => s.id === focusedId);
      if (latest) {
        setFocusedAutoSignal((prev) => {
          if (!prev || prev.id !== latest.id) return prev;
          if (
            prev.status === latest.status &&
            prev.isClosed === latest.isClosed &&
            prev.closedAtSec === latest.closedAtSec &&
            prev.rrRatio === latest.rrRatio &&
            prev.slPrice === latest.slPrice &&
            prev.tp1Price === latest.tp1Price &&
            prev.tp2Price === latest.tp2Price &&
            prev.tp3Price === latest.tp3Price &&
            prev.slEnabled === latest.slEnabled &&
            prev.tp1Enabled === latest.tp1Enabled &&
            prev.tp2Enabled === latest.tp2Enabled &&
            prev.tp3Enabled === latest.tp3Enabled &&
            prev.resultPips === latest.resultPips &&
            prev.configSnapshot?.configHash === latest.configSnapshot?.configHash
          ) {
            return prev;
          }
          return latest;
        });
      }
      // Keep explicitly opened chart signals (including MetaTrader robot orders `mt_robot_*`
      // and historical entries not present in the scanner snapshot) visible until the user
      // explicitly closes the chart overlay or opens another signal.
    });
  }, [focusedAutoSignal?.id]);

  const handleSelectTab = useCallback((tab: NavigationTab) => {
    setIsIndicatorMenuOpen(false);
    setIsAiAnalysisOpen(false);
    setIsMetaTraderConnectOpen(false);
    // Note: Do NOT stop speechService here. Mentor Trading MasterFX remains active in background!
    if (tab === 'calendar' || tab === 'tv') {
      startTransition(() => {
        setNewsSubTab(tab);
        setActiveTab('news');
      });
      return;
    }
    if (tab === 'account') {
      setBacktestModalView('overview');
    }
    startTransition(() => {
      setActiveTab(tab);
    });
  }, []);

  const navigateDeepLink = useCallback(
    (rawLink: string) => {
      if (!rawLink) return;
      try {
        const parsed = new URL(rawLink, window.location.origin);
        const tabParam = (parsed.searchParams.get('tab') || '').toLowerCase();
        const symbolParam = parsed.searchParams.get('symbol') || '';
        const articleId = parsed.searchParams.get('articleId') || '';
        const storyPath = parsed.searchParams.get('storyPath') || '';
        const signalId = parsed.searchParams.get('signalId') || '';
        const viewParam = parsed.searchParams.get('view') || '';

        if (symbolParam) {
          const matchedSym = activeAvailableSymbols.find(
            (s) => s.code.toUpperCase() === symbolParam.toUpperCase() || s.id === symbolParam
          );
          if (matchedSym) {
            setCurrentSymbol(matchedSym);
            persistLastSymbol(matchedSym);
          }
        }

        if (tabParam === 'news') {
          setNewsSubTab('news');
          setActiveTab('news');
          if (articleId || storyPath) {
            setDeepLinkArticleRequest({
              id: articleId || undefined,
              storyPath: storyPath || undefined,
              nonce: Date.now(),
            });
          }
          return;
        }
        if (tabParam === 'calendar') {
          setNewsSubTab('calendar');
          setActiveTab('news');
          return;
        }
        if (tabParam === 'tv') {
          setNewsSubTab('tv');
          setActiveTab('news');
          return;
        }
        if (tabParam === 'feed') {
          setActiveTab('feed');
          return;
        }
        if (tabParam === 'signals' || tabParam === 'vps') {
          setActiveTab('signals');
          setSignalsDeepLinkRequest({
            view: viewParam === 'vps' || tabParam === 'vps' ? 'vps' : 'main',
            signalId: signalId || undefined,
            nonce: Date.now(),
          });
          return;
        }
        if (tabParam === 'journal') {
          setActiveTab('journal');
          return;
        }
        if (tabParam === 'messages' || tabParam === 'community') {
          const subtabParam = (parsed.searchParams.get('subtab') || '').toLowerCase();
          const roomParam = parsed.searchParams.get('room') || '';
          const threadRootParam =
            parsed.searchParams.get('threadRootId') || parsed.searchParams.get('msgId') || '';
          if (subtabParam === 'announcements' || roomParam === ANNOUNCEMENTS_CHANNEL_ID) {
            setCommunityTabRequest({
              tab: 'announcements',
              ...(threadRootParam ? { threadRootId: threadRootParam } : {}),
              nonce: Date.now(),
            });
          } else if (subtabParam === 'public') {
            setCommunityTabRequest({ tab: 'public', nonce: Date.now() });
          }
          setActiveTab('messages');
          return;
        }
        if (tabParam === 'account') {
          setActiveTab('account');
          return;
        }
        if (tabParam === 'donasi' || tabParam === 'donation') {
          setActiveTab('donation');
          return;
        }
      } catch {
        // ignore invalid deep link
      }
    },
    [activeAvailableSymbols]
  );

  // Subscribe to Community unread count & latest message preview for badge + floating notification banner
  useEffect(() => {
    return communityUnreadTracker.subscribe(setCommunityUnread);
  }, []);

  // Initialize 24/7 Background Push Notification Service & Service Worker deep-links
  useEffect(() => {
    notificationService.init();
    const unsubDeep = notificationService.onDeepLink((link) => {
      navigateDeepLink(link);
    });
    // Handle initial launch query string deep-link (e.g. from closed Android PWA notification click)
    if (typeof window !== 'undefined' && window.location.search) {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('tab') || qs.get('articleId') || qs.get('signalId') || qs.get('eventId')) {
        navigateDeepLink(window.location.pathname + window.location.search);
      }
    }
    return () => {
      unsubDeep();
    };
  }, [navigateDeepLink]);

  // Cloudflare Worker credit monitor: shows persistent top popup when remaining credit reaches 0
  const [cfUsageState, setCfUsageState] = useState<CloudflareUsageData | null>(null);
  const [isRefreshingCfUsage, setIsRefreshingCfUsage] = useState(false);

  const refreshCfUsageState = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setIsRefreshingCfUsage(true);
    }
    try {
      const data = await fetchCloudflareUsage(forceRefresh);
      setCfUsageState(data);
    } catch {
      // Keep last known credit state on transient fetch error
    } finally {
      if (forceRefresh) {
        setIsRefreshingCfUsage(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshCfUsageState(false);

    const intervalId = window.setInterval(() => {
      void refreshCfUsageState(false);
    }, 60_000);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshCfUsageState(false);
      }
    };

    const handleUsageUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<CloudflareUsageData>)?.detail;
      if (detail && typeof detail === 'object') {
        setCfUsageState(detail);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener(CLOUDFLARE_USAGE_UPDATED_EVENT, handleUsageUpdated);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener(CLOUDFLARE_USAGE_UPDATED_EVENT, handleUsageUpdated);
    };
  }, [refreshCfUsageState]);

  // Dynamic SEO metadata synchronization for active tab (deferred so tab switch frame stays instant)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const effectiveSeoKey = activeTab === 'news' ? newsSubTab : activeTab;
      const config = TAB_SEO_CONFIGS[effectiveSeoKey] || TAB_SEO_CONFIGS.chart;
      const isRoot = typeof window !== 'undefined' && (window.location.pathname === '/' || window.location.pathname === '/index.html');
      const dynamicCanonical = (activeTab === 'chart' && isRoot) ? '/' : (config.canonicalPath || '/');
      updateDocumentSEO({
        ...config,
        canonicalPath: dynamicCanonical,
      });

      if (typeof window !== 'undefined' && window.history && window.history.replaceState) {
        const currentPath = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
        if (activeTab === 'chart' && (currentPath === '/' || currentPath === '/index.html')) {
          // preserve root path
        } else {
          const targetPath = config.canonicalPath || '/chart';
          if (currentPath !== targetPath && !currentPath.startsWith('/api')) {
            window.history.replaceState(null, '', targetPath);
          }
        }
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeTab, newsSubTab]);

  // Browser history popstate handler
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      if (p === '/' || p === '/chart' || p === '/index.html') setActiveTab('chart');
      else if (p.includes('/news') || p.includes('/berita')) {
        setNewsSubTab('news');
        setActiveTab('news');
      } else if (p.includes('/calendar') || p.includes('/kalender')) {
        setNewsSubTab('calendar');
        setActiveTab('news');
      } else if (p.includes('/tv') || p.includes('/live')) {
        setNewsSubTab('tv');
        setActiveTab('news');
      } else if (p.includes('/feed')) setActiveTab('feed');
      else if (p.includes('/signals') || p.includes('/sinyal')) setActiveTab('signals');
      else if (p.includes('/journal') || p.includes('/jurnal')) setActiveTab('journal');
      else if (p.includes('/messages') || p.includes('/pesan')) setActiveTab('messages');
      else if (p.includes('/account') || p.includes('/akun')) setActiveTab('account');
      else if (p.includes('/donasi') || p.includes('/donation')) setActiveTab('donation');
      else if (p.length > 1 && !p.startsWith('/api') && !p.startsWith('/assets') && !p.startsWith('/public') && !p.startsWith('/src')) {
        setActiveTab('404');
      } else {
        setActiveTab('chart');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Scale Controls state (A: Auto-scale, L: Log-scale)
  const [isAutoScale, setIsAutoScale] = useState<boolean>(true);
  const [isLogScale, setIsLogScale] = useState<boolean>(false);
  const handleToggleAutoScale = useCallback(() => setIsAutoScale((prev) => !prev), []);
  const handleToggleLogScale = useCallback(() => setIsLogScale((prev) => !prev), []);

  // Chart Snapshot / Download Image Modal State
  const [isSnapshotModalOpen, setIsSnapshotModalOpen] = useState<boolean>(false);
  const chartCaptureFnRef = useRef<((options?: ChartCaptureOptions) => HTMLCanvasElement | null) | null>(null);

  const handleRegisterCapture = useCallback((fn: (options?: ChartCaptureOptions) => HTMLCanvasElement | null) => {
    chartCaptureFnRef.current = fn;
  }, []);

  const handleGenerateSnapshotCanvas = useCallback((options: ChartCaptureOptions) => {
    if (chartCaptureFnRef.current) {
      return chartCaptureFnRef.current(options);
    }
    return null;
  }, []);

  // Keyboard shortcut listener for quick chart snapshot (Alt+S or Ctrl+Shift+S)
  useEffect(() => {
    const handleSnapshotShortcut = (e: KeyboardEvent) => {
      if (
        (e.altKey && e.key.toLowerCase() === 's') ||
        (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's')
      ) {
        e.preventDefault();
        setIsSnapshotModalOpen(true);
      }
    };
    window.addEventListener('keydown', handleSnapshotShortcut);
    return () => window.removeEventListener('keydown', handleSnapshotShortcut);
  }, []);

  // Professional Full-Screen Chart Settings Menu State & Persistence
  const [isChartSettingsOpen, setIsChartSettingsOpen] = useState<boolean>(false);
  const [chartSettings, setChartSettings] = useState<ChartSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS) || localStorage.getItem('master_scalping_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.bullBearOpacity !== 'number' || isNaN(parsed.bullBearOpacity)) {
          parsed.bullBearOpacity = 4;
        } else if ((!parsed._version || parsed._version < 3) && parsed.bullBearOpacity > 20) {
          parsed.bullBearOpacity = 4;
        } else {
          parsed.bullBearOpacity = Math.max(1, Math.min(100, parsed.bullBearOpacity));
        }
        const merged = { ...DEFAULT_CHART_SETTINGS, ...parsed };
        if (!parsed._version || parsed._version < 7) {
          const isDarkSaved = parsed.theme === 'dark' || parsed.theme === 'black';
          const bgLower = typeof parsed.backgroundColor === 'string' ? parsed.backgroundColor.toLowerCase() : '';
          const gridLower = typeof parsed.gridColor === 'string' ? parsed.gridColor.toLowerCase() : '';
          const bullLower = typeof parsed.bullishBodyColor === 'string' ? parsed.bullishBodyColor.toLowerCase() : '';

          if (!isDarkSaved) {
            merged.theme = 'light';
            merged.backgroundColor = '#ffffff';
            if (
              !gridLower ||
              gridLower === '#e5ded1' ||
              gridLower === '#ded6c5' ||
              gridLower === '#eae5db' ||
              gridLower === '#e2e8f0' ||
              gridLower === '#e5e7eb' ||
              gridLower === '#f0f3fa'
            ) {
              merged.gridColor = '#f0f0f0';
            }
            if (!parsed.crosshairColor || parsed.crosshairColor === '#2b2926' || parsed.crosshairColor === '#9598a1') {
              merged.crosshairColor = '#8a8a8a';
            }
            if (!parsed.prevCloseLineColor || parsed.prevCloseLineColor === '#716d66' || parsed.prevCloseLineColor === '#787b86') {
              merged.prevCloseLineColor = '#737373';
            }
            if (bullLower && (bullLower === bgLower || bullLower === '#faf7ef')) {
              merged.bullishBodyColor = '#089981';
            }
            merged.showBullBearBg = false;
            merged.gridStyle = 'solid';
          } else if (parsed.theme === 'dark') {
            if (
              !bgLower ||
              bgLower === '#0b0f17' ||
              bgLower === '#0f0e0d' ||
              bgLower === '#121110'
            ) {
              merged.backgroundColor = '#131722';
            }
            if (!gridLower || gridLower === '#26221e' || gridLower === '#302b26') {
              merged.gridColor = '#242834';
            }
            if (parsed.bullishBodyColor === '#00e676' || !parsed.bullishBodyColor) {
              merged.bullishBodyColor = '#089981';
            }
            if (parsed.bearishBodyColor === '#ff1744' || !parsed.bearishBodyColor) {
              merged.bearishBodyColor = '#f23645';
            }
            merged.showBullBearBg = false;
            merged.gridStyle = 'solid';
          }
          if (!merged.spreadLineColor || merged.spreadLineColor === '#2962ff') {
            merged.spreadLineColor = '#ea580c';
          }
          if (!merged.economicEventLineColor || merged.economicEventLineColor === '#2962ff') {
            merged.economicEventLineColor = '#ea580c';
          }
          merged.bullishBodyColor = merged.bullishBodyColor || '#089981';
          merged.bearishBodyColor = merged.bearishBodyColor || '#f23645';
          merged.bullishBorderColor = merged.bullishBodyColor || '#089981';
          merged.bearishBorderColor = merged.bearishBodyColor || '#f23645';
          merged.bullishWickColor = merged.bullishBodyColor || '#089981';
          merged.bearishWickColor = merged.bearishBodyColor || '#f23645';
          merged.lastPriceLineColor = merged.bullishBodyColor || '#089981';
          merged._version = 7;
          try {
            localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        return merged;
      }
    } catch {
      // ignore
    }
    return DEFAULT_CHART_SETTINGS;
  });

  // Global Theme Synchronization across entire application
  const isDark = chartSettings.theme === 'dark' || chartSettings.theme === 'black';

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      root.classList.remove('light');
      root.setAttribute('data-theme', chartSettings.theme === 'black' ? 'black' : 'dark');
      root.style.colorScheme = 'dark';
      document.body.style.backgroundColor = chartSettings.theme === 'black' ? '#000000' : '#131722';
      document.body.style.color = '#e5e5e5';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', chartSettings.theme === 'black' ? '#000000' : '#131722');
      }
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
      root.style.colorScheme = 'light';
      document.body.style.backgroundColor = '#ffffff';
      document.body.style.color = '#131722';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', '#ffffff');
      }
    }
  }, [isDark, chartSettings.theme]);

  const handleUpdateChartSettings = useCallback((newSettings: Partial<ChartSettings>) => {
    setChartSettings((prev) => {
      const updated = { ...prev, ...newSettings };
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);

  const handleResetChartSettings = useCallback(() => {
    setChartSettings(DEFAULT_CHART_SETTINGS);
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(DEFAULT_CHART_SETTINGS));
    } catch {
      // ignore
    }
  }, []);

  // Smart Money Concepts (SMC) Multi-Timeframe Indicator Settings State
  const [smcSettings, setSmcSettings] = useState<SmcMtfSettings>(() => {
    try {
      const saved = localStorage.getItem('smc_mtf_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        const merged = { ...DEFAULT_SMC_MTF_SETTINGS, ...parsed };
        merged.enabled = parsed.enabled !== undefined ? parsed.enabled : true;
        merged.showFib2Input = parsed.showFib2Input !== undefined ? parsed.showFib2Input : false;
        merged.fibTF2Input = parsed.fibTF2Input || DEFAULT_SMC_MTF_SETTINGS.fibTF2Input;
        merged.fibTFInput = parsed.fibTFInput || DEFAULT_SMC_MTF_SETTINGS.fibTFInput;
        merged.fibLineWidth = parsed.fibLineWidth || DEFAULT_SMC_MTF_SETTINGS.fibLineWidth || 1;

        if (!parsed._version || parsed._version < 5) {
          merged.zoneCountBullish = merged.zoneCountBullish ?? 1;
          merged.zoneCountBearish = merged.zoneCountBearish ?? 1;
          merged.displayLimitBuy = merged.displayLimitBuy ?? 1;
          merged.displayLimitSell = merged.displayLimitSell ?? 1;
          merged.max_bullish_fvg = merged.max_bullish_fvg ?? 1;
          merged.max_bearish_fvg = merged.max_bearish_fvg ?? 1;
          merged.maxBullishCountTL = merged.maxBullishCountTL ?? 1;
          merged.maxBearishCountTL = merged.maxBearishCountTL ?? 1;
          merged.showFib0Input = parsed.showFib0Input ?? true;
          merged.showFib50Input = parsed.showFib50Input ?? true;
          merged.showFib618Input = parsed.showFib618Input ?? true;
          merged.showFib705Input = parsed.showFib705Input ?? true;
          merged.showFib786Input = parsed.showFib786Input ?? parsed.showFib79Input ?? true;
          merged.showFib100Input = parsed.showFib100Input ?? true;
          delete (merged as any).showFibTargetInput;
          delete (merged as any).showFibTgt50Input;
          delete (merged as any).showFib79Input;

          // Migrate lookback / length for indicators from 17 (or 5) to 10
          if (!parsed.swingLength || parsed.swingLength === 17) {
            merged.swingLength = 10;
          }
          if (!parsed.swingLenInput || parsed.swingLenInput === 17) {
            merged.swingLenInput = 10;
          }
          if (!parsed.liquidityswingLength || parsed.liquidityswingLength === 5) {
            merged.liquidityswingLength = 10;
          }

          merged._version = 5;
        }

        if (!parsed._version || parsed._version < 7) {
          merged._version = 7;
        }

        if (!parsed._version || parsed._version < 8) {
          merged.fibTF1Color = parsed.fibTF1Color || parsed.fibColorInput || '#0284c7';
          merged.fibTF2Color = parsed.fibTF2Color || '#eb440f';
          merged._version = 8;
        }

        if (!parsed._version || parsed._version < 9) {
          merged.bullOrderBlockColor = parsed.bullOrderBlockColor || '#089981';
          merged.bearOrderBlockColor = parsed.bearOrderBlockColor || '#f23645';
          merged.bullOrderBlockColorTF2 = parsed.bullOrderBlockColorTF2 || '#2563eb';
          merged.bearOrderBlockColorTF2 = parsed.bearOrderBlockColorTF2 || '#ea580c';

          merged.highLineColorHTF = parsed.highLineColorHTF || '#089981';
          merged.lowLineColorHTF = parsed.lowLineColorHTF || '#f23645';
          merged.highLineColorTF2 = parsed.highLineColorTF2 || '#0284c7';
          merged.lowLineColorTF2 = parsed.lowLineColorTF2 || '#ea580c';

          merged.i_mtfbullishfvgcolor = parsed.i_mtfbullishfvgcolor || '#089981';
          merged.i_mtfbearishfvgcolor = parsed.i_mtfbearishfvgcolor || '#f23645';
          merged.i_mtfbullishfvgcolorTF2 = parsed.i_mtfbullishfvgcolorTF2 || '#2563eb';
          merged.i_mtfbearishfvgcolorTF2 = parsed.i_mtfbearishfvgcolorTF2 || '#ea580c';
          merged.i_midPointColorTF2 = parsed.i_midPointColorTF2 || '#2563eb';

          merged._version = 9;
        }

        if (!parsed._version || parsed._version < 10) {
          merged.i_midPointColor = merged.i_mtfbullishfvgcolor || '#089981';
          merged.i_midPointColorTF2 = merged.i_mtfbullishfvgcolorTF2 || '#2563eb';
          merged._version = 10;
        }

        if (!parsed._version || parsed._version < 11) {
          merged._version = 11;
        }

        if (!parsed._version || parsed._version < 12) {
          merged.obBodyLineStyle = parsed.obBodyLineStyle || 'DOTTED';
          merged.liquidityLineStyle = parsed.liquidityLineStyle || 'SOLID';
          merged.LineStyle1TL = parsed.LineStyle1TL || 'SOLID';
          merged.fibLineStyle = parsed.fibLineStyle || 'DASHED';
          merged._version = 12;
        }

        if (!parsed._version || parsed._version < 13) {
          merged.fibLineStyle = 'SOLID';
          merged._version = 13;
        }

        if (!parsed._version || parsed._version < 14) {
          merged._version = 14;
        }

        if (!parsed._version || parsed._version < 15) {
          merged.combineOBs = parsed.combineOBs !== undefined ? parsed.combineOBs : false;
          merged.combineLiquidity = parsed.combineLiquidity !== undefined ? parsed.combineLiquidity : false;
          merged.combineFVG = parsed.combineFVG !== undefined ? parsed.combineFVG : false;
          merged.combineTrendlines = parsed.combineTrendlines !== undefined ? parsed.combineTrendlines : false;
          merged.combineFibonacci = parsed.combineFibonacci !== undefined ? parsed.combineFibonacci : false;
          merged._version = 15;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 16) {
          merged._version = 16;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 17) {
          // Liquidity settings exact alignment
          merged.showLiquidity = true;
          merged.currentTF = true;
          merged.htfTF = '15';
          merged.secondTFEnabled = true;
          merged.secondHTF = '60';
          merged.highLineColorHTF = '#089981';
          merged.lowLineColorHTF = '#f23645';
          merged.highLineColorTF2 = '#0284c7';
          merged.lowLineColorTF2 = '#ea580c';
          merged._candleType = 'Close';
          merged.mitiOptions = 'Remove';

          merged._version = 17;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 18) {
          // Trendline Duo MTF settings
          merged.tlTF1Enabled = parsed.tlTF1Enabled !== undefined ? parsed.tlTF1Enabled : true;
          merged.tlTF = parsed.tlTF || '';
          merged.tlTF2Enabled = parsed.tlTF2Enabled !== undefined ? parsed.tlTF2Enabled : true;
          merged.tlTF2 = parsed.tlTF2 || '60';
          merged.upCssTL = parsed.upCssTL || '#089981';
          merged.dnCssTL = parsed.dnCssTL || '#f23645';
          merged.upCssTL2 = parsed.upCssTL2 || '#2563eb';
          merged.dnCssTL2 = parsed.dnCssTL2 || '#ea580c';

          merged._version = 18;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 19) {
          merged._version = 19;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 24) {
          merged._version = 24;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 25) {
          merged._version = 25;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 28) {
          delete (merged as any).externalLength;
          delete (merged as any).externalBullColor;
          delete (merged as any).externalBearColor;
          delete (merged as any).externalBullColorTF2;
          delete (merged as any).externalBearColorTF2;
          merged.showSessions = parsed.showSessions !== undefined ? parsed.showSessions : true;
          merged._version = 29;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 30) {
          // Duo MTF Mapping exact alignment
          // 2. Liquidity: M5 / M15
          merged.showLiquidity = true;
          merged.currentTF = true;
          merged.htfTF = '5';
          merged.secondTFEnabled = true;
          merged.secondHTF = '15';

          // 3. Order Block: M5 / M15
          merged.showOBs = true;
          merged.timeframe1Enabled = true;
          merged.timeframe1 = '5';
          merged.timeframe2Enabled = true;
          merged.timeframe2 = '15';

          // 4. FVG: M5 / M15
          merged.show_fvg = true;
          merged.i_tf = '5';
          merged.show_fvg2 = true;
          merged.second_fvg_tf = '15';

          // 6. Fibonacci OTE: M15 / H1
          merged.showFibInput = true;
          merged.fibTFInput = '15';
          merged.showFib2Input = true;
          merged.fibTF2Input = '60';

          // 7. Trendline: M15 / H1
          merged.showTrendlines = true;
          merged.tlTF1Enabled = true;
          merged.tlTF = '15';
          merged.tlTF2Enabled = true;
          merged.tlTF2 = '60';

          merged._version = 30;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }

        if (!parsed._version || parsed._version < 31) {
          merged._version = 31;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 32) {
          merged.combineOBs = false;
          merged.combineLiquidity = false;
          merged.combineFVG = false;
          merged.combineTrendlines = false;
          merged.combineFibonacci = false;
          merged._version = 32;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 33) {
          merged._version = 33;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 34) {
          merged.obFontSizeTF1 = parsed.obFontSizeTF1 ?? 8;
          merged.obFontSizeTF2 = parsed.obFontSizeTF2 ?? 8;
          merged.liqFontSizeTF1 = parsed.liqFontSizeTF1 ?? 8;
          merged.liqFontSizeTF2 = parsed.liqFontSizeTF2 ?? 8;
          merged.fvgFontSizeTF1 = parsed.fvgFontSizeTF1 ?? 8;
          merged.fvgFontSizeTF2 = parsed.fvgFontSizeTF2 ?? 8;
          merged.tlFontSizeTF1 = parsed.tlFontSizeTF1 ?? 8;
          merged.tlFontSizeTF2 = parsed.tlFontSizeTF2 ?? 8;
          merged.fibFontSizeTF1 = parsed.fibFontSizeTF1 ?? 8;
          merged.fibFontSizeTF2 = parsed.fibFontSizeTF2 ?? 8;
          merged._version = 34;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 35) {
          // Upgrade legacy Session Detector to full ICT Killzones v6 specification
          delete (merged as any).showUpcomingSessions;
          delete (merged as any).show_sesTokyo;
          delete (merged as any).sesTokyo_ses;
          delete (merged as any).sesTokyo_color;
          delete (merged as any).sesTokyo_text;
          delete (merged as any).show_seslondon;
          delete (merged as any).seslondon_ses;
          delete (merged as any).seslondon_color;
          delete (merged as any).seslondon_text;
          delete (merged as any).show_sesNewyork;
          delete (merged as any).sesNewyork_ses;
          delete (merged as any).sesNewyork_color;
          delete (merged as any).sesNewyork_text;
          delete (merged as any).show_sesNYSE;
          delete (merged as any).sesNYSE_ses;
          delete (merged as any).sesNYSE_color;
          delete (merged as any).sesNYSE_text;
          delete (merged as any).sessionBoxOpacity;
          delete (merged as any).sessionFontSize;

          Object.assign(merged, {
            kz_show_boxes: DEFAULT_SMC_MTF_SETTINGS.kz_show_boxes,
            kz_max_days: DEFAULT_SMC_MTF_SETTINGS.kz_max_days,
            kz_box_opacity: DEFAULT_SMC_MTF_SETTINGS.kz_box_opacity,
            kz1_enabled: DEFAULT_SMC_MTF_SETTINGS.kz1_enabled,
            kz1_color: DEFAULT_SMC_MTF_SETTINGS.kz1_color,
            kz1_txt: DEFAULT_SMC_MTF_SETTINGS.kz1_txt,
            kz1_session: DEFAULT_SMC_MTF_SETTINGS.kz1_session,
            kz2_enabled: DEFAULT_SMC_MTF_SETTINGS.kz2_enabled,
            kz2_color: DEFAULT_SMC_MTF_SETTINGS.kz2_color,
            kz2_txt: DEFAULT_SMC_MTF_SETTINGS.kz2_txt,
            kz2_session: DEFAULT_SMC_MTF_SETTINGS.kz2_session,
            kz3_enabled: DEFAULT_SMC_MTF_SETTINGS.kz3_enabled,
            kz3_color: DEFAULT_SMC_MTF_SETTINGS.kz3_color,
            kz3_txt: DEFAULT_SMC_MTF_SETTINGS.kz3_txt,
            kz3_session: DEFAULT_SMC_MTF_SETTINGS.kz3_session,
            kz_show_pivots: DEFAULT_SMC_MTF_SETTINGS.kz_show_pivots,
            kz_pivot_style: DEFAULT_SMC_MTF_SETTINGS.kz_pivot_style,
            kz_pivot_width: DEFAULT_SMC_MTF_SETTINGS.kz_pivot_width,
            kz_show_midpoints: DEFAULT_SMC_MTF_SETTINGS.kz_show_midpoints,
            kz_mid_style: DEFAULT_SMC_MTF_SETTINGS.kz_mid_style,
            kz_mid_width: DEFAULT_SMC_MTF_SETTINGS.kz_mid_width,
            kz_show_labels: DEFAULT_SMC_MTF_SETTINGS.kz_show_labels,
            kz_label_right: DEFAULT_SMC_MTF_SETTINGS.kz_label_right,
            kz_ext_pivots: DEFAULT_SMC_MTF_SETTINGS.kz_ext_pivots,
            kz_ext_which: DEFAULT_SMC_MTF_SETTINGS.kz_ext_which,
          });
          merged._version = 35;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 36) {
          Object.assign(merged, {
            kz1_session: DEFAULT_SMC_MTF_SETTINGS.kz1_session,
            kz2_session: DEFAULT_SMC_MTF_SETTINGS.kz2_session,
            kz3_session: DEFAULT_SMC_MTF_SETTINGS.kz3_session,
          });
          merged._version = 36;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 37) {
          if (!merged.kz1_txt || merged.kz1_txt === 'ASIA') merged.kz1_txt = DEFAULT_SMC_MTF_SETTINGS.kz1_txt;
          if (!merged.kz2_txt || merged.kz2_txt === 'LNDN') merged.kz2_txt = DEFAULT_SMC_MTF_SETTINGS.kz2_txt;
          if (!merged.kz3_txt || merged.kz3_txt === 'NYAM') merged.kz3_txt = DEFAULT_SMC_MTF_SETTINGS.kz3_txt;
          merged._version = 37;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 38) {
          if (merged.kz_box_opacity === undefined || merged.kz_box_opacity === 0.16) {
            merged.kz_box_opacity = DEFAULT_SMC_MTF_SETTINGS.kz_box_opacity;
          }
          const fontKeys = [
            'obFontSizeTF1',
            'obFontSizeTF2',
            'liqFontSizeTF1',
            'liqFontSizeTF2',
            'fvgFontSizeTF1',
            'fvgFontSizeTF2',
            'tlFontSizeTF1',
            'tlFontSizeTF2',
            'fibFontSizeTF1',
            'fibFontSizeTF2',
          ] as const;
          for (const k of fontKeys) {
            if (merged[k] === undefined || merged[k] === 8) {
              merged[k] = DEFAULT_SMC_MTF_SETTINGS[k];
            }
          }
          merged._version = 38;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 39) {
          if (!merged.kz1_txt || merged.kz1_txt === 'Sesi Asia' || merged.kz1_txt === 'ASIA') {
            merged.kz1_txt = DEFAULT_SMC_MTF_SETTINGS.kz1_txt;
          }
          if (!merged.kz2_txt || merged.kz2_txt === 'Sesi London' || merged.kz2_txt === 'LNDN') {
            merged.kz2_txt = DEFAULT_SMC_MTF_SETTINGS.kz2_txt;
          }
          if (!merged.kz3_txt || merged.kz3_txt === 'New York Pagi' || merged.kz3_txt === 'NYAM') {
            merged.kz3_txt = DEFAULT_SMC_MTF_SETTINGS.kz3_txt;
          }
          merged._version = 39;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 40) {
          if (!merged.kz1_color || merged.kz1_color.toLowerCase() === '#2962ff') {
            merged.kz1_color = DEFAULT_SMC_MTF_SETTINGS.kz1_color;
          }
          if (!merged.kz2_color || merged.kz2_color.toLowerCase() === '#f23645') {
            merged.kz2_color = DEFAULT_SMC_MTF_SETTINGS.kz2_color;
          }
          if (!merged.kz3_color || merged.kz3_color.toLowerCase() === '#089981') {
            merged.kz3_color = DEFAULT_SMC_MTF_SETTINGS.kz3_color;
          }
          merged._version = 40;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 41) {
          if (merged.kz_box_opacity === undefined || merged.kz_box_opacity === 0.08) {
            merged.kz_box_opacity = DEFAULT_SMC_MTF_SETTINGS.kz_box_opacity;
          }
          const fontKeys = [
            'obFontSizeTF1',
            'obFontSizeTF2',
            'liqFontSizeTF1',
            'liqFontSizeTF2',
            'fvgFontSizeTF1',
            'fvgFontSizeTF2',
            'tlFontSizeTF1',
            'tlFontSizeTF2',
            'fibFontSizeTF1',
            'fibFontSizeTF2',
          ] as const;
          for (const k of fontKeys) {
            if (merged[k] === undefined || merged[k] === 6) {
              merged[k] = DEFAULT_SMC_MTF_SETTINGS[k];
            }
          }
          merged._version = 41;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 42) {
          const obsoleteSessionKeys = [
            'kz4_enabled', 'kz4_color', 'kz4_txt', 'kz4_session',
            'kz5_enabled', 'kz5_color', 'kz5_txt', 'kz5_session',
            'kz6_enabled', 'kz6_color', 'kz6_txt', 'kz6_session',
            'kz_data_lookback', 'kz_range_measure', 'kz_show_levels', 'kz_levels_input', 'kz_lv_style', 'kz_lv_width',
            'kz_dwm_history', 'kz_show_d_open', 'kz_dhl', 'kz_dmid', 'kz_ds', 'kz_d_color',
            'kz_show_w_open', 'kz_whl', 'kz_wmid', 'kz_ws', 'kz_w_color',
            'kz_show_m_open', 'kz_mhl', 'kz_mmid', 'kz_ms', 'kz_m_color',
            'kz_htf_style', 'kz_htf_width', 'kz_dow_labels', 'kz_dow_yloc', 'kz_dow_xloc', 'kz_dow_hide_wknd',
            'kz_show_opens', 'kz_open_history', 'kz_opens_input', 'kz_hz_style', 'kz_hz_width', 'kz_def_hz_color',
            'kz_show_timestamps', 'kz_v_history', 'kz_timestamps_input', 'kz_vl_style', 'kz_vl_width', 'kz_def_vl_color',
            'kz_use_cutoff', 'kz_cutoff',
          ];
          for (const k of obsoleteSessionKeys) {
            delete (merged as any)[k];
          }
          if (
            !merged.kz3_txt ||
            merged.kz3_txt === 'NY AM' ||
            merged.kz3_txt === 'New York Pagi' ||
            merged.kz3_txt === 'NYAM'
          ) {
            merged.kz3_txt = DEFAULT_SMC_MTF_SETTINGS.kz3_txt;
          }
          merged._version = 42;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 45) {
          delete (merged as any).kz_gmt_tz;
          delete (merged as any).kz_lbl_size;
          delete (merged as any).kz_tf_limit;

          Object.assign(merged, {
            kz1_enabled: true,
            kz1_color: merged.kz1_color || DEFAULT_SMC_MTF_SETTINGS.kz1_color,
            kz1_txt: 'Asia',
            kz1_session: '20:00-00:00',
            kz2_enabled: true,
            kz2_color: merged.kz2_color || DEFAULT_SMC_MTF_SETTINGS.kz2_color,
            kz2_txt: 'London',
            kz2_session: '02:00-05:00',
            kz3_enabled: true,
            kz3_color: merged.kz3_color || DEFAULT_SMC_MTF_SETTINGS.kz3_color,
            kz3_txt: 'NY AM',
            kz3_session: '08:30-11:00',
            kz4_enabled: true,
            kz4_color: merged.kz4_color || DEFAULT_SMC_MTF_SETTINGS.kz4_color,
            kz4_txt: 'NY PM',
            kz4_session: '13:30-16:00',
          });
          merged._version = 45;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 46) {
          Object.assign(merged, {
            enabled: true,
            showOBs: false,
            showBBs: false,
            showLiquidity: false,
            show_fvg: true,
            show_fvg2: true,
            showTrendlines: false,
            showFibInput: false,
            showFib2Input: false,
            showSessions: true,
          });
          merged._version = 46;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 47) {
          merged.kz_max_days = DEFAULT_SMC_MTF_SETTINGS.kz_max_days;
          merged._version = 47;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 48) {
          merged._version = 48;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 49) {
          merged.showSR = parsed.showSR !== undefined ? parsed.showSR : DEFAULT_SMC_MTF_SETTINGS.showSR;
          merged.srTF1Enabled = parsed.srTF1Enabled !== undefined ? parsed.srTF1Enabled : DEFAULT_SMC_MTF_SETTINGS.srTF1Enabled;
          merged.srTF1 = parsed.srTF1 || DEFAULT_SMC_MTF_SETTINGS.srTF1;
          merged.srTF2Enabled = parsed.srTF2Enabled !== undefined ? parsed.srTF2Enabled : DEFAULT_SMC_MTF_SETTINGS.srTF2Enabled;
          merged.srTF2 = parsed.srTF2 || DEFAULT_SMC_MTF_SETTINGS.srTF2;
          merged.srMaxZones = parsed.srMaxZones ?? DEFAULT_SMC_MTF_SETTINGS.srMaxZones;
          merged.srOverlapAtrMul = parsed.srOverlapAtrMul ?? DEFAULT_SMC_MTF_SETTINGS.srOverlapAtrMul;
          merged.srUseVolFilter = parsed.srUseVolFilter !== undefined ? parsed.srUseVolFilter : DEFAULT_SMC_MTF_SETTINGS.srUseVolFilter;
          merged.srUseMitigation = parsed.srUseMitigation !== undefined ? parsed.srUseMitigation : DEFAULT_SMC_MTF_SETTINGS.srUseMitigation;
          merged.srShowPoiLabels = parsed.srShowPoiLabels !== undefined ? parsed.srShowPoiLabels : DEFAULT_SMC_MTF_SETTINGS.srShowPoiLabels;
          merged.srShowText = parsed.srShowText !== undefined ? parsed.srShowText : DEFAULT_SMC_MTF_SETTINGS.srShowText;
          merged.srUseAlphaDecay = parsed.srUseAlphaDecay !== undefined ? parsed.srUseAlphaDecay : DEFAULT_SMC_MTF_SETTINGS.srUseAlphaDecay;
          merged.srSupportColorTF1 = parsed.srSupportColorTF1 || DEFAULT_SMC_MTF_SETTINGS.srSupportColorTF1;
          merged.srResistanceColorTF1 = parsed.srResistanceColorTF1 || DEFAULT_SMC_MTF_SETTINGS.srResistanceColorTF1;
          merged.srSupportColorTF2 = parsed.srSupportColorTF2 || DEFAULT_SMC_MTF_SETTINGS.srSupportColorTF2;
          merged.srResistanceColorTF2 = parsed.srResistanceColorTF2 || DEFAULT_SMC_MTF_SETTINGS.srResistanceColorTF2;
          merged.srPoiTextColor = parsed.srPoiTextColor || DEFAULT_SMC_MTF_SETTINGS.srPoiTextColor;
          merged.srFontSizeTF1 = parsed.srFontSizeTF1 ?? DEFAULT_SMC_MTF_SETTINGS.srFontSizeTF1;
          merged.srFontSizeTF2 = parsed.srFontSizeTF2 ?? DEFAULT_SMC_MTF_SETTINGS.srFontSizeTF2;
          merged.srCombineZones = parsed.srCombineZones !== undefined ? parsed.srCombineZones : DEFAULT_SMC_MTF_SETTINGS.srCombineZones;
          merged._version = 49;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 50) {
          merged._version = 50;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 51) {
          merged.enabled = true;
          merged.showOBs = false;
          merged.showBBs = false;
          merged.showLiquidity = false;
          merged.show_fvg = false;
          merged.show_fvg2 = false;
          merged.showFibInput = false;
          merged.showFib2Input = false;
          merged.showTrendlines = false;
          merged.showSR = true;
          merged.srTF1Enabled = true;
          merged.srTF2Enabled = true;
          merged.showSessions = true;
          merged._version = 51;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 52) {
          merged.showKramat = parsed.showKramat !== undefined ? parsed.showKramat : DEFAULT_SMC_MTF_SETTINGS.showKramat;
          merged.kramatTF1Enabled = parsed.kramatTF1Enabled !== undefined ? parsed.kramatTF1Enabled : DEFAULT_SMC_MTF_SETTINGS.kramatTF1Enabled;
          merged.kramatTF1 = parsed.kramatTF1 || DEFAULT_SMC_MTF_SETTINGS.kramatTF1;
          merged.kramatTF2Enabled = parsed.kramatTF2Enabled !== undefined ? parsed.kramatTF2Enabled : DEFAULT_SMC_MTF_SETTINGS.kramatTF2Enabled;
          merged.kramatTF2 = parsed.kramatTF2 || DEFAULT_SMC_MTF_SETTINGS.kramatTF2;
          merged.kramatAtrPeriod = parsed.kramatAtrPeriod ?? DEFAULT_SMC_MTF_SETTINGS.kramatAtrPeriod;
          merged.kramatSource = parsed.kramatSource || DEFAULT_SMC_MTF_SETTINGS.kramatSource;
          merged.kramatMultiplier = parsed.kramatMultiplier ?? DEFAULT_SMC_MTF_SETTINGS.kramatMultiplier;
          merged.kramatChangeAtr = parsed.kramatChangeAtr !== undefined ? parsed.kramatChangeAtr : DEFAULT_SMC_MTF_SETTINGS.kramatChangeAtr;
          merged.kramatSyncCandleTheme = parsed.kramatSyncCandleTheme !== undefined ? parsed.kramatSyncCandleTheme : DEFAULT_SMC_MTF_SETTINGS.kramatSyncCandleTheme;
          merged.kramatBullColorTF1 = parsed.kramatBullColorTF1 || DEFAULT_SMC_MTF_SETTINGS.kramatBullColorTF1;
          merged.kramatBearColorTF1 = parsed.kramatBearColorTF1 || DEFAULT_SMC_MTF_SETTINGS.kramatBearColorTF1;
          merged.kramatBullColorTF2 = parsed.kramatBullColorTF2 || DEFAULT_SMC_MTF_SETTINGS.kramatBullColorTF2;
          merged.kramatBearColorTF2 = parsed.kramatBearColorTF2 || DEFAULT_SMC_MTF_SETTINGS.kramatBearColorTF2;
          merged._version = 52;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 53) {
          merged.showKramat = true;
          merged.kramatTF1Enabled = true;
          merged.kramatTF1 = '15';
          merged.kramatTF2Enabled = false;
          merged.kramatTF2 = '15';
          merged._version = 53;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 54) {
          merged._version = 54;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 55) {
          merged.enabled = true;
          merged.showOBs = false;
          merged.showBBs = false;
          merged.showLiquidity = false;
          merged.show_fvg = false;
          merged.show_fvg2 = false;
          merged.showFibInput = false;
          merged.showFib2Input = false;
          merged.showTrendlines = false;
          merged.showSR = true;
          merged.srTF1Enabled = true;
          merged.srTF2Enabled = true;
          merged.showKramat = true;
          merged.kramatTF1Enabled = true;
          merged.kramatTF1 = '15';
          merged.kramatTF2Enabled = false;
          merged.showSessions = true;
          merged._version = 55;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 56) {
          merged.enabled = true;
          merged.showOBs = false;
          merged.showBBs = false;
          merged.showLiquidity = false;
          merged.show_fvg = false;
          merged.show_fvg2 = false;
          merged.showFibInput = false;
          merged.showFib2Input = false;
          merged.showTrendlines = false;
          merged.showSR = true;
          merged.srTF1Enabled = true;
          merged.srTF2Enabled = true;
          merged.showKramat = true;
          merged.kramatTF1Enabled = true;
          merged.kramatTF1 = '15';
          merged.kramatTF2Enabled = false;
          merged.showSessions = true;
          merged._version = 56;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 57) {
          merged.showSessions = true;
          merged.kz_show_pivots = true;
          merged.kz_pivot_style = 'Solid';
          merged.kz_pivot_width = 1;
          merged.kz_show_midpoints = false;
          merged.kz_mid_style = 'Dotted';
          merged.kz_mid_width = 1;
          merged.kz_show_labels = true;
          merged.kz_label_right = false;
          merged.kz_ext_pivots = 'Until Mitigated';
          merged.kz_ext_which = 'Most Recent';
          merged._version = 57;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 58) {
          merged.showSR = true;
          merged.srTF1Enabled = true;
          merged.srTF1 = '5';
          merged.srTF2Enabled = false;
          merged.srTF2 = '60';
          merged._version = 58;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 60) {
          merged._version = 60;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 61) {
          merged._version = 61;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 62) {
          merged.showVolumeProfile = true;
          merged.vpTF1Enabled = true;
          merged.vpTF1 = '15';
          merged.vpTF2Enabled = false;
          merged.vpTF2 = '60';
          merged.vpPivotLength = 10;
          merged.vpRowCount = 24;
          merged.vpMaxBoxes = 6;
          merged.vpShowBoxBg = true;
          merged.vpShowPoc = true;
          merged.vpShowPocLabel = true;
          merged.vpIncludeActiveWave = true;
          merged.vpBuyColorTF1 = '#26c6da';
          merged.vpSellColorTF1 = '#ec4899';
          merged.vpPocColorTF1 = '#121110';
          merged.vpBoxColorTF1 = '#38bdf8';
          merged.vpBuyColorTF2 = '#2563eb';
          merged.vpSellColorTF2 = '#ea580c';
          merged.vpPocColorTF2 = '#1e3a8a';
          merged.vpBoxColorTF2 = '#6366f1';
          merged.vpFontSizeTF1 = 9;
          merged.vpFontSizeTF2 = 9;
          merged._version = 62;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 63) {
          merged.vpShowPercent = true;
          merged._version = 63;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 64) {
          merged.vpSyncCandleTheme = true;
          merged._version = 64;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 65) {
          merged._version = 65;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 66) {
          merged.kramatSyncCandleTheme = true;
          merged._version = 66;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 67) {
          merged.showObOs = true;
          merged.obOsTF1Enabled = true;
          merged.obOsTF1 = '15';
          merged.obOsTF2Enabled = false;
          merged.obOsTF2 = '60';
          merged.obOsSmoothingLength = 10;
          merged.obOsMultiplier = 3;
          merged.obOsSource = 'close';
          merged.obOsRepaint = true;
          merged.obOsLineWidth = 1;
          merged.obOsShowSignals = true;
          merged.obOsShowLabels = true;
          merged.obOsUpColorTF1 = '#f23645';
          merged.obOsDnColorTF1 = '#1848cc';
          merged.obOsMidColorTF1 = '#787b86';
          merged.obOsUpColorTF2 = '#ea580c';
          merged.obOsDnColorTF2 = '#0284c7';
          merged.obOsMidColorTF2 = '#64748b';
          merged.obOsFontSizeTF1 = 10;
          merged.obOsFontSizeTF2 = 9;
          merged._version = 67;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 68) {
          merged.enabled = true;
          merged.showOBs = false;
          merged.showBBs = false;
          merged.showLiquidity = false;
          merged.show_fvg = false;
          merged.show_fvg2 = false;
          merged.showFibInput = false;
          merged.showFib2Input = false;
          merged.showTrendlines = false;
          merged.showSR = false;
          merged.showKramat = false;
          merged.showVolumeProfile = false;
          merged.showObOs = false;
          merged.showButterfly = false;
          merged.showSessions = false;
          merged._version = 68;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 70) {
          merged.butterflyPivotLength = 10;
          merged._version = 70;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 71) {
          if (!merged.butterflyBullColorTF1 || merged.butterflyBullColorTF1 === '#06b6d4') {
            merged.butterflyBullColorTF1 = '#089981';
          }
          if (!merged.butterflyBearColorTF1 || merged.butterflyBearColorTF1 === '#14b8a6') {
            merged.butterflyBearColorTF1 = '#f23645';
          }
          if (!merged.butterflyBullColorTF2 || merged.butterflyBullColorTF2 === '#2563eb') {
            merged.butterflyBullColorTF2 = '#2563eb';
          }
          if (!merged.butterflyBearColorTF2 || merged.butterflyBearColorTF2 === '#7c3aed') {
            merged.butterflyBearColorTF2 = '#ea580c';
          }
          if (!merged.patternChartBullColorTF1 || merged.patternChartBullColorTF1 === '#10b981') {
            merged.patternChartBullColorTF1 = '#089981';
          }
          if (!merged.patternChartBearColorTF1 || merged.patternChartBearColorTF1 === '#f59e0b') {
            merged.patternChartBearColorTF1 = '#f23645';
          }
          if (!merged.patternChartBullColorTF2 || merged.patternChartBullColorTF2 === '#0284c7') {
            merged.patternChartBullColorTF2 = '#2563eb';
          }
          if (!merged.patternChartBearColorTF2 || merged.patternChartBearColorTF2 === '#ea580c') {
            merged.patternChartBearColorTF2 = '#ea580c';
          }
          merged._version = 71;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 72) {
          merged.showOcl = parsed.showOcl !== undefined ? parsed.showOcl : DEFAULT_SMC_MTF_SETTINGS.showOcl;
          merged.oclTF1Enabled = parsed.oclTF1Enabled !== undefined ? parsed.oclTF1Enabled : DEFAULT_SMC_MTF_SETTINGS.oclTF1Enabled;
          merged.oclTF1 = parsed.oclTF1 || DEFAULT_SMC_MTF_SETTINGS.oclTF1;
          merged.oclTF2Enabled = parsed.oclTF2Enabled !== undefined ? parsed.oclTF2Enabled : DEFAULT_SMC_MTF_SETTINGS.oclTF2Enabled;
          merged.oclTF2 = parsed.oclTF2 || DEFAULT_SMC_MTF_SETTINGS.oclTF2;
          merged.oclMinConsecutive = parsed.oclMinConsecutive ?? DEFAULT_SMC_MTF_SETTINGS.oclMinConsecutive;
          merged.oclMinBodyAtr = parsed.oclMinBodyAtr ?? DEFAULT_SMC_MTF_SETTINGS.oclMinBodyAtr;
          merged.oclMaxZonesPerSide = parsed.oclMaxZonesPerSide ?? DEFAULT_SMC_MTF_SETTINGS.oclMaxZonesPerSide;
          merged.oclBreakMethod = parsed.oclBreakMethod || DEFAULT_SMC_MTF_SETTINGS.oclBreakMethod;
          merged.oclTouchFilter = parsed.oclTouchFilter || DEFAULT_SMC_MTF_SETTINGS.oclTouchFilter;
          merged.oclZoneMode = parsed.oclZoneMode || DEFAULT_SMC_MTF_SETTINGS.oclZoneMode;
          merged.oclZoneAtrWidth = parsed.oclZoneAtrWidth ?? DEFAULT_SMC_MTF_SETTINGS.oclZoneAtrWidth;
          merged.oclLineStyle = parsed.oclLineStyle || DEFAULT_SMC_MTF_SETTINGS.oclLineStyle;
          merged.oclLineWidth = parsed.oclLineWidth ?? DEFAULT_SMC_MTF_SETTINGS.oclLineWidth;
          merged.oclShowText = parsed.oclShowText !== undefined ? parsed.oclShowText : DEFAULT_SMC_MTF_SETTINGS.oclShowText;
          merged.oclShowFreshStatus = parsed.oclShowFreshStatus !== undefined ? parsed.oclShowFreshStatus : DEFAULT_SMC_MTF_SETTINGS.oclShowFreshStatus;
          merged.oclCombineZones = parsed.oclCombineZones !== undefined ? parsed.oclCombineZones : DEFAULT_SMC_MTF_SETTINGS.oclCombineZones;
          merged.oclBullColorTF1 = parsed.oclBullColorTF1 || DEFAULT_SMC_MTF_SETTINGS.oclBullColorTF1;
          merged.oclBearColorTF1 = parsed.oclBearColorTF1 || DEFAULT_SMC_MTF_SETTINGS.oclBearColorTF1;
          merged.oclBullColorTF2 = parsed.oclBullColorTF2 || DEFAULT_SMC_MTF_SETTINGS.oclBullColorTF2;
          merged.oclBearColorTF2 = parsed.oclBearColorTF2 || DEFAULT_SMC_MTF_SETTINGS.oclBearColorTF2;
          merged.oclFontSizeTF1 = parsed.oclFontSizeTF1 ?? DEFAULT_SMC_MTF_SETTINGS.oclFontSizeTF1;
          merged.oclFontSizeTF2 = parsed.oclFontSizeTF2 ?? DEFAULT_SMC_MTF_SETTINGS.oclFontSizeTF2;
          merged._version = 72;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 74) {
          const legacyColorMap: Array<[keyof SmcMtfSettings, string[], string]> = [
            ['bullOrderBlockColor', ['#089981', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.bullOrderBlockColor],
            ['bearOrderBlockColor', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.bearOrderBlockColor],
            ['bullOrderBlockColorTF2', ['#2563eb', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.bullOrderBlockColorTF2!],
            ['bearOrderBlockColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.bearOrderBlockColorTF2!],
            ['highLineColorHTF', ['#089981', '#0ea5e9'], DEFAULT_SMC_MTF_SETTINGS.highLineColorHTF],
            ['lowLineColorHTF', ['#f23645', '#f43f5e'], DEFAULT_SMC_MTF_SETTINGS.lowLineColorHTF],
            ['highLineColorTF2', ['#0284c7', '#6366f1'], DEFAULT_SMC_MTF_SETTINGS.highLineColorTF2!],
            ['lowLineColorTF2', ['#ea580c', '#b45309'], DEFAULT_SMC_MTF_SETTINGS.lowLineColorTF2!],
            ['i_mtfbullishfvgcolor', ['#089981', '#10b981'], DEFAULT_SMC_MTF_SETTINGS.i_mtfbullishfvgcolor],
            ['i_mtfbearishfvgcolor', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.i_mtfbearishfvgcolor],
            ['i_mtfbullishfvgcolorTF2', ['#2563eb'], DEFAULT_SMC_MTF_SETTINGS.i_mtfbullishfvgcolorTF2!],
            ['i_mtfbearishfvgcolorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.i_mtfbearishfvgcolorTF2!],
            ['i_midPointColor', ['#089981', '#10b981'], DEFAULT_SMC_MTF_SETTINGS.i_midPointColor],
            ['i_midPointColorTF2', ['#2563eb'], DEFAULT_SMC_MTF_SETTINGS.i_midPointColorTF2!],
            ['upCssTL', ['#089981', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.upCssTL],
            ['dnCssTL', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.dnCssTL],
            ['upCssTL2', ['#2563eb', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.upCssTL2!],
            ['dnCssTL2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.dnCssTL2!],
            ['bullColorInput', ['#089981', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.bullColorInput],
            ['bearColorInput', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.bearColorInput],
            ['fibColorInput', ['#0284c7'], DEFAULT_SMC_MTF_SETTINGS.fibColorInput],
            ['fibTF1Color', ['#0284c7'], DEFAULT_SMC_MTF_SETTINGS.fibTF1Color!],
            ['fibTF2Color', ['#d97706', '#eb440f', '#b45309'], DEFAULT_SMC_MTF_SETTINGS.fibTF2Color!],
            ['kz1_color', ['#178e61', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.kz1_color],
            ['kz2_color', ['#1848cc', '#2563eb'], DEFAULT_SMC_MTF_SETTINGS.kz2_color],
            ['kz3_color', ['#c82d39', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.kz3_color],
            ['kz4_color', ['#7c3aed'], DEFAULT_SMC_MTF_SETTINGS.kz4_color],
            ['srSupportColorTF1', ['#089981', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.srSupportColorTF1!],
            ['srResistanceColorTF1', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.srResistanceColorTF1!],
            ['srSupportColorTF2', ['#2563eb', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.srSupportColorTF2!],
            ['srResistanceColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.srResistanceColorTF2!],
            ['srPoiTextColor', ['#1e3a8a', '#334155'], DEFAULT_SMC_MTF_SETTINGS.srPoiTextColor!],
            ['kramatBullColorTF1', ['#178e61', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.kramatBullColorTF1!],
            ['kramatBearColorTF1', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.kramatBearColorTF1!],
            ['kramatBullColorTF2', ['#2563eb', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.kramatBullColorTF2!],
            ['kramatBearColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.kramatBearColorTF2!],
            ['vpBuyColorTF1', ['#26c6da', '#0ea5e9'], DEFAULT_SMC_MTF_SETTINGS.vpBuyColorTF1!],
            ['vpSellColorTF1', ['#ec4899', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.vpSellColorTF1!],
            ['vpPocColorTF1', ['#121110', '#0f172a'], DEFAULT_SMC_MTF_SETTINGS.vpPocColorTF1!],
            ['vpBoxColorTF1', ['#38bdf8'], DEFAULT_SMC_MTF_SETTINGS.vpBoxColorTF1!],
            ['vpBuyColorTF2', ['#2563eb', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.vpBuyColorTF2!],
            ['vpSellColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.vpSellColorTF2!],
            ['vpPocColorTF2', ['#1e3a8a'], DEFAULT_SMC_MTF_SETTINGS.vpPocColorTF2!],
            ['vpBoxColorTF2', ['#6366f1'], DEFAULT_SMC_MTF_SETTINGS.vpBoxColorTF2!],
            ['obOsUpColorTF1', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.obOsUpColorTF1!],
            ['obOsDnColorTF1', ['#1848cc', '#0284c7'], DEFAULT_SMC_MTF_SETTINGS.obOsDnColorTF1!],
            ['obOsMidColorTF1', ['#787b86', '#64748b'], DEFAULT_SMC_MTF_SETTINGS.obOsMidColorTF1!],
            ['obOsUpColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.obOsUpColorTF2!],
            ['obOsDnColorTF2', ['#0284c7', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.obOsDnColorTF2!],
            ['obOsMidColorTF2', ['#64748b', '#475569'], DEFAULT_SMC_MTF_SETTINGS.obOsMidColorTF2!],
            ['butterflyBullColorTF1', ['#089981', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.butterflyBullColorTF1!],
            ['butterflyBearColorTF1', ['#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.butterflyBearColorTF1!],
            ['butterflyBullColorTF2', ['#2563eb', '#4f46e5'], DEFAULT_SMC_MTF_SETTINGS.butterflyBullColorTF2!],
            ['butterflyBearColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.butterflyBearColorTF2!],
            ['patternChartBullColorTF1', ['#089981', '#059669'], DEFAULT_SMC_MTF_SETTINGS.patternChartBullColorTF1!],
            ['patternChartBearColorTF1', ['#f23645', '#dc2626'], DEFAULT_SMC_MTF_SETTINGS.patternChartBearColorTF1!],
            ['patternChartBullColorTF2', ['#2563eb'], DEFAULT_SMC_MTF_SETTINGS.patternChartBullColorTF2!],
            ['patternChartBearColorTF2', ['#ea580c', '#d97706'], DEFAULT_SMC_MTF_SETTINGS.patternChartBearColorTF2!],
            ['oclBullColorTF1', ['#089981', '#059669'], DEFAULT_SMC_MTF_SETTINGS.oclBullColorTF1!],
            ['oclBearColorTF1', ['#f23645', '#dc2626'], DEFAULT_SMC_MTF_SETTINGS.oclBearColorTF1!],
            ['oclBullColorTF2', ['#2563eb', '#4338ca'], DEFAULT_SMC_MTF_SETTINGS.oclBullColorTF2!],
            ['oclBearColorTF2', ['#ea580c', '#b45309'], DEFAULT_SMC_MTF_SETTINGS.oclBearColorTF2!],
          ];
          for (const [key, oldDefaults, nextColor] of legacyColorMap) {
            const curVal = merged[key];
            if (typeof curVal !== 'string' || !curVal.trim() || oldDefaults.includes(curVal.trim().toLowerCase())) {
              (merged as any)[key] = nextColor;
            }
          }
          if (merged.kz_box_opacity === 0.14) {
            merged.kz_box_opacity = DEFAULT_SMC_MTF_SETTINGS.kz_box_opacity;
          }
          if (merged.oclLineWidth === 1.5) {
            merged.oclLineWidth = DEFAULT_SMC_MTF_SETTINGS.oclLineWidth;
          }
          merged._version = 74;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 75) {
          merged.showDailyBias = parsed.showDailyBias !== undefined ? parsed.showDailyBias : DEFAULT_SMC_MTF_SETTINGS.showDailyBias;
          merged.dailyBiasTF1Enabled = parsed.dailyBiasTF1Enabled !== undefined ? parsed.dailyBiasTF1Enabled : DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF1Enabled;
          merged.dailyBiasTF1 = parsed.dailyBiasTF1 || DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF1;
          merged.dailyBiasTF2Enabled = parsed.dailyBiasTF2Enabled !== undefined ? parsed.dailyBiasTF2Enabled : DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF2Enabled;
          merged.dailyBiasTF2 = parsed.dailyBiasTF2 || DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF2;
          merged.dailyBiasMethod = parsed.dailyBiasMethod || DEFAULT_SMC_MTF_SETTINGS.dailyBiasMethod;
          merged.dailyBiasHistoryDays = parsed.dailyBiasHistoryDays ?? DEFAULT_SMC_MTF_SETTINGS.dailyBiasHistoryDays;
          merged.dailyBiasShowPdhl = parsed.dailyBiasShowPdhl !== undefined ? parsed.dailyBiasShowPdhl : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowPdhl;
          merged.dailyBiasShowOpen = parsed.dailyBiasShowOpen !== undefined ? parsed.dailyBiasShowOpen : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowOpen;
          merged.dailyBiasShowMid = parsed.dailyBiasShowMid !== undefined ? parsed.dailyBiasShowMid : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowMid;
          merged.dailyBiasShowOcl = parsed.dailyBiasShowOcl !== undefined ? parsed.dailyBiasShowOcl : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowOcl;
          merged.dailyBiasShowCandleBox = parsed.dailyBiasShowCandleBox !== undefined ? parsed.dailyBiasShowCandleBox : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowCandleBox;
          merged.dailyBiasShowDashboard = parsed.dailyBiasShowDashboard !== undefined ? parsed.dailyBiasShowDashboard : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowDashboard;
          merged.dailyBiasShowLabels = parsed.dailyBiasShowLabels !== undefined ? parsed.dailyBiasShowLabels : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowLabels;
          merged.dailyBiasLineStyle = parsed.dailyBiasLineStyle || DEFAULT_SMC_MTF_SETTINGS.dailyBiasLineStyle;
          merged.dailyBiasLineWidth = parsed.dailyBiasLineWidth ?? DEFAULT_SMC_MTF_SETTINGS.dailyBiasLineWidth;
          merged.dailyBiasBullColorTF1 = parsed.dailyBiasBullColorTF1 || DEFAULT_SMC_MTF_SETTINGS.dailyBiasBullColorTF1;
          merged.dailyBiasBearColorTF1 = parsed.dailyBiasBearColorTF1 || DEFAULT_SMC_MTF_SETTINGS.dailyBiasBearColorTF1;
          merged.dailyBiasNeutralColor = parsed.dailyBiasNeutralColor || DEFAULT_SMC_MTF_SETTINGS.dailyBiasNeutralColor;
          merged.dailyBiasBullColorTF2 = parsed.dailyBiasBullColorTF2 || DEFAULT_SMC_MTF_SETTINGS.dailyBiasBullColorTF2;
          merged.dailyBiasBearColorTF2 = parsed.dailyBiasBearColorTF2 || DEFAULT_SMC_MTF_SETTINGS.dailyBiasBearColorTF2;
          merged.dailyBiasFontSizeTF1 = parsed.dailyBiasFontSizeTF1 ?? DEFAULT_SMC_MTF_SETTINGS.dailyBiasFontSizeTF1;
          merged.dailyBiasFontSizeTF2 = parsed.dailyBiasFontSizeTF2 ?? DEFAULT_SMC_MTF_SETTINGS.dailyBiasFontSizeTF2;
          merged._version = 75;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        delete (merged as any).kramatShowSignals;
        delete (merged as any).kramatHighlighting;
        delete (merged as any).kramatLineWidth;
        delete (merged as any).kramatFontSizeTF1;
        delete (merged as any).kramatFontSizeTF2;
        delete (merged as any).kramatFilterMsTF1;
        delete (merged as any).kramatFilterMsTF2;
        delete (merged as any).kramatFilterMsTF3;
        delete (merged as any).srLineStyle;
        delete (merged as any).srAlertsEnabled;
        delete (merged as any).srAlertSupTop;
        delete (merged as any).srAlertSupBot;
        delete (merged as any).srAlertResTop;
        delete (merged as any).srAlertResBot;
        delete (merged as any).show_equal_highlow;
        delete (merged as any).eq_threshold;
        delete (merged as any).eq_bull_color;
        delete (merged as any).eq_bear_color;
        delete (merged as any).eqLineStyle;
        delete (merged as any).eqFontSize;
        delete (merged as any).showTrendMomentum;
        delete (merged as any).tmTF1Enabled;
        delete (merged as any).tmTF1;
        delete (merged as any).tmTF2Enabled;
        delete (merged as any).tmTF2;
        delete (merged as any).tmSource;
        delete (merged as any).tmSlowLength;
        delete (merged as any).tmFastLength;
        delete (merged as any).tmMultiplier;
        delete (merged as any).tmGapSensitivity;
        delete (merged as any).tmAlmaOffset;
        delete (merged as any).tmAlmaSigma;
        delete (merged as any).tmLineWidth;
        delete (merged as any).tmFillOpacity;
        delete (merged as any).tmShowSlowLine;
        delete (merged as any).tmShowSignals;
        delete (merged as any).tmBullColorTF1;
        delete (merged as any).tmBearColorTF1;
        delete (merged as any).tmBullColorTF2;
        delete (merged as any).tmBearColorTF2;
        delete (merged as any).tmFontSizeTF1;
        delete (merged as any).tmFontSizeTF2;
        delete (merged as any).showMarketStructure;
        delete (merged as any).msTF1Enabled;
        delete (merged as any).msTF;
        delete (merged as any).msTF2Enabled;
        delete (merged as any).msTF2;
        delete (merged as any).msTF3Enabled;
        delete (merged as any).msTF3;
        delete (merged as any).length_option;
        delete (merged as any).internalLength;
        delete (merged as any).internalBullColor;
        delete (merged as any).internalBearColor;
        delete (merged as any).internalBullColorTF2;
        delete (merged as any).internalBearColorTF2;
        delete (merged as any).internalBullColorTF3;
        delete (merged as any).internalBearColorTF3;
        delete (merged as any).msFontSizeTF1;
        delete (merged as any).msFontSizeTF2;
        delete (merged as any).msFontSizeTF3;
        delete (merged as any).swingFontSize;
        delete (merged as any).msLineStyle;
        delete (merged as any).showMsZigZag;
        delete (merged as any).msZigZagLineStyle;
        delete (merged as any).msZigZagLineWidth;
        delete (merged as any).showSwing;
        delete (merged as any).swing_option;
        delete (merged as any).swingSize_swing;
        delete (merged as any).swingColor;
        delete (merged as any).enableBarColor;
        delete (merged as any).combineMS;
        delete (merged as any).msTimeframes;
        if (merged.indicatorTfStyles && (merged.indicatorTfStyles as any).ms) {
          delete (merged.indicatorTfStyles as any).ms;
        }
        if (Array.isArray(merged.hiddenLayerIds)) {
          merged.hiddenLayerIds = merged.hiddenLayerIds.filter((id) => (id as string) !== 'ms');
        }
        if (!merged.obOsTF1 || !merged.obOsTF1.trim()) {
          merged.obOsTF1 = DEFAULT_SMC_MTF_SETTINGS.obOsTF1;
        }
        if (!merged.obOsTF2 || !merged.obOsTF2.trim()) {
          merged.obOsTF2 = DEFAULT_SMC_MTF_SETTINGS.obOsTF2;
        }
        if (!merged.butterflyTF1 || !merged.butterflyTF1.trim()) {
          merged.butterflyTF1 = DEFAULT_SMC_MTF_SETTINGS.butterflyTF1;
        }
        if (!merged.butterflyTF2 || !merged.butterflyTF2.trim()) {
          merged.butterflyTF2 = DEFAULT_SMC_MTF_SETTINGS.butterflyTF2;
        }
        if (!merged.oclTF1 || !merged.oclTF1.trim()) {
          merged.oclTF1 = DEFAULT_SMC_MTF_SETTINGS.oclTF1;
        }
        if (!merged.oclTF2 || !merged.oclTF2.trim()) {
          merged.oclTF2 = DEFAULT_SMC_MTF_SETTINGS.oclTF2;
        }
        if (!merged.dailyBiasTF1 || !merged.dailyBiasTF1.trim()) {
          merged.dailyBiasTF1 = DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF1;
        }
        if (!merged.dailyBiasTF2 || !merged.dailyBiasTF2.trim()) {
          merged.dailyBiasTF2 = DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF2;
        }
        if (merged.patternMaxVisible === undefined || merged.patternMaxVisible === null) {
          merged.patternMaxVisible = DEFAULT_SMC_MTF_SETTINGS.patternMaxVisible;
        }
        if (merged.enabled === false) {
          merged.enabled = true;
          merged.showOBs = false;
          merged.showBBs = false;
          merged.showLiquidity = false;
          merged.show_fvg = false;
          merged.show_fvg2 = false;
          merged.showFibInput = false;
          merged.showFib2Input = false;
          merged.showTrendlines = false;
          merged.showSR = false;
          merged.showOcl = false;
          merged.showDailyBias = false;
          merged.showKramat = false;
          merged.showVolumeProfile = false;
          merged.showObOs = false;
          merged.showButterfly = false;
          merged.showCandlePatterns = false;
          merged.showBbma = false;
          merged.showMovingAverages = false;
          merged.showSessions = false;
          merged.showRallySmc = false;
          merged.showMarketStructure = false;
        }
        if (!parsed._version || parsed._version < 76) {
          migrateLegacySmcTimeframes(merged, parsed);
          merged._version = 76;
        }
        if (!parsed._version || parsed._version < 77) {
          const prevCpTfs = Array.isArray(parsed.candlePatternTimeframes)
            ? parsed.candlePatternTimeframes
            : null;
          const wasDefaultV76Tfs =
            prevCpTfs === null ||
            (prevCpTfs.length === 1 && prevCpTfs[0] === '15' && !parsed.candlePatternTF2Enabled);
          if (wasDefaultV76Tfs) {
            merged.candlePatternTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.candlePatternTimeframes || ['15', '60'])];
            merged.candlePatternTF1Enabled = true;
            merged.candlePatternTF1 = '15';
            merged.candlePatternTF2Enabled = true;
            merged.candlePatternTF2 = '60';
          }
          if (parsed.candlePatternMaxVisible === undefined || parsed.candlePatternMaxVisible === 18) {
            merged.candlePatternMaxVisible = DEFAULT_SMC_MTF_SETTINGS.candlePatternMaxVisible;
          }
          merged._version = 77;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 78) {
          merged.dailyBiasShowAmdBoxes =
            parsed.dailyBiasShowAmdBoxes !== undefined
              ? parsed.dailyBiasShowAmdBoxes
              : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowAmdBoxes;
          merged.dailyBiasShowAmdLabels =
            parsed.dailyBiasShowAmdLabels !== undefined
              ? parsed.dailyBiasShowAmdLabels
              : DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowAmdLabels;
          merged.dailyBiasAmdBoxOpacity =
            parsed.dailyBiasAmdBoxOpacity ?? DEFAULT_SMC_MTF_SETTINGS.dailyBiasAmdBoxOpacity;
          merged.dailyBiasAccColor =
            parsed.dailyBiasAccColor || DEFAULT_SMC_MTF_SETTINGS.dailyBiasAccColor;
          merged.dailyBiasManipColor =
            parsed.dailyBiasManipColor || DEFAULT_SMC_MTF_SETTINGS.dailyBiasManipColor;
          merged._version = 78;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 79) {
          // Migrate legacy consumer blue/purple Daily Bias AMD colors to institutional slate/bronze
          const rawAcc = (parsed.dailyBiasAccColor || '').trim().toLowerCase();
          if (!rawAcc || rawAcc === '#3b82f6' || rawAcc === '#60a5fa') {
            merged.dailyBiasAccColor = DEFAULT_SMC_MTF_SETTINGS.dailyBiasAccColor;
          }
          const rawManip = (parsed.dailyBiasManipColor || '').trim().toLowerCase();
          if (!rawManip || rawManip === '#7c3aed' || rawManip === '#a78bfa') {
            merged.dailyBiasManipColor = DEFAULT_SMC_MTF_SETTINGS.dailyBiasManipColor;
          }
          if (parsed.dailyBiasAmdBoxOpacity === undefined || parsed.dailyBiasAmdBoxOpacity === 0.14) {
            merged.dailyBiasAmdBoxOpacity = DEFAULT_SMC_MTF_SETTINGS.dailyBiasAmdBoxOpacity;
          }

          merged._version = 79;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 80) {
          if (parsed.dailyBiasHistoryDays === undefined || parsed.dailyBiasHistoryDays === 3) {
            merged.dailyBiasHistoryDays = DEFAULT_SMC_MTF_SETTINGS.dailyBiasHistoryDays;
          }
          merged._version = 80;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 81) {
          const rawRec = merged as unknown as Record<string, unknown>;
          delete rawRec.showAmd;
          delete rawRec.amdTimeframes;
          delete rawRec.amdTF1Enabled;
          delete rawRec.amdTF1;
          delete rawRec.amdTF2Enabled;
          delete rawRec.amdTF2;
          delete rawRec.amdHistoryPeriods;
          delete rawRec.amdMethod;
          delete rawRec.amdShowLabels;
          delete rawRec.amdBoxOpacity;
          delete rawRec.amdAccColor;
          delete rawRec.amdManipColor;
          delete rawRec.amdBullColorTF1;
          delete rawRec.amdBearColorTF1;
          delete rawRec.amdBullColorTF2;
          delete rawRec.amdBearColorTF2;
          delete rawRec.amdFontSizeTF1;
          delete rawRec.amdFontSizeTF2;
          if (Array.isArray(merged.layerOrder)) {
            merged.layerOrder = merged.layerOrder.filter((t) => t !== 'smc:amd' && t !== 'amd');
          }
          if (Array.isArray(merged.hiddenLayerIds)) {
            merged.hiddenLayerIds = merged.hiddenLayerIds.filter((t) => t !== 'amd' && t !== 'smc:amd');
          }
          merged._version = 81;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 82) {
          if (!Array.isArray(parsed.bbmaTimeframes)) {
            merged.bbmaTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.bbmaTimeframes || ['15', '60'])];
          }
          merged._version = 82;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 83) {
          const bbmaLegacyColorMap: Array<[keyof SmcMtfSettings, string[], string]> = [
            ['bbmaBbColorTF1', ['#2563eb'], DEFAULT_SMC_MTF_SETTINGS.bbmaBbColorTF1!],
            ['bbmaBbMidColorTF1', ['#475569'], DEFAULT_SMC_MTF_SETTINGS.bbmaBbMidColorTF1!],
            ['bbmaMa5HiColor', ['#dc2626', '#f23645', '#e11d48'], DEFAULT_SMC_MTF_SETTINGS.bbmaMa5HiColor!],
            ['bbmaMa10HiColor', ['#d97706', '#ea580c'], DEFAULT_SMC_MTF_SETTINGS.bbmaMa10HiColor!],
            ['bbmaMa5LoColor', ['#c026d3'], DEFAULT_SMC_MTF_SETTINGS.bbmaMa5LoColor!],
            ['bbmaMa10LoColor', ['#0f766e', '#0d9488'], DEFAULT_SMC_MTF_SETTINGS.bbmaMa10LoColor!],
            ['bbmaEma50Color', ['#059669', '#089981'], DEFAULT_SMC_MTF_SETTINGS.bbmaEma50Color!],
            ['bbmaBbColorTF2', ['#64748b'], DEFAULT_SMC_MTF_SETTINGS.bbmaBbColorTF2!],
            ['bbmaBullColorTF1', ['#089981', '#059669'], DEFAULT_SMC_MTF_SETTINGS.bbmaBullColorTF1!],
            ['bbmaBearColorTF1', ['#e11d48', '#f23645', '#dc2626'], DEFAULT_SMC_MTF_SETTINGS.bbmaBearColorTF1!],
          ];
          for (const [key, oldDefaults, nextColor] of bbmaLegacyColorMap) {
            const curVal = parsed[key];
            if (typeof curVal !== 'string' || !curVal.trim() || oldDefaults.includes(curVal.trim().toLowerCase())) {
              (merged as any)[key] = nextColor;
            }
          }
          if (parsed.bbmaLineWidth === undefined || parsed.bbmaLineWidth === 1.2) {
            merged.bbmaLineWidth = DEFAULT_SMC_MTF_SETTINGS.bbmaLineWidth;
          }
          merged._version = 83;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 84) {
          if (!Array.isArray(parsed.maPeriodList)) {
            const migratedMa = resolveMaPeriodList(parsed);
            merged.maPeriodList = migratedMa;
            const activeTfs = collectActiveMaTimeframesFromList(migratedMa);
            if (activeTfs.length > 0) {
              merged.maTimeframes = activeTfs;
            }
          }
          merged._version = 84;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 85) {
          if (!parsed.srMode) {
            merged.srMode = 'msnr';
          }
          if (parsed.srPivotLength === undefined || parsed.srPivotLength === 10) {
            merged.srPivotLength = DEFAULT_SMC_MTF_SETTINGS.srPivotLength;
          }
          if (parsed.srOverlapAtrMul === undefined || parsed.srOverlapAtrMul === 4.0) {
            merged.srOverlapAtrMul = DEFAULT_SMC_MTF_SETTINGS.srOverlapAtrMul;
          }
          if (parsed.srMaxZones === undefined || parsed.srMaxZones === 3) {
            merged.srMaxZones = DEFAULT_SMC_MTF_SETTINGS.srMaxZones;
          }
          if (parsed.srUseVolFilter === true && parsed.srMode === undefined) {
            merged.srUseVolFilter = false;
          }
          merged._version = 85;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 86) {
          if (parsed.showRallySmc === undefined) {
            merged.showRallySmc = DEFAULT_SMC_MTF_SETTINGS.showRallySmc;
          }
          merged._version = 86;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 87) {
          if (!Array.isArray(parsed.rallyTargetTimeframes)) {
            merged.rallyTargetTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyTargetTimeframes || ['CHART'])];
          }
          if (!Array.isArray(parsed.rallyObTimeframes)) {
            merged.rallyObTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyObTimeframes || ['CHART'])];
          }
          if (!Array.isArray(parsed.rallyFiboTimeframes)) {
            merged.rallyFiboTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyFiboTimeframes || ['CHART'])];
          }
          if (!Array.isArray(parsed.rallyEmaTimeframes)) {
            merged.rallyEmaTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyEmaTimeframes || ['CHART'])];
          }
          if (!Array.isArray(parsed.rallyStochTimeframes)) {
            merged.rallyStochTimeframes = [...(DEFAULT_SMC_MTF_SETTINGS.rallyStochTimeframes || ['CHART'])];
          }
          merged._version = 87;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 88) {
          if (parsed.showMarketStructure === undefined) {
            merged.showMarketStructure = DEFAULT_SMC_MTF_SETTINGS.showMarketStructure;
          }
          merged._version = 88;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 89) {
          if (!Array.isArray(parsed.marketStructureTimeframes)) {
            merged.marketStructureTimeframes = [
              ...(DEFAULT_SMC_MTF_SETTINGS.marketStructureTimeframes || ['15', '60']),
            ];
          }
          if (parsed.msExtendBars === undefined) {
            merged.msExtendBars = DEFAULT_SMC_MTF_SETTINGS.msExtendBars;
          }
          if (parsed.msShowTrendBadge === undefined) {
            merged.msShowTrendBadge = DEFAULT_SMC_MTF_SETTINGS.msShowTrendBadge;
          }
          merged._version = 89;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 90) {
          const legacyMsColors = new Set([
            '#0f766e',
            '#b91c1c',
            '#b45309',
            '#1e3a8a',
            '#7f1d1d',
            '#78350f',
          ]);
          const replaceIfLegacy = (field: keyof typeof DEFAULT_SMC_MTF_SETTINGS) => {
            const val = parsed[field];
            if (typeof val === 'string' && legacyMsColors.has(val.trim().toLowerCase())) {
              (merged as unknown as Record<string, unknown>)[field] = DEFAULT_SMC_MTF_SETTINGS[field];
            }
          };
          replaceIfLegacy('msBullColor');
          replaceIfLegacy('msBearColor');
          replaceIfLegacy('msEqColor');
          replaceIfLegacy('msBullColorTF2');
          replaceIfLegacy('msBearColorTF2');
          replaceIfLegacy('msEqColorTF2');
          if (parsed.msShowInducement === undefined) {
            merged.msShowInducement = DEFAULT_SMC_MTF_SETTINGS.msShowInducement;
          }
          if (parsed.msMaxInducements === undefined) {
            merged.msMaxInducements = DEFAULT_SMC_MTF_SETTINGS.msMaxInducements;
          }
          merged._version = 90;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 91) {
          const legacyKeys = [
            'msShowSwingStructure',
            'msShowInternalStructure',
            'msShowSwingLabels',
            'msShowInternalLabels',
            'msSwingLength',
            'msInternalLength',
            'msMaxSwingBreaks',
            'msMaxInternalBreaks',
            'msMaxSwingLabels',
          ];
          const rec = merged as unknown as Record<string, unknown>;
          for (const k of legacyKeys) {
            delete rec[k];
          }
          merged.msPivotLength = DEFAULT_SMC_MTF_SETTINGS.msPivotLength;
          merged.msShowBreaks = DEFAULT_SMC_MTF_SETTINGS.msShowBreaks;
          merged.msShowLabels = DEFAULT_SMC_MTF_SETTINGS.msShowLabels;
          merged.msMaxBreaks = DEFAULT_SMC_MTF_SETTINGS.msMaxBreaks;
          merged.msMaxLabels = DEFAULT_SMC_MTF_SETTINGS.msMaxLabels;
          merged._version = 91;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 92) {
          const oldMsDefaults = new Set([
            '#0f766e',
            '#b91c1c',
            '#b45309',
            '#1e3a8a',
            '#7f1d1d',
            '#78350f',
            '#52796f',
            '#a85c60',
            '#b07d4f',
            '#64748b',
            '#78716c',
          ]);
          const syncIfDefault = (field: keyof typeof DEFAULT_SMC_MTF_SETTINGS) => {
            const val = parsed[field];
            if (typeof val === 'string' && oldMsDefaults.has(val.trim().toLowerCase())) {
              (merged as unknown as Record<string, unknown>)[field] = DEFAULT_SMC_MTF_SETTINGS[field];
            }
          };
          syncIfDefault('msBullColor');
          syncIfDefault('msBearColor');
          syncIfDefault('msEqColor');
          syncIfDefault('msBullColorTF2');
          syncIfDefault('msBearColorTF2');
          syncIfDefault('msEqColorTF2');
          merged._version = 92;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if (!parsed._version || parsed._version < 93) {
          const oldMutedBbmaHexes = new Set(['#64748b', '#475569', '#a85c60', '#b07d4f', '#52796f', '#94a3b8', '#78716c']);
          const migrateBbmaColor = (field: keyof SmcMtfSettings) => {
            const cur = parsed[field];
            if (typeof cur !== 'string' || !cur.trim() || oldMutedBbmaHexes.has(cur.trim().toLowerCase())) {
              (merged as unknown as Record<string, unknown>)[field] = DEFAULT_SMC_MTF_SETTINGS[field];
            }
          };
          migrateBbmaColor('bbmaBbColorTF1');
          migrateBbmaColor('bbmaBbMidColorTF1');
          migrateBbmaColor('bbmaMa5HiColor');
          migrateBbmaColor('bbmaMa10HiColor');
          migrateBbmaColor('bbmaMa5LoColor');
          migrateBbmaColor('bbmaMa10LoColor');
          migrateBbmaColor('bbmaEma50Color');
          migrateBbmaColor('bbmaBbColorTF2');
          migrateBbmaColor('bbmaBullColorTF1');
          migrateBbmaColor('bbmaBearColorTF1');
          migrateBbmaColor('bbmaBullColorTF2');
          migrateBbmaColor('bbmaBearColorTF2');
          if (parsed.bbmaShowTpWajib === undefined) {
            merged.bbmaShowTpWajib = true;
          }
          if (parsed.bbmaLineWidth === undefined || parsed.bbmaLineWidth === 1.05) {
            merged.bbmaLineWidth = DEFAULT_SMC_MTF_SETTINGS.bbmaLineWidth;
          }
          merged._version = 93;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        if ((merged._version ?? 0) < 94) {
          merged.patternRequireRsiDiv = false;
          if (merged.patternRsiPivotLeft === undefined || merged.patternRsiPivotLeft === 5) {
            merged.patternRsiPivotLeft = 3;
          }
          if (merged.patternRsiPivotRight === undefined || merged.patternRsiPivotRight === 5) {
            merged.patternRsiPivotRight = 2;
          }
          if (merged.patternRsiMinGap === undefined || merged.patternRsiMinGap === 5) {
            merged.patternRsiMinGap = 3;
          }
          merged._version = 94;
          try {
            localStorage.setItem('smc_mtf_settings', JSON.stringify(merged));
          } catch {
            // ignore
          }
        }
        return merged;
      }
    } catch {
      // ignore
    }
    return DEFAULT_SMC_MTF_SETTINGS;
  });

  const [isSmcModalOpen, setIsSmcModalOpen] = useState<boolean>(false);
  const [isIndicatorMenuOpen, setIsIndicatorMenuOpen] = useState<boolean>(false);
  const [smcInitialTab, setSmcInitialTab] = useState<TabType>('ob');

  // TradingView-style Undo / Redo keyboard shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z)
  useEffect(() => {
    const handleUndoRedoShortcut = (e: KeyboardEvent) => {
      if (activeTab !== 'chart') return;
      if (e.altKey) return;
      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (
        isPairPageOpen ||
        isCalendarModalOpen ||
        isTimeframeModalOpen ||
        isChartSettingsOpen ||
        isSmcModalOpen ||
        isSnapshotModalOpen ||
        isTodayNewsModalOpen ||
        isMetaTraderConnectOpen ||
        isAiSettingsOpen ||
        isAiAnalysisOpen ||
        isPenToolbarOpen
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        penHistoryActionsRef.current?.undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        penHistoryActionsRef.current?.redo();
      }
    };
    window.addEventListener('keydown', handleUndoRedoShortcut);
    return () => window.removeEventListener('keydown', handleUndoRedoShortcut);
  }, [
    activeTab,
    isPairPageOpen,
    isCalendarModalOpen,
    isTimeframeModalOpen,
    isChartSettingsOpen,
    isSmcModalOpen,
    isSnapshotModalOpen,
    isTodayNewsModalOpen,
    isMetaTraderConnectOpen,
    isAiSettingsOpen,
    isAiAnalysisOpen,
    isPenToolbarOpen,
  ]);

  const handleOpenSmcModal = useCallback((tab: TabType = 'ob') => {
    setSmcInitialTab(tab);
    setIsSmcModalOpen(true);
  }, []);

  const activeSmcIndicatorCount = useMemo(() => {
    if (!smcSettings?.enabled) return 0;
    return [
      isChartMtfIndicatorActive(smcSettings, 'ob'),
      isChartMtfIndicatorActive(smcSettings, 'liq'),
      isChartMtfIndicatorActive(smcSettings, 'fvg'),
      isChartMtfIndicatorActive(smcSettings, 'fib'),
      isChartMtfIndicatorActive(smcSettings, 'tl'),
      isChartMtfIndicatorActive(smcSettings, 'sr'),
      isChartMtfIndicatorActive(smcSettings, 'ocl'),
      isChartMtfIndicatorActive(smcSettings, 'daily_bias'),
      Boolean(smcSettings.showSessions),
      isChartMtfIndicatorActive(smcSettings, 'kramat'),
      isChartMtfIndicatorActive(smcSettings, 'vp'),
      isChartMtfIndicatorActive(smcSettings, 'obos'),
      isChartMtfIndicatorActive(smcSettings, 'butterfly'),
      isChartMtfIndicatorActive(smcSettings, 'candle_patterns'),
      isChartMtfIndicatorActive(smcSettings, 'bbma'),
      isChartMtfIndicatorActive(smcSettings, 'ma'),
      Boolean(smcSettings.showRallySmc),
      isChartMtfIndicatorActive(smcSettings, 'market_structure'),
    ].filter(Boolean).length;
  }, [smcSettings]);
  smcSettingsRef.current = smcSettings;

  const handleApplySmcSettingsFromHistory = useCallback((nextSettings: SmcMtfSettings) => {
    smcSettingsRef.current = nextSettings;
    setSmcSettings(nextSettings);
    try {
      localStorage.setItem('smc_mtf_settings', JSON.stringify(nextSettings));
    } catch {
      // ignore
    }
  }, []);

  const handleUpdateSmcSettings = useCallback((newSettings: Partial<SmcMtfSettings>) => {
    const prev = smcSettingsRef.current;
    const base =
      prev.enabled === false && newSettings.enabled === true
        ? {
            ...prev,
            showOBs: false,
            showBBs: false,
            showLiquidity: false,
            show_fvg: false,
            show_fvg2: false,
            showFibInput: false,
            showFib2Input: false,
            showTrendlines: false,
            showSR: false,
            showOcl: false,
            showDailyBias: false,
            showKramat: false,
            showVolumeProfile: false,
            showObOs: false,
            showButterfly: false,
            showCandlePatterns: false,
            showBbma: false,
            showMovingAverages: false,
            showSessions: false,
            showRallySmc: false,
            showMarketStructure: false,
          }
        : prev;
    const updated = { ...base, ...newSettings };
    smcSettingsRef.current = updated;
    setSmcSettings(updated);
    try {
      localStorage.setItem('smc_mtf_settings', JSON.stringify(updated));
    } catch {
      // ignore
    }
    if (!areSmcSettingsEqual(prev, updated)) {
      const desc = describeSmcSettingsChange(prev, updated);
      penHistoryActionsRef.current?.recordSmcHistory?.(
        prev,
        updated,
        desc.label,
        desc.originalLabel,
        desc.mergeKey
      );
    }
  }, []);

  const handleResetSmcSettings = useCallback(() => {
    const prev = smcSettingsRef.current;
    smcSettingsRef.current = DEFAULT_SMC_MTF_SETTINGS;
    setSmcSettings(DEFAULT_SMC_MTF_SETTINGS);
    try {
      localStorage.setItem('smc_mtf_settings', JSON.stringify(DEFAULT_SMC_MTF_SETTINGS));
    } catch {
      // ignore
    }
    if (!areSmcSettingsEqual(prev, DEFAULT_SMC_MTF_SETTINGS)) {
      penHistoryActionsRef.current?.recordSmcHistory?.(
        prev,
        DEFAULT_SMC_MTF_SETTINGS,
        'Reset Indikator',
        'Reset Indicators'
      );
    }
  }, []);

  const [economicEvents, setEconomicEvents] = useState<EconomicEvent[]>(() => getInitialEconomicEvents());
  const [isCalendarLoading, setIsCalendarLoading] = useState<boolean>(() => getInitialEconomicEvents().length === 0);
  const [calendarLastUpdated, setCalendarLastUpdated] = useState<Date | null>(() => new Date());
  const [calendarImpactFilter, setCalendarImpactFilter] = useState<CalendarImpactFilter>(() =>
    getSavedCalendarImpactFilter()
  );
  const [chartEconomicSheetState, setChartEconomicSheetState] = useState<{
    events: EconomicEvent[];
    markerKey: string;
  } | null>(null);

  const handleChangeCalendarImpactFilter = useCallback((next: CalendarImpactFilter) => {
    saveCalendarImpactFilter(next);
    setCalendarImpactFilter(next);
    setChartEconomicSheetState(null);
  }, []);

  // Apply live cross-server / cross-tab synced settings immediately without reloading
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBridgeStorageUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ keys?: string[] }>).detail;
      const keys = Array.isArray(detail?.keys) ? detail.keys : [];
      if (keys.length === 0) return;

      const keySet = new Set(keys);

      if (keySet.has(STORAGE_KEY_SETTINGS)) {
        try {
          const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              const merged: ChartSettings = { ...DEFAULT_CHART_SETTINGS, ...parsed };
              setChartSettings((prev) =>
                JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged
              );
            }
          }
        } catch {
          // ignore malformed settings JSON
        }
      }

      if (keySet.has('smc_mtf_settings')) {
        try {
          const raw = localStorage.getItem('smc_mtf_settings');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              setSmcSettings((prev) => {
                const merged: SmcMtfSettings = { ...prev, ...parsed };
                return JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged;
              });
            }
          }
        } catch {
          // ignore malformed SMC settings JSON
        }
      }

      if (keySet.has(STORAGE_KEY_GRANULARITY)) {
        try {
          const raw = localStorage.getItem(STORAGE_KEY_GRANULARITY);
          const parsed = raw ? parseInt(raw, 10) : NaN;
          if (Number.isFinite(parsed) && parsed > 0) {
            setGranularity((prev) => (prev === parsed ? prev : parsed));
          }
        } catch {
          // ignore
        }
      }

      if (keySet.has(STORAGE_KEY_SYMBOL) || keySet.has(STORAGE_KEY_SYMBOL_INFO)) {
        try {
          const nextSym = resolveInitialSavedSymbol();
          if (nextSym?.id) {
            setCurrentSymbol((prev) => (prev.id === nextSym.id ? prev : nextSym));
          }
        } catch {
          // ignore
        }
      }

      if (keySet.has(CALENDAR_IMPACT_STORAGE_KEY)) {
        const nextFilter = getSavedCalendarImpactFilter();
        setCalendarImpactFilter((prev) => (prev === nextFilter ? prev : nextFilter));
      }

      if (keySet.has('masterfx_pen_magnet_mode')) {
        try {
          const raw = localStorage.getItem('masterfx_pen_magnet_mode');
          if (raw === 'off' || raw === 'weak' || raw === 'strong') {
            setMagnetMode((prev) => (prev === raw ? prev : raw));
          }
        } catch {
          // ignore
        }
      }

      if (keySet.has('masterfx_stay_in_drawing_mode')) {
        try {
          const raw = localStorage.getItem('masterfx_stay_in_drawing_mode');
          if (raw === 'true' || raw === 'false') {
            const nextBool = raw === 'true';
            setStayInDrawingMode((prev) => (prev === nextBool ? prev : nextBool));
          }
        } catch {
          // ignore
        }
      }

      if (keySet.has('masterfx_backtest_account_v1')) {
        try {
          const nextAcct = loadBacktestAccount();
          setBacktestAccount((prev) =>
            JSON.stringify(prev) === JSON.stringify(nextAcct) ? prev : nextAcct
          );
        } catch {
          // ignore
        }
      }

      if (keySet.has('masterfx_trading_mode_v1')) {
        try {
          const nextMode = journalService.getTradingMode();
          setTradingMode((prev) => (prev === nextMode ? prev : nextMode));
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener(BRIDGE_STORAGE_UPDATED_EVENT, onBridgeStorageUpdated);
    return () => window.removeEventListener(BRIDGE_STORAGE_UPDATED_EVENT, onBridgeStorageUpdated);
  }, []);

  const handleSelectChartEconomicEvents = useCallback(
    (events: EconomicEvent[], markerKey: string) => {
      setChartEconomicSheetState({ events, markerKey });
    },
    []
  );

  useEffect(() => {
    setChartEconomicSheetState(null);
  }, [currentSymbol.id]);

  // Live reactive news headlines state for active symbol
  const [newsHeadlines, setNewsHeadlines] = useState<NewsArticleSummary[]>(() => newsPreloader.getHeadlines(currentSymbol.code));

  useEffect(() => {
    setNewsHeadlines(newsPreloader.getHeadlines(currentSymbol.code));
    const unsub = newsPreloader.onNewsUpdate((sym) => {
      if (!sym || sym === currentSymbol.code) {
        setNewsHeadlines(newsPreloader.getHeadlines(currentSymbol.code));
      }
    });
    return () => unsub();
  }, [currentSymbol.code]);

  const calendarFetchSeqRef = useRef<number>(0);

  // Fetch Economic Calendar Events from backend proxy (Full Current Month, all impact levels)
  const loadEconomicEvents = useCallback(async () => {
    const seq = ++calendarFetchSeqRef.current;
    setIsCalendarLoading(true);
    try {
      const now = new Date();
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0)).toISOString();
      const endOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999)).toISOString();

      const events = await fetchEconomicEvents({
        from: startOfMonth,
        to: endOfMonth,
        countries: ['US', 'EU', 'DE', 'FR', 'GB', 'JP', 'AU', 'CA', 'CH', 'NZ'],
        minImportance: -1,
      });
      if (calendarFetchSeqRef.current === seq && events && events.length > 0) {
        setEconomicEvents(events);
        setCalendarLastUpdated(new Date());
      }
    } catch {
      // Handled silently with resilient fallback data
    } finally {
      if (calendarFetchSeqRef.current === seq) {
        setIsCalendarLoading(false);
      }
    }
  }, []);

  const dayOpenPriceRef = useRef<number | null>(dayOpenPrice);
  dayOpenPriceRef.current = dayOpenPrice;

  // Fetch on mount, load economic events & background preload all pairs/timeframes and all news
  // Deferred cleanly and skipped while a server iframe covers the host UI
  useEffect(() => {
    if (activeIframeServer) return;
    // Start fast background candle preloader almost immediately so chart & Robot Sinyal are instant
    const fastPreloadTimer = setTimeout(() => {
      if (activeIframeServerRef.current) return;
      historyPreloader.startPreload(
        currentSymbolRef.current.id,
        granularityRef.current,
        currentSymbolRef.current
      );
    }, 250);

    const initTimer = setTimeout(() => {
      if (activeIframeServerRef.current) return;
      loadEconomicEvents();
      // Non-blocking background pre-load of all real news headlines and articles
      newsPreloader.startPreload(currentSymbolRef.current.code);
    }, 1800);

    // If background preloader finishes downloading candles for the active chart while still loading, display instantly
    const unsubCache = subscribeCandlesCacheUpdated((symId, gran, freshCandles) => {
      if (
        symId !== currentSymbolRef.current.id ||
        gran !== granularityRef.current ||
        !freshCandles ||
        freshCandles.length < 10
      ) {
        return;
      }
      if (!isHistoryReadyRef.current || candlesRef.current.length === 0) {
        candlesRef.current = freshCandles;
        setCandles(freshCandles);
        setIsHistoryReady(true);
        isHistoryReadyRef.current = true;
        setIsHistoryLoading(false);
        setReplayIndex(freshCandles.length - 1);
      }
    });

    const interval = setInterval(() => {
      if (activeIframeServerRef.current) return;
      loadEconomicEvents();
    }, 120000);

    return () => {
      clearTimeout(fastPreloadTimer);
      clearTimeout(initTimer);
      clearInterval(interval);
      unsubCache();
    };
  }, [loadEconomicEvents, activeIframeServer]);

  // Automatic Replay playback timer loop - drift-free & decoupled from background ticks
  useEffect(() => {
    if (!isReplayActive || !isPlaying) return;

    const timer = setInterval(() => {
      const total = candlesRef.current?.length || 0;
      const curr = replayIndexRef.current;
      if (curr >= total - 1) {
        setIsPlaying(false);
        return;
      }
      const nextIdx = curr + 1;
      replayIndexRef.current = nextIdx;
      setReplayIndex(nextIdx);
    }, replaySpeed);

    return () => clearInterval(timer);
  }, [isReplayActive, isPlaying, replaySpeed]);

  // Fallback watchdog: if initial history fetch is delayed but candles exist, ensure UI unblocks
  useEffect(() => {
    if (!isHistoryReady && candles.length >= 50 && !isHistoryLoading) {
      const fallbackTimer = setTimeout(() => {
        setIsHistoryReady(true);
        isHistoryReadyRef.current = true;
      }, 3000);
      return () => clearTimeout(fallbackTimer);
    }
  }, [isHistoryReady, candles.length, isHistoryLoading]);

  // Auto-heal on startup & app resume:
  // Whenever user exits and returns to the app, or if cached bars have an intra-session gap,
  // load until all data is completed with zero UI distortion.
  useEffect(() => {
    const triggerResync = () => {
      if (vpsConnectedRef.current) {
        vpsStreamService.subscribeChartAndConfig({ forceSubscribe: true });
      } else {
        biquoteService.syncGap(true);
      }
    };

    // 1. Startup check for existing gap in cache (heals current cached gaps immediately)
    if (candles.length > 0 && hasRecentIntraSessionGap(candles, granularityRef.current)) {
      triggerResync();
    }

    // 2. Active app resume listener
    const handleAppResume = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible') {
        const activeGran = granularityRef.current;
        const currentCandles = candlesRef.current;
        const nowSec = Math.floor(Date.now() / 1000);

        if (currentCandles && currentCandles.length > 0) {
          const lastCandle = currentCandles[currentCandles.length - 1];
          const hasGap = hasRecentIntraSessionGap(currentCandles, activeGran);
          const isElapsed =
            lastCandle &&
            nowSec - lastCandle.time > Math.max(activeGran * 1.5, 90) &&
            !isScheduledMarketClosure(lastCandle.time, nowSec);

          if (hasGap || isElapsed) {
            triggerResync();
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleAppResume);
    window.addEventListener('focus', handleAppResume);
    window.addEventListener('pageshow', handleAppResume);
    window.addEventListener('online', handleAppResume);

    return () => {
      document.removeEventListener('visibilitychange', handleAppResume);
      window.removeEventListener('focus', handleAppResume);
      window.removeEventListener('pageshow', handleAppResume);
      window.removeEventListener('online', handleAppResume);
    };
  }, []);

  // Optimize live candle updates with minimal array allocation (local fallback when VPS WS is offline)
  useEffect(() => {
    const onLoadingState = (isLoading: boolean, isMore: boolean) => {
      if (vpsConnectedRef.current) return;
      if (isMore) {
        setIsLoadingMoreHistory(isLoading);
      } else {
        setIsHistoryLoading(isLoading);
      }
    };

    const onHistory = (historyCandles: Candle[], targetSymbolId?: string, targetGranularity?: number) => {
        if (vpsConnectedRef.current) return;
        // Ignore live history refreshes while replay mode already has a frozen dataset loaded
        if (isReplayActiveRef.current && isHistoryReadyRef.current && candlesRef.current.length > 0) {
          return;
        }
        // Discard responses that were fetched for an older or different symbol/timeframe
        if (targetSymbolId && targetSymbolId !== currentSymbolRef.current.id) {
          return;
        }
        if (targetGranularity && targetGranularity !== granularityRef.current) {
          return;
        }
        if (!historyCandles || historyCandles.length === 0) {
          return;
        }
        const activeGranularity = granularityRef.current;
        const activeSymbol = currentSymbolRef.current;
        if (!isCandlesMatchingGranularity(historyCandles, activeGranularity)) {
          return;
        }

        const cleanHistory = activeGranularity > 60
          ? deduplicateCollidingBarsClient(historyCandles, activeGranularity)
          : historyCandles;

        const minBars = activeSymbol.isBrokerLive || activeGranularity >= 86400 ? 1 : 20;
        if (cleanHistory.length < minBars) {
          return;
        }

        candlesRef.current = cleanHistory;
        setCandles(cleanHistory);
        setIsHistoryReady(true);
        isHistoryReadyRef.current = true;
        setIsHistoryLoading(false);
        saveCandlesCache(activeSymbol.id, activeGranularity, cleanHistory);
        setErrorMessage(null);
        const last = cleanHistory[cleanHistory.length - 1];
        if (last) {
          const open24h = calculate24hOpen(cleanHistory, activeSymbol, last.close);
          setDayOpenPrice(open24h);
          setLivePrice(last.close);
          livePriceRef.current = last.close;
          setLivePriceSymbolId(activeSymbol.id);
          livePriceSymbolIdRef.current = activeSymbol.id;
          setPrevPrice(last.open);
          setReplayIndex((curr) => (!isReplayActiveRef.current ? cleanHistory.length - 1 : Math.min(curr, cleanHistory.length - 1)));
          marketPriceService.updateSymbolDailyStats(activeSymbol.id, last.close, open24h);

          if (activeSymbol.isBrokerLive && journalService.getSession()) {
            const brokerKey = activeSymbol.brokerSymbol || activeSymbol.code;
            const latestStreamQuote =
              journalService.getLiveQuotes()[brokerKey] ||
              Object.values(journalService.getLiveQuotes()).find(
                (q) => q.symbol.toUpperCase() === brokerKey.toUpperCase()
              );
            if (latestStreamQuote) {
              biquoteService.pushBrokerTick(activeSymbol.id, {
                ...latestStreamQuote,
                fromSnapshot: true,
              });
            }
          }
        }
      };

    const onLiveCandle = (
      liveCandle: Candle,
      isNewCandle: boolean,
      meta?: { isLiveTick?: boolean; fromSnapshot?: boolean }
    ) => {
        if (isReplayActiveRef.current) return;
        const isMrpcSource = biquoteService.getLatestTick()?.source === 'mrpc';
        const vpsBrokerStale =
          !vpsConnectedRef.current || Date.now() - lastVpsBrokerTickAtMsRef.current > 1000;
        if (vpsConnectedRef.current && !(isMrpcSource && vpsBrokerStale)) return;
        // Do not accept live ticks before historical candle dataset is fully ready
        if (!isHistoryReadyRef.current) {
          return;
        }
        // When broker live quote is driving a bq_broker_* chart symbol, skip competing BiQuote ticks (allow MRPC ticks)
        const curSym = currentSymbolRef.current;
        if (!isMrpcSource && curSym.isBrokerLive && journalService.getSession()) {
          return;
        }

        if (
          !liveCandle ||
          typeof liveCandle.close !== 'number' ||
          isNaN(liveCandle.close) ||
          liveCandle.close <= 0 ||
          typeof liveCandle.time !== 'number' ||
          isNaN(liveCandle.time) ||
          liveCandle.time <= 0
        ) {
          return;
        }

        const validOpen = typeof liveCandle.open === 'number' && !isNaN(liveCandle.open) ? liveCandle.open : liveCandle.close;
        const validHigh = typeof liveCandle.high === 'number' && !isNaN(liveCandle.high) ? liveCandle.high : Math.max(validOpen, liveCandle.close);
        const validLow = typeof liveCandle.low === 'number' && !isNaN(liveCandle.low) ? liveCandle.low : Math.min(validOpen, liveCandle.close);
        const normalizedLive: Candle = {
          time: liveCandle.time,
          open: validOpen,
          high: validHigh,
          low: validLow,
          close: liveCandle.close,
          volume: liveCandle.volume,
        };

        const activeGran = granularityRef.current;
        const activeSym = currentSymbolRef.current;

        const prevLive = livePriceRef.current;
        const priceChanged = prevLive !== null && prevLive !== normalizedLive.close;
        livePriceRef.current = normalizedLive.close;
        livePriceSymbolIdRef.current = activeSym.id;

        const tickNowMs = Date.now();
        const flushLivePriceState = () => {
          livePriceFlushTimerRef.current = null;
          const pending = pendingLivePriceFlushRef.current;
          if (!pending) return;
          if (idleScheduler.getIsInteracting()) {
            livePriceFlushTimerRef.current = window.setTimeout(flushLivePriceState, 80);
            return;
          }
          pendingLivePriceFlushRef.current = null;
          lastLivePriceFlushAtRef.current = Date.now();
          if (pending.prevPrice !== null && pending.prevPrice !== pending.price) {
            setPrevPrice(pending.prevPrice);
          }
          setLivePrice(pending.price);
          setLivePriceSymbolId(pending.symbolId);
        };

        const priceMinIntervalMs = activeTabRef.current === 'chart' ? 45 : 1500;
        const priceElapsed = tickNowMs - lastLivePriceFlushAtRef.current;
        if (
          !idleScheduler.getIsInteracting() &&
          livePriceFlushTimerRef.current === null &&
          (isNewCandle || priceElapsed >= priceMinIntervalMs)
        ) {
          lastLivePriceFlushAtRef.current = tickNowMs;
          if (priceChanged) setPrevPrice(prevLive);
          setLivePrice(normalizedLive.close);
          setLivePriceSymbolId(activeSym.id);
        } else {
          pendingLivePriceFlushRef.current = {
            price: normalizedLive.close,
            prevPrice: priceChanged ? prevLive : pendingLivePriceFlushRef.current?.prevPrice ?? null,
            symbolId: activeSym.id,
          };
          if (livePriceFlushTimerRef.current === null) {
            livePriceFlushTimerRef.current = window.setTimeout(
              flushLivePriceState,
              idleScheduler.getIsInteracting() ? 80 : Math.max(16, priceMinIntervalMs - priceElapsed)
            );
          }
        }

        const isCurrentTickBar = normalizedLive.time + activeGran > Math.floor(tickNowMs / 1000) - 15;
        const isGenuineStreamTick = meta ? meta.isLiveTick === true : !meta;
        if (
          activeTabRef.current === 'chart' &&
          isGenuineStreamTick &&
          (isCurrentTickBar || priceChanged) &&
          (priceChanged || isNewCandle || !meta?.fromSnapshot) &&
          tickNowMs - lastLiveTickStateSyncRef.current >= 400
        ) {
          lastLiveTickStateSyncRef.current = tickNowMs;
          setLastLiveTickAtMs(tickNowMs);
        }

        // Keep display sync with market price service when not in authoritative MetaTrader broker mode
        // (applyBrokerLiveQuotes already updates exact Bid/Ask tickers synchronously for MetaTrader).
        if (tradingModeRef.current !== 'metatrader' && !activeSym.isBrokerLive) {
          marketPriceService.updateSymbolPrice(
            activeSym.id,
            normalizedLive.close,
            dayOpenPriceRef.current || undefined,
            false
          );
        }

        const saveThrottledCache = (symId: string, gran: number, data: Candle[], force = false) => {
          const now = Date.now();
          if (force || isNewCandle || now - lastCacheSaveTimeRef.current >= 15000) {
            lastCacheSaveTimeRef.current = now;
            saveCandlesCache(symId, gran, data);
          }
        };

        // When user is on another tab (Robot/News/Journal/Community/Account) or actively touching/scrolling,
        // skip copying the full candle array on same-bar ticks to keep mobile UI instant at 60/120fps.
        const candleMinIntervalMs = activeTabRef.current === 'chart' ? 45 : 1500;
        if (
          !isNewCandle &&
          (idleScheduler.getIsInteracting() || tickNowMs - lastCandleCommitAtRef.current < candleMinIntervalMs)
        ) {
          return;
        }
        lastCandleCommitAtRef.current = tickNowMs;

        setCandles((prev) => {
          if (!prev || prev.length === 0) return [normalizedLive];

          // Guard against appending live tick onto candles from previous timeframe
          if (!isCandlesMatchingGranularity(prev, activeGran)) {
            return prev;
          }

          const lastIndex = prev.length - 1;
          const last = prev[lastIndex];
          if (!last) return prev.concat(normalizedLive);

          if (normalizedLive.time > last.time) {
            // Anti-collision guard: if tick is closer than 70% of timeframe interval to last candle,
            // it belongs to the current open session! Update last candle instead of appending duplicate!
            if (activeGran > 60 && normalizedLive.time - last.time < activeGran * 0.70) {
              const updatedLast: Candle = {
                time: last.time,
                open: last.open,
                high: Math.max(last.high, normalizedLive.high),
                low: Math.min(last.low, normalizedLive.low),
                close: normalizedLive.close,
                volume: (last.volume || 1) + 1,
              };
              const updated = [...prev];
              updated[lastIndex] = updatedLast;
              saveThrottledCache(activeSym.id, activeGran, updated);
              return updated;
            }

            // Anti-gap guard: If incoming tick is significantly ahead of last candle (> 1.8 * timeframe),
            // and NOT a normal scheduled market closure, the app was paused/closed/backgrounded and bars are missing!
            // Do NOT append an isolated candle creating a visible gap!
            const isGap = normalizedLive.time - last.time > Math.max(activeGran * 1.8, 120) && !isScheduledMarketClosure(last.time, normalizedLive.time);
            if (isGap) {
              biquoteService.syncGap(true);
              return prev;
            }

            const next = prev.concat(normalizedLive);
            saveThrottledCache(activeSym.id, activeGran, next, true);
            return next;
          }

          // Search backwards for the candle matching normalizedLive.time
          let targetIdx = -1;
          for (let i = prev.length - 1; i >= Math.max(0, prev.length - 15); i--) {
            if (prev[i].time === normalizedLive.time) {
              targetIdx = i;
              break;
            }
          }

          if (targetIdx !== -1) {
            const existing = prev[targetIdx];
            if (
              existing.close === normalizedLive.close &&
              existing.high >= normalizedLive.high &&
              existing.low <= normalizedLive.low &&
              existing.open === normalizedLive.open
            ) {
              return prev;
            }

            // Protect against corrupted or stale cached candles (> 10% close gap or > 0.05% open feed mismatch)
            const isCorrupted =
              Math.abs(existing.close - normalizedLive.close) / Math.max(existing.close, 1e-9) > 0.10 ||
              (existing.open > 0 &&
                normalizedLive.open > 0 &&
                Math.abs(existing.open - normalizedLive.open) / Math.max(normalizedLive.open, 1e-9) > 0.0005);
            const updatedCandle: Candle = isCorrupted
              ? normalizedLive
              : {
                  time: normalizedLive.time,
                  open: existing.open,
                  high: Math.max(existing.high, normalizedLive.high),
                  low: Math.min(existing.low, normalizedLive.low),
                  close: normalizedLive.close,
                  volume: (existing.volume || 0) + 1,
                };

            const updated = [...prev];
            updated[targetIdx] = updatedCandle;
            saveThrottledCache(activeSym.id, activeGran, updated);
            return updated;
          }

          return prev;
        });
      };

    const onStatus = (status: ConnectionStatus, _latency?: number, error?: string) => {
      if (vpsConnectedRef.current) return;
      setConnectionStatus(status);
      if (error) setErrorMessage(error);
      else if (status === 'connected') setErrorMessage(null);
    };

    const onBatchTick = (batch: Candle[]) => {
        if (vpsConnectedRef.current) return;
        if (isReplayActiveRef.current) return;
        if (!isHistoryReadyRef.current || !batch || batch.length === 0) return;
        const curSym = currentSymbolRef.current;
        if (curSym.isBrokerLive && journalService.getSession()) {
          return;
        }

        const activeGran = granularityRef.current;
        const activeSym = currentSymbolRef.current;

        const latest = batch[batch.length - 1];
        if (latest && typeof latest.close === 'number' && !isNaN(latest.close) && latest.close > 0) {
          const prevLive = livePriceRef.current;
          const priceChanged = prevLive !== null && prevLive !== latest.close;
          if (priceChanged) {
            setPrevPrice(prevLive);
          }
          livePriceRef.current = latest.close;
          setLivePrice(latest.close);
          livePriceSymbolIdRef.current = activeSym.id;
          setLivePriceSymbolId(activeSym.id);
          const batchNowMs = Date.now();
          if (priceChanged && batchNowMs - lastLiveTickStateSyncRef.current >= 250) {
            lastLiveTickStateSyncRef.current = batchNowMs;
            setLastLiveTickAtMs(batchNowMs);
          }
          marketPriceService.updateSymbolPrice(activeSym.id, latest.close, dayOpenPriceRef.current || undefined);
        }

        setCandles((prev) => {
          if (!prev || prev.length === 0) return batch;

          // Guard against batch tick onto candles from mismatched timeframe
          if (!isCandlesMatchingGranularity(prev, activeGran)) {
            return prev;
          }

          let next = prev;
          let modified = false;

          for (const item of batch) {
            if (
              !item ||
              typeof item.time !== 'number' ||
              isNaN(item.time) ||
              item.time <= 0 ||
              typeof item.close !== 'number' ||
              isNaN(item.close) ||
              item.close <= 0
            ) {
              continue;
            }

            const validOpen = typeof item.open === 'number' && !isNaN(item.open) ? item.open : item.close;
            const validHigh = typeof item.high === 'number' && !isNaN(item.high) ? item.high : Math.max(validOpen, item.close);
            const validLow = typeof item.low === 'number' && !isNaN(item.low) ? item.low : Math.min(validOpen, item.close);
            const normalized: Candle = {
              time: item.time,
              open: validOpen,
              high: validHigh,
              low: validLow,
              close: item.close,
            };

            const lastCandle = next[next.length - 1];
            if (normalized.time > lastCandle.time) {
              if (activeGran > 60 && normalized.time - lastCandle.time < activeGran * 0.70) {
                if (!modified) {
                  next = [...next];
                  modified = true;
                }
                next[next.length - 1] = {
                  time: lastCandle.time,
                  open: lastCandle.open,
                  high: Math.max(lastCandle.high, normalized.high),
                  low: Math.min(lastCandle.low, normalized.low),
                  close: normalized.close,
                  volume: (lastCandle.volume || 1) + 1,
                };
                continue;
              }

              // Anti-gap guard: If batch candle is significantly ahead of last candle, trigger backfill
              const isGap = normalized.time - lastCandle.time > Math.max(activeGran * 1.8, 120) && !isScheduledMarketClosure(lastCandle.time, normalized.time);
              if (isGap) {
                biquoteService.syncGap(true);
                continue;
              }

              if (!modified) {
                next = [...next];
                modified = true;
              }
              next.push(normalized);
            } else {
              let foundIdx = -1;
              for (let i = next.length - 1; i >= Math.max(0, next.length - 15); i--) {
                if (next[i].time === normalized.time) {
                  foundIdx = i;
                  break;
                }
              }

              if (foundIdx !== -1) {
                const existing = next[foundIdx];
                if (
                  existing.close !== normalized.close ||
                  existing.high !== normalized.high ||
                  existing.low !== normalized.low ||
                  existing.open !== normalized.open
                ) {
                  if (!modified) {
                    next = [...next];
                    modified = true;
                  }
                  next[foundIdx] = {
                    time: normalized.time,
                    open: normalized.open,
                    high: Math.max(existing.high, normalized.high),
                    low: Math.min(existing.low, normalized.low),
                    close: normalized.close,
                  };
                }
              }
            }
          }

          if (modified) {
            saveCandlesCache(activeSym.id, activeGran, next);
          }

          return modified ? next : prev;
        });
      };

    const onEarlierCandles = (earlierCandles: Candle[]) => {
      if (vpsConnectedRef.current) return;
      if (loadMoreMetaRef.current?.safetyTimer) {
        clearTimeout(loadMoreMetaRef.current.safetyTimer);
        loadMoreMetaRef.current.safetyTimer = null;
      }
      isLoadingMoreHistoryRef.current = false;
      setIsLoadingMoreHistory(false);
      if (!earlierCandles || earlierCandles.length === 0) return;
      const activeGran = granularityRef.current;
      const activeSym = currentSymbolRef.current;
      if (!isCandlesMatchingGranularity(earlierCandles, activeGran)) return;

      setCandles((prev) => {
        if (!prev || prev.length === 0) return earlierCandles;
        if (!isCandlesMatchingGranularity(prev, activeGran)) return prev;

        const oldestExistingTime = prev[0].time;
        const validEarlier = earlierCandles.filter((c) => c.time < oldestExistingTime);
        if (validEarlier.length === 0) return prev;
        const combined = validEarlier.concat(prev);
        if (isReplayActiveRef.current) {
          const shift = validEarlier.length;
          replayIndexRef.current = Math.min(combined.length - 1, replayIndexRef.current + shift);
          setReplayIndex((curr) => Math.min(combined.length - 1, curr + shift));
        }
        markCandlesVerifiedClean(combined, activeGran);
        setTimeout(() => {
          saveCandlesCache(activeSym.id, activeGran, combined);
        }, 0);
        return combined;
      });
    };

    biquoteService.setCallbacks(
      onHistory,
      onLiveCandle,
      onStatus,
      onBatchTick,
      onEarlierCandles,
      onLoadingState
    );

    const activateLocalFallback = () => {
      if (fallbackConnectTimer !== null) {
        clearTimeout(fallbackConnectTimer);
        fallbackConnectTimer = null;
      }
      vpsBootPendingRef.current = false;
      setVpsBootPending(false);
      if (!vpsConnectedRef.current) {
        biquoteService.connect(currentSymbolRef.current.id, granularityRef.current);
        historyPreloader.startPreload(currentSymbolRef.current.id, granularityRef.current);
      }
    };

    let fallbackConnectTimer: number | null = window.setTimeout(activateLocalFallback, 600);

    const unsubConn = vpsStreamService.onConnectionChange((connected) => {
      vpsConnectedRef.current = connected;
      setVpsConnected(connected);
      const httpLive = vpsAutoTradeService.isHttpSignalsAuthorityLive();
      const vpsSignalsLive = connected || httpLive;
      autoSignalService.setVpsAuthorityActive(vpsSignalsLive);
      autoSignalService.setVpsBrokerAuthorityActive(
        Boolean(vpsSignalsLive && vpsAutoTradeService.getSnapshot().status?.mtConnected)
      );

      if (connected) {
        vpsBootPendingRef.current = false;
        setVpsBootPending(false);
        if (fallbackConnectTimer !== null) {
          clearTimeout(fallbackConnectTimer);
          fallbackConnectTimer = null;
        }
        setConnectionStatus('connected');
        setErrorMessage(null);
        // Keep fast local IndexedDB cache warm in background even while VPS stream is connected
        historyPreloader.startPreload(
          currentSymbolRef.current.id,
          granularityRef.current,
          currentSymbolRef.current
        );
        biquoteService.disconnect();
      } else if (vpsStreamService.hasInitialHandshakeFailed()) {
        vpsSupportsCandlePatternsRef.current = null;
        vpsSupportsBbmaRef.current = null;
        vpsSupportsMaRef.current = null;
        vpsSupportsRallySmcRef.current = null;
        vpsSupportsMarketStructureRef.current = null;
        activateLocalFallback();
      } else {
        vpsSupportsCandlePatternsRef.current = null;
        vpsSupportsBbmaRef.current = null;
        vpsSupportsMaRef.current = null;
        vpsSupportsRallySmcRef.current = null;
        vpsSupportsMarketStructureRef.current = null;
        if (fallbackConnectTimer !== null) {
          clearTimeout(fallbackConnectTimer);
        }
        fallbackConnectTimer = window.setTimeout(() => {
          fallbackConnectTimer = null;
          vpsBootPendingRef.current = false;
          setVpsBootPending(false);
          if (!vpsConnectedRef.current) {
            biquoteService.connect(currentSymbolRef.current.id, granularityRef.current);
            historyPreloader.resume(currentSymbolRef.current.id, granularityRef.current);
          }
        }, 600);
      }
    });

    const unsubHistory = vpsStreamService.onHistorySnapshot((evt) => {
      if (evt.symbolId !== currentSymbolRef.current.id || evt.granularity !== granularityRef.current) {
        return;
      }

      if (evt.earlier) {
        const meta = loadMoreMetaRef.current;
        if (meta?.safetyTimer) {
          clearTimeout(meta.safetyTimer);
          meta.safetyTimer = null;
        }
        isLoadingMoreHistoryRef.current = false;
        setIsLoadingMoreHistory(false);
        const seriesKey = `${evt.symbolId}_${evt.granularity}`;
        if (!evt.candles || evt.candles.length === 0) {
          if (meta && meta.key === seriesKey && meta.boundaryEpoch > 0) {
            exhaustedHistoryBoundsRef.current.set(seriesKey, meta.boundaryEpoch);
          }
          return;
        }
        const activeGran = granularityRef.current;
        const activeSym = currentSymbolRef.current;
        if (!isCandlesMatchingGranularity(evt.candles, activeGran)) return;

        setCandles((prev) => {
          if (!prev || prev.length === 0) return evt.candles;
          if (!isCandlesMatchingGranularity(prev, activeGran)) return prev;
          const oldestExistingTime = prev[0].time;
          const validEarlier = evt.candles.filter((c) => c.time < oldestExistingTime);
          if (validEarlier.length === 0) {
            exhaustedHistoryBoundsRef.current.set(seriesKey, oldestExistingTime);
            return prev;
          }
          const combined = validEarlier.concat(prev);
          if (isReplayActiveRef.current) {
            const shift = validEarlier.length;
            replayIndexRef.current = Math.min(combined.length - 1, replayIndexRef.current + shift);
            setReplayIndex((curr) => Math.min(combined.length - 1, curr + shift));
          }
          markCandlesVerifiedClean(combined, activeGran);
          setTimeout(() => {
            saveCandlesCache(activeSym.id, activeGran, combined);
          }, 0);
          return combined;
        });
        return;
      }

      // Ignore live history snapshots while replay mode already has a frozen dataset loaded
      if (isReplayActiveRef.current && isHistoryReadyRef.current && candlesRef.current.length > 0) {
        return;
      }

      if (!evt.candles || evt.candles.length === 0) return;
      const activeGranularity = granularityRef.current;
      const activeSymbol = currentSymbolRef.current;
      if (!isCandlesMatchingGranularity(evt.candles, activeGranularity)) return;

      const cleanHistory =
        activeGranularity > 60
          ? deduplicateCollidingBarsClient(evt.candles, activeGranularity)
          : evt.candles;

      if (cleanHistory.length === 0) return;

      if (evt.source === 'broker') {
        lastVpsBrokerTickAtMsRef.current = Date.now();
        if (typeof evt.bid === 'number' && typeof evt.ask === 'number') {
          syncActiveBrokerBidAsk(evt.symbolCode || activeSymbol.brokerSymbol || activeSymbol.code, evt.bid, evt.ask);
        }
      }
      candlesRef.current = cleanHistory;
      setCandles(cleanHistory);
      setIsHistoryReady(true);
      isHistoryReadyRef.current = true;
      setIsHistoryLoading(false);
      saveCandlesCache(activeSymbol.id, activeGranularity, cleanHistory);
      setErrorMessage(null);

      const last = cleanHistory[cleanHistory.length - 1];
      if (last) {
        const nextPrice =
          typeof evt.livePrice === 'number' && Number.isFinite(evt.livePrice) && evt.livePrice > 0
            ? evt.livePrice
            : last.close;
        const open24h =
          typeof evt.dayOpenPrice === 'number' && Number.isFinite(evt.dayOpenPrice) && evt.dayOpenPrice > 0
            ? evt.dayOpenPrice
            : calculate24hOpen(cleanHistory, activeSymbol, nextPrice);
        setDayOpenPrice(open24h);
        setLivePrice(nextPrice);
        livePriceRef.current = nextPrice;
        setLivePriceSymbolId(activeSymbol.id);
        livePriceSymbolIdRef.current = activeSymbol.id;
        setPrevPrice(
          typeof evt.prevPrice === 'number' && Number.isFinite(evt.prevPrice) && evt.prevPrice > 0
            ? evt.prevPrice
            : last.open
        );
        setReplayIndex((curr) =>
          !isReplayActiveRef.current ? cleanHistory.length - 1 : Math.min(curr, cleanHistory.length - 1)
        );
        marketPriceService.updateSymbolDailyStats(activeSymbol.id, nextPrice, open24h);
      }
    });

    const unsubTick = vpsStreamService.onTick((evt) => {
      if (isReplayActiveRef.current) return;
      if (evt.symbolId !== currentSymbolRef.current.id || evt.granularity !== granularityRef.current) {
        return;
      }
      if (!isHistoryReadyRef.current) return;
      if (evt.source === 'broker') {
        lastVpsBrokerTickAtMsRef.current = Date.now();
        if (typeof evt.bid === 'number' && typeof evt.ask === 'number') {
          syncActiveBrokerBidAsk(
            evt.symbolCode || currentSymbolRef.current.brokerSymbol || currentSymbolRef.current.code,
            evt.bid,
            evt.ask
          );
        }
      }

      const liveCandle = evt.candle;
      if (
        !liveCandle ||
        typeof liveCandle.close !== 'number' ||
        isNaN(liveCandle.close) ||
        liveCandle.close <= 0 ||
        typeof liveCandle.time !== 'number' ||
        isNaN(liveCandle.time) ||
        liveCandle.time <= 0
      ) {
        return;
      }

      const validOpen = typeof liveCandle.open === 'number' && !isNaN(liveCandle.open) ? liveCandle.open : liveCandle.close;
      const validHigh =
        typeof liveCandle.high === 'number' && !isNaN(liveCandle.high)
          ? liveCandle.high
          : Math.max(validOpen, liveCandle.close);
      const validLow =
        typeof liveCandle.low === 'number' && !isNaN(liveCandle.low)
          ? liveCandle.low
          : Math.min(validOpen, liveCandle.close);
      const normalizedLive: Candle = {
        time: liveCandle.time,
        open: validOpen,
        high: validHigh,
        low: validLow,
        close: liveCandle.close,
        volume: liveCandle.volume,
      };

      const activeGran = granularityRef.current;
      const activeSym = currentSymbolRef.current;

      const nextPrice =
        typeof evt.livePrice === 'number' && Number.isFinite(evt.livePrice) && evt.livePrice > 0
          ? evt.livePrice
          : normalizedLive.close;
      const prevLive = livePriceRef.current;
      const priceChanged = prevLive !== null && prevLive !== nextPrice;
      if (priceChanged) {
        setPrevPrice(prevLive);
      }
      livePriceRef.current = nextPrice;
      setLivePrice(nextPrice);
      livePriceSymbolIdRef.current = activeSym.id;
      setLivePriceSymbolId(activeSym.id);

      const vpsTickNowMs = Date.now();
      const isCurrentVpsBar = normalizedLive.time + activeGran > Math.floor(vpsTickNowMs / 1000) - 15;
      if (
        (isCurrentVpsBar || priceChanged) &&
        vpsTickNowMs - lastLiveTickStateSyncRef.current >= 250
      ) {
        lastLiveTickStateSyncRef.current = vpsTickNowMs;
        setLastLiveTickAtMs(vpsTickNowMs);
      }

      marketPriceService.updateSymbolPrice(
        activeSym.id,
        nextPrice,
        evt.dayOpenPrice || dayOpenPriceRef.current || undefined,
        false
      );

      const saveThrottledCache = (symId: string, gran: number, data: Candle[], force = false) => {
        const now = Date.now();
        if (force || evt.isNewCandle || now - lastCacheSaveTimeRef.current >= 4000) {
          lastCacheSaveTimeRef.current = now;
          saveCandlesCache(symId, gran, data);
        }
      };

      setCandles((prev) => {
        if (!prev || prev.length === 0) return [normalizedLive];
        if (!isCandlesMatchingGranularity(prev, activeGran)) return prev;

        const lastIndex = prev.length - 1;
        const last = prev[lastIndex];
        if (!last) return prev.concat(normalizedLive);

        if (normalizedLive.time > last.time) {
          if (activeGran > 60 && normalizedLive.time - last.time < activeGran * 0.7) {
            const updatedLast: Candle = {
              time: last.time,
              open: last.open,
              high: Math.max(last.high, normalizedLive.high),
              low: Math.min(last.low, normalizedLive.low),
              close: normalizedLive.close,
              volume: normalizedLive.volume ?? (last.volume || 1) + 1,
            };
            const updated = [...prev];
            updated[lastIndex] = updatedLast;
            saveThrottledCache(activeSym.id, activeGran, updated);
            return updated;
          }

          const isGap =
            normalizedLive.time - last.time > Math.max(activeGran * 1.8, 120) &&
            !isScheduledMarketClosure(last.time, normalizedLive.time);
          if (isGap) {
            vpsStreamService.subscribeChartAndConfig({ forceSubscribe: true });
            return prev;
          }

          const next = prev.concat(normalizedLive);
          saveThrottledCache(activeSym.id, activeGran, next, true);
          return next;
        }

        let targetIdx = -1;
        for (let i = prev.length - 1; i >= Math.max(0, prev.length - 15); i--) {
          if (prev[i].time === normalizedLive.time) {
            targetIdx = i;
            break;
          }
        }

        if (targetIdx !== -1) {
          const existing = prev[targetIdx];
          if (
            existing.close === normalizedLive.close &&
            existing.high >= normalizedLive.high &&
            existing.low <= normalizedLive.low &&
            existing.open === normalizedLive.open
          ) {
            return prev;
          }
          const isCorrupted =
            Math.abs(existing.close - normalizedLive.close) / Math.max(existing.close, 1e-9) > 0.1 ||
            (existing.open > 0 &&
              normalizedLive.open > 0 &&
              Math.abs(existing.open - normalizedLive.open) / Math.max(normalizedLive.open, 1e-9) > 0.0005);
          const updatedCandle: Candle = isCorrupted
            ? normalizedLive
            : {
                time: normalizedLive.time,
                open: normalizedLive.open > 0 ? normalizedLive.open : existing.open,
                high: Math.max(existing.high, normalizedLive.high),
                low: Math.min(existing.low, normalizedLive.low),
                close: normalizedLive.close,
                volume: normalizedLive.volume ?? (existing.volume || 0) + 1,
              };
          const updated = [...prev];
          updated[targetIdx] = updatedCandle;
          saveThrottledCache(activeSym.id, activeGran, updated);
          return updated;
        }

        return prev;
      });
    });

    const unsubIndicator = vpsStreamService.onIndicatorUpdate((evt) => {
      if (evt.symbolId !== currentSymbolRef.current.id || evt.granularity !== granularityRef.current) {
        return;
      }
      if (isReplayActiveRef.current) {
        return;
      }
      const curSettings = smcSettingsRef.current;
      if (!curSettings?.enabled) {
        setSmcData(undefined);
        return;
      }
      const hasServerCandlePatterns = evt.smcData?.candlePatterns !== undefined;
      const hasServerBbma = Array.isArray(evt.smcData?.bbmaSignals);
      const isBbmaActive = isChartMtfIndicatorActive(curSettings, 'bbma');
      const hasNonEmptyServerBbma = hasServerBbma && (evt.smcData?.bbmaSignals?.length ?? 0) > 0;
      const hasServerMa = Array.isArray(evt.smcData?.movingAverages);
      const isMaActive = isChartMtfIndicatorActive(curSettings, 'ma');
      const hasNonEmptyServerMa = hasServerMa && (evt.smcData?.movingAverages?.length ?? 0) > 0;
      const hasServerRallyField = evt.smcData?.rallySmc !== undefined;
      const isRallySmcActive = Boolean(curSettings.showRallySmc);
      const hasNonEmptyServerRally = Boolean(evt.smcData?.rallySmc);
      const hasServerMsField = evt.smcData?.marketStructure !== undefined;
      const isMsActive = isChartMtfIndicatorActive(curSettings, 'market_structure');
      const hasNonEmptyServerMs = Boolean(evt.smcData?.marketStructure);
      const missingDailyBiasAmd =
        isChartMtfIndicatorActive(curSettings, 'daily_bias') &&
        Boolean(evt.smcData?.dailyBiases?.some((d) => !d.amdBoxes || d.amdBoxes.length === 0 || !d.amdPhase));
      vpsSupportsCandlePatternsRef.current = hasServerCandlePatterns;
      vpsSupportsBbmaRef.current = hasServerBbma && (!isBbmaActive || hasNonEmptyServerBbma);
      vpsSupportsMaRef.current = hasServerMa && (!isMaActive || hasNonEmptyServerMa);
      vpsSupportsRallySmcRef.current = hasServerRallyField && (!isRallySmcActive || hasNonEmptyServerRally);
      vpsSupportsMarketStructureRef.current = hasServerMsField && (!isMsActive || hasNonEmptyServerMs);

      const needsCandlePatterns =
        !hasServerCandlePatterns &&
        isChartMtfIndicatorActive(curSettings, 'candle_patterns') &&
        candlesRef.current.length >= 10;
      const needsBbma =
        isBbmaActive &&
        !hasNonEmptyServerBbma &&
        candlesRef.current.length >= 4;
      const needsMa =
        isMaActive &&
        !hasNonEmptyServerMa &&
        candlesRef.current.length >= 2;
      const needsRallySmc =
        isRallySmcActive &&
        !hasNonEmptyServerRally &&
        candlesRef.current.length >= 5;
      const needsMarketStructure =
        isMsActive &&
        !hasNonEmptyServerMs &&
        candlesRef.current.length >= 10;
      const needsDbAmd = missingDailyBiasAmd && candlesRef.current.length >= 10;

      if (needsCandlePatterns || needsBbma || needsMa || needsRallySmc || needsMarketStructure || needsDbAmd) {
        // Apply base VPS output immediately preserving previously supplemented series to prevent flicker
        setSmcData((prev) => {
          let next = evt.smcData;
          if (needsBbma && prev?.bbmaSignals && prev.bbmaSignals.length > 0) {
            next = { ...next, bbmaSignals: prev.bbmaSignals };
          }
          if (needsMa && prev?.movingAverages && prev.movingAverages.length > 0) {
            next = { ...next, movingAverages: prev.movingAverages };
          }
          if (needsRallySmc && prev?.rallySmc) {
            next = { ...next, rallySmc: prev.rallySmc };
          }
          if (needsMarketStructure && prev?.marketStructure) {
            next = { ...next, marketStructure: prev.marketStructure };
          }
          if (needsCandlePatterns && prev?.candlePatterns && prev.candlePatterns.length > 0) {
            next = { ...next, candlePatterns: prev.candlePatterns };
          }
          smcDataRef.current = next;
          return next;
        });

        if (!activeIframeServerRef.current) {
          const targetSymId = currentSymbolRef.current.id;
          const targetGran = granularityRef.current;
          const supplementCandles = candlesRef.current;
          const existingContext =
            needsCandlePatterns || needsDbAmd
              ? {
                  ...(needsCandlePatterns
                    ? {
                        orderBlocks: evt.smcData.orderBlocks,
                        fvgGaps: evt.smcData.fvgGaps,
                        liquidityLevels: evt.smcData.liquidityLevels,
                        ictKillzones: evt.smcData.ictKillzones,
                      }
                    : {}),
                  ...(needsDbAmd ? { dailyBiases: evt.smcData.dailyBiases } : {}),
                }
              : undefined;
          smcWorkerClient.requestSupplement(
            {
              candles: supplementCandles,
              granularity: targetGran,
              settings: curSettings,
              symbolId: targetSymId,
              flags: {
                wantCandlePatterns: needsCandlePatterns,
                wantBbma: needsBbma,
                wantMa: needsMa,
                wantRallySmc: needsRallySmc,
                wantMarketStructure: needsMarketStructure,
                wantDailyBiasAmd: needsDbAmd,
              },
              existingContext,
            },
            (supp) => {
              if (
                currentSymbolRef.current.id !== targetSymId ||
                granularityRef.current !== targetGran ||
                activeIframeServerRef.current
              ) {
                return;
              }
              setSmcData((prev) => {
                const base = prev ?? evt.smcData;
                const next = { ...base };
                let changed = false;
                if (needsCandlePatterns && supp.candlePatterns !== undefined) {
                  next.candlePatterns = supp.candlePatterns;
                  changed = true;
                }
                if (needsBbma && supp.bbmaSignals !== undefined && (supp.bbmaSignals.length > 0 || !hasServerBbma)) {
                  next.bbmaSignals = supp.bbmaSignals;
                  changed = true;
                }
                if (needsMa && supp.movingAverages !== undefined && (supp.movingAverages.length > 0 || !hasServerMa)) {
                  next.movingAverages = supp.movingAverages;
                  changed = true;
                }
                if (needsRallySmc && supp.rallySmc) {
                  next.rallySmc = supp.rallySmc;
                  changed = true;
                }
                if (needsMarketStructure && supp.marketStructure) {
                  next.marketStructure = supp.marketStructure;
                  changed = true;
                }
                if (needsDbAmd && supp.dailyBiases) {
                  next.dailyBiases = supp.dailyBiases;
                  changed = true;
                }
                if (!changed) return prev;
                smcDataRef.current = next;
                return next;
              });
            }
          );
        }
        return;
      }
      if (
        (isBbmaActive && !hasNonEmptyServerBbma) ||
        (isMaActive && !hasNonEmptyServerMa) ||
        (isRallySmcActive && !hasNonEmptyServerRally) ||
        (isMsActive && !hasNonEmptyServerMs)
      ) {
        setSmcData((prev) => {
          let next = evt.smcData;
          if (isBbmaActive && !hasNonEmptyServerBbma && prev?.bbmaSignals && prev.bbmaSignals.length > 0) {
            next = { ...next, bbmaSignals: prev.bbmaSignals };
          }
          if (isMaActive && !hasNonEmptyServerMa && prev?.movingAverages && prev.movingAverages.length > 0) {
            next = { ...next, movingAverages: prev.movingAverages };
          }
          if (isRallySmcActive && !hasNonEmptyServerRally && prev?.rallySmc) {
            next = { ...next, rallySmc: prev.rallySmc };
          }
          if (isMsActive && !hasNonEmptyServerMs && prev?.marketStructure) {
            next = { ...next, marketStructure: prev.marketStructure };
          }
          smcDataRef.current = next;
          return next;
        });
        return;
      }
      smcDataRef.current = evt.smcData;
      setSmcData(evt.smcData);
    });

    const unsubSignals = vpsStreamService.onSignalsUpdate((evt) => {
      autoSignalService.applyVpsSignals(evt.signals, evt.lastScanAtMs, evt.isUpdate !== false);
    });

    vpsStreamService.connect();

    return () => {
      if (fallbackConnectTimer !== null) {
        clearTimeout(fallbackConnectTimer);
        fallbackConnectTimer = null;
      }
      unsubConn();
      unsubHistory();
      unsubTick();
      unsubIndicator();
      unsubSignals();
      autoSignalService.setVpsAuthorityActive(false);
      vpsStreamService.disconnect();
      biquoteService.disconnect();
    };
  }, []);

  // Handle Loading More Historical Candles when scrolling back in time (stable callback + dedup guard)
  const handleLoadMoreHistory = useCallback(() => {
    const curCandles = candlesRef.current;
    if (!curCandles || curCandles.length === 0 || isLoadingMoreHistoryRef.current) return;

    const sym = currentSymbolRef.current;
    const gran = granularityRef.current;
    const seriesKey = `${sym.id}_${gran}`;
    const oldestTime = curCandles[0].time;
    if (!oldestTime || oldestTime <= 0) return;

    const exhaustedBound = exhaustedHistoryBoundsRef.current.get(seriesKey);
    if (exhaustedBound !== undefined && oldestTime <= exhaustedBound) {
      return;
    }

    const prevMeta = loadMoreMetaRef.current;
    if (
      prevMeta &&
      prevMeta.key === seriesKey &&
      prevMeta.boundaryEpoch === oldestTime &&
      Date.now() - prevMeta.startedAt < 3000
    ) {
      return;
    }
    if (prevMeta?.safetyTimer) {
      clearTimeout(prevMeta.safetyTimer);
    }

    isLoadingMoreHistoryRef.current = true;
    setIsLoadingMoreHistory(true);

    const safetyTimer = setTimeout(() => {
      if (loadMoreMetaRef.current?.key === seriesKey && loadMoreMetaRef.current?.boundaryEpoch === oldestTime) {
        isLoadingMoreHistoryRef.current = false;
        setIsLoadingMoreHistory(false);
      }
    }, 16000);

    loadMoreMetaRef.current = {
      key: seriesKey,
      boundaryEpoch: oldestTime,
      startedAt: Date.now(),
      safetyTimer,
    };

    if (vpsConnectedRef.current) {
      const activeSource =
        (tradingModeRef.current === 'metatrader' || sym.isBrokerLive) &&
        Boolean(journalService.getSession())
          ? 'broker'
          : 'tradingview';
      const sent = vpsStreamService.loadMoreHistory(
        {
          source: activeSource,
          symbolId: sym.id,
          symbolCode: sym.code,
          brokerSymbol: sym.brokerSymbol,
          granularity: gran,
        },
        oldestTime
      );
      if (sent) return;
    }
    void biquoteService.loadMoreHistory(oldestTime).finally(() => {
      if (loadMoreMetaRef.current?.safetyTimer) {
        clearTimeout(loadMoreMetaRef.current.safetyTimer);
        loadMoreMetaRef.current.safetyTimer = null;
      }
      isLoadingMoreHistoryRef.current = false;
      setIsLoadingMoreHistory(false);
    });
  }, []);

  // Handle Symbol Change (enforce strict trading-mode isolation)
  const handleSelectSymbol = useCallback((rawSymbol: SymbolInfo) => {
    let symbol = rawSymbol;
    const activeMode = tradingModeRef.current;
    const isRawBroker = Boolean(rawSymbol.isBrokerLive || rawSymbol.id.startsWith('bq_broker_'));
    if (activeMode === 'metatrader' && !isRawBroker) {
      const brokerPool = activeAvailableSymbolsRef.current.filter(
        (s) => s.isBrokerLive || s.id.startsWith('bq_broker_')
      );
      if (brokerPool.length > 0) {
        symbol = findAnySymbol(rawSymbol.code, brokerPool) || brokerPool[0];
      }
    } else if (activeMode === 'backtest' && isRawBroker) {
      symbol =
        findAnySymbol(rawSymbol.code, BIQUOTE_SYMBOLS) ||
        findCanonicalSymbolForBroker(rawSymbol.code) ||
        BIQUOTE_SYMBOLS[0];
    }

    if (loadMoreMetaRef.current?.safetyTimer) {
      clearTimeout(loadMoreMetaRef.current.safetyTimer);
    }
    loadMoreMetaRef.current = null;
    isLoadingMoreHistoryRef.current = false;
    setIsLoadingMoreHistory(false);

    setCurrentSymbol(symbol);
    currentSymbolRef.current = symbol;
    marketPriceService.setActiveChartSymbol(symbol.code);
    historyPreloader.reprioritizeQueue(symbol.id, granularity, symbol);
    newsPreloader.startPreload(symbol.code);

    const instantCached = getCachedCandlesInstant(symbol.id, granularity);
    const signalCached =
      !instantCached ? autoSignalService.getCandlesForSignalOverlay(symbol.id, granularity) : null;
    const directCached =
      instantCached && instantCached.length >= 10
        ? instantCached
        : signalCached && signalCached.length >= 10 && isCandlesMatchingGranularity(signalCached, granularity)
          ? signalCached
          : null;

    if (directCached) {
      setIsHistoryReady(true);
      isHistoryReadyRef.current = true;
      setIsHistoryLoading(false);
      setCandles(directCached);
      const last = directCached[directCached.length - 1];
      if (last) {
        const open24h = calculate24hOpen(directCached, symbol, last.close);
        setDayOpenPrice(open24h);
        setLivePrice(last.close);
        livePriceRef.current = last.close;
        setLivePriceSymbolId(symbol.id);
        livePriceSymbolIdRef.current = symbol.id;
        setPrevPrice(last.open);
        setReplayIndex(directCached.length - 1);
        marketPriceService.updateSymbolDailyStats(symbol.id, last.close, open24h);
      }
    } else {
      const liveTickerPx = marketPriceService.hasLiveQuote(symbol.id)
        ? marketPriceService.getTicker(symbol.id)?.price ?? null
        : null;
      setIsHistoryReady(false);
      isHistoryReadyRef.current = false;
      setIsHistoryLoading(true);
      setCandles([]);
      setLivePrice(liveTickerPx);
      livePriceRef.current = liveTickerPx;
      setLivePriceSymbolId(liveTickerPx !== null ? symbol.id : '');
      livePriceSymbolIdRef.current = liveTickerPx !== null ? symbol.id : '';
      setPrevPrice(null);
      setDayOpenPrice(null);
    }

    lastVpsBrokerTickAtMsRef.current = 0;
    lastLiveTickStateSyncRef.current = 0;
    setLastLiveTickAtMs(0);
    setIsPlaying(false);
    setIsCutMode(false);
    persistLastSymbol(symbol);
    if (!vpsConnectedRef.current) {
      biquoteService.changeSubscription(symbol.id, granularity);
    }
  }, [granularity]);

  // Keep active chart symbol synchronized when switching between Backtest and MetaTrader modes or switching accounts
  useEffect(() => {
    if (tradingMode === 'metatrader' && journalSession && brokerSymbolInfos.length > 0) {
      const exactBroker = brokerSymbolInfos.find((s) => s.id === currentSymbolRef.current.id);
      if (!currentSymbolRef.current.isBrokerLive || !exactBroker) {
        const matched = findAnySymbol(currentSymbolRef.current.code, brokerSymbolInfos);
        if (matched && matched.isBrokerLive && matched.id !== currentSymbolRef.current.id) {
          handleSelectSymbol(matched);
        }
      } else if (
        exactBroker.decimals !== currentSymbolRef.current.decimals ||
        exactBroker.contractSize !== currentSymbolRef.current.contractSize ||
        exactBroker.pipSize !== currentSymbolRef.current.pipSize ||
        exactBroker.description !== currentSymbolRef.current.description
      ) {
        setCurrentSymbol(exactBroker);
        currentSymbolRef.current = exactBroker;
        persistLastSymbol(exactBroker);
      }
    } else if (tradingMode === 'backtest' && currentSymbolRef.current.isBrokerLive) {
      const canonical = findCanonicalSymbolForBroker(currentSymbolRef.current.code) || BIQUOTE_SYMBOLS[0];
      if (canonical && canonical.id !== currentSymbolRef.current.id) {
        handleSelectSymbol(canonical);
      }
    }
  }, [tradingMode, journalSession, brokerSymbolInfos, handleSelectSymbol]);

  // Keep VPS WebSocket synchronized with user's active chart source/symbol/timeframe & indicator/strategy config
  useEffect(() => {
    const syncChartToVps = () => {
      const source =
        (tradingMode === 'metatrader' || currentSymbol.isBrokerLive) && Boolean(journalSession)
          ? 'broker'
          : 'tradingview';
      const resolvedBrokerSymbol =
        source === 'broker'
          ? currentSymbol.brokerSymbol ||
            findAnySymbol(currentSymbol.code, brokerSymbolInfos)?.brokerSymbol ||
            undefined
          : currentSymbol.brokerSymbol;
      const sigSnap = autoSignalService.getSnapshot();
      const effectiveScopeIds =
        sigSnap.activeScanSymbolIds.length > 0
          ? sigSnap.activeScanSymbolIds
          : mtAutoTradeService.getSignalScope().symbolIds;
      vpsStreamService.subscribeChartAndConfig({
        chart: {
          source,
          symbolId: currentSymbol.id,
          symbolCode: currentSymbol.code,
          brokerSymbol: resolvedBrokerSymbol,
          mtSessionId: journalSession?.sessionId || undefined,
          granularity,
        },
        smcSettings,
        indicatorConfig: sigSnap.indicatorConfig,
        slTpConfig: sigSnap.slTpConfig,
        signalScope: { symbolIds: effectiveScopeIds },
        clientConfigSeq: vpsStreamService.getCurrentClientConfigSeq(),
      });
    };

    syncChartToVps();

    let prevSigKey = JSON.stringify({
      ind: autoSignalService.getSnapshot().indicatorConfig,
      slTp: autoSignalService.getSnapshot().slTpConfig,
    });
    const unsubSig = autoSignalService.subscribe((snap) => {
      const nextKey = JSON.stringify({
        ind: snap.indicatorConfig,
        slTp: snap.slTpConfig,
      });
      if (nextKey !== prevSigKey) {
        prevSigKey = nextKey;
        syncChartToVps();
      }
    });

    let prevScopeKey = JSON.stringify(mtAutoTradeService.getSignalScope());
    const unsubMtScope = mtAutoTradeService.subscribe(() => {
      const nextScopeKey = JSON.stringify(mtAutoTradeService.getSignalScope());
      if (nextScopeKey !== prevScopeKey) {
        prevScopeKey = nextScopeKey;
        syncChartToVps();
      }
    });

    return () => {
      unsubSig();
      unsubMtScope();
    };
  }, [
    currentSymbol.id,
    currentSymbol.code,
    currentSymbol.brokerSymbol,
    currentSymbol.isBrokerLive,
    granularity,
    tradingMode,
    journalSession,
    brokerSymbolInfos,
    smcSettings,
  ]);

  const journalOpenTradesRef = useRef(journalOpenTrades);
  journalOpenTradesRef.current = journalOpenTrades;
  const journalPendingOrdersRef = useRef(journalPendingOrders);
  journalPendingOrdersRef.current = journalPendingOrders;
  const brokerSymbolInfosRef = useRef(brokerSymbolInfos);
  brokerSymbolInfosRef.current = brokerSymbolInfos;

  // Keep MarketPriceService authority flag synchronized with active MetaTrader mode & session
  useEffect(() => {
    marketPriceService.setBrokerAuthorityMode(tradingMode === 'metatrader');
  }, [tradingMode, journalSession]);

  const isPairPageOpenRef = useRef(isPairPageOpen);
  isPairPageOpenRef.current = isPairPageOpen;

  const computeMrpcSubscribedSymbols = useCallback((): string[] => {
    const syms = brokerSymbolInfosRef.current;
    const curSym = currentSymbolRef.current;
    const pairOpen = isPairPageOpenRef.current;
    const activeBrokerCode =
      curSym.brokerSymbol ||
      findAnySymbol(curSym.code, syms)?.brokerSymbol ||
      curSym.code;
    const openSyms = journalOpenTradesRef.current.map((t) => t.symbol);
    const pendingSyms = journalPendingOrdersRef.current.map((p) => p.symbol);

    const scopedSignals =
      tradingModeRef.current === 'metatrader'
        ? mtAutoTradeService.getSignalScope().symbolIds.map((id) => {
            const found = syms.find((s) => s.id === id);
            if (found) return found.brokerSymbol || found.code;
            const stripped = id.replace(/^(bq_broker_|bq_|broker_)/i, '');
            return findAnySymbol(stripped, syms)?.brokerSymbol || stripped;
          })
        : [];

    const visiblePairSyms = pairOpen
      ? marketPriceService
          .getActiveVisibleCodes()
          .map((code) => {
            const found = syms.find(
              (s) => s.code.toUpperCase() === code || (s.brokerSymbol && s.brokerSymbol.toUpperCase() === code)
            );
            return found?.brokerSymbol || code;
          })
      : [];
    const topBrokerSyms =
      pairOpen && visiblePairSyms.length === 0
        ? syms.slice(0, 10).map((s) => s.brokerSymbol || s.code)
        : [];

    return Array.from(
      new Set(
        [
          activeBrokerCode,
          ...openSyms,
          ...pendingSyms,
          ...scopedSignals,
          ...visiblePairSyms,
          ...topBrokerSyms,
        ].filter(Boolean)
      )
    ).slice(0, 36);
  }, []);

  // Persistent MRPC OnSymbolTick stream lifecycle: bound ONLY to active sessionId so open-trade/P&L updates never tear down the socket
  const journalSessionId = journalSession?.sessionId || '';
  useEffect(() => {
    if (!journalSessionId) {
      journalService.removeQuoteSubscription('app_main');
      return;
    }

    let lastGapSyncAtMs = 0;
    const triggerBrokerGapSync = () => {
      const now = Date.now();
      if (now - lastGapSyncAtMs > 6000) {
        lastGapSyncAtMs = now;
        biquoteService.syncGap(true);
      }
    };

    const resolveActiveBrokerCode = (curSym: SymbolInfo): string =>
      curSym.brokerSymbol ||
      findAnySymbol(curSym.code, brokerSymbolInfosRef.current)?.brokerSymbol ||
      curSym.code;

    const matchQuoteForCurrentSymbol = (
      quotes: JournalQuote[],
      curSym: SymbolInfo
    ) => {
      const activeBrokerCode = resolveActiveBrokerCode(curSym);
      const activeUpper = activeBrokerCode.toUpperCase();
      const curCanonical = findCanonicalSymbolForBroker(curSym.code)?.code;
      return (
        quotes.find((q) => q.symbol === activeBrokerCode) ??
        quotes.find((q) => q.symbol.toUpperCase() === activeUpper) ??
        quotes.find((q) => curCanonical && findCanonicalSymbolForBroker(q.symbol)?.code === curCanonical)
      );
    };

    const forwardBrokerQuotesToChart = (quotes: JournalQuote[]) => {
      if (!quotes || quotes.length === 0) return;
      marketPriceService.applyBrokerLiveQuotes(quotes, brokerSymbolInfosRef.current);

      const curSym = currentSymbolRef.current;
      const matchedQuote = matchQuoteForCurrentSymbol(quotes, curSym);
      if (matchedQuote && !isReplayActiveRef.current) {
        syncActiveBrokerBidAsk(
          matchedQuote.symbol,
          matchedQuote.bid,
          matchedQuote.ask,
          matchedQuote.digits
        );
      }

      const vpsBrokerStale =
        !vpsConnectedRef.current || Date.now() - lastVpsBrokerTickAtMsRef.current > 1000;
      if (
        vpsBrokerStale &&
        (tradingModeRef.current === 'metatrader' || curSym.isBrokerLive) &&
        !isReplayActiveRef.current
      ) {
        if (matchedQuote) {
          if (vpsConnectedRef.current && isHistoryReadyRef.current && candlesRef.current.length > 0) {
            biquoteService.syncExternalBrokerContext(
              curSym.id,
              granularityRef.current,
              candlesRef.current[candlesRef.current.length - 1]
            );
          }
          biquoteService.pushBrokerTick(
            curSym.id,
            {
              bid: matchedQuote.bid,
              ask: matchedQuote.ask,
              last: matchedQuote.last,
              volume: matchedQuote.volume,
              time: matchedQuote.time,
              timeMsc: matchedQuote.timeMsc,
              fromSnapshot: matchedQuote.fromSnapshot,
            },
            vpsConnectedRef.current
          );
        }
      }
    };

    const unsubTick = journalService.onQuoteTick((quote) => {
      forwardBrokerQuotesToChart([quote]);
    });
    const unsubSnapshot = journalService.onQuoteSnapshot((quotes) => {
      forwardBrokerQuotesToChart(quotes);
    });
    const unsubResync = journalService.onQuoteResync((payload) => {
      if (payload.quotes && payload.quotes.length > 0) {
        forwardBrokerQuotesToChart(payload.quotes);
      }
      const curSym = currentSymbolRef.current;
      if (
        !vpsConnectedRef.current &&
        (tradingModeRef.current === 'metatrader' || curSym.isBrokerLive) &&
        !isReplayActiveRef.current &&
        (payload.reason === 'upstream_reconnected' ||
          payload.reason === 'ws_reconnected' ||
          payload.reason === 'client_resync' ||
          payload.reason === 'terminal_renewed' ||
          payload.reason === 'renewed')
      ) {
        triggerBrokerGapSync();
      }
    });

    const unsubMtScope = mtAutoTradeService.subscribe(() => {
      journalService.setQuoteSubscription('app_main', computeMrpcSubscribedSymbols());
    });

    journalService.setQuoteSubscription('app_main', computeMrpcSubscribedSymbols());

    return () => {
      unsubTick();
      unsubSnapshot();
      unsubResync();
      unsubMtScope();
      journalService.removeQuoteSubscription('app_main');
    };
  }, [journalSessionId, computeMrpcSubscribedSymbols]);

  // In-place symbol subscription sync (sends WS subscribe message only when the symbol set actually changes)
  useEffect(() => {
    if (!journalSessionId) return;
    journalService.setQuoteSubscription('app_main', computeMrpcSubscribedSymbols());
  }, [
    journalSessionId,
    computeMrpcSubscribedSymbols,
    tradingMode,
    currentSymbol.id,
    currentSymbol.code,
    currentSymbol.brokerSymbol,
    journalOpenTrades,
    journalPendingOrders,
    brokerSymbolInfos,
    isPairPageOpen,
  ]);

  // Bounded HTTP polling fallback: dormant while persistent WS/SSE quote stream is healthy
  useEffect(() => {
    if (!journalSession) return;
    let isCancelled = false;
    let isPollingQuotes = false;

    const pollQuotesFallback = async () => {
      if (
        isCancelled ||
        isPollingQuotes ||
        journalService.isOrderInFlight() ||
        (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      ) {
        return;
      }

      const lastTickAt = journalService.getLastQuoteStreamTickAtMs();
      if (
        journalService.isQuoteStreamHealthy() &&
        lastTickAt > 0 &&
        Date.now() - lastTickAt < 1500
      ) {
        return;
      }

      isPollingQuotes = true;
      try {
        const curSym = currentSymbolRef.current;
        const activeBrokerCode =
          curSym.brokerSymbol ||
          findAnySymbol(curSym.code, brokerSymbolInfos)?.brokerSymbol ||
          curSym.code;

        const openSyms = journalOpenTradesRef.current.map((t) => t.symbol);
        const pendingSyms = journalPendingOrdersRef.current.map((p) => p.symbol);
        const visiblePairSyms = isPairPageOpen
          ? marketPriceService
              .getActiveVisibleCodes()
              .map((code) => {
                const found = brokerSymbolInfos.find(
                  (s) => s.code.toUpperCase() === code || (s.brokerSymbol && s.brokerSymbol.toUpperCase() === code)
                );
                return found?.brokerSymbol || code;
              })
          : [];
        const topBrokerSyms =
          isPairPageOpen && visiblePairSyms.length === 0
            ? brokerSymbolInfos.slice(0, 6).map((s) => s.brokerSymbol || s.code)
            : [];
        const maxSymbols = isPairPageOpen ? 10 : 6;
        const targetCodes = Array.from(
          new Set([activeBrokerCode, ...openSyms, ...pendingSyms, ...visiblePairSyms, ...topBrokerSyms].filter(Boolean))
        ).slice(0, maxSymbols);

        if (targetCodes.length === 0) return;
        const quotes = await journalService.fetchQuotes(targetCodes);
        if (isCancelled || !quotes.length) return;

        marketPriceService.applyBrokerLiveQuotes(quotes, brokerSymbolInfos);

        const activeUpper = activeBrokerCode.toUpperCase();
        const curCanonical = findCanonicalSymbolForBroker(curSym.code)?.code;
        const matchedQuote =
          quotes.find((q) => q.symbol === activeBrokerCode) ??
          quotes.find((q) => q.symbol.toUpperCase() === activeUpper) ??
          quotes.find((q) => curCanonical && findCanonicalSymbolForBroker(q.symbol)?.code === curCanonical);

        if (matchedQuote && !isReplayActiveRef.current) {
          syncActiveBrokerBidAsk(
            matchedQuote.symbol,
            matchedQuote.bid,
            matchedQuote.ask,
            matchedQuote.digits
          );
        }

        const vpsBrokerStale =
          !vpsConnectedRef.current || Date.now() - lastVpsBrokerTickAtMsRef.current > 1000;
        if (
          vpsBrokerStale &&
          (tradingModeRef.current === 'metatrader' || curSym.isBrokerLive) &&
          !isReplayActiveRef.current &&
          isHistoryReadyRef.current
        ) {
          if (matchedQuote) {
            if (vpsConnectedRef.current && candlesRef.current.length > 0) {
              biquoteService.syncExternalBrokerContext(
                curSym.id,
                granularityRef.current,
                candlesRef.current[candlesRef.current.length - 1]
              );
            }
            biquoteService.pushBrokerTick(
              curSym.id,
              {
                bid: matchedQuote.bid,
                ask: matchedQuote.ask,
                last: matchedQuote.last,
                volume: matchedQuote.volume,
                time: matchedQuote.time,
                timeMsc: matchedQuote.timeMsc,
                fromSnapshot: true,
              },
              vpsConnectedRef.current
            );
          }
        }
      } finally {
        isPollingQuotes = false;
      }
    };

    const initialTimer = window.setTimeout(pollQuotesFallback, 300);
    const intervalMs = 1500;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void pollQuotesFallback();
    }, intervalMs);
    return () => {
      isCancelled = true;
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [journalSession, brokerSymbolInfos, activeTab, isPairPageOpen]);

  // Handle Timeframe Change
  const handleSelectGranularity = useCallback((newGranularity: number) => {
    if (loadMoreMetaRef.current?.safetyTimer) {
      clearTimeout(loadMoreMetaRef.current.safetyTimer);
    }
    loadMoreMetaRef.current = null;
    isLoadingMoreHistoryRef.current = false;
    setIsLoadingMoreHistory(false);

    setGranularity(newGranularity);
    granularityRef.current = newGranularity;
    historyPreloader.reprioritizeQueue(currentSymbol.id, newGranularity, currentSymbol);
    const targetPrice = livePrice || marketPriceService.getTicker(currentSymbol.id)?.price || currentSymbol.defaultPrice;
    lastVpsBrokerTickAtMsRef.current = 0;
    const instantCached = getCachedCandlesInstant(currentSymbol.id, newGranularity);
    const signalCached =
      !instantCached ? autoSignalService.getCandlesForSignalOverlay(currentSymbol.id, newGranularity) : null;
    const directCached =
      instantCached && instantCached.length >= 10
        ? instantCached
        : signalCached && signalCached.length >= 10 && isCandlesMatchingGranularity(signalCached, newGranularity)
          ? signalCached
          : null;

    const prevReplayTime = isReplayActive && candles[replayIndex] ? candles[replayIndex].time : null;

    if (directCached) {
      setIsHistoryReady(true);
      isHistoryReadyRef.current = true;
      setIsHistoryLoading(false);
      setCandles(directCached);
      const last = directCached[directCached.length - 1];
      if (last) {
        const open24h = calculate24hOpen(directCached, currentSymbol, last.close);
        setDayOpenPrice(open24h);
        if (targetPrice && (!livePrice || Math.abs(livePrice - targetPrice) < 0.001)) {
          livePriceRef.current = targetPrice;
          livePriceSymbolIdRef.current = currentSymbol.id;
          setLivePrice(targetPrice);
          setLivePriceSymbolId(currentSymbol.id);
        } else if (!livePrice) {
          livePriceRef.current = last.close;
          livePriceSymbolIdRef.current = currentSymbol.id;
          setLivePrice(last.close);
          setLivePriceSymbolId(currentSymbol.id);
        }
        setPrevPrice(last.open);
      }

      // If in replay mode, align replayIndex with previous historical timestamp
      if (isReplayActive && prevReplayTime) {
        let matchIdx = directCached.findIndex((c) => c.time >= prevReplayTime);
        if (matchIdx === -1) matchIdx = directCached.length - 1;
        setReplayIndex(matchIdx);
      } else {
        setReplayIndex(directCached.length - 1);
      }
    } else {
      setIsHistoryReady(false);
      isHistoryReadyRef.current = false;
      setIsHistoryLoading(true);
      setCandles([]);
    }

    setIsPlaying(false);
    setIsCutMode(false);
    try {
      localStorage.setItem(STORAGE_KEY_GRANULARITY, newGranularity.toString());
    } catch {
      // ignore storage errors
    }
    if (!vpsConnectedRef.current) {
      biquoteService.changeSubscription(currentSymbol.id, newGranularity);
    }
  }, [currentSymbol, isReplayActive, candles, replayIndex, livePrice]);

  // Open a detected or historical Auto Signal cleanly on the main chart at its exact symbol, timeframe & timestamp
  const handleOpenSignalOnChart = useCallback((signal: AutoSignalItem) => {
    const activePool = activeAvailableSymbolsRef.current;
    const targetSymbol =
      activePool.find((s) => s.id === signal.symbolId) ||
      findAnySymbol(signal.symbolId, activePool) ||
      findSymbolById(signal.symbolId) ||
      currentSymbolRef.current;
    const targetGranularity = signal.timeframeSec;
    const isSymbolChanged = targetSymbol.id !== currentSymbolRef.current.id;
    const isGranChanged = targetGranularity !== granularityRef.current;

    if (isReplayActiveRef.current) {
      isReplayActiveRef.current = false;
      setIsReplayActive(false);
    }
    setIsCutMode(false);
    setIsPlaying(false);
    setIsPairPageOpen(false);
    setIsTimeframeModalOpen(false);
    setIsCalendarModalOpen(false);
    setIsTodayNewsModalOpen(false);
    setIsIndicatorMenuOpen(false);
    setIsChartSettingsOpen(false);
    setIsSmcModalOpen(false);
    setIsSnapshotModalOpen(false);
    setIsAiAnalysisOpen(false);

    if (isSymbolChanged || isGranChanged) {
      if (isSymbolChanged) {
        setCurrentSymbol(targetSymbol);
        currentSymbolRef.current = targetSymbol;
        lastVpsBrokerTickAtMsRef.current = 0;
        lastLiveTickStateSyncRef.current = 0;
        setLastLiveTickAtMs(0);
        marketPriceService.setActiveChartSymbol(targetSymbol.code);
        newsPreloader.startPreload(targetSymbol.code);
        persistLastSymbol(targetSymbol);
      }
      if (isGranChanged) {
        setGranularity(targetGranularity);
        granularityRef.current = targetGranularity;
        try {
          localStorage.setItem(STORAGE_KEY_GRANULARITY, targetGranularity.toString());
        } catch {
          // ignore
        }
      }

      historyPreloader.reprioritizeQueue(targetSymbol.id, targetGranularity, targetSymbol);

      const diskCached = getCachedCandlesInstant(targetSymbol.id, targetGranularity);
      const signalCached = autoSignalService.getCandlesForSignalOverlay(targetSymbol.id, targetGranularity);
      const candidate =
        diskCached && diskCached.length >= 20 && isCandlesMatchingGranularity(diskCached, targetGranularity)
          ? diskCached
          : signalCached && signalCached.length >= 20 && isCandlesMatchingGranularity(signalCached, targetGranularity)
            ? signalCached
            : null;

      if (candidate) {
        setIsHistoryReady(true);
        isHistoryReadyRef.current = true;
        setIsHistoryLoading(false);
        setCandles(candidate);
        setReplayIndex(candidate.length - 1);
        const last = candidate[candidate.length - 1];
        if (last) {
          const open24h = calculate24hOpen(candidate, targetSymbol, last.close);
          setDayOpenPrice(open24h);
          setLivePrice(last.close);
          livePriceRef.current = last.close;
          setLivePriceSymbolId(targetSymbol.id);
          livePriceSymbolIdRef.current = targetSymbol.id;
          setPrevPrice(last.open);
          marketPriceService.updateSymbolDailyStats(targetSymbol.id, last.close, open24h);
        }
      } else {
        const liveTickerPx = marketPriceService.hasLiveQuote(targetSymbol.id)
          ? marketPriceService.getTicker(targetSymbol.id)?.price ?? null
          : null;
        setIsHistoryReady(false);
        isHistoryReadyRef.current = false;
        setIsHistoryLoading(true);
        setCandles([]);
        setLivePrice(liveTickerPx);
        livePriceRef.current = liveTickerPx;
        setLivePriceSymbolId(liveTickerPx !== null ? targetSymbol.id : '');
        livePriceSymbolIdRef.current = liveTickerPx !== null ? targetSymbol.id : '';
        setPrevPrice(null);
        setDayOpenPrice(null);
      }

      if (!vpsConnectedRef.current) {
        biquoteService.changeSubscription(targetSymbol.id, targetGranularity);
      }
    }

    setFocusedAutoSignal(signal);
    setSignalJumpNonce(Date.now());
    setActiveTab('chart');
  }, []);

  // Manual Reconnect
  const handleManualReconnect = useCallback(() => {
    exhaustedHistoryBoundsRef.current.clear();
    loadMoreMetaRef.current = null;
    isLoadingMoreHistoryRef.current = false;
    setIsLoadingMoreHistory(false);
    setErrorMessage(null);
    vpsStreamService.reconnect();
    if (!vpsConnectedRef.current) {
      biquoteService.reconnect();
    }
  }, []);

  // --- REPLAY HANDLERS ---
  const handleToggleReplay = useCallback(() => {
    const next = !isReplayActiveRef.current;
    isReplayActiveRef.current = next;
    setIsReplayActive(next);
    setIsCutMode(next);
    setIsPlaying(false);
    const resetIdx = Math.max(0, candles.length - 1);
    replayIndexRef.current = resetIdx;
    setReplayIndex(resetIdx);
    if (!next) {
      if (vpsConnectedRef.current) {
        vpsStreamService.subscribeChartAndConfig({ forceSubscribe: true });
      } else {
        biquoteService.syncGap(true);
      }
    }
  }, [candles.length]);

  const handleToggleCutMode = useCallback(() => {
    setIsCutMode((prev) => !prev);
  }, []);

  const handleSelectCutPoint = useCallback((index: number, timestamp?: number) => {
    let targetIndex = index;
    if (typeof timestamp === 'number' && timestamp > 0 && candles.length > 0) {
      // Find exact candle matching or closest preceding timestamp
      const foundIdx = candles.findIndex((c) => c.time === timestamp);
      if (foundIdx !== -1) {
        targetIndex = foundIdx;
      } else {
        for (let i = candles.length - 1; i >= 0; i--) {
          if (candles[i].time <= timestamp) {
            targetIndex = i;
            break;
          }
        }
      }
    }
    setReplayIndex(Math.max(0, Math.min(candles.length - 1, targetIndex)));
    setIsCutMode(false);
    setIsPlaying(false);
  }, [candles]);

  const handleStepBackward = useCallback(() => {
    setIsPlaying(false);
    setReplayIndex((curr) => Math.max(0, curr - 1));
  }, []);

  const handleTogglePlay = useCallback(() => {
    setReplayIndex((curr) => {
      if (curr >= candles.length - 1) {
        return Math.max(0, candles.length - 25);
      }
      return curr;
    });
    setIsPlaying((prev) => !prev);
  }, [candles.length]);

  const handleStepForward = useCallback(() => {
    setIsPlaying(false);
    setReplayIndex((curr) => Math.min(candles.length - 1, curr + 1));
  }, [candles.length]);

  const handleChangeSpeed = useCallback((speedMs: number) => {
    setReplaySpeed(speedMs);
  }, []);

  const handleJumpToRealtime = useCallback(() => {
    setReplayIndex(candles.length - 1);
    setIsPlaying(false);
  }, [candles.length]);

  const handleCloseReplay = useCallback(() => {
    isReplayActiveRef.current = false;
    setIsReplayActive(false);
    setIsCutMode(false);
    setIsPlaying(false);
    replayIndexRef.current = Math.max(0, candles.length - 1);
    setReplayIndex(candles.length - 1);
    if (vpsConnectedRef.current) {
      vpsStreamService.subscribeChartAndConfig({ forceSubscribe: true });
    } else {
      biquoteService.syncGap(true);
    }
  }, [candles.length]);

  const handleSeek = useCallback((index: number) => {
    setReplayIndex(Math.max(0, Math.min(candles.length - 1, index)));
  }, [candles.length]);

  const visibleCandles = React.useMemo(() => {
    if (!isReplayActive) return candles;
    if (isCutMode) return candles;
    return candles.slice(0, Math.max(1, replayIndex + 1));
  }, [isReplayActive, isCutMode, candles, replayIndex]);

  // High-Performance Multi-Timeframe Smart Money Concepts state (computed off-main-thread in Web Worker)
  const [smcData, setSmcData] = useState<SmcCalculatedOutput | undefined>(undefined);
  const smcDataRef = useRef<SmcCalculatedOutput | undefined>(undefined);
  smcDataRef.current = smcData;

  const prevSmcSettingsRef = useRef(smcSettings);
  const prevGranularityRef = useRef(granularity);
  const prevSymbolIdRef = useRef(currentSymbol.id);
  const prevCandlesLenRef = useRef(visibleCandles.length);
  const prevFirstCandleTimeRef = useRef<number>(visibleCandles[0]?.time || 0);
  const lastSmcCalcTimeRef = useRef<number>(0);
  const pendingSmcTimerRef = useRef<any>(null);
  const vpsSupplementTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vpsSupplementStateRef = useRef<{
    visibleCandles: Candle[];
    granularity: number;
    smcSettings: SmcMtfSettings;
    symbolId: string;
    wantCandleSupplement: boolean;
    wantBbmaSupplement: boolean;
    wantMaSupplement: boolean;
    wantRallySupplement: boolean;
    wantMarketStructureSupplement: boolean;
    wantDbAmdSupplement: boolean;
  } | null>(null);
  const latestSmcDispatchRef = useRef<number>(0);
  const vpsSupportsCandlePatternsRef = useRef<boolean | null>(null);
  const vpsSupportsBbmaRef = useRef<boolean | null>(null);
  const vpsSupportsMaRef = useRef<boolean | null>(null);
  const vpsSupportsRallySmcRef = useRef<boolean | null>(null);
  const vpsSupportsMarketStructureRef = useRef<boolean | null>(null);

  useEffect(() => {
    return () => {
      if (vpsSupplementTimerRef.current) {
        clearTimeout(vpsSupplementTimerRef.current);
        vpsSupplementTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (activeIframeServer || activeTab !== 'chart') {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      if (vpsSupplementTimerRef.current) {
        clearTimeout(vpsSupplementTimerRef.current);
        vpsSupplementTimerRef.current = null;
      }
      smcWorkerClient.invalidatePending();
      smcWorkerClient.invalidateSupplements();
      return;
    }

    if ((vpsConnected || vpsBootPending) && !isReplayActive) {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      smcWorkerClient.invalidatePending();

      if (!smcSettings.enabled) {
        if (vpsSupplementTimerRef.current) {
          clearTimeout(vpsSupplementTimerRef.current);
          vpsSupplementTimerRef.current = null;
        }
        smcWorkerClient.invalidateSupplements();
        smcDataRef.current = undefined;
        setSmcData(undefined);
        return;
      }

      const settingsChanged = prevSmcSettingsRef.current !== smcSettings;
      const granularityChanged = prevGranularityRef.current !== granularity;
      const symbolChanged = prevSymbolIdRef.current !== currentSymbol.id;
      if (symbolChanged || granularityChanged) {
        vpsSupportsCandlePatternsRef.current = null;
        vpsSupportsBbmaRef.current = null;
        vpsSupportsMaRef.current = null;
        vpsSupportsRallySmcRef.current = null;
        vpsSupportsMarketStructureRef.current = null;
        smcDataRef.current = undefined;
        setSmcData(undefined);
      }
      prevSmcSettingsRef.current = smcSettings;
      prevGranularityRef.current = granularity;
      prevSymbolIdRef.current = currentSymbol.id;
      prevCandlesLenRef.current = visibleCandles.length;
      prevFirstCandleTimeRef.current = visibleCandles[0]?.time || 0;

      const isBbmaActive = isChartMtfIndicatorActive(smcSettings, 'bbma');
      const missingBbmaNow =
        isBbmaActive &&
        visibleCandles.length >= 4 &&
        (!smcDataRef.current?.bbmaSignals || smcDataRef.current.bbmaSignals.length === 0);

      const isMaActive = isChartMtfIndicatorActive(smcSettings, 'ma');
      const missingMaNow =
        isMaActive &&
        visibleCandles.length >= 2 &&
        (!smcDataRef.current?.movingAverages || smcDataRef.current.movingAverages.length === 0);

      const isRallySmcActive = Boolean(smcSettings.showRallySmc);
      const missingRallyNow =
        isRallySmcActive &&
        visibleCandles.length >= 5 &&
        !smcDataRef.current?.rallySmc;

      const isMsActive = isChartMtfIndicatorActive(smcSettings, 'market_structure');
      const missingMsNow =
        isMsActive &&
        visibleCandles.length >= 10 &&
        !smcDataRef.current?.marketStructure;

      // Supplement candlePatterns / BBMA / Moving Average / Rally SMC / Market Structure / Daily Bias AMD off-main-thread in Web Worker
      const wantCandleSupplement =
        vpsConnected &&
        vpsSupportsCandlePatternsRef.current !== true &&
        isChartMtfIndicatorActive(smcSettings, 'candle_patterns') &&
        visibleCandles.length >= 10;
      const wantBbmaSupplement =
        isBbmaActive &&
        visibleCandles.length >= 4 &&
        (missingBbmaNow ||
          vpsSupportsBbmaRef.current !== true ||
          settingsChanged ||
          granularityChanged ||
          symbolChanged);
      const wantMaSupplement =
        isMaActive &&
        visibleCandles.length >= 2 &&
        (missingMaNow ||
          vpsSupportsMaRef.current !== true ||
          settingsChanged ||
          granularityChanged ||
          symbolChanged);
      const wantRallySupplement =
        isRallySmcActive &&
        visibleCandles.length >= 5 &&
        (missingRallyNow ||
          vpsSupportsRallySmcRef.current !== true ||
          settingsChanged ||
          granularityChanged ||
          symbolChanged);
      const wantMarketStructureSupplement =
        isMsActive &&
        visibleCandles.length >= 10 &&
        (missingMsNow ||
          vpsSupportsMarketStructureRef.current !== true ||
          settingsChanged ||
          granularityChanged ||
          symbolChanged);
      const wantDbAmdSupplement =
        vpsConnected &&
        isChartMtfIndicatorActive(smcSettings, 'daily_bias') &&
        visibleCandles.length >= 10;

      if (
        wantCandleSupplement ||
        wantBbmaSupplement ||
        wantMaSupplement ||
        wantRallySupplement ||
        wantMarketStructureSupplement ||
        wantDbAmdSupplement
      ) {
        vpsSupplementStateRef.current = {
          visibleCandles,
          granularity,
          smcSettings,
          symbolId: currentSymbol.id,
          wantCandleSupplement,
          wantBbmaSupplement,
          wantMaSupplement,
          wantRallySupplement,
          wantMarketStructureSupplement,
          wantDbAmdSupplement,
        };

        const isImmediate =
          missingBbmaNow ||
          missingMaNow ||
          missingRallyNow ||
          missingMsNow ||
          settingsChanged ||
          granularityChanged ||
          symbolChanged;

        const dispatchSupplementWorker = () => {
          const latest = vpsSupplementStateRef.current;
          if (!latest || !latest.smcSettings.enabled || activeIframeServerRef.current) return;
          const prevSnap = smcDataRef.current;
          const needDbAmdNow = Boolean(
            latest.wantDbAmdSupplement &&
              prevSnap?.dailyBiases?.some((d) => !d.amdBoxes || d.amdBoxes.length === 0 || !d.amdPhase)
          );
          const existingContext =
            latest.wantCandleSupplement || needDbAmdNow
              ? {
                  ...(latest.wantCandleSupplement && prevSnap
                    ? {
                        orderBlocks: prevSnap.orderBlocks,
                        fvgGaps: prevSnap.fvgGaps,
                        liquidityLevels: prevSnap.liquidityLevels,
                        ictKillzones: prevSnap.ictKillzones,
                      }
                    : {}),
                  ...(needDbAmdNow && prevSnap?.dailyBiases ? { dailyBiases: prevSnap.dailyBiases } : {}),
                }
              : undefined;

          smcWorkerClient.requestSupplement(
            {
              candles: latest.visibleCandles,
              granularity: latest.granularity,
              settings: latest.smcSettings,
              symbolId: latest.symbolId,
              flags: {
                wantCandlePatterns: latest.wantCandleSupplement && vpsSupportsCandlePatternsRef.current !== true,
                wantBbma: latest.wantBbmaSupplement,
                wantMa: latest.wantMaSupplement,
                wantRallySmc: latest.wantRallySupplement,
                wantMarketStructure: latest.wantMarketStructureSupplement,
                wantDailyBiasAmd: needDbAmdNow,
              },
              existingContext,
            },
            (supp) => {
              if (
                currentSymbolRef.current.id !== latest.symbolId ||
                granularityRef.current !== latest.granularity ||
                activeIframeServerRef.current
              ) {
                return;
              }
              setSmcData((prev) => {
                let changed = false;
                const base = prev ?? calculateSmcMtf([], latest.granularity, latest.smcSettings, latest.symbolId);
                const next = { ...base };
                if (
                  latest.wantCandleSupplement &&
                  vpsSupportsCandlePatternsRef.current !== true &&
                  supp.candlePatterns !== undefined
                ) {
                  next.candlePatterns = supp.candlePatterns;
                  changed = true;
                }
                if (
                  latest.wantBbmaSupplement &&
                  supp.bbmaSignals !== undefined &&
                  (vpsSupportsBbmaRef.current !== true ||
                    !prev?.bbmaSignals ||
                    prev.bbmaSignals.length === 0 ||
                    settingsChanged)
                ) {
                  if (supp.bbmaSignals.length > 0 || !prev?.bbmaSignals) {
                    next.bbmaSignals = supp.bbmaSignals;
                    changed = true;
                  }
                }
                if (
                  latest.wantMaSupplement &&
                  supp.movingAverages !== undefined &&
                  (vpsSupportsMaRef.current !== true ||
                    !prev?.movingAverages ||
                    prev.movingAverages.length === 0 ||
                    settingsChanged)
                ) {
                  if (supp.movingAverages.length > 0 || !prev?.movingAverages || settingsChanged) {
                    next.movingAverages = supp.movingAverages;
                    changed = true;
                  }
                }
                if (
                  latest.wantRallySupplement &&
                  supp.rallySmc !== undefined &&
                  (vpsSupportsRallySmcRef.current !== true || !prev?.rallySmc || settingsChanged)
                ) {
                  if (supp.rallySmc || !prev?.rallySmc || settingsChanged) {
                    next.rallySmc = supp.rallySmc;
                    changed = true;
                  }
                }
                if (
                  latest.wantMarketStructureSupplement &&
                  supp.marketStructure !== undefined &&
                  (vpsSupportsMarketStructureRef.current !== true || !prev?.marketStructure || settingsChanged)
                ) {
                  if (supp.marketStructure || !prev?.marketStructure || settingsChanged) {
                    next.marketStructure = supp.marketStructure;
                    changed = true;
                  }
                }
                if (needDbAmdNow && supp.dailyBiases) {
                  next.dailyBiases = supp.dailyBiases;
                  changed = true;
                }
                if (changed) {
                  smcDataRef.current = next;
                  return next;
                }
                return prev;
              });
            }
          );
        };

        if (isImmediate) {
          if (vpsSupplementTimerRef.current) {
            clearTimeout(vpsSupplementTimerRef.current);
            vpsSupplementTimerRef.current = null;
          }
          dispatchSupplementWorker();
        } else if (!vpsSupplementTimerRef.current) {
          vpsSupplementTimerRef.current = setTimeout(() => {
            vpsSupplementTimerRef.current = null;
            dispatchSupplementWorker();
          }, 650);
        }
      } else if (vpsSupplementTimerRef.current) {
        clearTimeout(vpsSupplementTimerRef.current);
        vpsSupplementTimerRef.current = null;
      }
      return;
    }

    if (vpsSupplementTimerRef.current) {
      clearTimeout(vpsSupplementTimerRef.current);
      vpsSupplementTimerRef.current = null;
    }

    vpsSupportsCandlePatternsRef.current = null;
    vpsSupportsBbmaRef.current = null;
    vpsSupportsMaRef.current = null;
    vpsSupportsRallySmcRef.current = null;
    vpsSupportsMarketStructureRef.current = null;

    if (!smcSettings.enabled || !visibleCandles || visibleCandles.length < 5) {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      smcWorkerClient.invalidatePending();
      setSmcData(undefined);
      return;
    }

    const settingsChanged = prevSmcSettingsRef.current !== smcSettings;
    const granularityChanged = prevGranularityRef.current !== granularity;
    const symbolChanged = prevSymbolIdRef.current !== currentSymbol.id;
    const curFirstTime = visibleCandles[0]?.time || 0;
    const isHistoricalPrepend =
      !symbolChanged &&
      !granularityChanged &&
      prevFirstCandleTimeRef.current > 0 &&
      curFirstTime > 0 &&
      curFirstTime < prevFirstCandleTimeRef.current;
    const isMajorJump = !isHistoricalPrepend && Math.abs(visibleCandles.length - prevCandlesLenRef.current) > 3;

    prevSmcSettingsRef.current = smcSettings;
    prevGranularityRef.current = granularity;
    prevSymbolIdRef.current = currentSymbol.id;
    prevCandlesLenRef.current = visibleCandles.length;
    prevFirstCandleTimeRef.current = curFirstTime;

    const dispatchWorkerCalc = () => {
      const dispatchId = ++latestSmcDispatchRef.current;
      lastSmcCalcTimeRef.current = Date.now();
      smcWorkerClient.requestCalculation(
        {
          candles: visibleCandles,
          granularity,
          settings: smcSettings,
          symbolId: currentSymbol.id,
        },
        (result) => {
          if (dispatchId === latestSmcDispatchRef.current) {
            setSmcData(result);
          }
        }
      );
    };

    // Clear stale drawings immediately on symbol or timeframe switch so old levels don't flash
    if (symbolChanged || granularityChanged) {
      setSmcData(undefined);
    }

    // 1. Immediate off-main-thread calculation on mount, settings switch, timeframe/symbol change, manual step, or seek jump
    if (
      settingsChanged ||
      granularityChanged ||
      symbolChanged ||
      isMajorJump ||
      lastSmcCalcTimeRef.current === 0 ||
      (isReplayActive && !isPlaying)
    ) {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      dispatchWorkerCalc();
      return;
    }

    // Defer SMC recalculation during scroll-left history prepending so active pan/scroll stays 60/120fps
    if (isHistoricalPrepend) {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      pendingSmcTimerRef.current = setTimeout(() => {
        pendingSmcTimerRef.current = null;
        dispatchWorkerCalc();
      }, 350);
      return;
    }

    // 2. High-speed Replay Playback: Coalesced off-main-thread calculation decoupled from 60fps candle ticks
    if (isReplayActive && isPlaying) {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      const now = Date.now();
      const throttleInterval = replaySpeed < 300 ? 120 : 0;
      const elapsed = now - lastSmcCalcTimeRef.current;
      if (elapsed >= throttleInterval) {
        pendingSmcTimerRef.current = requestAnimationFrame(() => {
          pendingSmcTimerRef.current = null;
          dispatchWorkerCalc();
        });
      } else {
        pendingSmcTimerRef.current = setTimeout(() => {
          pendingSmcTimerRef.current = null;
          dispatchWorkerCalc();
        }, throttleInterval - elapsed);
      }
      return;
    }

    // 3. High-frequency live ticks: throttle worker calculation to at most once per 1000ms
    const now = Date.now();
    const elapsed = now - lastSmcCalcTimeRef.current;
    if (elapsed > 1000) {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
      dispatchWorkerCalc();
    } else if (!pendingSmcTimerRef.current) {
      pendingSmcTimerRef.current = setTimeout(() => {
        pendingSmcTimerRef.current = null;
        dispatchWorkerCalc();
      }, 1000 - elapsed);
    }

    return () => {
      if (pendingSmcTimerRef.current) {
        clearTimeout(pendingSmcTimerRef.current);
        cancelAnimationFrame(pendingSmcTimerRef.current);
        pendingSmcTimerRef.current = null;
      }
    };
  }, [visibleCandles, granularity, smcSettings, currentSymbol.id, isReplayActive, isPlaying, replaySpeed, vpsConnected, vpsBootPending, activeIframeServer, activeTab]);

  const currentReplayCandle = React.useMemo(() => {
    if (!isReplayActive || candles.length === 0) {
      return candles.length > 0 ? candles[candles.length - 1] : null;
    }
    return candles[Math.min(replayIndex, candles.length - 1)];
  }, [isReplayActive, candles, replayIndex]);

  const verifiedLivePrice =
    livePriceSymbolId === currentSymbol.id &&
    typeof livePrice === 'number' &&
    Number.isFinite(livePrice) &&
    livePrice > 0
      ? livePrice
      : null;

  const activeLivePrice = isReplayActive && currentReplayCandle
    ? (currentReplayCandle.close ?? verifiedLivePrice)
    : verifiedLivePrice;

  const activePrevPrice = isReplayActive && currentReplayCandle 
    ? (currentReplayCandle.open ?? prevPrice) 
    : prevPrice;

  const activeDayOpenPrice = React.useMemo(() => {
    if (isReplayActive && visibleCandles.length > 0 && activeLivePrice && activeLivePrice > 0) {
      return calculate24hOpen(visibleCandles, currentSymbol, activeLivePrice);
    }
    return dayOpenPrice;
  }, [isReplayActive, visibleCandles, currentSymbol, activeLivePrice, dayOpenPrice]);

  // Seed / reset liveBrokerQuote immediately when switching symbol or broker session
  useEffect(() => {
    if (!journalSession || isReplayActive) {
      setLiveBrokerQuote(null);
      return;
    }
    const targetBrokerCode =
      currentSymbol.brokerSymbol ||
      (() => {
        const matched = findAnySymbol(currentSymbol.code, brokerSymbolInfos);
        return matched?.isBrokerLive ? matched.brokerSymbol || matched.code : currentSymbol.code;
      })();
    const liveQuotesMap = journalService.getLiveQuotes();
    const targetUpper = targetBrokerCode.toUpperCase();
    const curCanon = findCanonicalSymbolForBroker(currentSymbol.code)?.code?.toUpperCase();
    const cachedQuote =
      liveQuotesMap[targetBrokerCode] ||
      Object.values(liveQuotesMap).find((q) => q.symbol.toUpperCase() === targetUpper) ||
      Object.values(liveQuotesMap).find(
        (q) => curCanon && findCanonicalSymbolForBroker(q.symbol)?.code?.toUpperCase() === curCanon
      );
    if (cachedQuote && cachedQuote.bid > 0 && cachedQuote.ask >= cachedQuote.bid) {
      setLiveBrokerQuote({
        symbol: cachedQuote.symbol,
        bid: cachedQuote.bid,
        ask: cachedQuote.ask,
        digits: cachedQuote.digits,
        updatedAtMs: cachedQuote.timeMsc || Date.now(),
      });
      return;
    }
    const ticker = marketPriceService.getTicker(currentSymbol.id);
    if (ticker?.isBrokerQuote && ticker.bid && ticker.ask && ticker.bid > 0 && ticker.ask >= ticker.bid) {
      setLiveBrokerQuote({
        symbol: targetBrokerCode,
        bid: ticker.bid,
        ask: ticker.ask,
        updatedAtMs: ticker.liveLastUpdated || ticker.lastUpdated || Date.now(),
      });
      return;
    }
    setLiveBrokerQuote(null);
  }, [journalSession, isReplayActive, currentSymbol.id, currentSymbol.code, currentSymbol.brokerSymbol, brokerSymbolInfos]);

  const activeBrokerSpread = useMemo<BrokerSpreadInfo | null>(() => {
    if (!journalSession || isReplayActive) return null;

    const exactBrokerSym = currentSymbol.isBrokerLive
      ? brokerSymbolInfos.find((s) => s.id === currentSymbol.id)
      : undefined;
    const anyMatched = exactBrokerSym || findAnySymbol(currentSymbol.code, brokerSymbolInfos);
    const matchedBrokerInfo = anyMatched?.isBrokerLive ? anyMatched : undefined;

    const targetBrokerCode =
      currentSymbol.brokerSymbol ||
      matchedBrokerInfo?.brokerSymbol ||
      matchedBrokerInfo?.code ||
      currentSymbol.code;
    const targetUpper = targetBrokerCode.toUpperCase();
    const curCanon = findCanonicalSymbolForBroker(currentSymbol.code)?.code?.toUpperCase();

    const matchedRaw =
      brokerRawSymbols.find((r) => r.symbol === targetBrokerCode) ||
      brokerRawSymbols.find((r) => r.symbol.toUpperCase() === targetUpper) ||
      brokerRawSymbols.find(
        (r) => curCanon && findCanonicalSymbolForBroker(r.symbol)?.code?.toUpperCase() === curCanon
      );

    // If user is on a non-broker TradingView symbol that doesn't exist on the connected broker, omit broker spread
    if (!currentSymbol.isBrokerLive && !matchedBrokerInfo && !matchedRaw) {
      return null;
    }

    const matchesCurrent = (symStr: string) => {
      const upper = symStr.toUpperCase();
      if (upper === targetUpper || upper === currentSymbol.code.toUpperCase()) return true;
      const incomingCanon = findCanonicalSymbolForBroker(symStr)?.code?.toUpperCase();
      return Boolean(curCanon && incomingCanon && curCanon === incomingCanon);
    };

    const quoteFromState =
      liveBrokerQuote && matchesCurrent(liveBrokerQuote.symbol) ? liveBrokerQuote : null;
    const liveQuotesMap = journalService.getLiveQuotes();
    const quoteFromService =
      liveQuotesMap[targetBrokerCode] ||
      Object.values(liveQuotesMap).find((q) => matchesCurrent(q.symbol)) ||
      null;
    const tickerFallback = marketPriceService.getTicker(currentSymbol.id);

    const digits =
      typeof quoteFromState?.digits === 'number' && quoteFromState.digits >= 0 && quoteFromState.digits <= 8
        ? quoteFromState.digits
        : typeof quoteFromService?.digits === 'number' && quoteFromService.digits >= 0 && quoteFromService.digits <= 8
          ? quoteFromService.digits
          : matchedRaw?.digits ?? matchedBrokerInfo?.decimals ?? currentSymbol.decimals ?? 2;

    const pointSize =
      matchedRaw?.point && Number.isFinite(matchedRaw.point) && matchedRaw.point > 0
        ? matchedRaw.point
        : Math.pow(10, -digits);

    let bid = 0;
    let ask = 0;
    let updatedAtMs = Date.now();

    if (quoteFromState && quoteFromState.bid > 0 && quoteFromState.ask >= quoteFromState.bid) {
      bid = quoteFromState.bid;
      ask = quoteFromState.ask;
      updatedAtMs = quoteFromState.updatedAtMs;
    } else if (quoteFromService && quoteFromService.bid > 0 && quoteFromService.ask >= quoteFromService.bid) {
      bid = quoteFromService.bid;
      ask = quoteFromService.ask;
      updatedAtMs = quoteFromService.timeMsc || Date.now();
    } else if (
      tickerFallback?.isBrokerQuote &&
      tickerFallback.bid &&
      tickerFallback.ask &&
      tickerFallback.bid > 0 &&
      tickerFallback.ask >= tickerFallback.bid
    ) {
      bid = tickerFallback.bid;
      ask = tickerFallback.ask;
      updatedAtMs = tickerFallback.liveLastUpdated || tickerFallback.lastUpdated || Date.now();
    } else if (matchedRaw?.bid && matchedRaw.bid > 0 && matchedRaw.ask && matchedRaw.ask >= matchedRaw.bid) {
      bid = matchedRaw.bid;
      ask = matchedRaw.ask;
    } else if (
      typeof matchedRaw?.spread === 'number' &&
      Number.isFinite(matchedRaw.spread) &&
      matchedRaw.spread >= 0 &&
      activeLivePrice &&
      activeLivePrice > 0
    ) {
      bid = activeLivePrice;
      ask = activeLivePrice + matchedRaw.spread * pointSize;
    }

    if (!Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ask) || ask < bid) {
      return null;
    }

    // Recover static broker symbol spread when weekend/snapshot quote returned ask === bid while broker spec has spread > 0
    if (
      ask === bid &&
      typeof matchedRaw?.spread === 'number' &&
      Number.isFinite(matchedRaw.spread) &&
      matchedRaw.spread > 0
    ) {
      ask = bid + matchedRaw.spread * pointSize;
    }

    const spreadPrice = Number(Math.max(0, ask - bid).toFixed(Math.min(8, digits + 2)));
    const spreadPoints = pointSize > 0 ? Math.max(0, Math.round(spreadPrice / pointSize)) : 0;
    const pipInfo = getSymbolPipInfo(
      digits,
      currentSymbol.code || currentSymbol.brokerSymbol || currentSymbol.id,
      currentSymbol.category,
      bid
    );
    const spreadUnit: 'pips' | 'pts' = pipInfo.pipLabel === 'pts' ? 'pts' : 'pips';
    const pipFactor = Math.pow(10, pipInfo.pipDecimals);
    const spreadValue = Math.round(spreadPrice * pipInfo.pipMultiplier * pipFactor) / pipFactor;
    const displayDecimals =
      spreadUnit === 'pts' && Number.isInteger(spreadValue) ? 0 : pipInfo.pipDecimals;
    const spreadFormatted = `${formatPrice(spreadValue, displayDecimals)} ${spreadUnit}`;

    return {
      brokerSymbol: matchedRaw?.symbol || targetBrokerCode,
      bid,
      ask,
      spreadPrice,
      spreadPoints,
      spreadValue,
      spreadUnit,
      spreadFormatted,
      digits,
      pointSize,
      updatedAtMs,
    };
  }, [
    journalSession,
    isReplayActive,
    currentSymbol.id,
    currentSymbol.code,
    currentSymbol.brokerSymbol,
    currentSymbol.category,
    currentSymbol.isBrokerLive,
    currentSymbol.decimals,
    brokerSymbolInfos,
    brokerRawSymbols,
    liveBrokerQuote,
    activeLivePrice,
  ]);

  useEffect(() => {
    if (!journalSession) return;
    setHmrClockSec(Math.floor(Date.now() / 1000));
    const timer = window.setInterval(() => {
      setHmrClockSec(Math.floor(Date.now() / 1000));
    }, 15000);
    return () => window.clearInterval(timer);
  }, [journalSession]);

  const activeBrokerHmr = useMemo<BrokerHmrStatus | null>(() => {
    if (!journalSession || isReplayActive) return null;
    return evaluateBrokerHmrStatus({
      session: journalSession,
      summary: journalSummary,
      openTrades: journalOpenTrades,
      currentSymbol,
      economicEvents,
      brokerSpread: activeBrokerSpread,
      nowSec: hmrClockSec,
    });
  }, [
    journalSession,
    isReplayActive,
    journalSummary,
    journalOpenTrades,
    currentSymbol,
    economicEvents,
    activeBrokerSpread,
    hmrClockSec,
  ]);

  const activeAccount = useMemo<BacktestAccountState>(() => {
    if (tradingMode === 'metatrader' && journalSession) {
      return buildMetaTraderBacktestAccount(
        {
          defaultLots: backtestAccount.defaultLots,
          oneTapTrading: backtestAccount.oneTapTrading,
          showQuickTradeBar: backtestAccount.showQuickTradeBar,
        },
        journalSummary,
        journalOpenTrades,
        journalClosedTrades,
        journalPendingOrders,
        journalSession,
        brokerSymbolInfos
      );
    }
    return backtestAccount;
  }, [
    tradingMode,
    journalSession,
    journalSummary,
    journalOpenTrades,
    journalClosedTrades,
    journalPendingOrders,
    brokerSymbolInfos,
    backtestAccount,
  ]);

  const backtestCurrency = normalizeBacktestCurrency(activeAccount.currency);
  const [liveUsdIdrRate, setLiveUsdIdrRate] = useState<number>(() => getUsdToIdrRate());

  useEffect(() => {
    const unsub = marketPriceService.subscribeUsdIdr((rate) => {
      setLiveUsdIdrRate(rate);
    });
    if (backtestCurrency === 'IDR') {
      refreshLiveUsdIdrRate()
        .then((rate) => setLiveUsdIdrRate(rate))
        .catch(() => {});
    }
    return () => unsub();
  }, [backtestCurrency]);

  const notifyBacktestEvents = useCallback(
    (events: BacktestExecutionEvent[]) => {
      if (!events || events.length === 0) return;
      const stopOutEvents = events.filter((e) => e.type === 'stop_out');
      if (stopOutEvents.length > 0) {
        if (stopOutEvents.length > 1) {
          showBacktestToast(
            `Margin Call (Stop Out): ${stopOutEvents.length} posisi dilikuidasi, saldo 0 ${backtestCurrency}`,
            'loss'
          );
        } else {
          const evt = stopOutEvents[0];
          const pnl = evt.pnl ?? 0;
          showBacktestToast(
            `Margin Call (Stop Out) ${evt.position.symbolCode}: Ekuitas habis (${formatCurrencyCompact(pnl, backtestCurrency, { signed: true })})`,
            'loss'
          );
        }
        return;
      }

      const lastEvt = events[events.length - 1];
      if (lastEvt.type === 'pending_triggered') {
        showBacktestToast(
          `Pending aktif: ${lastEvt.position.side} ${lastEvt.position.lots.toFixed(2)} lot ${lastEvt.position.symbolCode} @ ${lastEvt.price.toFixed(lastEvt.position.decimals)}`,
          'neutral'
        );
      } else if (lastEvt.type === 'pending_cancelled_margin') {
        showBacktestToast(
          `Pending ${lastEvt.position.orderType.replace('_', ' ')} ${lastEvt.position.symbolCode} dibatalkan: Margin tidak cukup`,
          'loss'
        );
      } else if (lastEvt.type === 'tp_hit') {
        const pnl = lastEvt.pnl ?? 0;
        showBacktestToast(
          `Take Profit tercapai (${lastEvt.position.symbolCode}): ${formatCurrencyCompact(pnl, backtestCurrency, { signed: true })}`,
          pnl >= 0 ? 'profit' : 'loss'
        );
      } else if (lastEvt.type === 'sl_hit') {
        const pnl = lastEvt.pnl ?? 0;
        showBacktestToast(
          `Stop Loss tercapai (${lastEvt.position.symbolCode}): ${formatCurrencyCompact(pnl, backtestCurrency, { signed: true })}`,
          pnl >= 0 ? 'profit' : 'loss'
        );
      }
    },
    [showBacktestToast, backtestCurrency]
  );

  // Auto-evaluate Pending Orders, SL/TP, and Margin Call / Stop-Out in Backtest Live Market Mode
  useEffect(() => {
    if (
      tradingMode === 'metatrader' ||
      isReplayActive ||
      !isHistoryReady ||
      livePriceSymbolId !== currentSymbol.id ||
      !verifiedLivePrice ||
      verifiedLivePrice <= 0
    ) {
      return;
    }
    if (backtestAccount.openPositions.length === 0 && backtestAccount.pendingOrders.length === 0) return;

    const nowSec = Math.floor(Date.now() / 1000);
    setBacktestAccount((prev) => {
      const { nextAccount, events } = evaluateOrdersAgainstBar(
        prev,
        currentSymbol.id,
        verifiedLivePrice,
        verifiedLivePrice,
        verifiedLivePrice,
        nowSec,
        { isReplayEvaluation: false }
      );
      if (events.length > 0) {
        setTimeout(() => notifyBacktestEvents(events), 0);
      }
      return nextAccount;
    });
  }, [
    tradingMode,
    isReplayActive,
    isHistoryReady,
    livePriceSymbolId,
    verifiedLivePrice,
    liveUsdIdrRate,
    currentSymbol.id,
    backtestAccount.openPositions.length,
    backtestAccount.pendingOrders.length,
    notifyBacktestEvents,
  ]);

  // Auto-evaluate Pending Orders & SL/TP when Replay steps forward
  const prevEvalReplayRef = useRef<{ symbolId: string; index: number; isReplay: boolean }>({
    symbolId: currentSymbol.id,
    index: replayIndex,
    isReplay: isReplayActive,
  });

  useEffect(() => {
    const prev = prevEvalReplayRef.current;
    prevEvalReplayRef.current = {
      symbolId: currentSymbol.id,
      index: replayIndex,
      isReplay: isReplayActive,
    };

    if (tradingMode === 'metatrader' || !isReplayActive || !prev.isReplay || prev.symbolId !== currentSymbol.id) {
      return;
    }
    if (replayIndex <= prev.index || isCutMode) {
      return;
    }

    const startIdx = prev.index + 1;
    const endIdx = Math.min(candles.length - 1, replayIndex);
    if (startIdx > endIdx) return;

    setBacktestAccount((curr) => {
      if (curr.openPositions.length === 0 && curr.pendingOrders.length === 0) return curr;
      let updated = curr;
      const allEvents: BacktestExecutionEvent[] = [];
      for (let i = startIdx; i <= endIdx; i++) {
        const bar = candles[i];
        if (!bar) continue;
        const res = evaluateOrdersAgainstBar(
          updated,
          currentSymbol.id,
          bar.low,
          bar.high,
          bar.close,
          bar.time,
          { isReplayEvaluation: true }
        );
        updated = res.nextAccount;
        if (res.events.length > 0) {
          allEvents.push(...res.events);
        }
      }
      if (allEvents.length > 0) {
        setTimeout(() => notifyBacktestEvents(allEvents), 0);
      }
      return updated;
    });
  }, [tradingMode, isReplayActive, isCutMode, replayIndex, candles, currentSymbol.id, notifyBacktestEvents]);

  // Active Account Computed Metrics (Backtest or Live MetaTrader)
  const backtestSymbolStats = useMemo(() => {
    const activeBrokerCode = currentSymbol.brokerSymbol || currentSymbol.code;
    const symOpen = activeAccount.openPositions.filter(
      (p) => p.symbolId === currentSymbol.id || p.symbolCode.toUpperCase() === activeBrokerCode.toUpperCase()
    );
    const livePx = getBacktestLivePrice(currentSymbol.id, currentSymbol.id, activeLivePrice);
    let symPnl = 0;
    for (const pos of symOpen) {
      symPnl +=
        typeof pos.unrealizedPnl === 'number'
          ? pos.unrealizedPnl
          : calculatePositionPnl(pos, livePx, backtestCurrency);
    }
    return {
      count: symOpen.length,
      pnl: roundCurrencyAmount(symPnl, backtestCurrency),
    };
  }, [activeAccount.openPositions, currentSymbol.id, currentSymbol.brokerSymbol, currentSymbol.code, activeLivePrice, backtestCurrency, liveUsdIdrRate]);

  const getActiveOrderTimestamp = useCallback(() => {
    if (isReplayActive && currentReplayCandle) {
      return currentReplayCandle.time;
    }
    return Math.floor(Date.now() / 1000);
  }, [isReplayActive, currentReplayCandle]);

  const [backtestCloseOnOrderPlaced, setBacktestCloseOnOrderPlaced] = useState(false);

  const handleOpenBacktestModal = useCallback(
    (initialView: 'overview' | 'deposit' | 'withdraw' | 'new_order' | 'settings' = 'overview') => {
      setBacktestCloseOnOrderPlaced(false);
      setBacktestModalView(initialView);
      setActiveTab('account');
    },
    []
  );

  const resolveBrokerOrderSymbol = useCallback(
    (symbol: SymbolInfo): string => {
      if (symbol.brokerSymbol) {
        const rawMatch = brokerRawSymbols.find(
          (r) => r.symbol.toUpperCase() === symbol.brokerSymbol!.toUpperCase()
        );
        if (!rawMatch || rawMatch.tradeAllowed !== false) {
          return symbol.brokerSymbol;
        }
      }
      if (brokerSymbolInfos.length > 0) {
        const tradableList = brokerSymbolInfos.filter((info) => {
          const raw = brokerRawSymbols.find((r) => r.symbol === info.brokerSymbol);
          return !raw || raw.tradeAllowed !== false;
        });
        const matchedTradable = findAnySymbol(symbol.code, tradableList);
        if (matchedTradable?.brokerSymbol) return matchedTradable.brokerSymbol;

        const matchedAny = findAnySymbol(symbol.code, brokerSymbolInfos);
        if (matchedAny?.brokerSymbol) return matchedAny.brokerSymbol;
      }
      return symbol.brokerSymbol || symbol.code;
    },
    [brokerRawSymbols, brokerSymbolInfos]
  );

  const executeQuickBacktestOrder = useCallback(
    async (side: 'BUY' | 'SELL', lots: number): Promise<boolean> => {
      if (tradingMode === 'metatrader') {
        if (!journalSession) {
          showBacktestToast('Hubungkan akun MetaTrader terlebih dahulu.', 'loss');
          return false;
        }
        if ((journalSummary?.isInvestor ?? journalSession.isInvestor) === true) {
          showBacktestToast(
            'Akun menggunakan Password Investor (Read-Only). Hubungkan ulang dengan Trading Password untuk order.',
            'loss'
          );
          return false;
        }
        const brokerSym = resolveBrokerOrderSymbol(currentSymbol);
        const baseBidPx =
          activeLivePrice && activeLivePrice > 0
            ? activeLivePrice
            : activeBrokerSpread?.bid && activeBrokerSpread.bid > 0
              ? activeBrokerSpread.bid
              : currentSymbol.defaultPrice ?? undefined;
        const hintPx =
          baseBidPx && side === 'BUY' && activeBrokerSpread
            ? baseBidPx + Math.max(0, activeBrokerSpread.spreadPrice)
            : baseBidPx;
        const execPx = hintPx ?? 0;
        const orderPromise = journalService.sendOrder({
          symbol: brokerSym,
          operation: side,
          volume: lots,
          marketPriceHint: hintPx && hintPx > 0 ? hintPx : undefined,
        });
        showBacktestToast(
          `MT ${side === 'BUY' ? 'Beli' : 'Jual'} ${lots.toFixed(2)} lot ${brokerSym} @ ${execPx > 0 ? execPx.toFixed(currentSymbol.decimals) : 'Market'}`,
          'profit'
        );
        void orderPromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal mengirim order ke MetaTrader.', 'loss');
          }
        });
        return true;
      }

      const simBidPx = activeLivePrice ?? currentSymbol.defaultPrice ?? 100;
      const entryPx =
        side === 'BUY' && activeBrokerSpread
          ? simBidPx + Math.max(0, activeBrokerSpread.spreadPrice)
          : simBidPx;
      const check = validateOrderMargin(
        backtestAccount,
        currentSymbol.code,
        lots,
        entryPx,
        currentSymbol.id,
        activeLivePrice
      );
      if (!check.allowed) {
        showBacktestToast(
          check.reason === 'zero_balance'
            ? 'Saldo habis (0). Deposit atau Reset akun untuk entry kembali.'
            : `Margin tidak cukup: butuh ${formatCurrencyCompact(check.requiredMargin, backtestCurrency)}, tersedia ${formatCurrencyCompact(check.freeMargin, backtestCurrency)}`,
          'loss'
        );
        return false;
      }

      const ts = getActiveOrderTimestamp();
      setBacktestAccount((prev) =>
        placeMarketOrder(prev, currentSymbol, side, lots, entryPx, ts, {
          isReplayTrade: isReplayActive,
        })
      );
      showBacktestToast(
        `Entry Simulasi ${side === 'BUY' ? 'Beli' : 'Jual'} ${lots.toFixed(2)} lot ${currentSymbol.code} @ ${entryPx.toFixed(currentSymbol.decimals)}`,
        'neutral'
      );
      return true;
    },
    [
      tradingMode,
      journalSession,
      journalSummary?.isInvestor,
      resolveBrokerOrderSymbol,
      backtestAccount,
      backtestCurrency,
      activeLivePrice,
      activeBrokerSpread,
      currentSymbol,
      getActiveOrderTimestamp,
      isReplayActive,
      showBacktestToast,
    ]
  );

  const handleQuickBacktestOrder = useCallback(
    (side: 'BUY' | 'SELL') => {
      if (tradingMode === 'metatrader') {
        if (!journalSession) {
          showBacktestToast('Hubungkan akun MetaTrader terlebih dahulu.', 'loss');
          setMetaTraderConnectPurpose('trading');
          setIsMetaTraderConnectOpen(true);
          return;
        }
        if ((journalSummary?.isInvestor ?? journalSession.isInvestor) === true) {
          showBacktestToast(
            'Akun menggunakan Password Investor (Read-Only). Tidak dapat melakukan order.',
            'loss'
          );
          return;
        }
      }
      const lots = Math.max(0.01, Math.min(100, Number((backtestAccount.defaultLots || 0.1).toFixed(2))));
      if (backtestAccount.oneTapTrading) {
        void executeQuickBacktestOrder(side, lots);
      } else {
        const baseBidPx =
          activeLivePrice && activeLivePrice > 0
            ? activeLivePrice
            : activeBrokerSpread?.bid && activeBrokerSpread.bid > 0
              ? activeBrokerSpread.bid
              : currentSymbol.defaultPrice ?? 100;
        const entryPx =
          side === 'BUY' && activeBrokerSpread
            ? baseBidPx + Math.max(0, activeBrokerSpread.spreadPrice)
            : baseBidPx;
        setChartOrderDraft(null);
        setNewOrderDraft({
          side,
          orderMode: 'market',
          pendingType: side === 'BUY' ? 'BUY_LIMIT' : 'SELL_LIMIT',
          entryPrice: Number(entryPx.toFixed(currentSymbol.decimals)),
          lots,
          takeProfit: null,
          stopLoss: null,
        });
      }
    },
    [
      tradingMode,
      journalSession,
      journalSummary?.isInvestor,
      showBacktestToast,
      backtestAccount.defaultLots,
      backtestAccount.oneTapTrading,
      executeQuickBacktestOrder,
      activeLivePrice,
      activeBrokerSpread,
      currentSymbol.defaultPrice,
      currentSymbol.decimals,
    ]
  );

  const handleChangeBacktestDefaultLots = useCallback((lots: number) => {
    const safe = Math.max(0.01, Math.min(100, Number(lots.toFixed(2))));
    setBacktestAccount((prev) => ({ ...prev, defaultLots: safe }));
  }, []);

  const handlePlaceBacktestMarketOrder = useCallback(
    async (symbol: SymbolInfo, side: 'BUY' | 'SELL', lots: number, sl?: number | null, tp?: number | null): Promise<boolean> => {
      const resolveSidePx = (basePx: number): number => {
        if (symbol.id === currentSymbol.id && activeBrokerSpread && side === 'BUY') {
          return basePx + Math.max(0, activeBrokerSpread.spreadPrice);
        }
        return basePx;
      };
      if (tradingMode === 'metatrader') {
        if (!journalSession) {
          showBacktestToast('Hubungkan akun MetaTrader terlebih dahulu.', 'loss');
          return false;
        }
        if ((journalSummary?.isInvestor ?? journalSession.isInvestor) === true) {
          showBacktestToast(
            'Akun terhubung menggunakan Password Investor (Read-Only). Tidak dapat membuka posisi.',
            'loss'
          );
          return false;
        }
        const brokerSym = resolveBrokerOrderSymbol(symbol);
        const hintPx = resolveSidePx(getBacktestLivePrice(symbol.id, currentSymbol.id, activeLivePrice));
        const orderPromise = journalService.sendOrder({
          symbol: brokerSym,
          operation: side,
          volume: lots,
          marketPriceHint: hintPx && hintPx > 0 ? hintPx : undefined,
          stopLoss: sl ?? undefined,
          takeProfit: tp ?? undefined,
        });
        showBacktestToast(
          `MT ${side === 'BUY' ? 'Beli' : 'Jual'} ${lots.toFixed(2)} lot ${brokerSym} @ ${hintPx > 0 ? hintPx.toFixed(symbol.decimals) : 'Market'}`,
          'profit'
        );
        void orderPromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal membuka order di MetaTrader.', 'loss');
          }
        });
        return true;
      }

      const entryPx = resolveSidePx(getBacktestLivePrice(symbol.id, currentSymbol.id, activeLivePrice));
      const check = validateOrderMargin(
        backtestAccount,
        symbol.code,
        lots,
        entryPx,
        currentSymbol.id,
        activeLivePrice
      );
      if (!check.allowed) {
        showBacktestToast(
          check.reason === 'zero_balance'
            ? 'Saldo habis (0). Deposit atau Reset akun untuk entry kembali.'
            : `Margin tidak cukup: butuh ${formatCurrencyCompact(check.requiredMargin, backtestCurrency)}, tersedia ${formatCurrencyCompact(check.freeMargin, backtestCurrency)}`,
          'loss'
        );
        return false;
      }

      const ts = getActiveOrderTimestamp();
      setBacktestAccount((prev) =>
        placeMarketOrder(prev, symbol, side, lots, entryPx, ts, {
          stopLoss: sl ?? null,
          takeProfit: tp ?? null,
          isReplayTrade: isReplayActive,
        })
      );
      showBacktestToast(
        `Entry ${side === 'BUY' ? 'Beli' : 'Jual'} ${lots.toFixed(2)} lot ${symbol.code} @ ${entryPx.toFixed(symbol.decimals)}`,
        'neutral'
      );
      return true;
    },
    [
      tradingMode,
      journalSession,
      journalSummary?.isInvestor,
      resolveBrokerOrderSymbol,
      backtestAccount,
      backtestCurrency,
      currentSymbol.id,
      activeLivePrice,
      activeBrokerSpread,
      getActiveOrderTimestamp,
      isReplayActive,
      showBacktestToast,
    ]
  );

  const handlePlaceBacktestPendingOrder = useCallback(
    async (
      symbol: SymbolInfo,
      orderType: Exclude<BacktestOrderType, 'BUY' | 'SELL'>,
      lots: number,
      triggerPrice: number,
      sl?: number | null,
      tp?: number | null
    ): Promise<boolean> => {
      if (tradingMode === 'metatrader') {
        if (!journalSession) {
          showBacktestToast('Hubungkan akun MetaTrader terlebih dahulu.', 'loss');
          return false;
        }
        if ((journalSummary?.isInvestor ?? journalSession.isInvestor) === true) {
          showBacktestToast(
            'Akun terhubung menggunakan Password Investor (Read-Only). Tidak dapat pasang pending order.',
            'loss'
          );
          return false;
        }
        const brokerSym = resolveBrokerOrderSymbol(symbol);
        const orderPromise = journalService.sendOrder({
          symbol: brokerSym,
          operation: orderType,
          volume: lots,
          price: triggerPrice,
          stopLoss: sl ?? undefined,
          takeProfit: tp ?? undefined,
        });
        showBacktestToast(
          `MT Pending ${orderType.replace('_', ' ')} ${lots.toFixed(2)} lot ${brokerSym} @ ${triggerPrice.toFixed(symbol.decimals)}`,
          'profit'
        );
        void orderPromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal memasang pending order MetaTrader.', 'loss');
          }
        });
        return true;
      }

      const check = validateOrderMargin(
        backtestAccount,
        symbol.code,
        lots,
        triggerPrice,
        currentSymbol.id,
        activeLivePrice
      );
      if (!check.allowed) {
        showBacktestToast(
          check.reason === 'zero_balance'
            ? 'Saldo habis (0). Deposit atau Reset akun untuk pasang pending order.'
            : `Margin tidak cukup: butuh ${formatCurrencyCompact(check.requiredMargin, backtestCurrency)}, tersedia ${formatCurrencyCompact(check.freeMargin, backtestCurrency)}`,
          'loss'
        );
        return false;
      }

      const ts = getActiveOrderTimestamp();
      setBacktestAccount((prev) =>
        placePendingOrder(prev, symbol, orderType, lots, triggerPrice, ts, {
          stopLoss: sl ?? null,
          takeProfit: tp ?? null,
          isReplayTrade: isReplayActive,
        })
      );
      showBacktestToast(
        `Pending ${orderType.replace('_', ' ')} ${lots.toFixed(2)} lot ${symbol.code} @ ${triggerPrice.toFixed(symbol.decimals)}`,
        'neutral'
      );
      return true;
    },
    [
      tradingMode,
      journalSession,
      journalSummary?.isInvestor,
      resolveBrokerOrderSymbol,
      backtestAccount,
      backtestCurrency,
      currentSymbol.id,
      activeLivePrice,
      getActiveOrderTimestamp,
      isReplayActive,
      showBacktestToast,
    ]
  );

  const handleModifyBacktestOrder = useCallback(
    async (positionId: string, updates: { stopLoss?: number | null; takeProfit?: number | null; entryPrice?: number }) => {
      if (tradingMode === 'metatrader') {
        const target =
          activeAccount.openPositions.find((p) => p.id === positionId) ||
          activeAccount.pendingOrders.find((p) => p.id === positionId);
        if (!target) return;
        const modPromise = journalService.modifyOrder({
          ticket: target.brokerTicket ?? target.ticket,
          symbol: target.symbolCode,
          stopLoss: updates.stopLoss ?? 0,
          takeProfit: updates.takeProfit ?? 0,
          price: target.status === 'pending' ? updates.entryPrice : undefined,
        });
        showBacktestToast('Order MetaTrader diperbarui', 'profit');
        void modPromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal memperbarui order MetaTrader.', 'loss');
          }
        });
        return;
      }

      setBacktestAccount((prev) => modifyOrderSlTp(prev, positionId, updates));
      showBacktestToast('Order simulasi diperbarui', 'neutral');
    },
    [tradingMode, activeAccount.openPositions, activeAccount.pendingOrders, showBacktestToast]
  );

  const handleCloseBacktestPartial = useCallback(
    async (positionId: string, lots: number) => {
      const cleanLots = Math.round(lots * 10000) / 10000;
      if (tradingMode === 'metatrader') {
        const target = activeAccount.openPositions.find((p) => p.id === positionId);
        if (!target) return;
        const isPartial = cleanLots > 0 && cleanLots < target.lots - 0.0001;
        const closePromise = journalService.closeOrder({
          ticket: target.brokerTicket ?? target.ticket,
          lots: isPartial ? cleanLots : undefined,
        });
        showBacktestToast(
          isPartial
            ? `Menutup sebagian ${cleanLots.toFixed(2)} lot di MetaTrader...`
            : `Menutup posisi ${cleanLots.toFixed(2)} lot di MetaTrader...`,
          'neutral'
        );
        void closePromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal menutup posisi MetaTrader.', 'loss');
          } else {
            showBacktestToast(
              isPartial
                ? `Penutupan sebagian ${cleanLots.toFixed(2)} lot berhasil`
                : `Order MetaTrader ditutup (${cleanLots.toFixed(2)} lot)`,
              'profit'
            );
          }
        });
        return;
      }

      const ts = getActiveOrderTimestamp();
      setBacktestAccount((prev) => {
        const target = prev.openPositions.find((p) => p.id === positionId);
        if (!target) return prev;
        const closePx = getBacktestLivePrice(target.symbolId, currentSymbol.id, activeLivePrice, target.entryPrice);
        return closePositionPartial(prev, positionId, lots, closePx, ts, 'manual');
      });
      showBacktestToast(`Order ditutup (${lots.toFixed(2)} lot)`, 'neutral');
    },
    [tradingMode, activeAccount.openPositions, getActiveOrderTimestamp, currentSymbol.id, activeLivePrice, showBacktestToast]
  );

  const handleCloseBacktestBy = useCallback(
    async (primaryId: string, oppositeId: string) => {
      if (tradingMode === 'metatrader') {
        const primary = activeAccount.openPositions.find((p) => p.id === primaryId);
        const opposite = activeAccount.openPositions.find((p) => p.id === oppositeId);
        if (!primary || !opposite) return;
        const closePromise = journalService.closeOrder({
          ticket: primary.brokerTicket ?? primary.ticket,
          oppositeTicket: opposite.brokerTicket ?? opposite.ticket,
        });
        showBacktestToast('Order ditutup berlawanan (Close by) di MetaTrader', 'profit');
        void closePromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal menjalankan Close By pada MetaTrader.', 'loss');
          }
        });
        return;
      }

      const ts = getActiveOrderTimestamp();
      setBacktestAccount((prev) => {
        const target = prev.openPositions.find((p) => p.id === primaryId);
        if (!target) return prev;
        const closePx = getBacktestLivePrice(target.symbolId, currentSymbol.id, activeLivePrice, target.entryPrice);
        return closeByOppositeOrder(prev, primaryId, oppositeId, closePx, ts);
      });
      showBacktestToast('Order ditutup berlawanan (Close by)', 'neutral');
    },
    [tradingMode, activeAccount.openPositions, getActiveOrderTimestamp, currentSymbol.id, activeLivePrice, showBacktestToast]
  );

  const handleCloseAllBacktest = useCallback(async () => {
    if (tradingMode === 'metatrader') {
      const openLen = activeAccount.openPositions.length;
      const closeAllPromise = journalService.closeAllOrders();
      showBacktestToast(`Menutup ${openLen > 0 ? openLen : 'semua'} posisi MetaTrader`, 'profit');
      void closeAllPromise.then((res) => {
        if (!res.success) {
          showBacktestToast(res.error || 'Gagal menutup semua posisi MetaTrader.', 'loss');
        } else if (res.failedCount) {
          showBacktestToast(
            `Ditutup ${res.closedCount ?? 0} posisi MetaTrader (${res.failedCount} gagal)`,
            'loss'
          );
        }
      });
      return;
    }

    const ts = getActiveOrderTimestamp();
    setBacktestAccount((prev) => closeAllPositions(prev, currentSymbol.id, activeLivePrice, ts));
    showBacktestToast('Semua posisi terbuka telah ditutup', 'neutral');
  }, [tradingMode, activeAccount.openPositions.length, getActiveOrderTimestamp, currentSymbol.id, activeLivePrice, showBacktestToast]);

  const handleCancelBacktestPending = useCallback(
    async (orderId: string) => {
      if (tradingMode === 'metatrader') {
        const ord = activeAccount.pendingOrders.find((p) => p.id === orderId);
        if (!ord) return;
        const cancelPromise = journalService.closeOrder({
          ticket: ord.brokerTicket ?? ord.ticket,
          isPending: true,
        });
        showBacktestToast('Pending order MetaTrader dibatalkan', 'profit');
        void cancelPromise.then((res) => {
          if (!res.success) {
            showBacktestToast(res.error || 'Gagal membatalkan pending order MetaTrader.', 'loss');
          }
        });
        return;
      }

      setBacktestAccount((prev) => cancelPendingOrder(prev, orderId));
      showBacktestToast('Pending order dibatalkan', 'neutral');
    },
    [tradingMode, activeAccount.pendingOrders, showBacktestToast]
  );

  const handleChangeTradingMode = useCallback(
    (mode: TradingAccountMode) => {
      journalService.setTradingMode(mode);
      tradingModeRef.current = mode;
      setTradingMode(mode);
      autoSignalService.setTradingMode(mode);

      const cur = currentSymbolRef.current;
      const isCurBroker = Boolean(cur.isBrokerLive || cur.id.startsWith('bq_broker_'));
      if (mode === 'metatrader') {
        if (!isCurBroker && brokerSymbolInfos.length > 0) {
          const matched = findAnySymbol(cur.code, brokerSymbolInfos) || brokerSymbolInfos[0];
          if (matched) {
            handleSelectSymbol(matched);
          }
        }
      } else if (isCurBroker) {
        const matched =
          findAnySymbol(cur.code, BIQUOTE_SYMBOLS) ||
          findCanonicalSymbolForBroker(cur.code) ||
          BIQUOTE_SYMBOLS[0];
        if (matched) {
          handleSelectSymbol(matched);
        }
      }
    },
    [brokerSymbolInfos, handleSelectSymbol]
  );

  // Strictly keep currentSymbol aligned with active tradingMode when broker symbols hydrate or mode changes externally
  useEffect(() => {
    const isCurBroker = Boolean(currentSymbol.isBrokerLive || currentSymbol.id.startsWith('bq_broker_'));
    if (tradingMode === 'metatrader') {
      if (brokerSymbolInfos.length > 0 && !isCurBroker) {
        const matched = findAnySymbol(currentSymbol.code, brokerSymbolInfos) || brokerSymbolInfos[0];
        if (matched && matched.id !== currentSymbol.id) {
          handleSelectSymbol(matched);
        }
      }
    } else if (isCurBroker) {
      const matched =
        findAnySymbol(currentSymbol.code, BIQUOTE_SYMBOLS) ||
        findCanonicalSymbolForBroker(currentSymbol.code) ||
        BIQUOTE_SYMBOLS[0];
      if (matched && matched.id !== currentSymbol.id) {
        handleSelectSymbol(matched);
      }
    }
  }, [tradingMode, brokerSymbolInfos, currentSymbol, handleSelectSymbol]);

  const handleSyncMetaTrader = useCallback(async () => {
    if (!journalSession) return;
    setIsMetaTraderSyncing(true);
    try {
      const needsAccessProbe =
        typeof (journalSummary?.isInvestor ?? journalSession.isInvestor) !== 'boolean' ||
        !journalSession.tradingAccessVerified;
      const [syms, syncRes] = await Promise.all([
        journalService.fetchBrokerSymbols(true),
        journalService.syncAll(true),
        ...(needsAccessProbe ? [journalService.probeTradingAccess(true)] : []),
      ]);
      if (!syncRes.success && syncRes.error) {
        showBacktestToast(syncRes.error, 'loss');
      } else {
        showBacktestToast(`Sinkronisasi ${syms.length} pair & akun MetaTrader selesai`, 'profit');
      }
    } finally {
      setIsMetaTraderSyncing(false);
    }
  }, [journalSession, journalSummary?.isInvestor, showBacktestToast]);

  const handleDisconnectMetaTrader = useCallback(async () => {
    setIsMetaTraderSyncing(true);
    try {
      await journalService.disconnectAccount();
      marketPriceService.clearBrokerLiveQuotes();
      showBacktestToast('Akun MetaTrader diputuskan', 'neutral');
    } finally {
      setIsMetaTraderSyncing(false);
    }
  }, [showBacktestToast]);

  const handleMetaTraderConnected = useCallback(
    async (session: JournalAccountSession) => {
      setJournalSession(session);
      setIsMetaTraderConnectOpen(false);
      setIsMetaTraderSyncing(true);
      try {
        const [fetchedSyms] = await Promise.all([
          journalService.fetchBrokerSymbols(true),
          journalService.syncAll(true),
        ]);
        if (metaTraderConnectPurpose === 'trading') {
          journalService.setTradingMode('metatrader');
          tradingModeRef.current = 'metatrader';
          setTradingMode('metatrader');
          autoSignalService.setTradingMode('metatrader');
          const freshInfos = Array.isArray(fetchedSyms)
            ? fetchedSyms.map((item) => buildBrokerSymbolInfo(item))
            : [];
          if (freshInfos.length > 0) {
            const cur = currentSymbolRef.current;
            const matched = findAnySymbol(cur.code, freshInfos) || freshInfos[0];
            if (matched && matched.id !== cur.id) {
              handleSelectSymbol(matched);
            }
          }
        }
        showBacktestToast(
          `Terhubung ke ${session.platform.toUpperCase()} #${session.accountNumber}`,
          'profit'
        );
      } finally {
        setIsMetaTraderSyncing(false);
      }
    },
    [metaTraderConnectPurpose, showBacktestToast, handleSelectSymbol]
  );

  const handleBacktestDeposit = useCallback(
    (amount: number) => {
      setBacktestAccount((prev) => depositFunds(prev, amount));
      showBacktestToast(
        `Deposit simulasi +${formatCurrencyCompact(amount, backtestCurrency)} berhasil`,
        'profit'
      );
    },
    [showBacktestToast, backtestCurrency]
  );

  const handleBacktestWithdraw = useCallback(
    (amount: number) => {
      setBacktestAccount((prev) => withdrawFunds(prev, amount));
      showBacktestToast(
        `Penarikan simulasi -${formatCurrencyCompact(amount, backtestCurrency)} berhasil`,
        'neutral'
      );
    },
    [showBacktestToast, backtestCurrency]
  );

  const handleBacktestReset = useCallback(
    (startingBalance: number) => {
      setBacktestAccount((prev) => resetBacktestAccount(prev, startingBalance));
      showBacktestToast(
        `Akun backtest direset ke ${formatCurrencyCompact(startingBalance, backtestCurrency)}`,
        'neutral'
      );
    },
    [showBacktestToast, backtestCurrency]
  );

  const handleUpdateBacktestSettings = useCallback(
    (updates: {
      leverage?: number;
      defaultLots?: number;
      oneTapTrading?: boolean;
      showQuickTradeBar?: boolean;
      currency?: BacktestCurrency;
    }) => {
      const needsLiveIdrHydration =
        updates.currency === 'IDR' && !marketPriceService.hasLiveQuote('bq_USDIDR');
      const fallbackRateAtSwitch = needsLiveIdrHydration ? getUsdToIdrRate() : 0;

      setBacktestAccount((prev) => {
        const nextBase = updates.currency ? switchAccountCurrency(prev, updates.currency) : prev;
        return {
          ...nextBase,
          leverage: updates.leverage ?? nextBase.leverage,
          defaultLots: updates.defaultLots ?? nextBase.defaultLots,
          oneTapTrading: updates.oneTapTrading ?? nextBase.oneTapTrading,
          showQuickTradeBar: updates.showQuickTradeBar ?? nextBase.showQuickTradeBar,
        };
      });
      if (updates.currency) {
        showBacktestToast(`Mata uang backtest diubah ke ${updates.currency}`, 'neutral');
      } else if (updates.showQuickTradeBar !== undefined) {
        showBacktestToast(
          updates.showQuickTradeBar
            ? 'Tombol Buy / Sell di atas chart: ON'
            : 'Tombol Buy / Sell di atas chart: OFF',
          'neutral'
        );
      }

      if (needsLiveIdrHydration && fallbackRateAtSwitch > 0) {
        refreshLiveUsdIdrRate()
          .then((liveRate) => {
            setLiveUsdIdrRate(liveRate);
            if (liveRate > 0 && Math.abs(liveRate - fallbackRateAtSwitch) >= 0.01) {
              const ratio = liveRate / fallbackRateAtSwitch;
              setBacktestAccount((curr) => {
                if (normalizeBacktestCurrency(curr.currency) !== 'IDR') return curr;
                return {
                  ...curr,
                  balance: roundCurrencyAmount(curr.balance * ratio, 'IDR'),
                  initialBalance: roundCurrencyAmount(curr.initialBalance * ratio, 'IDR'),
                  closedTrades: curr.closedTrades.map((tr) => ({
                    ...tr,
                    realizedPnl:
                      typeof tr.realizedPnl === 'number'
                        ? roundCurrencyAmount(tr.realizedPnl * ratio, 'IDR')
                        : tr.realizedPnl,
                  })),
                  transactions: curr.transactions.map((tx) => ({
                    ...tx,
                    amount: roundCurrencyAmount(tx.amount * ratio, 'IDR'),
                    balanceAfter: roundCurrencyAmount(tx.balanceAfter * ratio, 'IDR'),
                  })),
                };
              });
            }
          })
          .catch(() => {});
      }
    },
    [showBacktestToast]
  );

  const chartBacktestOrders = useMemo(
    () => [...activeAccount.openPositions, ...activeAccount.pendingOrders],
    [activeAccount.openPositions, activeAccount.pendingOrders]
  );

  const [chartOrderDraft, setChartOrderDraft] = useState<ChartOrderDraft | null>(null);
  const [newOrderDraft, setNewOrderDraft] = useState<QuickOrderChartDraft | null>(null);

  const selectedChartOrder = useMemo(() => {
    if (!chartOrderDraft) return null;
    return (
      activeAccount.openPositions.find((p) => p.id === chartOrderDraft.orderId) ||
      activeAccount.pendingOrders.find((p) => p.id === chartOrderDraft.orderId) ||
      null
    );
  }, [chartOrderDraft, activeAccount.openPositions, activeAccount.pendingOrders]);

  useEffect(() => {
    if (chartOrderDraft && !selectedChartOrder) {
      setChartOrderDraft(null);
    }
  }, [chartOrderDraft, selectedChartOrder]);

  useEffect(() => {
    setChartOrderDraft(null);
    setNewOrderDraft(null);
  }, [currentSymbol.id]);

  const [chartPriceScaleWidth, setChartPriceScaleWidth] = useState<number>(74);
  const [chartTopHudHeight, setChartTopHudHeight] = useState<number>(0);
  const [chartTopHudLayout, setChartTopHudLayout] = useState<ChartTopHudLayout>({
    totalHeightPx: 0,
    row1BottomPx: 0,
    leftHudRightPx: 0,
  });

  const bottomDockRef = useRef<HTMLDivElement>(null);
  const [bottomDockHeight, setBottomDockHeight] = useState<number>(0);

  useEffect(() => {
    const el = bottomDockRef.current;
    if (!el) {
      setBottomDockHeight(0);
      return;
    }

    const updateHeight = () => {
      const next = Math.round(el.getBoundingClientRect().height);
      setBottomDockHeight((prev) => (prev === next ? prev : next));
    };

    updateHeight();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateHeight);
      return () => window.removeEventListener('resize', updateHeight);
    }

    const ro = new ResizeObserver(() => updateHeight());
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    activeTab,
    isAiAnalysisOpen,
    isChartFullscreen,
    isPenMode,
    isCutMode,
    isReplayActive,
    activeAccount.showQuickTradeBar,
    chartOrderDraft,
    newOrderDraft,
    isPenToolbarOpen,
    chartToolSheetMode,
    isPairPageOpen,
    isCalendarModalOpen,
    chartEconomicSheetState,
    isTimeframeModalOpen,
    isIndicatorMenuOpen,
    isChartSettingsOpen,
    isSmcModalOpen,
    isSnapshotModalOpen,
    isTodayNewsModalOpen,
    isMetaTraderConnectOpen,
    isMessagesComposerFocused,
    isMessagesSettingsOpen,
    isOnboardingOpen,
  ]);

  const chartBottomOverlayInset =
    activeTab === 'chart' && !chartOrderDraft && !newOrderDraft && !isAiAnalysisOpen
      ? bottomDockHeight
      : 0;

  const NEW_ORDER_DRAFT_ID = '__new_order_draft__';

  const syntheticNewOrder: BacktestPosition | null = useMemo(() => {
    if (!newOrderDraft || selectedChartOrder) return null;
    const refPx = activeLivePrice ?? currentSymbol.defaultPrice ?? newOrderDraft.entryPrice;
    const effEntry = newOrderDraft.orderMode === 'market' ? refPx : newOrderDraft.entryPrice;
    return {
      id: NEW_ORDER_DRAFT_ID,
      ticket: 0,
      symbolId: currentSymbol.id,
      symbolCode: currentSymbol.code,
      symbolName: currentSymbol.name,
      decimals: currentSymbol.decimals,
      side: newOrderDraft.side,
      orderType:
        newOrderDraft.orderMode === 'pending'
          ? newOrderDraft.pendingType
          : newOrderDraft.side,
      lots: newOrderDraft.lots,
      entryPrice: Number(effEntry.toFixed(currentSymbol.decimals)),
      openTime: Math.floor(Date.now() / 1000),
      stopLoss: newOrderDraft.stopLoss,
      takeProfit: newOrderDraft.takeProfit,
      status: newOrderDraft.orderMode === 'pending' ? 'pending' : 'open',
    };
  }, [newOrderDraft, selectedChartOrder, activeLivePrice, currentSymbol]);

  const handleAddFeedMappingToChart = useCallback(
    async (item: FeedMappingItem) => {
      const targetSymbol = resolveFeedSymbolInfo(item.symbolCode);
      const matched =
        activeAvailableSymbols.find((s) => s.code.toUpperCase() === targetSymbol.code.toUpperCase()) ||
        targetSymbol;

      // Switch main chart to the mapping's pair & timeframe
      setIsAiAnalysisOpen(false);
      setActiveTab('chart');
      if (matched.id !== currentSymbol.id) {
        handleSelectSymbol(matched);
      }
      if (item.granularity && item.granularity !== granularity) {
        handleSelectGranularity(item.granularity);
      }

      // Build drawing commands (always include Entry/SL/TP reference lines if setup exists)
      const commands: RawAiChartDrawingCommand[] = Array.isArray(item.rawCommands)
        ? [...item.rawCommands]
        : [];
      if (item.setup) {
        const hasEntryLine = commands.some((c) => /entry|buy|sell/i.test(String(c.label || '')));
        if (!hasEntryLine) {
          commands.push({
            action: 'add',
            tool: 'horizontal_line',
            label: `${item.setup.orderType.replace('_', ' ')} Entry`,
            tone: item.setup.side === 'BUY' ? 'bull' : 'bear',
            color: '#ea580c',
            price: item.setup.entryPrice,
          });
        }
        if (item.setup.stopLoss && !commands.some((c) => /\bsl\b|stop\s*loss/i.test(String(c.label || '')))) {
          commands.push({
            action: 'add',
            tool: 'horizontal_line',
            label: 'SL Invalidasi',
            tone: 'bear',
            color: '#f23645',
            style: 'dashed',
            price: item.setup.stopLoss,
          });
        }
        const tpList =
          Array.isArray(item.setup.takeProfits) && item.setup.takeProfits.length > 0
            ? item.setup.takeProfits
            : [
                ...(item.setup.takeProfit ? [{ label: 'TP1 Target', price: item.setup.takeProfit }] : []),
                ...(item.setup.takeProfit2 ? [{ label: 'TP2 Target', price: item.setup.takeProfit2 }] : []),
                ...(item.setup.takeProfit3 ? [{ label: 'TP3 Target', price: item.setup.takeProfit3 }] : []),
              ];
        tpList.forEach((tp, idx) => {
          const tpNum = idx + 1;
          const alreadyDrawn = commands.some((c) => {
            const lbl = String(c.label || '');
            return tpNum === 1
              ? /\btp\b|\btp1\b|take\s*profit\s*1\b/i.test(lbl)
              : new RegExp(`\\btp\\s*${tpNum}\\b|take\\s*profit\\s*${tpNum}\\b`, 'i').test(lbl);
          });
          if (!alreadyDrawn) {
            commands.push({
              action: 'add',
              tool: 'horizontal_line',
              label: `TP${tpNum} Target`,
              tone: 'bull',
              color: idx === 0 ? '#089981' : idx === 1 ? '#059669' : '#047857',
              style: 'dashed',
              price: tp.price,
            });
          }
        });
      }

      const tfSec = Math.max(60, item.granularity || granularity || 3600);
      const startSec = Number(item.priceRangeStartTime || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      const estimatedBarsFromStart =
        startSec > 1_000_000_000 && startSec < nowSec
          ? Math.ceil((nowSec - startSec) / tfSec) + 80
          : 0;
      const targetHistoryLimit = Math.min(1000, Math.max(300, estimatedBarsFromStart));
      const liveBars = await fetchIsolatedLiveBars(matched.code, tfSec, targetHistoryLimit).catch(() => []);
      const drawCandles = liveBars.length > 0
        ? liveBars.map((b) => ({
            time: b.time,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
          }))
        : candles;

      const built = buildAiChartPenStrokes({
        symbolId: matched.id,
        granularity: item.granularity || granularity,
        referencePrice: item.latestPrice || matched.defaultPrice || 1,
        rawCommands: commands,
        candles: drawCandles,
        isDarkTheme: isDark,
      });

      // Ensure no stale order modal is open while AI draws the full strategy & SL/TP zone
      setChartOrderDraft(null);
      setNewOrderDraft(null);

      const openOrderModalForSetup = () => {
        if (!item.setup) return;
        const setup = item.setup;
        const lots = Math.max(0.01, Math.min(100, Number((backtestAccount.defaultLots || 0.1).toFixed(2))));
        setChartOrderDraft(null);
        setNewOrderDraft({
          side: setup.side,
          orderMode: setup.orderMode,
          pendingType:
            setup.orderType === 'BUY'
              ? 'BUY_LIMIT'
              : setup.orderType === 'SELL'
                ? 'SELL_LIMIT'
                : setup.orderType,
          entryPrice: Number(setup.entryPrice.toFixed(matched.decimals)),
          lots,
          takeProfit: setup.takeProfit !== null ? Number(setup.takeProfit.toFixed(matched.decimals)) : null,
          stopLoss: setup.stopLoss !== null ? Number(setup.stopLoss.toFixed(matched.decimals)) : null,
        });
      };

      // Wait briefly so symbol/timeframe switch settles before animating strokes onto chart
      const runToken = ++feedAddChartRunRef.current;
      window.setTimeout(() => {
        if (feedAddChartRunRef.current !== runToken) return;
        if (built.strokes.length > 0) {
          handleApplyAiChartDrawings(matched.id, built.strokes, {
            animate: true,
            onAnimationComplete: () => {
              if (feedAddChartRunRef.current !== runToken) return;
              // Brief pause after the last SL/TP zone completes so trader sees it clearly first
              window.setTimeout(() => {
                if (feedAddChartRunRef.current !== runToken) return;
                openOrderModalForSetup();
              }, 220);
            },
          });
        } else {
          openOrderModalForSetup();
        }
      }, 280);
    },
    [
      activeAvailableSymbols,
      backtestAccount.defaultLots,
      candles,
      currentSymbol.id,
      granularity,
      handleApplyAiChartDrawings,
      handleSelectGranularity,
      handleSelectSymbol,
      isDark,
    ]
  );

  const effectiveChartOrderDraft: ChartOrderDraft | null = useMemo(() => {
    if (selectedChartOrder && chartOrderDraft) return chartOrderDraft;
    if (syntheticNewOrder && newOrderDraft) {
      return {
        orderId: NEW_ORDER_DRAFT_ID,
        entryPrice: syntheticNewOrder.entryPrice,
        takeProfit: newOrderDraft.takeProfit,
        stopLoss: newOrderDraft.stopLoss,
      };
    }
    return null;
  }, [selectedChartOrder, chartOrderDraft, syntheticNewOrder, newOrderDraft]);

  const handleSelectChartOrder = useCallback((order: BacktestPosition) => {
    setNewOrderDraft(null);
    setChartOrderDraft({
      orderId: order.id,
      entryPrice: order.entryPrice,
      takeProfit: order.takeProfit ?? null,
      stopLoss: order.stopLoss ?? null,
    });
  }, []);

  const handleUpdateChartOrderDraft = useCallback(
    (updates: Partial<Omit<ChartOrderDraft, 'orderId'>>) => {
      setChartOrderDraft((prev) => (prev ? { ...prev, ...updates } : prev));
    },
    []
  );

  const handleUpdateNewOrderDraft = useCallback((updates: Partial<QuickOrderChartDraft>) => {
    setNewOrderDraft((prev) => (prev ? { ...prev, ...updates } : prev));
  }, []);

  const handleOverlayDraftUpdate = useCallback(
    (updates: Partial<Omit<ChartOrderDraft, 'orderId'>>) => {
      if (chartOrderDraft && selectedChartOrder) {
        handleUpdateChartOrderDraft(updates);
        return;
      }
      setNewOrderDraft((prev) => {
        if (!prev) return prev;
        const next: QuickOrderChartDraft = { ...prev };
        if (updates.takeProfit !== undefined) {
          next.takeProfit = updates.takeProfit;
        }
        if (updates.stopLoss !== undefined) {
          next.stopLoss = updates.stopLoss;
        }
        if (updates.entryPrice !== undefined && updates.entryPrice > 0) {
          const refPx = activeLivePrice ?? currentSymbol.defaultPrice ?? updates.entryPrice;
          next.entryPrice = updates.entryPrice;
          next.orderMode = 'pending';
          if (prev.side === 'BUY') {
            next.pendingType = updates.entryPrice <= refPx ? 'BUY_LIMIT' : 'BUY_STOP';
          } else {
            next.pendingType = updates.entryPrice >= refPx ? 'SELL_LIMIT' : 'SELL_STOP';
          }
        }
        return next;
      });
    },
    [chartOrderDraft, selectedChartOrder, handleUpdateChartOrderDraft, activeLivePrice, currentSymbol.defaultPrice]
  );

  const handleCloseChartOrder = useCallback(
    async (order: BacktestPosition) => {
      if (order.id === NEW_ORDER_DRAFT_ID) {
        setNewOrderDraft(null);
        return;
      }
      if (order.status === 'pending') {
        setChartOrderCloseConfirm({ kind: 'cancel_pending', order });
      } else {
        setChartOrderCloseConfirm({ kind: 'single_close', order, lots: order.lots });
      }
    },
    []
  );

  const handleConfirmChartOrderDraft = useCallback(async () => {
    if (!chartOrderDraft || !selectedChartOrder) return;
    const draftSnapshot = chartOrderDraft;
    const targetSnapshot = selectedChartOrder;
    setChartOrderDraft(null);
    void handleModifyBacktestOrder(targetSnapshot.id, {
      takeProfit: draftSnapshot.takeProfit,
      stopLoss: draftSnapshot.stopLoss,
      entryPrice:
        targetSnapshot.status === 'pending' ? draftSnapshot.entryPrice : undefined,
    });
  }, [chartOrderDraft, selectedChartOrder, handleModifyBacktestOrder]);

  const handleHoverCandle = useCallback((candle: Candle | null) => {
    setHoveredCandle((prev) => {
      if (prev === candle) return prev;
      if (!prev && !candle) return prev;
      if (prev && candle && prev.time === candle.time && prev?.close === candle?.close) return prev;
      return candle;
    });
  }, []);

  const handleOpenPairPage = useCallback(() => {
    setIsPairPageOpen(true);
    if (journalService.getSession() && journalService.getBrokerSymbols().length === 0) {
      refreshBrokerSymbols(true).catch(() => {});
    }
  }, [refreshBrokerSymbols]);
  const handleClosePairPage = useCallback(() => setIsPairPageOpen(false), []);
  const handleOpenTimeframeModal = useCallback(() => setIsTimeframeModalOpen(true), []);
  const handleCloseTimeframeModal = useCallback(() => setIsTimeframeModalOpen(false), []);

  const runAiTimeframeSwitchAnimation = useCallback(
    (targetGranularity: number): Promise<void> => {
      return new Promise((resolve) => {
        const seqId = ++aiTfSeqRef.current;
        const targetLabel = formatGranularityShortLabel(targetGranularity);
        let settled = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          setAiUiTask((prev) => (prev?.id === seqId ? null : prev));
          resolve();
        };

        const safetyTimer = window.setTimeout(finish, 45000);

        setAiUiTask({
          kind: 'timeframe',
          id: seqId,
          targetGranularity,
          targetLabel,
          displayLabel: targetLabel.toUpperCase(),
          isDark,
          openTimeframeModal: () => setIsTimeframeModalOpen(true),
          selectGranularityAndClose: (nextGran: number) => {
            handleSelectGranularity(nextGran);
            setIsTimeframeModalOpen(false);
          },
          onDone: finish,
        });
      });
    },
    [isDark, handleSelectGranularity]
  );

  const runAiToolPickAnimation = useCallback(
    (toolId: string): Promise<void> => {
      const meta = getDrawingToolMeta(toolId);
      if (!meta) return Promise.resolve();
      return new Promise((resolve) => {
        const seqId = ++aiTfSeqRef.current;
        let settled = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          setIsPenToolbarOpen(false);
          setIsPenMode(false);
          setAiUiTask((prev) => (prev?.id === seqId ? null : prev));
          resolve();
        };

        const safetyTimer = window.setTimeout(finish, 45000);

        setAiUiTask({
          kind: 'pick_drawing_tool',
          id: seqId,
          toolId: meta.id,
          toolLabel: meta.label,
          categoryId: meta.category,
          isDark,
          openDrawingToolsModal: () => setIsPenToolbarOpen(true),
          closeDrawingToolsModal: () => {
            setIsPenToolbarOpen(false);
            setIsPenMode(false);
          },
          onDone: finish,
        });
      });
    },
    [isDark]
  );

  const runAiEditToolAnimation = useCallback(
    (
      strokeId: string,
      toolLabel: string,
      preferredTab: 'style' | 'text' | 'coordinates' | 'inputs' = 'style',
      options?: {
        selectStrokeOnChart?: () => void;
        newLabelText?: string;
        onApplyChanges?: () => void;
      }
    ): Promise<void> => {
      return new Promise((resolve) => {
        const seqId = ++aiTfSeqRef.current;
        let settled = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          setAiUiTask((prev) => (prev?.id === seqId ? null : prev));
          resolve();
        };

        const safetyTimer = window.setTimeout(finish, 45000);

        setAiUiTask({
          kind: 'edit_drawing_tool',
          id: seqId,
          strokeId,
          toolLabel,
          preferredTab,
          isDark,
          selectStrokeOnChart: options?.selectStrokeOnChart,
          newLabelText: options?.newLabelText,
          onApplyChanges: options?.onApplyChanges,
          openSettingsModal: () => {
            penHistoryActionsRef.current?.openSettingsById?.(strokeId);
          },
          confirmSettingsModal: () => {
            const okBtn = document.querySelector('#btn_drawing_settings_ok') as HTMLButtonElement | null;
            if (okBtn) okBtn.click();
          },
          onDone: finish,
        });
      });
    },
    [isDark]
  );

  const handleRunAiMultiTimeframeSequence = useCallback(
    async (params: {
      symbolId: string;
      rawCommands: RawAiChartDrawingCommand[];
      referencePrice: number;
      candleTheme: AiCandleThemePalette;
      existingStrokes: PenStroke[];
      selectedStrokeId: string | null;
      forceReplay?: boolean;
      replayReplaceIds?: string[];
    }) => {
      if (aiSequenceRunningRef.current) return;
      aiSequenceRunningRef.current = true;

      const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

      try {
        setIsAiAnalysisOpen(false);
        setActiveTab('chart');
        setIsTimeframeModalOpen(false);
        setIsPenToolbarOpen(false);
        setIsPenMode(false);
        await sleep(180);

        let currentTf = granularityRef.current;
        const steps = splitCommandsByTimeframe(params.rawCommands, currentTf);
        if (steps.length === 0) return;

        const replaceIdSet = new Set(
          Array.isArray(params.replayReplaceIds)
            ? params.replayReplaceIds.filter((id) => typeof id === 'string' && id.length > 0)
            : []
        );
        let accumulatedStrokes: PenStroke[] = Array.isArray(params.existingStrokes)
          ? params.existingStrokes.filter((s) => !replaceIdSet.has(s.id))
          : [];
        const symbolCode = currentSymbolRef.current?.code || currentSymbol.code;
        let lastPickedToolId: string | null = null;

        for (let stepIdx = 0; stepIdx < steps.length; stepIdx++) {
          const step = steps[stepIdx];
          if (!step) continue;

          const shouldAnimateSwitch =
            step.granularity !== currentTf ||
            (step.isExplicitSwitch && steps.length === 1) ||
            Boolean(params.forceReplay && (stepIdx === 0 || step.isExplicitSwitch));

          if (shouldAnimateSwitch) {
            await runAiTimeframeSwitchAnimation(step.granularity);
            currentTf = step.granularity;
            // Let the chart settle cleanly on the newly selected timeframe before drawing
            await sleep(380);
          }

          if (step.commands.length === 0) continue;

          // Merge full cached/visible chart history with latest live bars so deep historical candle anchors are NEVER lost
          const candleMap = new Map<number, Candle>();
          const addCandlesToMap = (list: Candle[] | null | undefined) => {
            if (!Array.isArray(list)) return;
            for (const c of list) {
              if (!c || !Number.isFinite(c.time) || c.time <= 0) continue;
              if (!Number.isFinite(c.open) || !Number.isFinite(c.high) || !Number.isFinite(c.low) || !Number.isFinite(c.close)) continue;
              candleMap.set(Math.floor(c.time), c);
            }
          };

          const cachedForTf = getCachedCandlesInstant(params.symbolId, step.granularity);
          addCandlesToMap(cachedForTf);
          if (step.granularity === granularityRef.current) {
            addCandlesToMap(visibleCandles);
          }

          try {
            const bars = await fetchIsolatedLiveBars(symbolCode, step.granularity, 500);
            if (Array.isArray(bars) && bars.length > 0) {
              addCandlesToMap(
                bars.map((b) => ({
                  time: b.time,
                  open: b.open,
                  high: b.high,
                  low: b.low,
                  close: b.close,
                  volume: b.volume ?? 0,
                }))
              );
            }
          } catch {
            // Keep merged cached/visible history when network fetch is unavailable
          }

          const stepCandles: Candle[] =
            candleMap.size > 0
              ? Array.from(candleMap.values()).sort((a, b) => a.time - b.time)
              : visibleCandles;

          const stepRefPrice =
            stepCandles.length > 0
              ? stepCandles[stepCandles.length - 1].close
              : params.referencePrice;

          const hasMutations = step.commands.some(
            (c) => c.action === 'modify' || c.action === 'delete' || c.action === 'clear_all'
          );
          const tfShort = formatGranularityShortLabel(step.granularity).toUpperCase();

          if (hasMutations) {
            const mutResult = applyAiDrawingMutations({
              existingStrokes: accumulatedStrokes,
              selectedStrokeId: params.selectedStrokeId,
              symbolId: params.symbolId,
              candles: stepCandles,
              granularity: step.granularity,
              referencePrice: stepRefPrice,
              commands: step.commands,
              isDarkTheme: params.candleTheme.isDark,
              candleTheme: params.candleTheme,
            });
            if (mutResult.changed) {
              const previousStrokes = accumulatedStrokes;
              accumulatedStrokes = mutResult.nextStrokes;
              const animIds = [...mutResult.modifiedIds, ...mutResult.addedIds];
              const isLastStep = stepIdx === steps.length - 1;

              // Visibly select the original stroke, open Edit Alat Gambar via floating toolbar,
              // type any new label char-by-char, then commit updated strokes when clicking OK
              const firstModifiedId = mutResult.modifiedIds[0];
              if (firstModifiedId) {
                const modStroke = previousStrokes.find((s) => s.id === firstModifiedId)
                  || accumulatedStrokes.find((s) => s.id === firstModifiedId);
                const toolMeta = getDrawingToolMeta(modStroke?.toolId);
                const modCmd = step.commands.find((c) => c.action === 'modify');
                const preferredTab =
                  modCmd?.label !== undefined || modCmd?.fontSize !== undefined || modCmd?.hAlign !== undefined
                    ? 'text'
                    : 'style';
                let appliedOnConfirm = false;
                await runAiEditToolAnimation(
                  firstModifiedId,
                  toolMeta?.label || modStroke?.labelText || 'Alat Gambar',
                  preferredTab,
                  {
                    selectStrokeOnChart: () => {
                      penHistoryActionsRef.current?.selectById?.(firstModifiedId);
                    },
                    newLabelText: typeof modCmd?.label === 'string' ? modCmd.label : undefined,
                    onApplyChanges: () => {
                      appliedOnConfirm = true;
                      handleApplyAllChartDrawings(params.symbolId, accumulatedStrokes, {
                        animateIds: [],
                        label: `AI Edit ${tfShort}`,
                        isFinalStroke: isLastStep,
                      });
                    },
                  }
                );
                if (!appliedOnConfirm) {
                  handleApplyAllChartDrawings(params.symbolId, accumulatedStrokes, {
                    animateIds: [],
                    label: `AI Edit ${tfShort}`,
                    isFinalStroke: isLastStep,
                  });
                }
                await sleep(180);
              }

              if (animIds.length > 0 && !firstModifiedId) {
                await new Promise<void>((resolve) => {
                  const safety = window.setTimeout(resolve, 18000);
                  handleApplyAllChartDrawings(params.symbolId, accumulatedStrokes, {
                    animateIds: animIds,
                    label: `AI MTF ${tfShort}`,
                    isFinalStroke: isLastStep,
                    onAnimationComplete: () => {
                      window.clearTimeout(safety);
                      resolve();
                    },
                  });
                });
                await sleep(200);
              } else if (!firstModifiedId) {
                handleApplyAllChartDrawings(params.symbolId, accumulatedStrokes, {
                  animateIds: animIds,
                  label: `AI MTF ${tfShort}`,
                  isFinalStroke: isLastStep,
                });
              }
            }
            continue;
          }

          const drawResult = buildAiChartPenStrokes({
            symbolId: params.symbolId,
            granularity: step.granularity,
            referencePrice: stepRefPrice,
            rawCommands: step.commands,
            candles: stepCandles,
            isDarkTheme: params.candleTheme.isDark,
            candleTheme: params.candleTheme,
            existingStrokes: accumulatedStrokes,
          });

          if (drawResult.strokes.length > 0) {
            const stamp = Date.now().toString(36).slice(-4);
            const prefixedStrokes = drawResult.strokes.map((s, idx) => ({
              ...s,
              id: `${AI_PLAN_STROKE_ID_PREFIX}tf${step.granularity}_${stamp}_${idx}`,
            }));

            // Strictly ONE tool at a time: open Drawing Tools menu -> pick tool -> IMMEDIATELY draw it point-by-point
            for (let sIdx = 0; sIdx < prefixedStrokes.length; sIdx++) {
              const s = prefixedStrokes[sIdx];
              const isNativeTool = Boolean(s.toolId && getDrawingToolMeta(s.toolId));
              if (
                isNativeTool &&
                s.toolId &&
                (s.toolId !== lastPickedToolId || (Boolean(params.forceReplay) && stepIdx === 0 && sIdx === 0))
              ) {
                await runAiToolPickAnimation(s.toolId);
                lastPickedToolId = s.toolId;
                await sleep(140);
              }

              accumulatedStrokes = [...accumulatedStrokes, s];
              const isVeryLastStroke =
                stepIdx === steps.length - 1 && sIdx === prefixedStrokes.length - 1;

              await new Promise<void>((resolve) => {
                const safety = window.setTimeout(resolve, 20000);
                handleApplyAllChartDrawings(params.symbolId, accumulatedStrokes, {
                  animateIds: [s.id],
                  label: `AI MTF ${tfShort}`,
                  isFinalStroke: isVeryLastStroke,
                  onAnimationComplete: () => {
                    window.clearTimeout(safety);
                    resolve();
                  },
                });
              });

              if (!isVeryLastStroke) {
                await sleep(180);
              }
            }
          }
        }
      } finally {
        setIsPenToolbarOpen(false);
        setIsPenMode(false);
        aiSequenceRunningRef.current = false;
      }
    },
    [
      currentSymbol.code,
      handleApplyAllChartDrawings,
      runAiEditToolAnimation,
      runAiTimeframeSwitchAnimation,
      runAiToolPickAnimation,
      visibleCandles,
    ]
  );
  const handleOpenChartSettings = useCallback(() => {
    setChartSettingsInitialTab('simbol');
    setIsChartSettingsOpen(true);
  }, []);
  const handleOpenChartTypeSettings = useCallback(() => {
    setChartToolSheetMode('chart_type');
  }, []);
  const handleOpenEconomicCalendar = useCallback(() => {
    setIsMetaTraderConnectOpen(false);
    setIsPairPageOpen(false);
    setIsChartSettingsOpen(false);
    setIsSmcModalOpen(false);
    setIsIndicatorMenuOpen(false);
    setIsTimeframeModalOpen(false);
    setIsTodayNewsModalOpen(false);
    setIsAiAnalysisOpen(false);
    setChartToolSheetMode(null);
    setIsChartFullscreen(false);
    setNewsSubTab('calendar');
    setActiveTab('news');
    setIsCalendarModalOpen(false);
  }, []);
  const handleCloseEconomicCalendar = useCallback(() => {
    setIsCalendarModalOpen(false);
    if (activeTab === 'calendar' || (activeTab === 'news' && newsSubTab === 'calendar')) {
      setActiveTab('chart');
    }
  }, [activeTab, newsSubTab]);

  const isCfCreditExhausted = isCloudflareCreditExhausted(cfUsageState);
  const cfCreditPopupTopClass =
    activeTab === 'chart'
      ? (chartSettings?.showOHLCHeader ?? true)
        ? 'top-[calc(62px+max(8px,env(safe-area-inset-top,8px)))] sm:top-[calc(66px+max(8px,env(safe-area-inset-top,8px)))]'
        : 'top-[calc(34px+max(8px,env(safe-area-inset-top,8px)))] sm:top-[calc(38px+max(8px,env(safe-area-inset-top,8px)))]'
      : activeTab === 'donation'
      ? 'top-[calc(52px+max(10px,env(safe-area-inset-top,10px)))] sm:top-[max(12px,env(safe-area-inset-top,12px))]'
      : 'top-[max(10px,env(safe-area-inset-top,10px))]';

  if (isCfCreditExhausted && cfUsageState) {
    const canSwitchServer = !isRunningInHostBridgeIframe();
    return (
      <>
        <CloudflareCreditExhaustedPopup
          usage={cfUsageState}
          isRefreshing={isRefreshingCfUsage}
          onRefresh={() => {
            void refreshCfUsageState(true);
          }}
          onSwitchServer={
            canSwitchServer
              ? () => {
                  const handleBtn = document.getElementById('btn_server_iframe_edge_handle');
                  handleBtn?.click();
                }
              : undefined
          }
        />
        {canSwitchServer && (
          <ServerIframeOverlay
            activeServer={activeIframeServer}
            preloadServer={preloadingIframeServer}
          />
        )}
      </>
    );
  }

  return (
    <div className="w-full h-full bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-clip select-none font-sans relative">
      {/* Global Background Vintage Halftone & Ledger Lines Texture (seperti di landing page) */}
      <div className="absolute inset-0 pointer-events-none opacity-40 editorial-halftone z-0" />
      <div className="absolute inset-0 pointer-events-none opacity-15 editorial-ledger-lines z-0" />

      <div className="w-full h-full overflow-clip relative z-1">
        {/* Main Content Area: Full-height viewport behind floating transparent bottom dock */}
        <main className="w-full h-full relative overflow-clip bg-transparent">
          {/* CHART VIEW - Protected from browser auto-translation */}
          <div translate="no" className={`w-full h-full relative notranslate ${activeTab === 'chart' ? 'block' : 'hidden'}`}>
            {/* Floating Transparent Info Overlay (Hidden when top drawing placement banner is active) */}
            {!(isPenMode && !isPenToolbarOpen && !isCutMode) && (
              <ChartHeaderOverlay
                currentSymbol={currentSymbol}
                onOpenSymbolPage={handleOpenPairPage}
                granularity={granularity}
                onOpenTimeframeModal={handleOpenTimeframeModal}
                livePrice={activeLivePrice}
                openPrice={activeDayOpenPrice}
                brokerSpread={activeBrokerSpread}
                brokerHmr={activeBrokerHmr}
                onOpenHmrModal={() => setIsBrokerHmrModalOpen(true)}
                hoveredCandle={hoveredCandle}
                chartSettings={chartSettings}
                onOpenPwaModal={pwa.isInstalled ? (pwa.hasUpdate ? pwa.updateApp : undefined) : pwa.openModal}
                isAppInstalled={pwa.isInstalled}
                hasPwaUpdate={pwa.hasUpdate}
                onUpdatePwa={pwa.updateApp}
                onOpenDonation={() => handleSelectTab('donation')}
                smcSettings={smcSettings}
                onUpdateSmcSettings={handleUpdateSmcSettings}
                onOpenSmcModal={handleOpenSmcModal}
                hideIndicators={hideIndicators}
                priceScaleWidth={chartPriceScaleWidth}
                onOverlayHeightChange={setChartTopHudHeight}
                onHudLayoutChange={setChartTopHudLayout}
                quickTradeSlot={
                  !isChartFullscreen &&
                  !(isPenMode && !isCutMode) &&
                  !selectedChartOrder &&
                  !newOrderDraft &&
                  !isAiAnalysisOpen &&
                  Boolean(activeAccount.showQuickTradeBar) ? (
                    <BacktestQuickTradeBar
                      placement="top"
                      currentSymbol={currentSymbol}
                      livePrice={activeLivePrice}
                      brokerSpread={activeBrokerSpread}
                      lots={activeAccount.defaultLots || 0.1}
                      currency={backtestCurrency}
                      tradingMode={tradingMode}
                      onChangeLots={handleChangeBacktestDefaultLots}
                      onQuickBuy={() => handleQuickBacktestOrder('BUY')}
                      onQuickSell={() => handleQuickBacktestOrder('SELL')}
                      onOpenBacktestMenu={() => handleOpenBacktestModal('overview')}
                      symbolOpenCount={backtestSymbolStats.count}
                      symbolFloatingPnl={backtestSymbolStats.pnl}
                      isReplayActive={isReplayActive}
                      isDarkTheme={isDark}
                    />
                  ) : null
                }
              />
            )}

          {/* Cut Mode Bottom Floating Notification Banner */}
          <AnimatePresence>
            {isReplayActive && isCutMode && (
              <div
                style={{ bottom: `${chartBottomOverlayInset > 0 ? chartBottomOverlayInset + 32 : 32}px` }}
                className="absolute inset-x-0 px-2.5 sm:px-4 z-35 flex justify-center pointer-events-none select-none font-sans"
              >
                <motion.div
                  id="cut_mode_notification_banner"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.15, ease: 'easeOut' }}
                  className="pointer-events-auto w-full max-w-[540px] sm:max-w-[560px] lg:max-w-2xl rounded-2xl fintech-popover text-[#131722] dark:text-[#e5e5e5] px-3 py-2 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="relative flex items-center justify-center w-2 h-2 shrink-0">
                      <span className="absolute inline-flex h-full w-full rounded-full bg-[#ea580c] opacity-75 animate-ping" />
                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#ea580c]" />
                    </div>
                    <span className="text-[11px] sm:text-xs font-medium text-[#131722] dark:text-[#e5e5e5] tracking-tight leading-snug">
                      Pilih candle pada grafik untuk memotong histori
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleCutMode}
                    className="shrink-0 whitespace-nowrap rounded-full px-3 py-1 fintech-pill-inactive hover:text-[#ea580c] dark:hover:text-[#fb923c] active:scale-95 text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer transition-all leading-none"
                  >
                    BATAL
                  </button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Error Notification Banner if connection drops */}
          {errorMessage && (
            <div 
              id="connection_error_banner"
              style={chartTopHudHeight > 0 ? { top: `${chartTopHudHeight + 6}px` } : undefined}
              className={`absolute left-2 right-2 sm:left-1/2 sm:-translate-x-1/2 sm:right-auto sm:max-w-md z-40 flex items-center justify-between gap-2 rounded-xl fintech-popover border-[#ea580c] px-2.5 py-1.5 text-xs text-[#131722] dark:text-[#e5e5e5] font-sans select-none overflow-hidden ${chartTopHudHeight > 0 ? '' : cfCreditPopupTopClass}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                <span className="font-semibold text-[10.5px] sm:text-xs truncate">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={handleManualReconnect}
                className={`shrink-0 whitespace-nowrap rounded-lg ml-1 flex items-center gap-1 ${BTN_PRIMARY_FINTECH} active:scale-95 px-2.5 py-1 text-[9.5px] sm:text-[10px] font-black uppercase font-sans cursor-pointer transition-all`}
              >
                <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                <span>SAMBUNG ULANG</span>
              </button>
            </div>
          )}

          {/* Chart Loading Overlay until TradingView historical candles are completely ready */}
          {(!isHistoryReady || (isHistoryLoading && candles.length < 50)) && (
            <div
              id="chart_loading_overlay"
              className="absolute inset-0 z-[36] select-none"
            >
              <ChartCanvasSkeleton
                topOffset={chartTopHudHeight}
                bottomOffset={chartBottomOverlayInset}
                isFullscreen={isChartFullscreen}
              />
            </div>
          )}

          <MasterFxChart
            candles={visibleCandles}
            totalCandlesCount={candles.length}
            replayIndex={replayIndex}
            symbolInfo={currentSymbol}
            granularity={granularity}
            livePrice={activeLivePrice}
            prevPrice={activePrevPrice}
            brokerSpread={activeBrokerSpread}
            connectionStatus={connectionStatus}
            lastLiveTickAtMs={lastLiveTickAtMs}
            onHoverCandle={handleHoverCandle}
            isReplayActive={isReplayActive}
            isCutMode={isCutMode}
            onSelectCutPoint={handleSelectCutPoint}
            isPaused={isPairPageOpen || isMetaTraderConnectOpen || activeTab !== 'chart' || Boolean(activeIframeServer)}
            chartSettings={chartSettings}
            onLoadMoreHistory={handleLoadMoreHistory}
            isHistoryLoading={isHistoryLoading}
            isLoadingMoreHistory={isLoadingMoreHistory}
            smcSettings={smcSettings}
            onUpdateSmcSettings={handleUpdateSmcSettings}
            onApplySmcSettingsFromHistory={handleApplySmcSettingsFromHistory}
            smcData={smcData}
            onRegisterCapture={handleRegisterCapture}
            onOpenTodayNews={() => setIsTodayNewsModalOpen(true)}
            isAutoScale={isAutoScale}
            isLogScale={isLogScale}
            onToggleAutoScale={handleToggleAutoScale}
            onToggleLogScale={handleToggleLogScale}
            backtestOrders={hidePositionsAndOrders ? [] : chartBacktestOrders}
            backtestCurrency={backtestCurrency}
            backtestUsdIdrRate={liveUsdIdrRate}
            selectedChartOrderId={
              hidePositionsAndOrders
                ? null
                : (selectedChartOrder?.id ?? (syntheticNewOrder ? NEW_ORDER_DRAFT_ID : null))
            }
            chartOrderDraft={hidePositionsAndOrders ? null : effectiveChartOrderDraft}
            draftOrder={hidePositionsAndOrders ? null : syntheticNewOrder}
            isDraftOrderActive={!hidePositionsAndOrders && Boolean(syntheticNewOrder)}
            onSelectChartOrder={handleSelectChartOrder}
            onUpdateChartOrderDraft={handleOverlayDraftUpdate}
            onCloseChartOrder={handleCloseChartOrder}
            isPenMode={isPenMode}
            onSetIsPenMode={setIsPenMode}
            isPenToolbarOpen={isPenToolbarOpen}
            onSetIsPenToolbarOpen={setIsPenToolbarOpen}
            onRegisterPenHistoryActions={handleRegisterPenHistoryActions}
            onOpenObjectTree={() => setChartToolSheetMode('objects')}
            onPenHistoryStateChange={setPenHistoryState}
            magnetMode={magnetMode}
            onSetMagnetMode={handleSetMagnetMode}
            stayInDrawingMode={stayInDrawingMode}
            hideIndicators={hideIndicators}
            onActiveDrawingToolChange={setActiveDrawingToolId}
            economicEvents={economicEvents}
            calendarImpactFilter={calendarImpactFilter}
            selectedChartEventMarkerKey={chartEconomicSheetState?.markerKey ?? null}
            onSelectChartEconomicEvents={handleSelectChartEconomicEvents}
            focusedAutoSignal={focusedAutoSignal}
            signalJumpNonce={signalJumpNonce}
            onClearFocusedAutoSignal={() => setFocusedAutoSignal(null)}
            bottomOverlayInset={chartBottomOverlayInset}
            topHudClearancePx={chartTopHudHeight}
            topHudLayout={chartTopHudLayout}
            onPriceScaleWidthChange={setChartPriceScaleWidth}
          />
        </div>

        {/* FEED MAPPING AI (ISOLATED LIVE BOUNDED CHART FEED) */}
        {activeTab === 'feed' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <FeedMappingView
                isActive={true}
                isDarkTheme={isDark}
                activeSymbolCode={currentSymbol.code}
                availableSymbols={activeAvailableSymbols}
                onAddToChart={(item) => void handleAddFeedMappingToChart(item)}
                onOpenAiSettings={() => setIsAiSettingsOpen(true)}
              />
            </Suspense>
          </div>
        )}

        {/* AUTO SIGNAL & SIGNAL HISTORY (unmounted when inactive to free low-RAM mobile memory) */}
        {activeTab === 'signals' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <SignalsView
                isActive={true}
                currentSymbol={currentSymbol}
                availableSymbols={activeAvailableSymbols}
                isLoadingSymbols={tradingMode === 'metatrader' && Boolean(journalSession) && (isLoadingBrokerSymbols || journalLoadingState.isLoadingSymbols || !journalLoadingState.hasVerifiedSymbols)}
                tradingMode={tradingMode}
                onOpenSignalOnChart={handleOpenSignalOnChart}
                deepLinkRequest={signalsDeepLinkRequest}
              />
            </Suspense>
          </div>
        )}

        {/* UNIFIED NEWS HUB VIEW (Berita | Kalender | Live TV) (unmounted when inactive) */}
        {activeTab === 'news' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <NewsHubView
                activeSubTab={newsSubTab}
                onSelectSubTab={setNewsSubTab}
                isActiveRootTab={true}
                isPausedOverlays={isAiAnalysisOpen || isOnboardingOpen}
                currentSymbol={currentSymbol}
                onOpenSymbolPage={handleOpenPairPage}
                economicEvents={economicEvents}
                isCalendarLoading={isCalendarLoading}
                onRefreshCalendar={loadEconomicEvents}
                calendarLastUpdated={calendarLastUpdated}
                calendarImpactFilter={calendarImpactFilter}
                onChangeCalendarImpactFilter={handleChangeCalendarImpactFilter}
                livePrice={livePrice}
                onNavigateToChart={() => setActiveTab('chart')}
                deepLinkArticleRequest={deepLinkArticleRequest}
              />
            </Suspense>
          </div>
        )}

        {/* MASTERFX JURNAL TRADING (MT4 & MT5 INTEGRATION) (unmounted when inactive) */}
        {activeTab === 'journal' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <JournalTradingView
                isActive={true}
                brokerHmr={activeBrokerHmr}
                onOpenHmrModal={() => setIsBrokerHmrModalOpen(true)}
                onOpenConnectSheet={() => {
                  setMetaTraderConnectPurpose('journal');
                  setIsMetaTraderConnectOpen(true);
                }}
              />
            </Suspense>
          </div>
        )}

        {/* MASTERFX COMMUNITY (OBROLAN & SINYAL TRADER) (unmounted when inactive) */}
        {activeTab === 'messages' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <MessagesView
                isActive={true}
                requestedTab={communityTabRequest}
                currentSymbol={currentSymbol}
                livePrice={isHistoryReady && !isReplayActive ? livePrice : null}
                onComposerFocusChange={setIsMessagesComposerFocused}
                onSettingsOpenChange={setIsMessagesSettingsOpen}
              />
            </Suspense>
          </div>
        )}

        {/* AKUN TRADING (METATRADER & SIMULASI BACKTEST) */}
        {activeTab === 'account' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <BacktestModal
                isOpen={activeTab === 'account'}
                initialView={backtestModalView}
                onClose={() => setActiveTab('chart')}
                account={activeAccount}
                currentSymbol={currentSymbol}
                activeLivePrice={activeLivePrice}
                brokerSpread={activeBrokerSpread}
                brokerHmr={activeBrokerHmr}
                onOpenHmrModal={() => setIsBrokerHmrModalOpen(true)}
                isReplayActive={isReplayActive}
                isDarkTheme={isDark}
                tradingMode={tradingMode}
                onChangeTradingMode={handleChangeTradingMode}
                journalSession={journalSession}
                journalSummary={journalSummary}
                onOpenMetaTraderConnect={() => {
                  setMetaTraderConnectPurpose('trading');
                  setIsMetaTraderConnectOpen(true);
                }}
                onSyncMetaTrader={handleSyncMetaTrader}
                onDisconnectMetaTrader={handleDisconnectMetaTrader}
                isMetaTraderBusy={isMetaTraderSyncing}
                isMtSummaryLoading={Boolean(journalSession) && (isMetaTraderSyncing || !journalLoadingState.hasVerifiedSummary)}
                isMtOpenTradesLoading={Boolean(journalSession) && (isMetaTraderSyncing || !journalLoadingState.hasVerifiedOpenTrades)}
                isMtOrdersLoading={Boolean(journalSession) && (isMetaTraderSyncing || !journalLoadingState.hasVerifiedOrders)}
                isLoadingSymbols={tradingMode === 'metatrader' && Boolean(journalSession) && (isLoadingBrokerSymbols || journalLoadingState.isLoadingSymbols || !journalLoadingState.hasVerifiedSymbols)}
                availableSymbols={activeAvailableSymbols}
                onSelectSymbol={handleSelectSymbol}
                onPlaceMarketOrder={handlePlaceBacktestMarketOrder}
                onPlacePendingOrder={handlePlaceBacktestPendingOrder}
                onModifyOrder={handleModifyBacktestOrder}
                onClosePartial={handleCloseBacktestPartial}
                onCloseBy={handleCloseBacktestBy}
                onCloseAll={handleCloseAllBacktest}
                onCancelPending={handleCancelBacktestPending}
                onDeposit={handleBacktestDeposit}
                onWithdraw={handleBacktestWithdraw}
                onResetAccount={handleBacktestReset}
                onUpdateSettings={handleUpdateBacktestSettings}
                closeOnOrderPlaced={backtestCloseOnOrderPlaced}
              />
            </Suspense>
          </div>
        )}

        {/* DONASI KOMUNITAS (FULL PAGE) */}
        {activeTab === 'donation' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <DonationView onBack={() => handleSelectTab('chart')} />
            </Suspense>
          </div>
        )}

        {/* 404 NOT FOUND PAGE */}
        {activeTab === '404' && (
          <div translate="no" className="w-full h-full relative overflow-clip flex flex-col notranslate">
            <Suspense fallback={null}>
              <NotFoundPage onNavigate={(tab) => handleSelectTab(tab as NavigationTab)} />
            </Suspense>
          </div>
        )}
      </main>

      {/* Floating Transparent Bottom Dock: Chart Toolbars + Mobile Navigation */}
      <div
        ref={bottomDockRef}
        translate="no"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex flex-col justify-end bg-transparent notranslate"
      >
        {/* Bottom Area: Quick Buy/Sell Backtest Bar & Bilah bawah HANYA ADA DI CHART dan disembunyikan saat AI terbuka */}
        {activeTab === 'chart' && !isAiAnalysisOpen && (
          <div className="bg-transparent">
            {selectedChartOrder && chartOrderDraft ? (
              <div className="pointer-events-auto w-full">
                <BacktestChartOrderSheet
                  order={selectedChartOrder}
                  draft={chartOrderDraft}
                  symbolInfo={currentSymbol}
                  livePrice={activeLivePrice}
                  balance={activeAccount.balance}
                  currency={backtestCurrency}
                  isDarkTheme={isDark}
                  onUpdateDraft={handleUpdateChartOrderDraft}
                  onCancel={() => setChartOrderDraft(null)}
                  onConfirm={handleConfirmChartOrderDraft}
                  onCloseOrder={() => handleCloseChartOrder(selectedChartOrder)}
                />
              </div>
            ) : newOrderDraft ? (
              <div className="pointer-events-auto w-full">
                <BacktestQuickOrderSheet
                  draft={newOrderDraft}
                  account={activeAccount}
                  symbolInfo={currentSymbol}
                  livePrice={activeLivePrice}
                  brokerSpread={activeBrokerSpread}
                  brokerHmr={activeBrokerHmr}
                  onOpenHmrModal={() => setIsBrokerHmrModalOpen(true)}
                  isDarkTheme={isDark}
                  tradingMode={tradingMode}
                  journalSummary={journalSummary}
                  isInvestor={(journalSummary?.isInvestor ?? journalSession?.isInvestor) === true}
                  onUpdateDraft={handleUpdateNewOrderDraft}
                  onChangeDefaultLots={handleChangeBacktestDefaultLots}
                  onPlaceMarketOrder={handlePlaceBacktestMarketOrder}
                  onPlacePendingOrder={handlePlaceBacktestPendingOrder}
                  onClose={() => setNewOrderDraft(null)}
                />
              </div>
            ) : (
              <>
                {isPenMode && !isCutMode ? (
                  <DrawingModeToolbar
                    activeToolId={activeDrawingToolId}
                    magnetMode={magnetMode}
                    onSetMagnetMode={handleSetMagnetMode}
                    stayInDrawingMode={stayInDrawingMode}
                    onToggleStayInDrawingMode={handleToggleStayInDrawingMode}
                    hideIndicators={hideIndicators}
                    onToggleHideIndicators={() => setHideIndicators((prev) => !prev)}
                    hidePositionsAndOrders={hidePositionsAndOrders}
                    onToggleHidePositionsAndOrders={() =>
                      setHidePositionsAndOrders((prev) => !prev)
                    }
                    onOpenToolPicker={() => setIsPenToolbarOpen(true)}
                    onOpenObjectTree={() => setChartToolSheetMode('objects')}
                    isFullscreen={isChartFullscreen}
                    onToggleFullscreen={handleToggleChartFullscreen}
                    isDarkTheme={isDark}
                  />
                ) : (
                  <>
                    {isReplayActive && (
                      <ReplayBar
                        isActive={isReplayActive}
                        isCutMode={isCutMode}
                        isPlaying={isPlaying}
                        replayIndex={replayIndex}
                        totalCandles={candles.length}
                        currentCandle={currentReplayCandle}
                        speed={replaySpeed}
                        granularity={granularity}
                        onOpenTimeframeModal={handleOpenTimeframeModal}
                        onToggleCutMode={handleToggleCutMode}
                        onStepBackward={handleStepBackward}
                        onTogglePlay={handleTogglePlay}
                        onStepForward={handleStepForward}
                        onChangeSpeed={handleChangeSpeed}
                        onJumpToRealtime={handleJumpToRealtime}
                        onCloseReplay={handleCloseReplay}
                        onSeek={handleSeek}
                      />
                    )}
                    <BottomBar
                    currentSymbol={currentSymbol}
                    symbols={activeAvailableSymbols}
                    onSelectSymbol={handleSelectSymbol}
                    onOpenSymbolPage={handleOpenPairPage}
                    currentGranularity={granularity}
                    onSelectGranularity={handleSelectGranularity}
                    onOpenTimeframeModal={handleOpenTimeframeModal}
                    activeTab={activeTab}
                    onSelectTab={handleSelectTab}
                    onOpenEconomicCalendar={handleOpenEconomicCalendar}
                    onToggleReplay={handleToggleReplay}
                    onOpenChartSettings={handleOpenChartSettings}
                    onOpenSmcModal={() => handleOpenSmcModal('ob')}
                    onOpenIndicators={() => setIsIndicatorMenuOpen((prev) => !prev)}
                    activeIndicatorCount={activeSmcIndicatorCount}
                    isIndicatorOpen={isIndicatorMenuOpen}
                    onCaptureChart={() => setIsSnapshotModalOpen(true)}
                    isPenMode={isPenMode}
                    onTogglePenMode={handleTogglePenMode}
                    canUndo={penHistoryState.canUndo}
                    canRedo={penHistoryState.canRedo}
                    undoText={penHistoryState.undoText}
                    redoText={penHistoryState.redoText}
                    onUndo={handleUndoChart}
                    onRedo={handleRedoChart}
                    isFullscreen={isChartFullscreen}
                    onToggleFullscreen={handleToggleChartFullscreen}
                    onOpenChartType={handleOpenChartTypeSettings}
                    onOpenObjectTree={() => setChartToolSheetMode('objects')}
                    onOpenAiAnalysis={() => setIsAiAnalysisOpen(true)}
                    inlineNavSlot={
                      !isChartFullscreen &&
                      !isPenToolbarOpen &&
                      !chartToolSheetMode &&
                      !isPairPageOpen &&
                      !isCalendarModalOpen &&
                      !chartEconomicSheetState &&
                      !isTimeframeModalOpen &&
                      !isIndicatorMenuOpen &&
                      !isChartSettingsOpen &&
                      !isSmcModalOpen &&
                      !isSnapshotModalOpen &&
                      !isTodayNewsModalOpen &&
                      !isMetaTraderConnectOpen &&
                      !isAiSettingsOpen &&
                      !isOnboardingOpen ? (
                        <MobileBottomNav
                          variant="inline"
                          activeTab={activeTab}
                          onSelectTab={handleSelectTab}
                          isChartTab={true}
                          communityUnreadCount={communityUnread.totalUnreadCount}
                        />
                      ) : undefined
                    }
                  />
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* Flat Horizontal Mobile Bottom Navigation Bar - Unified into BottomBar on lg+ when in Chart view */}
        {!isChartFullscreen &&
          !(isPenMode && !isCutMode) &&
          !isPenToolbarOpen &&
          !chartToolSheetMode &&
          !isAiAnalysisOpen &&
          !isPairPageOpen &&
          !isCalendarModalOpen &&
          !chartEconomicSheetState &&
          !isTimeframeModalOpen &&
          !isIndicatorMenuOpen &&
          !isChartSettingsOpen &&
          !isSmcModalOpen &&
          !isSnapshotModalOpen &&
          !isTodayNewsModalOpen &&
          !isMetaTraderConnectOpen &&
          !isAiSettingsOpen &&
          !selectedChartOrder &&
          !newOrderDraft &&
          !(activeTab === 'messages' && (isMessagesComposerFocused || isMessagesSettingsOpen)) &&
          !isOnboardingOpen && (
            <div className={activeTab === 'chart' ? 'bg-transparent lg:hidden' : 'bg-transparent'}>
              <MobileBottomNav
                activeTab={activeTab}
                onSelectTab={handleSelectTab}
                isChartTab={activeTab === 'chart'}
                communityUnreadCount={communityUnread.totalUnreadCount}
              />
            </div>
          )}
      </div>
      </div>

      {/* Full-Screen Pair Selection Page */}
      <AnimatePresence>
        {isPairPageOpen && (
          <Suspense fallback={null}>
            <PairPage
              currentSymbol={currentSymbol}
              symbols={activeAvailableSymbols}
              sourceBadgeLabel={
                tradingMode === 'metatrader'
                  ? journalSession
                    ? `${journalSession.platform.toUpperCase()} · ${journalSession.brokerName}`
                    : 'METATRADER · BELUM TERHUBUNG'
                  : 'BACKTEST · MASTERFX'
              }
              isLoadingSymbols={tradingMode === 'metatrader' && Boolean(journalSession) && isLoadingBrokerSymbols}
              onRefreshSymbols={
                tradingMode === 'metatrader' && journalSession
                  ? () => {
                      refreshBrokerSymbols(true);
                    }
                  : undefined
              }
              onSelectSymbol={handleSelectSymbol}
              onBack={handleClosePairPage}
              onClose={handleClosePairPage}
              livePrice={livePrice}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Full-Screen MetaTrader Login / Kelola Broker Page */}
      <AnimatePresence>
        {isMetaTraderConnectOpen && (
          <motion.div
            id="global_metatrader_connect_page"
            translate="no"
            initial={{ x: '100%', opacity: 0.95 }}
            animate={{ x: '0%', opacity: 1 }}
            exit={{ x: '100%', opacity: 0.95 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-[85] flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] overflow-hidden select-none will-change-transform notranslate"
          >
            {/* Subtle Institutional Micro-Grid */}
            <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-ledger-lines z-0" />

            {/* Floating Split-Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
                <div className="pointer-events-auto relative rounded-full fintech-capsule h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    id="btn_back_from_global_mt_connect"
                    aria-label="Kembali"
                    title="Kembali"
                    onClick={() => setIsMetaTraderConnectOpen(false)}
                    className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                  </button>
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                      AKUN TRADER LIVE
                    </span>
                    <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                      {journalSession ? 'KELOLA METATRADER' : 'HUBUNGKAN METATRADER'}
                    </h1>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsMetaTraderConnectOpen(false)}
                  aria-label="Tutup"
                  title="Tutup"
                  className="pointer-events-auto relative w-[50px] h-[50px] shrink-0 rounded-full fintech-capsule hover:bg-[#ea580c] hover:border-[#ea580c] flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ffffff] transition-colors cursor-pointer active:scale-95"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-5 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] pb-10">
              <div className="max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-3.5">
                <Suspense fallback={null}>
                  <MetaTraderSettingsPage
                    brokerHmr={activeBrokerHmr}
                    onOpenHmrModal={() => setIsBrokerHmrModalOpen(true)}
                    onConnected={(sess) => {
                      void handleMetaTraderConnected(sess);
                    }}
                  />
                </Suspense>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Timeframe Popup Modal - Muncul dari bawah */}
      <AnimatePresence>
        {isTimeframeModalOpen && (
          <Suspense fallback={null}>
            <TimeframeModal
              currentGranularity={granularity}
              onSelectGranularity={handleSelectGranularity}
              onClose={handleCloseTimeframeModal}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Indikator SMC Sliding Bottom Sheet Modal - Muncul dari bawah seperti menu timeframe */}
      <AnimatePresence>
        {isIndicatorMenuOpen && (
          <Suspense fallback={null}>
            <IndicatorModal
              isOpen={isIndicatorMenuOpen}
              onClose={() => setIsIndicatorMenuOpen(false)}
              smcSettings={smcSettings}
              onUpdateSmcSettings={handleUpdateSmcSettings}
              onOpenSmcModal={handleOpenSmcModal}
              chartSettings={chartSettings}
              disableEscape={isSmcModalOpen}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* PWA Install Bottom Sheet Modal - Pops up only when user is not installed and opens modal */}
      <AnimatePresence>
        {!pwa.isInstalled && pwa.isModalOpen && (
          <Suspense fallback={null}>
            <PwaInstallModal
              isOpen={!pwa.isInstalled && pwa.isModalOpen}
              isInstallable={pwa.isInstallable}
              isIOS={pwa.isIOS}
              onInstall={pwa.promptInstall}
              onClose={pwa.closeModal}
              hasUpdate={pwa.hasUpdate}
              onUpdate={pwa.updateApp}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Economic Calendar Popup Modal */}
      <AnimatePresence>
        {isCalendarModalOpen && (
          <Suspense fallback={null}>
            <EconomicCalendarModal
              isOpen={isCalendarModalOpen}
              onClose={handleCloseEconomicCalendar}
              currentSymbol={currentSymbol}
              events={economicEvents}
              isLoading={isCalendarLoading}
              onRefresh={loadEconomicEvents}
              lastUpdated={calendarLastUpdated}
              onOpenSymbolPage={handleOpenPairPage}
              impactFilter={calendarImpactFilter}
              onChangeImpactFilter={handleChangeCalendarImpactFilter}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Chart Marker Click Bottom Sheet (KALENDER EKONOMI) */}
      <AnimatePresence>
        {chartEconomicSheetState && (
          <Suspense fallback={null}>
            <ChartEconomicEventSheet
              events={chartEconomicSheetState.events}
              currentSymbol={currentSymbol}
              onClose={() => setChartEconomicSheetState(null)}
              onOpenFullCalendar={() => {
                setChartEconomicSheetState(null);
                handleOpenEconomicCalendar();
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Full-Screen Professional Chart Settings Page (Simbol, Tipe Chart, Warna, Garis Skala, Kanvas) */}
      <AnimatePresence>
        {isChartSettingsOpen && (
          <Suspense fallback={null}>
            <ChartSettingsPage
              isOpen={isChartSettingsOpen}
              onClose={() => setIsChartSettingsOpen(false)}
              currentSymbol={currentSymbol}
              granularity={granularity}
              settings={chartSettings}
              onUpdateSettings={handleUpdateChartSettings}
              onSaveSettings={handleUpdateChartSettings}
              onResetSettings={handleResetChartSettings}
              onCaptureChart={() => setIsSnapshotModalOpen(true)}
              initialTab={chartSettingsInitialTab}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Chart Tools Bottom Sheet (Objek, Tipe Chart) */}
      <AnimatePresence>
        {chartToolSheetMode && (
          <Suspense fallback={null}>
            <ChartToolsBottomModal
              mode={chartToolSheetMode}
              onClose={() => setChartToolSheetMode(null)}
              currentSymbol={currentSymbol}
              granularity={granularity}
              chartType={chartSettings.chartType}
              onSelectChartType={(nextType) => handleUpdateChartSettings({ chartType: nextType })}
              showMainSeries={chartSettings.showMainSeries !== false}
              onToggleMainSeriesVisibility={() =>
                handleUpdateChartSettings({
                  showMainSeries: chartSettings.showMainSeries === false,
                })
              }
              onOpenChartSettings={handleOpenChartSettings}
              onShowFeedback={showBacktestToast}
              smcSettings={smcSettings}
              onUpdateSmcSettings={handleUpdateSmcSettings}
              onOpenSmcModal={handleOpenSmcModal}
              hideIndicators={hideIndicators}
              onSetHideIndicators={setHideIndicators}
              hidePositionsAndOrders={hidePositionsAndOrders}
              onSetHidePositionsAndOrders={setHidePositionsAndOrders}
              penStrokes={penHistoryState.strokes}
              selectedStrokeId={penHistoryState.selectedStrokeId ?? null}
              onSelectPenStroke={handleSelectPenStrokeById}
              onDuplicatePenStroke={handleDuplicatePenStrokeById}
              onRemovePenStroke={handleRemovePenStrokeById}
              onRemoveManyPenStrokes={handleRemoveManyPenStrokesByIds}
              onTogglePenStrokeHidden={handleTogglePenStrokeHiddenById}
              onSetPenStrokesHidden={handleSetPenStrokesHiddenByIds}
              onTogglePenStrokeLock={handleTogglePenStrokeLockById}
              onSetPenStrokesLock={handleSetPenStrokesLockByIds}
              onAssignPenStrokesGroup={handleAssignPenStrokesGroupByIds}
              onSetAllPenHidden={handleSetAllPenHidden}
              onReorderPenStrokes={handleReorderPenStrokes}
              onOpenPenStrokeSettings={handleOpenPenStrokeSettingsById}
              onClearAllPen={handleClearPenChart}
              backtestOrders={chartBacktestOrders}
              backtestCurrency={backtestCurrency}
              selectedChartOrderId={selectedChartOrder?.id ?? null}
              onSelectChartOrder={handleSelectChartOrder}
              onCloseChartOrder={handleCloseChartOrder}
              onOpenBacktest={() => handleOpenBacktestModal('overview')}
              disableEscape={isSmcModalOpen || isChartSettingsOpen || Boolean(chartOrderCloseConfirm)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* SMC Multi-Timeframe Settings & Pine Script Modal */}
      <AnimatePresence>
        {isSmcModalOpen && (
          <Suspense fallback={null}>
            <SmcMtfModal
              isOpen={isSmcModalOpen}
              onClose={() => setIsSmcModalOpen(false)}
              settings={smcSettings}
              onUpdateSettings={handleUpdateSmcSettings}
              onResetSettings={handleResetSmcSettings}
              initialTab={smcInitialTab}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Chart Snapshot / Download PNG Bottom Sheet */}
      <AnimatePresence>
        {isSnapshotModalOpen && (
          <Suspense fallback={null}>
            <ChartSnapshotModal
              isOpen={isSnapshotModalOpen}
              onClose={() => setIsSnapshotModalOpen(false)}
              onGenerateCanvas={handleGenerateSnapshotCanvas}
              currentSymbol={currentSymbol}
              granularity={granularity}
              livePrice={activeLivePrice}
              openPrice={dayOpenPrice}
              theme={chartSettings.theme}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Today's News Articles Modal */}
      <AnimatePresence>
        {isTodayNewsModalOpen && (
          <Suspense fallback={null}>
            <TodayNewsModal
              isOpen={isTodayNewsModalOpen}
              onClose={() => setIsTodayNewsModalOpen(false)}
              currentSymbol={currentSymbol}
              onOpenSymbolPage={handleOpenPairPage}
              events={economicEvents}
              onOpenCalendar={() => {
                setIsTodayNewsModalOpen(false);
                setIsCalendarModalOpen(false);
                setNewsSubTab('calendar');
                setActiveTab('news');
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* MasterFX AI Modal / Transparent Frosted Sheet - Lazy-loaded on first open, then kept mounted for uninterrupted speech */}
      {hasOpenedAi && (
        <Suspense fallback={null}>
          <MasterFxAiModal
            isOpen={isAiAnalysisOpen}
            onClose={() => {
              // Minimize modal to background, keeping Mentor speech playback and analysis active across all menus
              setIsAiAnalysisOpen(false);
            }}
            currentSymbol={currentSymbol}
            livePrice={activeLivePrice}
            dayOpenPrice={dayOpenPrice}
            granularity={granularity}
            candles={visibleCandles}
            smcData={smcData}
            smcSettings={smcSettings}
            chartSettings={chartSettings}
            newsHeadlines={newsHeadlines && newsHeadlines.length > 0 ? newsHeadlines : newsPreloader.getHeadlines(currentSymbol.code)}
            upcomingEvents={economicEvents}
            activeTab={activeTab === 'news' ? newsSubTab : activeTab}
            onApplyAiChartDrawings={handleApplyAiChartDrawings}
            onApplyAllChartDrawings={handleApplyAllChartDrawings}
            onReplayAiChartDrawings={handleReplayAiChartDrawings}
            existingPenStrokes={penHistoryState.strokes}
            selectedPenStrokeId={penHistoryState.selectedStrokeId ?? null}
            onClearAiExecutionPlan={handleClearAiExecutionPlan}
            onRunAiMultiTimeframeSequence={handleRunAiMultiTimeframeSequence}
            onOpenAiSettings={() => setIsAiSettingsOpen(true)}
          />
        </Suspense>
      )}

      {/* Full-Screen Pengaturan AI MasterFX */}
      <AnimatePresence>
        {isAiSettingsOpen && (
          <Suspense fallback={null}>
            <AiSettingsPage
              isOpen={isAiSettingsOpen}
              onClose={() => setIsAiSettingsOpen(false)}
            />
          </Suspense>
        )}
      </AnimatePresence>



      <CloseOrderConfirmSheet
        payload={chartOrderCloseConfirm}
        account={activeAccount}
        currentSymbol={currentSymbol}
        activeLivePrice={activeLivePrice}
        isMtConnected={tradingMode === 'metatrader'}
        floatingPnl={0}
        isDarkTheme={isDark}
        onCancel={() => setChartOrderCloseConfirm(null)}
        onConfirm={(payload) => {
          setChartOrderCloseConfirm(null);
          if (payload.kind === 'cancel_pending') {
            setChartOrderDraft((prev) => (prev?.orderId === payload.order.id ? null : prev));
            void handleCancelBacktestPending(payload.order.id);
          } else if (payload.kind === 'single_close') {
            setChartOrderDraft((prev) => (prev?.orderId === payload.order.id ? null : prev));
            void handleCloseBacktestPartial(payload.order.id, payload.lots);
          }
        }}
      />

      {isBrokerHmrModalOpen && (
        <Suspense fallback={null}>
          <BrokerHmrModal
            isOpen={isBrokerHmrModalOpen}
            hmrStatus={activeBrokerHmr}
            brokerSpread={activeBrokerSpread}
            onClose={() => setIsBrokerHmrModalOpen(false)}
            onOpenCalendar={handleOpenEconomicCalendar}
            onOpenMetaTraderSettings={() => {
              setIsPairPageOpen(false);
              setIsChartSettingsOpen(false);
              setIsSmcModalOpen(false);
              setIsIndicatorMenuOpen(false);
              setIsTimeframeModalOpen(false);
              setIsTodayNewsModalOpen(false);
              setIsAiAnalysisOpen(false);
              setChartToolSheetMode(null);
              setIsChartFullscreen(false);
              setMetaTraderConnectPurpose('trading');
              setIsMetaTraderConnectOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Animated AI cursor overlay for switching timeframe, picking drawing tools, and editing tool settings */}
      <AiUiActionCursor task={aiUiTask} />

      {/* Modern Multi-Step Onboarding Landing Page (Welcome → Pengenalan Fitur → Keunggulan → Halaman Terakhir) */}
      <AnimatePresence>
        {isOnboardingOpen && (
          <Suspense fallback={null}>
            <OnboardingLandingPage
              isOpen={isOnboardingOpen}
              onComplete={handleCompleteOnboarding}
              onSkip={handleCompleteOnboarding}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Floating Community Unread Message Banner (appears outside Community tab until read or dismissed) */}
      <AnimatePresence>
        {(() => {
          const unreadItem = communityUnread.latestUnread;
          if (!unreadItem || activeTab === 'messages' || isOnboardingOpen) return null;
          const toastKey = `${unreadItem.roomId}:${unreadItem.msgId}`;
          if (dismissedCommunityToastKey === toastKey) return null;
          const isAnnouncement = unreadItem.tab === 'announcements';
          return (
            <motion.div
              key={toastKey}
              initial={{ opacity: 0, y: -10, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: -10, x: '-50%' }}
              transition={{ duration: 0.18 }}
              style={
                activeTab === 'chart' && chartTopHudHeight > 0
                  ? { top: `${chartTopHudHeight + 6}px` }
                  : undefined
              }
              className={`fixed left-1/2 z-[61] max-w-[calc(100vw-24px)] w-auto min-w-[260px] sm:min-w-[320px] rounded-full fintech-capsule pl-2 pr-1.5 py-1.5 flex items-center gap-2 ${
                activeTab !== 'chart'
                  ? 'top-[max(10px,env(safe-area-inset-top,10px))]'
                  : chartTopHudHeight > 0
                  ? ''
                  : 'top-[calc(64px+max(8px,env(safe-area-inset-top,8px)))]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setCommunityTabRequest({
                    tab: unreadItem.tab,
                    ...(unreadItem.threadRootId ? { threadRootId: unreadItem.threadRootId } : {}),
                    nonce: Date.now(),
                  });
                  setActiveTab('messages');
                }}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-[#ea580c] text-[#ffffff] flex items-center justify-center shrink-0">
                  {isAnnouncement ? (
                    <Megaphone className="w-3.5 h-3.5" />
                  ) : (
                    <Users className="w-3.5 h-3.5" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono-num font-black uppercase tracking-tight text-[#ea580c] dark:text-[#fb923c] truncate">
                    <span>
                      {isAnnouncement
                        ? unreadItem.isAdmin
                          ? 'Pengumuman Admin'
                          : `${unreadItem.sender} · Komentar`
                        : unreadItem.sender}
                    </span>
                    {communityUnread.totalUnreadCount > 1 && (
                      <span className="px-1.5 py-[1px] rounded-full bg-[#ea580c] text-[#ffffff] text-[9px] leading-tight">
                        {communityUnread.totalUnreadCount} baru
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] truncate">
                    {unreadItem.text}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDismissedCommunityToastKey(toastKey);
                }}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                title="Tutup notifikasi"
                aria-label="Tutup notifikasi"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Top-Center Transient Backtest Order Toast (Clear of Header Controls & Corner Menu) */}
      <AnimatePresence>
        {backtestToast && (
          <motion.div
            initial={{ opacity: 0, y: -10, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: -10, x: '-50%' }}
            transition={{ duration: 0.16 }}
            style={
              activeTab === 'chart' && chartTopHudHeight > 0
                ? { top: `${chartTopHudHeight + 6}px` }
                : undefined
            }
            className={`fixed left-1/2 z-[60] rounded-xl px-3.5 py-1.5 border text-[11px] font-mono-num font-bold text-center whitespace-nowrap pointer-events-none max-w-[calc(100vw-24px)] truncate ${
              activeTab !== 'chart'
                ? 'top-[max(10px,env(safe-area-inset-top,10px))]'
                : chartTopHudHeight > 0
                ? ''
                : (chartSettings?.showOHLCHeader ?? true)
                ? 'top-[calc(62px+max(8px,env(safe-area-inset-top,8px)))] sm:top-[calc(66px+max(8px,env(safe-area-inset-top,8px)))]'
                : 'top-[calc(34px+max(8px,env(safe-area-inset-top,8px)))] sm:top-[calc(38px+max(8px,env(safe-area-inset-top,8px)))]'
            } ${
              backtestToast.tone === 'profit'
                ? 'bg-[#089981] border-[#067a67] text-[#ffffff]'
                : backtestToast.tone === 'loss'
                ? 'bg-[#f23645] border-[#d12432] text-[#ffffff]'
                : 'fintech-popover text-[#131722] dark:text-[#e5e5e5]'
            }`}
          >
            {backtestToast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Persistent Server Switcher Right-Edge Button & Server Iframe Host */}
      {!isRunningInHostBridgeIframe() && (
        <ServerIframeOverlay
          activeServer={activeIframeServer}
          preloadServer={preloadingIframeServer}
        />
      )}
    </div>
  );
}
