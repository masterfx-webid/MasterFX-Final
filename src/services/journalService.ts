import {
  MetaTraderPlatform,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  JournalPendingOrder,
  JournalBrokerSymbol,
  JournalQuote,
  JournalOrderActionResult,
  JournalBrokerSearchResult,
  JournalPerformanceStats,
  SavedJournalAccount,
  TradingAccountMode,
  BacktestAccountState,
  BacktestPosition,
  BacktestCurrency,
  Candle,
  SymbolInfo,
} from '../types';
import { findAnySymbol } from '../constants/symbols';
import {
  BROKER_SPECS_VERSION,
  clearActiveBrokerSymbolSpecs,
  deriveBrokerPipSize,
  deriveBrokerPointSize,
  inferDigitsFromPoint,
  setActiveBrokerSymbolSpecs,
} from '../utils/brokerUnitMath';

function normalizeClientBrokerSymbols(symbols: JournalBrokerSymbol[]): JournalBrokerSymbol[] {
  return symbols
    .filter((s) => s && typeof s.symbol === 'string' && s.symbol.trim().length > 0)
    .map((s) => {
      const matched = findAnySymbol(s.symbol);
      const digits =
        typeof s.digits === 'number' && Number.isFinite(s.digits)
          ? Math.max(0, Math.min(10, Math.round(s.digits)))
          : inferDigitsFromPoint(s.point ?? s.tickSize, 5);
      const point = deriveBrokerPointSize(digits, s.point);
      const tickSize =
        typeof s.tickSize === 'number' && Number.isFinite(s.tickSize) && s.tickSize > 0
          ? s.tickSize
          : point;
      const refPrice =
        typeof s.bid === 'number' && s.bid > 0
          ? s.bid
          : typeof s.ask === 'number' && s.ask > 0
            ? s.ask
            : matched?.defaultPrice;
      const pipSize = deriveBrokerPipSize(
        digits,
        point,
        tickSize,
        s.symbol,
        matched?.category,
        refPrice
      );
      return {
        ...s,
        digits,
        point,
        tickSize,
        pipSize,
        specsVersion: BROKER_SPECS_VERSION,
      };
    });
}

const STORAGE_KEY_SESSION = 'masterfx_journal_session';
const STORAGE_KEY_AUTH = 'masterfx_journal_auth_v1';
const STORAGE_KEY_SAVED_ACCOUNTS = 'masterfx_journal_saved_accounts';
const STORAGE_KEY_CACHE_SUMMARY = 'masterfx_journal_cache_summary';
const STORAGE_KEY_CACHE_TRADES = 'masterfx_journal_cache_trades';
const STORAGE_KEY_CACHE_SYMBOLS = 'masterfx_journal_cache_symbols';
const STORAGE_KEY_TRADING_MODE = 'masterfx_trading_mode_v1';

export interface ConnectParams {
  platform: MetaTraderPlatform;
  user: string | number;
  password: string;
  host: string;
  port?: number;
  brokerName?: string;
  serverName?: string;
  accessList?: string[];
}

interface CachedSummaryEnvelope {
  accountNumber: string;
  platform: MetaTraderPlatform;
  summary: JournalAccountSummary;
  timestamp: number;
}

interface CachedTradesEnvelope {
  accountNumber: string;
  platform: MetaTraderPlatform;
  trades: JournalTrade[];
  openTrades: JournalTrade[];
  timestamp: number;
}

export type JournalLiveStreamListener = (
  summary: JournalAccountSummary | null,
  openTrades: JournalTrade[],
  isNewTradeEvent?: boolean
) => void;

export type JournalStreamStatusListener = (
  status: 'connected' | 'reconnecting' | 'disconnected',
  latencyMs?: number
) => void;

export type JournalQuoteStreamStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'fallback'
  | 'closed';

export type JournalQuoteTickListener = (quote: JournalQuote) => void;
export type JournalQuoteSnapshotListener = (quotes: JournalQuote[]) => void;
export type JournalQuoteResyncListener = (payload: { reason: string; quotes?: JournalQuote[] }) => void;

export interface JournalLoadingState {
  isSyncingSummary: boolean;
  isSyncingLive: boolean;
  isSyncingOrders: boolean;
  isLoadingSymbols: boolean;
  hasVerifiedSummary: boolean;
  hasVerifiedOrders: boolean;
  hasVerifiedOpenTrades: boolean;
  hasVerifiedSymbols: boolean;
}

class JournalService {
  private activeSession: JournalAccountSession | null = null;
  private savedCredentials: ConnectParams | null = null;
  private isRenewing: boolean = false;
  private lastRenewAttempt: number = 0;

  // --- Live Streaming Pipeline (via secure backend proxy) ---
  private isStreamConnected: boolean = false;
  private isStreamingActive: boolean = false;
  private streamLatencyMs: number = 18;
  private livePollIntervalId: any = null;
  private isFetchingLive: boolean = false;
  private previousOpenTradesCount: number = -1;
  private liveListeners: Set<JournalLiveStreamListener> = new Set();
  private statusListeners: Set<JournalStreamStatusListener> = new Set();

  // --- Persistent MRPC OnSymbolTick Quote Stream (WS primary, SSE fallback) ---
  private quoteWs: WebSocket | null = null;
  private quoteSse: EventSource | null = null;
  private quoteConsumerSymbols: Map<string, string[]> = new Map();
  private quoteSubscribedSymbols: string[] = [];
  private quoteStreamStatus: JournalQuoteStreamStatus = 'idle';
  private quoteUpstreamStatus: JournalQuoteStreamStatus = 'idle';
  private quoteStreamSessionId: string = '';
  private quoteStreamOpenedAtMs: number = 0;
  private lastQuoteStreamTickAtMs: number = 0;
  private lastAccountStreamEventAtMs: number = 0;
  private quoteWsReconnectAttempt: number = 0;
  private quoteWsConsecutiveFailures: number = 0;
  private quoteWsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private quoteWsPingTimer: ReturnType<typeof setInterval> | null = null;
  private quoteSseDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private quoteTickListeners: Set<JournalQuoteTickListener> = new Set();
  private quoteSnapshotListeners: Set<JournalQuoteSnapshotListener> = new Set();
  private quoteResyncListeners: Set<JournalQuoteResyncListener> = new Set();
  private lastStreamTickBySymbol: Map<
    string,
    { timeMsc: number; bid: number; ask: number; last: number; fromSnapshot?: boolean }
  > = new Map();

  // In-memory latest state for instant 0ms access (not bounded by 5MB localStorage quota)
  private latestSummary: JournalAccountSummary | null = null;
  private latestOpenTrades: JournalTrade[] = [];
  private latestOpenTradesAccount: string = '';
  private latestOpenTradesPlatform: MetaTraderPlatform | '' = '';
  private latestPendingOrders: JournalPendingOrder[] = [];
  private latestClosedTrades: JournalTrade[] = [];
  private latestClosedTradesAccount: string = '';
  private latestClosedTradesPlatform: MetaTraderPlatform | '' = '';
  private brokerSymbols: JournalBrokerSymbol[] = [];
  private brokerSymbolsAccount: string = '';
  private liveQuotes: Record<string, JournalQuote> = {};
  private tradingMode: TradingAccountMode = 'backtest';
  private stateListeners: Set<() => void> = new Set();

  // Verified live fetch state for the current active session (prevents premature spinner dismissal on failure)
  private verifiedSummaryAccount: string = '';
  private verifiedOrdersAccount: string = '';
  private verifiedOpenTradesAccount: string = '';
  private verifiedSymbolsAccount: string = '';
  private summaryFetchCount: number = 0;
  private liveFetchCount: number = 0;
  private ordersFetchCount: number = 0;
  private symbolsFetchCount: number = 0;
  private probePromise: Promise<{ isInvestor?: boolean; verified: boolean }> | null = null;
  private fetchSymbolsPromise: Promise<JournalBrokerSymbol[]> | null = null;
  private liveStateEpoch: number = 0;
  private inFlightOrderCount: number = 0;
  private optimisticSeq: number = 0;
  private recentOptimisticOps: Map<
    string,
    {
      at: number;
      action: 'add' | 'remove' | 'modify';
      trade?: JournalTrade;
      pending?: JournalPendingOrder;
      stopLoss?: number;
      takeProfit?: number;
      openPrice?: number;
      lots?: number;
    }
  > = new Map();
  private pendingTempTicketResolvers: Map<string, Promise<string | number | null>> = new Map();
  private tempToRealTicketMap: Map<string, string> = new Map();
  private lastSummaryCacheSavedAt: number = 0;
  private lastSummaryCacheKey: string = '';
  private hasDisconnectedQuoteWs: boolean = false;

  public isOrderInFlight(): boolean {
    return this.inFlightOrderCount > 0;
  }

  public getQuoteStreamStatus(): JournalQuoteStreamStatus {
    return this.quoteStreamStatus;
  }

  private notifyLiveListeners(isTradeCountChanged: boolean): void {
    for (const listener of this.liveListeners) {
      try {
        listener(this.latestSummary, this.latestOpenTrades, isTradeCountChanged);
      } catch {}
    }
  }

  private async resolveOrderTicket(ticket: string | number): Promise<string | number | null> {
    const key = String(ticket);
    const mapped = this.tempToRealTicketMap.get(key);
    if (mapped) return mapped;
    const pendingPromise = this.pendingTempTicketResolvers.get(key);
    if (pendingPromise) {
      return await pendingPromise;
    }
    return ticket;
  }

  constructor() {
    this.loadSessionFromStorage();
    this.initAppLifecycleHandlers();
  }

  private initAppLifecycleHandlers(): void {
    if (typeof window === 'undefined') return;

    const handleResume = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        if (this.activeSession && this.isStreamingActive) {
          this.fetchLiveState(true).catch(() => {});
        }
        if (this.activeSession && this.quoteSubscribedSymbols.length > 0) {
          this.ensureQuoteStreamRunning();
          this.requestQuoteResync();
        }
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('online', handleResume);
  }

  private loadSessionFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY_SESSION) || localStorage.getItem(STORAGE_KEY_SESSION);
      if (raw) {
        const parsedSession = JSON.parse(raw);
        if (parsedSession && typeof parsedSession === 'object') {
          for (const k of ['serverName', 'accountName', 'companyName', 'host'] as const) {
            const val = String(parsedSession[k] ?? '').trim();
            if (!val || val.toLowerCase() === 'undefined' || val.toLowerCase() === 'null') {
              delete parsedSession[k];
            }
          }
        }
        this.activeSession = parsedSession;
      }
      const rawAuth = sessionStorage.getItem(STORAGE_KEY_AUTH) || localStorage.getItem(STORAGE_KEY_AUTH);
      if (rawAuth) {
        this.savedCredentials = JSON.parse(rawAuth);
      }
      const rawMode = localStorage.getItem(STORAGE_KEY_TRADING_MODE);
      if (rawMode === 'metatrader') {
        this.tradingMode = 'metatrader';
      } else if (rawMode === 'backtest') {
        this.tradingMode = 'backtest';
      }
      if (this.activeSession?.accountNumber) {
        const symRaw = localStorage.getItem(
          `${STORAGE_KEY_CACHE_SYMBOLS}_${String(this.activeSession.accountNumber).trim()}`
        );
        if (symRaw) {
          const parsedSyms = JSON.parse(symRaw);
          if (Array.isArray(parsedSyms) && parsedSyms.length > 0) {
            const normalized = normalizeClientBrokerSymbols(parsedSyms);
            this.brokerSymbols = normalized;
            this.brokerSymbolsAccount = String(this.activeSession.accountNumber).trim();
            setActiveBrokerSymbolSpecs(normalized);
            const hasStaleSpecs = normalized.some((s) => s.specsVersion !== BROKER_SPECS_VERSION);
            if (hasStaleSpecs) {
              setTimeout(() => {
                if (this.activeSession) {
                  void this.fetchBrokerSymbols(true);
                }
              }, 1200);
            }
          }
        }
      }
    } catch {
      this.activeSession = null;
      this.savedCredentials = null;
    }
  }

  public subscribeState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private emitStateChange(): void {
    for (const listener of this.stateListeners) {
      try {
        listener();
      } catch {
        // ignore
      }
    }
  }

  public getTradingMode(): TradingAccountMode {
    return this.tradingMode;
  }

  public setTradingMode(mode: TradingAccountMode): void {
    if (this.tradingMode === mode) return;
    this.tradingMode = mode;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY_TRADING_MODE, mode);
      } catch {
        // ignore
      }
    }
    this.emitStateChange();
  }

  public getLatestSummary(): JournalAccountSummary | null {
    return this.latestSummary || this.getCachedSummary();
  }

  public getLatestOpenTrades(): JournalTrade[] {
    const acc = String(this.activeSession?.accountNumber || '').trim();
    const plat = this.activeSession?.platform;
    if (!acc) return [];
    if (
      this.latestOpenTradesAccount === acc &&
      (!plat || !this.latestOpenTradesPlatform || this.latestOpenTradesPlatform === plat)
    ) {
      return this.latestOpenTrades;
    }
    return this.getCachedOpenTrades(acc, plat);
  }

  public getLatestPendingOrders(): JournalPendingOrder[] {
    const acc = String(this.activeSession?.accountNumber || '').trim();
    const plat = this.activeSession?.platform;
    if (!acc) return [];
    if (
      this.latestOpenTradesAccount === acc &&
      (!plat || !this.latestOpenTradesPlatform || this.latestOpenTradesPlatform === plat)
    ) {
      return this.latestPendingOrders;
    }
    return [];
  }

  public getLatestClosedTrades(): JournalTrade[] {
    const acc = String(this.activeSession?.accountNumber || '').trim();
    const plat = this.activeSession?.platform;
    if (!acc) return [];
    if (this.hasVerifiedOrders(acc)) {
      return this.latestClosedTrades;
    }
    if (
      this.latestClosedTradesAccount === acc &&
      (!plat || !this.latestClosedTradesPlatform || this.latestClosedTradesPlatform === plat) &&
      this.latestClosedTrades.length > 0
    ) {
      return this.latestClosedTrades;
    }
    return this.getCachedTrades(acc, plat);
  }

  public getBrokerSymbols(): JournalBrokerSymbol[] {
    return this.brokerSymbols;
  }

  public getLiveQuotes(): Record<string, JournalQuote> {
    return this.liveQuotes;
  }

  public getSession(): JournalAccountSession | null {
    return this.activeSession;
  }

  public getSavedCredentials(): ConnectParams | null {
    return this.savedCredentials;
  }

  public isConnected(): boolean {
    return !!this.activeSession && !!this.activeSession.sessionId;
  }

  public hasVerifiedSummary(expectedAccountNumber?: string): boolean {
    const target = String(expectedAccountNumber || this.activeSession?.accountNumber || '').trim();
    return Boolean(target && this.verifiedSummaryAccount === target && this.latestSummary !== null);
  }

  public hasVerifiedOrders(expectedAccountNumber?: string): boolean {
    const target = String(expectedAccountNumber || this.activeSession?.accountNumber || '').trim();
    return Boolean(target && this.verifiedOrdersAccount === target);
  }

  public hasVerifiedOpenTrades(expectedAccountNumber?: string): boolean {
    const target = String(expectedAccountNumber || this.activeSession?.accountNumber || '').trim();
    return Boolean(target && this.verifiedOpenTradesAccount === target);
  }

  public hasVerifiedSymbols(expectedAccountNumber?: string): boolean {
    const target = String(expectedAccountNumber || this.activeSession?.accountNumber || '').trim();
    return Boolean(target && this.verifiedSymbolsAccount === target);
  }

  public isSyncingSummary(): boolean {
    return this.summaryFetchCount > 0;
  }

  public isSyncingLive(): boolean {
    return this.liveFetchCount > 0;
  }

  public isSyncingOrders(): boolean {
    return this.ordersFetchCount > 0;
  }

  public isLoadingSymbols(): boolean {
    return this.symbolsFetchCount > 0 || Boolean(this.fetchSymbolsPromise);
  }

  public getLoadingState(expectedAccountNumber?: string): JournalLoadingState {
    return {
      isSyncingSummary: this.summaryFetchCount > 0,
      isSyncingLive: this.liveFetchCount > 0,
      isSyncingOrders: this.ordersFetchCount > 0,
      isLoadingSymbols: this.isLoadingSymbols(),
      hasVerifiedSummary: this.hasVerifiedSummary(expectedAccountNumber),
      hasVerifiedOrders: this.hasVerifiedOrders(expectedAccountNumber),
      hasVerifiedOpenTrades: this.hasVerifiedOpenTrades(expectedAccountNumber),
      hasVerifiedSymbols: this.hasVerifiedSymbols(expectedAccountNumber),
    };
  }

  public saveSession(session: JournalAccountSession, credentials?: ConnectParams): void {
    this.activeSession = session;
    if (credentials) {
      this.savedCredentials = credentials;
    }
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
        localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
        if (this.savedCredentials) {
          const authStr = JSON.stringify(this.savedCredentials);
          sessionStorage.setItem(STORAGE_KEY_AUTH, authStr);
          localStorage.setItem(STORAGE_KEY_AUTH, authStr);
        }
      } catch {
        // ignore storage errors
      }
    }
    this.emitStateChange();
  }

  // =========================================================================
  // LOW-LATENCY LIVE STREAMING ENGINE (BACKEND PROXY)
  // =========================================================================

  /**
   * Starts the live streaming sync pipeline to MetaTrader via backend proxy
   */
  public startLiveStream(): void {
    const alreadyRunning = this.isStreamingActive && !!this.livePollIntervalId;
    this.isStreamingActive = true;
    if (!this.activeSession) return;
    if (alreadyRunning) return;

    this.emitStreamStatus('reconnecting');

    // 1. Instant initial snapshot so UI displays numbers immediately
    this.fetchLiveState(true).catch(() => {});

    // 2. Clear any existing tick loop
    if (this.livePollIntervalId) {
      clearInterval(this.livePollIntervalId);
      this.livePollIntervalId = null;
    }

    // 3. Pure event-driven MRPC WebSocket/SSE push sync (REST fallback stays dormant while stream is healthy)
    this.livePollIntervalId = setInterval(async () => {
      if (!this.isStreamingActive || !this.activeSession) return;
      if (this.inFlightOrderCount > 0) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      if (this.isAccountStreamHealthy()) {
        return;
      }
      if (this.isFetchingLive) return;
      this.isFetchingLive = true;
      try {
        await this.fetchLiveState(false);
      } finally {
        this.isFetchingLive = false;
      }
    }, 1500);
  }

  public isAccountStreamHealthy(): boolean {
    if (!this.activeSession?.sessionId) return false;
    const now = Date.now();
    const transportOpen =
      (this.quoteWs !== null && this.quoteWs.readyState === WebSocket.OPEN) ||
      (this.quoteSse !== null && this.quoteSse.readyState === EventSource.OPEN);
    if (!transportOpen) return false;
    if (this.quoteUpstreamStatus === 'fallback' || this.quoteUpstreamStatus === 'closed') {
      return false;
    }
    const recentAccountPush =
      this.lastAccountStreamEventAtMs > 0 && now - this.lastAccountStreamEventAtMs < 4000;
    const recentlyOpened =
      this.quoteStreamOpenedAtMs > 0 && now - this.quoteStreamOpenedAtMs < 3500;
    return recentAccountPush || recentlyOpened;
  }

  /**
   * Stops the live streaming pipeline and cleans up resources
   */
  public stopLiveStream(): void {
    this.isStreamingActive = false;
    this.cleanupStream();
  }

  private cleanupStream(): void {
    if (this.livePollIntervalId) {
      clearInterval(this.livePollIntervalId);
      this.livePollIntervalId = null;
    }
    this.stopQuoteStream();
    this.isStreamConnected = false;
    this.emitStreamStatus('disconnected');
  }

  // =========================================================================
  // REAL-TIME MRPC QUOTE STREAMING (WEBSOCKET / SSE + SUBSCRIPTION MANAGER)
  // =========================================================================

  public onQuoteTick(listener: JournalQuoteTickListener): () => void {
    this.quoteTickListeners.add(listener);
    return () => this.quoteTickListeners.delete(listener);
  }

  public onQuoteSnapshot(listener: JournalQuoteSnapshotListener): () => void {
    this.quoteSnapshotListeners.add(listener);
    return () => this.quoteSnapshotListeners.delete(listener);
  }

  public onQuoteResync(listener: JournalQuoteResyncListener): () => void {
    this.quoteResyncListeners.add(listener);
    return () => this.quoteResyncListeners.delete(listener);
  }

  public setQuoteSubscription(consumerId: string, symbols: string[]): void {
    const clean = Array.from(
      new Set(
        (symbols || [])
          .map((s) => String(s || '').trim())
          .filter((s) => s.length > 0 && s.length <= 32)
      )
    );
    if (clean.length === 0) {
      this.quoteConsumerSymbols.delete(consumerId);
    } else {
      this.quoteConsumerSymbols.set(consumerId, clean);
    }
    this.syncAggregatedQuoteSubscriptions();
  }

  public removeQuoteSubscription(consumerId: string): void {
    if (this.quoteConsumerSymbols.delete(consumerId)) {
      this.syncAggregatedQuoteSubscriptions();
    }
  }

  public getLastQuoteStreamTickAtMs(): number {
    return this.lastQuoteStreamTickAtMs;
  }

  public isQuoteStreamHealthy(): boolean {
    if (!this.activeSession?.sessionId) return false;
    const now = Date.now();
    const transportOpen =
      (this.quoteWs !== null && this.quoteWs.readyState === WebSocket.OPEN) ||
      (this.quoteSse !== null && this.quoteSse.readyState === EventSource.OPEN);
    if (!transportOpen) return false;
    if (this.quoteUpstreamStatus === 'fallback' || this.quoteUpstreamStatus === 'closed') {
      return false;
    }
    const recentlyOpened =
      this.quoteStreamOpenedAtMs > 0 && now - this.quoteStreamOpenedAtMs < 3500;
    const recentTick =
      this.lastQuoteStreamTickAtMs > 0 && now - this.lastQuoteStreamTickAtMs < 3500;
    return recentlyOpened || recentTick;
  }

  public requestQuoteResync(symbols?: string[]): void {
    if (!this.activeSession?.sessionId) return;
    if (this.quoteWs && this.quoteWs.readyState === WebSocket.OPEN) {
      try {
        this.quoteWs.send(
          JSON.stringify({
            type: 'resync',
            ...(symbols && symbols.length > 0 ? { symbols } : {}),
          })
        );
      } catch {}
    }
  }

  private syncAggregatedQuoteSubscriptions(): void {
    const union = new Set<string>();
    for (const syms of this.quoteConsumerSymbols.values()) {
      for (const s of syms) {
        union.add(s);
        if (union.size >= 40) break;
      }
      if (union.size >= 40) break;
    }

    const nextList = Array.from(union);
    const unchanged =
      nextList.length === this.quoteSubscribedSymbols.length &&
      nextList.every((s, idx) => s === this.quoteSubscribedSymbols[idx]);

    this.quoteSubscribedSymbols = nextList;

    if (!this.activeSession?.sessionId || nextList.length === 0) {
      this.stopQuoteStream();
      return;
    }

    if (
      this.quoteStreamSessionId &&
      this.quoteStreamSessionId !== this.activeSession.sessionId
    ) {
      this.stopQuoteStream();
    }

    if (this.quoteWs && this.quoteWs.readyState === WebSocket.OPEN) {
      if (!unchanged) {
        try {
          const auth = this.getEncodedAuthPayload();
          this.quoteWs.send(
            JSON.stringify({
              type: 'subscribe',
              symbols: nextList,
              ...(auth ? { auth } : {}),
            })
          );
        } catch {}
      }
      return;
    }

    if (this.quoteSse) {
      if (!unchanged) {
        if (this.quoteSseDebounceTimer) {
          clearTimeout(this.quoteSseDebounceTimer);
          this.quoteSseDebounceTimer = null;
        }
        this.openQuoteSseStream();
      }
      return;
    }

    this.ensureQuoteStreamRunning();
  }

  private ensureQuoteStreamRunning(): void {
    if (typeof window === 'undefined') return;
    if (!this.activeSession?.sessionId || this.quoteSubscribedSymbols.length === 0) return;

    if (
      this.quoteWs &&
      (this.quoteWs.readyState === WebSocket.OPEN ||
        this.quoteWs.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (this.quoteSse && this.quoteSse.readyState !== EventSource.CLOSED) {
      return;
    }

    if (this.quoteWsConsecutiveFailures >= 2 && typeof EventSource !== 'undefined') {
      this.openQuoteSseStream();
      return;
    }
    this.openQuoteWebSocketStream();
  }

  private openQuoteWebSocketStream(): void {
    if (typeof window === 'undefined' || !this.activeSession?.sessionId) return;
    const sessionId = this.activeSession.sessionId;
    const symbols = [...this.quoteSubscribedSymbols];
    if (symbols.length === 0) return;

    this.closeQuoteTransportsOnly();
    this.quoteStreamSessionId = sessionId;
    this.quoteStreamStatus = 'connecting';

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/journal/ws?sessionId=${encodeURIComponent(
      sessionId
    )}&symbols=${encodeURIComponent(symbols.join(','))}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      this.quoteWsConsecutiveFailures += 1;
      this.scheduleQuoteReconnect();
      return;
    }

    this.quoteWs = ws;

    ws.onopen = () => {
      if (this.quoteWs !== ws) {
        try {
          ws.close();
        } catch {}
        return;
      }
      const wasDisconnected = this.hasDisconnectedQuoteWs;
      this.hasDisconnectedQuoteWs = false;
      this.quoteStreamOpenedAtMs = Date.now();
      this.quoteWsReconnectAttempt = 0;
      this.quoteWsConsecutiveFailures = 0;
      this.quoteStreamStatus = 'connected';
      this.emitStreamStatus('connected', this.streamLatencyMs);

      const auth = this.getEncodedAuthPayload();
      try {
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            symbols: this.quoteSubscribedSymbols,
            ...(auth ? { auth } : {}),
          })
        );
      } catch {}

      if (wasDisconnected && this.activeSession) {
        this.fetchLiveState(true).catch(() => {});
      }

      if (this.quoteWsPingTimer) clearInterval(this.quoteWsPingTimer);
      this.quoteWsPingTimer = setInterval(() => {
        if (this.quoteWs === ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          } catch {}
        }
      }, 20_000);
    };

    ws.onmessage = (ev) => {
      if (this.quoteWs !== ws) return;
      try {
        const msg = JSON.parse(String(ev.data || ''));
        this.handleIncomingQuoteStreamEvent(msg);
      } catch {}
    };

    ws.onerror = () => {
      if (this.quoteWs !== ws) return;
      this.quoteWsConsecutiveFailures += 1;
    };

    ws.onclose = () => {
      if (this.quoteWs !== ws) return;
      this.quoteWs = null;
      if (this.quoteWsPingTimer) {
        clearInterval(this.quoteWsPingTimer);
        this.quoteWsPingTimer = null;
      }
      this.hasDisconnectedQuoteWs = true;
      this.emitStreamStatus('disconnected');
      if (this.activeSession?.sessionId && this.quoteSubscribedSymbols.length > 0) {
        this.quoteWsConsecutiveFailures += 1;
        this.scheduleQuoteReconnect();
      } else {
        this.quoteStreamStatus = 'closed';
      }
    };
  }

  private openQuoteSseStream(): void {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (!this.activeSession?.sessionId || this.quoteSubscribedSymbols.length === 0) return;

    const sessionId = this.activeSession.sessionId;
    const symbols = [...this.quoteSubscribedSymbols];
    this.closeQuoteTransportsOnly();
    this.quoteStreamSessionId = sessionId;
    this.quoteStreamStatus = 'connecting';

    const sseUrl = `/api/journal/stream?sessionId=${encodeURIComponent(
      sessionId
    )}&symbols=${encodeURIComponent(symbols.join(','))}`;

    let es: EventSource;
    try {
      es = new EventSource(sseUrl);
    } catch {
      this.scheduleQuoteReconnect();
      return;
    }

    this.quoteSse = es;

    es.onopen = () => {
      if (this.quoteSse !== es) return;
      this.quoteStreamOpenedAtMs = Date.now();
      this.quoteStreamStatus = 'connected';
      this.quoteWsReconnectAttempt = 0;
    };

    const parseAndDispatch = (ev: MessageEvent) => {
      if (this.quoteSse !== es) return;
      try {
        const msg = JSON.parse(String(ev.data || ''));
        this.handleIncomingQuoteStreamEvent(msg);
      } catch {}
    };

    es.addEventListener('status', parseAndDispatch);
    es.addEventListener('snapshot', parseAndDispatch);
    es.addEventListener('tick', parseAndDispatch);
    es.addEventListener('resync', parseAndDispatch);
    es.addEventListener('account_state', parseAndDispatch);
    es.addEventListener('trade_event', parseAndDispatch);
    es.onmessage = parseAndDispatch;

    es.onerror = () => {
      if (this.quoteSse !== es) return;
      if (es.readyState === EventSource.CLOSED) {
        this.quoteSse = null;
        if (this.activeSession?.sessionId && this.quoteSubscribedSymbols.length > 0) {
          this.quoteWsConsecutiveFailures = 0; // retry WebSocket on next cycle
          this.scheduleQuoteReconnect();
        }
      }
    };
  }

  private scheduleQuoteReconnect(): void {
    if (!this.activeSession?.sessionId || this.quoteSubscribedSymbols.length === 0) return;
    if (this.quoteWsReconnectTimer) clearTimeout(this.quoteWsReconnectTimer);
    const attempt = this.quoteWsReconnectAttempt;
    this.quoteWsReconnectAttempt = Math.min(attempt + 1, 7);
    this.quoteStreamStatus = 'reconnecting';
    const delayMs = Math.min(8000, Math.round(600 * Math.pow(1.6, attempt)));
    this.quoteWsReconnectTimer = setTimeout(() => {
      this.quoteWsReconnectTimer = null;
      this.ensureQuoteStreamRunning();
    }, delayMs);
  }

  private closeQuoteTransportsOnly(): void {
    if (this.quoteWsPingTimer) {
      clearInterval(this.quoteWsPingTimer);
      this.quoteWsPingTimer = null;
    }
    if (this.quoteWs) {
      const ws = this.quoteWs;
      this.quoteWs = null;
      try {
        ws.close();
      } catch {}
    }
    if (this.quoteSse) {
      const es = this.quoteSse;
      this.quoteSse = null;
      try {
        es.close();
      } catch {}
    }
  }

  private stopQuoteStream(): void {
    if (this.quoteWsReconnectTimer) {
      clearTimeout(this.quoteWsReconnectTimer);
      this.quoteWsReconnectTimer = null;
    }
    if (this.quoteSseDebounceTimer) {
      clearTimeout(this.quoteSseDebounceTimer);
      this.quoteSseDebounceTimer = null;
    }
    this.closeQuoteTransportsOnly();
    this.quoteStreamStatus = 'closed';
    this.quoteUpstreamStatus = 'idle';
    this.quoteStreamSessionId = '';
    this.lastAccountStreamEventAtMs = 0;
    this.lastStreamTickBySymbol.clear();
  }

  private validateAndNormalizeStreamQuote(raw: any): JournalQuote | null {
    if (!raw || typeof raw !== 'object') return null;
    const rawSym = String(raw.symbol || '').trim();
    if (!rawSym) return null;

    const matchedSym =
      this.quoteSubscribedSymbols.find((s) => s === rawSym) ||
      this.quoteSubscribedSymbols.find((s) => s.toLowerCase() === rawSym.toLowerCase()) ||
      rawSym;

    const bid = Number(raw.bid ?? 0);
    const ask = Number(raw.ask ?? 0);
    const last = Number(raw.last ?? 0);
    const validBid = Number.isFinite(bid) && bid > 0;
    const validAsk = Number.isFinite(ask) && ask > 0;
    const validLast = Number.isFinite(last) && last > 0;
    if (!validBid && !validAsk && !validLast) return null;
    if (validBid && validAsk) {
      if (ask < bid * 0.98 || (ask - bid) / bid > 0.15) return null;
    }

    const cleanBid = validBid ? bid : validLast ? last : ask;
    const cleanAsk = validAsk ? ask : validLast ? last : bid;
    const cleanLast = validLast ? last : cleanBid;

    const nowMs = Date.now();
    const rawTime = Number(raw.time ?? 0);
    const rawMsc = Number(raw.timeMsc ?? 0);
    let timeMsc =
      Number.isFinite(rawMsc) && rawMsc > 1e11
        ? Math.floor(rawMsc)
        : Number.isFinite(rawTime) && rawTime > 31_536_000
        ? Math.floor((rawTime > 1e11 ? rawTime / 1000 : rawTime) * 1000)
        : nowMs;
    if (timeMsc > nowMs + 120_000) timeMsc = nowMs;

    const prev = this.lastStreamTickBySymbol.get(matchedSym);
    const priceChanged =
      !prev || prev.bid !== cleanBid || prev.ask !== cleanAsk || prev.last !== cleanLast;
    if (!raw.fromSnapshot && prev && !prev.fromSnapshot) {
      if (timeMsc < prev.timeMsc - (priceChanged ? 5000 : 1500)) {
        return null;
      }
      if (!priceChanged && prev.timeMsc === timeMsc) {
        return null;
      }
    }

    const finalTimeMsc =
      prev && !prev.fromSnapshot ? Math.max(prev.timeMsc, timeMsc) : timeMsc;
    const finalTimeSec = Math.floor(finalTimeMsc / 1000);

    this.lastStreamTickBySymbol.set(matchedSym, {
      timeMsc: finalTimeMsc,
      bid: cleanBid,
      ask: cleanAsk,
      last: cleanLast,
      fromSnapshot: Boolean(raw.fromSnapshot),
    });

    const quote: JournalQuote = {
      symbol: matchedSym,
      bid: cleanBid,
      ask: cleanAsk,
      last: cleanLast,
      ...(typeof raw.spread === 'number' ? { spread: raw.spread } : {}),
      ...(typeof raw.volume === 'number' ? { volume: raw.volume } : {}),
      ...(raw.provider ? { provider: raw.provider } : {}),
      ...(raw.fromSnapshot ? { fromSnapshot: true } : {}),
      time: finalTimeSec,
      timeMsc: finalTimeMsc,
    };

    this.liveQuotes[matchedSym] = quote;
    return quote;
  }

  private handleIncomingQuoteStreamEvent(msg: any): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.mtapiId) {
      this.syncMtapiId(String(msg.mtapiId));
    }

    if (msg.type === 'status') {
      if (msg.status) {
        this.quoteUpstreamStatus = msg.status;
      }
      return;
    }

    if (msg.type === 'tick' && msg.quote) {
      const normalized = this.validateAndNormalizeStreamQuote(msg.quote);
      if (!normalized) return;
      this.lastQuoteStreamTickAtMs = Date.now();
      for (const listener of this.quoteTickListeners) {
        try {
          listener(normalized);
        } catch {}
      }
      return;
    }

    if (msg.type === 'snapshot' && Array.isArray(msg.quotes)) {
      const accepted: JournalQuote[] = [];
      for (const raw of msg.quotes) {
        const normalized = this.validateAndNormalizeStreamQuote({ ...raw, fromSnapshot: true });
        if (normalized) accepted.push(normalized);
      }
      if (accepted.length > 0) {
        this.lastQuoteStreamTickAtMs = Date.now();
        for (const listener of this.quoteSnapshotListeners) {
          try {
            listener(accepted);
          } catch {}
        }
      }
      return;
    }

    if (msg.type === 'resync') {
      const accepted: JournalQuote[] = [];
      if (Array.isArray(msg.quotes)) {
        for (const raw of msg.quotes) {
          const normalized = this.validateAndNormalizeStreamQuote({ ...raw, fromSnapshot: true });
          if (normalized) accepted.push(normalized);
        }
        if (accepted.length > 0) {
          this.lastQuoteStreamTickAtMs = Date.now();
        }
      }
      for (const listener of this.quoteResyncListeners) {
        try {
          listener({
            reason: String(msg.reason || 'resync'),
            ...(accepted.length > 0 ? { quotes: accepted } : {}),
          });
        } catch {}
      }
      return;
    }

    if (msg.type === 'trade_event') {
      this.lastAccountStreamEventAtMs = Date.now();
      if (this.activeSession && !this.isFetchingLive && this.inFlightOrderCount === 0) {
        this.isFetchingLive = true;
        this.fetchLiveState(false)
          .catch(() => {})
          .finally(() => {
            this.isFetchingLive = false;
          });
      }
      return;
    }

    if (msg.type === 'account_state') {
      this.lastAccountStreamEventAtMs = Date.now();
      if (this.activeSession && this.inFlightOrderCount === 0) {
        this.applyLiveStatePayload(msg, this.liveStateEpoch, Date.now());
      }
      return;
    }
  }

  private applyLiveStatePayload(
    data: any,
    reqEpoch: number,
    startedAtMs: number
  ): {
    nextOpenTrades: JournalTrade[];
    newlyVerified: boolean;
  } {
    if (!this.activeSession || reqEpoch !== this.liveStateEpoch) {
      return { nextOpenTrades: this.latestOpenTrades, newlyVerified: false };
    }

    let stateChanged = false;
    let newlyVerified = false;
    const liveOpenCount =
      data.openTradesOk !== false && Array.isArray(data.openTrades)
        ? data.openTrades.length
        : this.latestOpenTrades.length;

    let shouldProbeAccess = false;
    if (data.summary && !this.isSuspiciousZeroSummary(data.summary, liveOpenCount)) {
      const nextName = data.summary.accountName || this.activeSession.accountName;
      const nextCompany = data.summary.companyName || this.activeSession.companyName;
      const nextMode = data.summary.tradeMode || this.activeSession.tradeMode;
      const nextVerified = Boolean(data.tradingAccessVerified) || this.activeSession.tradingAccessVerified;
      const explicitInvestor =
        typeof data.summary.isInvestor === 'boolean'
          ? data.summary.isInvestor
          : typeof data.isInvestor === 'boolean'
            ? data.isInvestor
            : undefined;
      const nextInvestor =
        typeof explicitInvestor === 'boolean'
          ? explicitInvestor
          : this.activeSession.tradingAccessVerified
            ? this.activeSession.isInvestor
            : undefined;

      if (typeof nextInvestor === 'boolean') {
        data.summary.isInvestor = nextInvestor;
        this.updateSavedAccountAccess(this.activeSession.platform, this.activeSession.accountNumber, nextInvestor);
      } else if (data.summary.isInvestor !== undefined) {
        delete data.summary.isInvestor;
      }

      if (!this.areSummariesEqual(this.latestSummary, data.summary)) {
        this.latestSummary = data.summary;
        stateChanged = true;
      }
      if (this.verifiedSummaryAccount !== this.activeSession.accountNumber) {
        this.verifiedSummaryAccount = this.activeSession.accountNumber;
        newlyVerified = true;
      }

      if (
        (nextName && nextName !== this.activeSession.accountName) ||
        (nextCompany && nextCompany !== this.activeSession.companyName) ||
        (nextMode && nextMode !== this.activeSession.tradeMode) ||
        nextInvestor !== this.activeSession.isInvestor ||
        nextVerified !== this.activeSession.tradingAccessVerified
      ) {
        const nextSession: JournalAccountSession = {
          ...this.activeSession,
          ...(nextName ? { accountName: nextName } : {}),
          ...(nextCompany ? { companyName: nextCompany } : {}),
          ...(nextMode ? { tradeMode: nextMode } : {}),
          ...(nextVerified ? { tradingAccessVerified: true } : {}),
        };
        if (typeof nextInvestor === 'boolean') {
          nextSession.isInvestor = nextInvestor;
        } else {
          delete nextSession.isInvestor;
        }
        this.activeSession = nextSession;
        this.saveSession(this.activeSession);
        stateChanged = true;
      }
      this.saveSummaryToCache(this.latestSummary || data.summary, this.activeSession.accountNumber, this.activeSession.platform);
      if (!nextVerified && !this.activeSession.tradingAccessVerified) {
        shouldProbeAccess = true;
      }
    }
    if (shouldProbeAccess) {
      this.probeTradingAccess(false).catch(() => {});
    }

    let nextOpenTrades = this.latestOpenTrades;
    if (data.openTradesOk !== false && Array.isArray(data.openTrades)) {
      const nowMs = Date.now();
      let freshOpenTrades: JournalTrade[] = [...data.openTrades];
      let freshPendingOrders: JournalPendingOrder[] = Array.isArray(data.pendingOrders)
        ? [...data.pendingOrders]
        : [];

      for (const [key, op] of Array.from(this.recentOptimisticOps.entries())) {
        const isInFlightTemp = key.startsWith('opt_') && this.pendingTempTicketResolvers.has(key);
        if (!isInFlightTemp && nowMs - op.at > 4000) {
          this.recentOptimisticOps.delete(key);
          continue;
        }
        if (op.action === 'remove') {
          freshOpenTrades = freshOpenTrades.filter((t) => String(t.ticket) !== key);
          freshPendingOrders = freshPendingOrders.filter((p) => String(p.ticket) !== key);
        } else if (op.action === 'modify') {
          freshOpenTrades = freshOpenTrades.map((t) => {
            if (String(t.ticket) !== key) return t;
            if (typeof op.lots === 'number' && op.lots > 0 && Math.abs(t.lots - op.lots) < 0.0001) {
              this.recentOptimisticOps.delete(key);
            }
            return {
              ...t,
              ...(op.stopLoss !== undefined ? { stopLoss: op.stopLoss } : {}),
              ...(op.takeProfit !== undefined ? { takeProfit: op.takeProfit } : {}),
              ...(typeof op.lots === 'number' && op.lots > 0 ? { lots: op.lots } : {}),
            };
          });
          freshPendingOrders = freshPendingOrders.map((p) =>
            String(p.ticket) === key
              ? {
                  ...p,
                  ...(op.stopLoss !== undefined ? { stopLoss: op.stopLoss } : {}),
                  ...(op.takeProfit !== undefined ? { takeProfit: op.takeProfit } : {}),
                  ...(typeof op.openPrice === 'number' && op.openPrice > 0
                    ? { openPrice: op.openPrice }
                    : {}),
                }
              : p
          );
        } else if (op.action === 'add') {
          if (op.trade) {
            const exists = freshOpenTrades.some((t) => String(t.ticket) === key);
            if (exists) {
              this.recentOptimisticOps.delete(key);
            } else {
              freshOpenTrades = [op.trade, ...freshOpenTrades];
            }
          }
          if (op.pending) {
            const exists = freshPendingOrders.some((p) => String(p.ticket) === key);
            if (exists) {
              this.recentOptimisticOps.delete(key);
            } else {
              freshPendingOrders = [op.pending, ...freshPendingOrders];
            }
          }
        }
      }

      const refSummary = data.summary || this.latestSummary;
      const summaryShowsOpenExposure =
        Boolean(refSummary) &&
        ((typeof refSummary?.margin === 'number' && refSummary.margin > 0.01) ||
          (typeof refSummary?.profit === 'number' && Math.abs(refSummary.profit) >= 0.01) ||
          (typeof refSummary?.equity === 'number' &&
            typeof refSummary?.balance === 'number' &&
            Math.abs(refSummary.equity - refSummary.balance) >= 0.05));
      const hasOptimisticRemove = Array.from(this.recentOptimisticOps.values()).some(
        (op) => op.action === 'remove'
      );
      const isInconsistentEmptySnapshot =
        freshOpenTrades.length === 0 && summaryShowsOpenExposure && !hasOptimisticRemove;

      if (!isInconsistentEmptySnapshot) {
        if (!this.areOpenTradesEqual(this.latestOpenTrades, freshOpenTrades)) {
          this.latestOpenTrades = freshOpenTrades;
          stateChanged = true;
        }
        if (!this.arePendingOrdersEqual(this.latestPendingOrders, freshPendingOrders)) {
          this.latestPendingOrders = freshPendingOrders;
          stateChanged = true;
        }
        this.latestOpenTradesAccount = this.activeSession.accountNumber;
        this.latestOpenTradesPlatform = this.activeSession.platform;
        if (this.verifiedOpenTradesAccount !== this.activeSession.accountNumber) {
          this.verifiedOpenTradesAccount = this.activeSession.accountNumber;
          newlyVerified = true;
        }
      }
      nextOpenTrades = this.latestOpenTrades;
    }

    const isTradeCountChanged =
      this.previousOpenTradesCount >= 0 && this.previousOpenTradesCount !== nextOpenTrades.length;
    this.previousOpenTradesCount = nextOpenTrades.length;

    const latencyMs = typeof data.serverTimeMs === 'number' && data.serverTimeMs > 0
      ? Math.max(1, Math.round(Math.abs(Date.now() - data.serverTimeMs)))
      : Math.max(12, Math.round(Date.now() - startedAtMs));
    this.streamLatencyMs = latencyMs;
    this.emitStreamStatus('connected', this.streamLatencyMs);

    if (stateChanged || isTradeCountChanged || newlyVerified) {
      const summaryToEmit = this.latestSummary || data.summary || null;
      for (const listener of this.liveListeners) {
        try {
          listener(summaryToEmit, nextOpenTrades, isTradeCountChanged);
        } catch {}
      }
      this.emitStateChange();
    }

    return { nextOpenTrades, newlyVerified };
  }

  private emitStreamStatus(status: 'connected' | 'reconnecting' | 'disconnected', latencyMs?: number): void {
    this.isStreamConnected = status === 'connected';
    for (const listener of this.statusListeners) {
      try {
        listener(status, latencyMs || this.streamLatencyMs);
      } catch {}
    }
  }

  public onLiveStream(listener: JournalLiveStreamListener): () => void {
    this.liveListeners.add(listener);
    // Push latest verified live data immediately upon subscription (never leak unverified storage cache)
    if (this.hasVerifiedSummary() || this.hasVerifiedOpenTrades()) {
      try {
        listener(
          this.hasVerifiedSummary() ? this.latestSummary : null,
          this.hasVerifiedOpenTrades() ? this.latestOpenTrades : [],
          false
        );
      } catch {}
    }
    return () => this.liveListeners.delete(listener);
  }

  public onStreamStatus(listener: JournalStreamStatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.isStreamConnected ? 'connected' : 'disconnected', this.streamLatencyMs);
    return () => this.statusListeners.delete(listener);
  }

  public getStreamStatus(): { connected: boolean; latencyMs: number } {
    return {
      connected: this.isStreamConnected,
      latencyMs: this.streamLatencyMs,
    };
  }

  // =========================================================================
  // CACHE & STORAGE MANAGEMENT
  // =========================================================================

  public getSavedAccounts(): SavedJournalAccount[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED_ACCOUNTS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && item.accountNumber && item.platform && item.host)
        .sort((a, b) => (b.lastConnectedAt || 0) - (a.lastConnectedAt || 0));
    } catch {
      return [];
    }
  }

  public saveAccountToLocal(account: SavedJournalAccount): void {
    if (typeof window === 'undefined') return;
    try {
      const list = this.getSavedAccounts();
      const id = `${account.platform}_${String(account.accountNumber).trim()}`;
      const existingIdx = list.findIndex(
        (item) => item.id === id || (item.platform === account.platform && String(item.accountNumber).trim() === String(account.accountNumber).trim())
      );

      let merged: SavedJournalAccount = {
        ...account,
        id,
        ...(typeof account.isInvestor === 'boolean' ? { isInvestor: account.isInvestor } : {}),
      };
      if (existingIdx >= 0) {
        const prev = list[existingIdx];
        const nextInvestor =
          typeof account.isInvestor === 'boolean'
            ? account.isInvestor
            : prev.isInvestor === false
              ? false
              : undefined;
        merged = {
          ...prev,
          ...account,
          id,
          lastBalance: account.lastBalance ?? prev.lastBalance,
          lastEquity: account.lastEquity ?? prev.lastEquity,
          lastCurrency: account.lastCurrency ?? prev.lastCurrency,
          isInvestor: nextInvestor,
        };
        list.splice(existingIdx, 1);
      }

      list.unshift(merged);
      localStorage.setItem(STORAGE_KEY_SAVED_ACCOUNTS, JSON.stringify(list));
    } catch {}
  }

  public removeSavedAccount(platform: MetaTraderPlatform, accountNumber: string): void {
    if (typeof window === 'undefined') return;
    const cleanAcc = String(accountNumber || '').trim();
    const id = `${platform}_${cleanAcc}`;
    try {
      const list = this.getSavedAccounts().filter(
        (item) => item.id !== id && !(item.platform === platform && String(item.accountNumber).trim() === cleanAcc)
      );
      localStorage.setItem(STORAGE_KEY_SAVED_ACCOUNTS, JSON.stringify(list));
      localStorage.removeItem(`${STORAGE_KEY_CACHE_SUMMARY}_${cleanAcc}`);
      sessionStorage.removeItem(`${STORAGE_KEY_CACHE_SUMMARY}_${cleanAcc}`);
      localStorage.removeItem(`${STORAGE_KEY_CACHE_TRADES}_${cleanAcc}`);
      sessionStorage.removeItem(`${STORAGE_KEY_CACHE_TRADES}_${cleanAcc}`);
    } catch {}
  }

  private updateSavedAccountSnapshot(
    platform: MetaTraderPlatform,
    accountNumber: string,
    summary: JournalAccountSummary
  ): void {
    if (typeof window === 'undefined') return;
    const cleanAcc = String(accountNumber || '').trim();
    const id = `${platform}_${cleanAcc}`;
    try {
      const list = this.getSavedAccounts();
      const idx = list.findIndex(
        (item) => item.id === id || (item.platform === platform && String(item.accountNumber).trim() === cleanAcc)
      );
      if (idx >= 0) {
        list[idx] = {
          ...list[idx],
          lastBalance: summary.balance,
          lastEquity: summary.equity,
          lastCurrency: summary.currency,
          ...(summary.accountName ? { accountName: summary.accountName } : {}),
          ...(summary.tradeMode ? { tradeMode: summary.tradeMode } : {}),
          ...(typeof summary.isInvestor === 'boolean' ? { isInvestor: summary.isInvestor } : {}),
        };
        localStorage.setItem(STORAGE_KEY_SAVED_ACCOUNTS, JSON.stringify(list));
      }
    } catch {}
  }

  private updateSavedAccountAccess(
    platform: MetaTraderPlatform,
    accountNumber: string,
    isInvestor: boolean
  ): void {
    if (typeof window === 'undefined') return;
    const cleanAcc = String(accountNumber || '').trim();
    const id = `${platform}_${cleanAcc}`;
    try {
      const list = this.getSavedAccounts();
      const idx = list.findIndex(
        (item) => item.id === id || (item.platform === platform && String(item.accountNumber).trim() === cleanAcc)
      );
      if (idx >= 0 && list[idx].isInvestor !== isInvestor) {
        list[idx] = { ...list[idx], isInvestor };
        localStorage.setItem(STORAGE_KEY_SAVED_ACCOUNTS, JSON.stringify(list));
      }
    } catch {}
  }

  private markSessionInvestorReadOnly(): void {
    if (!this.activeSession) return;
    const changed = this.activeSession.isInvestor !== true || !this.activeSession.tradingAccessVerified;
    this.activeSession = {
      ...this.activeSession,
      isInvestor: true,
      tradingAccessVerified: true,
    };
    if (this.latestSummary && this.latestSummary.isInvestor !== true) {
      this.latestSummary = { ...this.latestSummary, isInvestor: true };
      this.saveSummaryToCache(this.latestSummary, this.activeSession.accountNumber, this.activeSession.platform);
    }
    this.updateSavedAccountAccess(this.activeSession.platform, this.activeSession.accountNumber, true);
    if (changed) {
      this.saveSession(this.activeSession);
    }
  }

  private markSessionTradingConfirmed(): void {
    if (!this.activeSession) return;
    const changed = this.activeSession.isInvestor !== false || !this.activeSession.tradingAccessVerified;
    this.activeSession = {
      ...this.activeSession,
      isInvestor: false,
      tradingAccessVerified: true,
    };
    if (this.latestSummary && this.latestSummary.isInvestor !== false) {
      this.latestSummary = { ...this.latestSummary, isInvestor: false };
      this.saveSummaryToCache(this.latestSummary, this.activeSession.accountNumber, this.activeSession.platform);
    }
    this.updateSavedAccountAccess(this.activeSession.platform, this.activeSession.accountNumber, false);
    if (changed) {
      this.saveSession(this.activeSession);
    }
  }

  public clearSession(): void {
    this.stopLiveStream();
    this.activeSession = null;
    this.savedCredentials = null;
    this.latestSummary = null;
    this.latestOpenTrades = [];
    this.latestOpenTradesAccount = '';
    this.latestOpenTradesPlatform = '';
    this.latestPendingOrders = [];
    this.latestClosedTrades = [];
    this.latestClosedTradesAccount = '';
    this.latestClosedTradesPlatform = '';
    this.brokerSymbols = [];
    this.brokerSymbolsAccount = '';
    clearActiveBrokerSymbolSpecs();
    this.liveQuotes = {};
    this.verifiedSummaryAccount = '';
    this.verifiedOrdersAccount = '';
    this.verifiedOpenTradesAccount = '';
    this.verifiedSymbolsAccount = '';

    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(STORAGE_KEY_SESSION);
        localStorage.removeItem(STORAGE_KEY_SESSION);
        sessionStorage.removeItem(STORAGE_KEY_AUTH);
        localStorage.removeItem(STORAGE_KEY_AUTH);
        sessionStorage.removeItem(STORAGE_KEY_CACHE_SUMMARY);
        localStorage.removeItem(STORAGE_KEY_CACHE_SUMMARY);
        sessionStorage.removeItem(STORAGE_KEY_CACHE_TRADES);
        localStorage.removeItem(STORAGE_KEY_CACHE_TRADES);
      } catch {}
    }
    this.emitStateChange();
  }

  public clearAllCache(): void {
    this.latestSummary = null;
    this.latestOpenTrades = [];
    this.latestOpenTradesAccount = '';
    this.latestOpenTradesPlatform = '';
    this.latestPendingOrders = [];
    this.latestClosedTrades = [];
    this.latestClosedTradesAccount = '';
    this.latestClosedTradesPlatform = '';
    this.brokerSymbols = [];
    this.brokerSymbolsAccount = '';
    clearActiveBrokerSymbolSpecs();
    this.liveQuotes = {};
    this.verifiedSummaryAccount = '';
    this.verifiedOrdersAccount = '';
    this.verifiedOpenTradesAccount = '';
    this.verifiedSymbolsAccount = '';
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.removeItem(STORAGE_KEY_CACHE_SUMMARY);
      sessionStorage.removeItem(STORAGE_KEY_CACHE_TRADES);
      localStorage.removeItem(STORAGE_KEY_CACHE_SUMMARY);
      localStorage.removeItem(STORAGE_KEY_CACHE_TRADES);
    } catch {}
    this.emitStateChange();
  }

  private areSummariesEqual(a: JournalAccountSummary | null, b: JournalAccountSummary | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
      a.balance === b.balance &&
      a.equity === b.equity &&
      a.margin === b.margin &&
      a.freeMargin === b.freeMargin &&
      a.profit === b.profit &&
      a.currency === b.currency &&
      a.leverage === b.leverage &&
      a.isInvestor === b.isInvestor &&
      a.accountName === b.accountName &&
      a.tradeMode === b.tradeMode
    );
  }

  private areOpenTradesEqual(a: JournalTrade[], b: JournalTrade[]): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      if (
        x.ticket !== y.ticket ||
        x.positionTicket !== y.positionTicket ||
        x.orderTicket !== y.orderTicket ||
        x.symbol !== y.symbol ||
        x.type !== y.type ||
        x.lots !== y.lots ||
        x.openPrice !== y.openPrice ||
        x.currentPrice !== y.currentPrice ||
        x.closePrice !== y.closePrice ||
        x.stopLoss !== y.stopLoss ||
        x.takeProfit !== y.takeProfit ||
        x.netProfit !== y.netProfit ||
        x.commission !== y.commission ||
        x.swap !== y.swap
      ) {
        return false;
      }
    }
    return true;
  }

  private arePendingOrdersEqual(a: JournalPendingOrder[], b: JournalPendingOrder[]): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      if (
        x.ticket !== y.ticket ||
        x.symbol !== y.symbol ||
        x.orderType !== y.orderType ||
        x.lots !== y.lots ||
        x.openPrice !== y.openPrice ||
        x.stopLoss !== y.stopLoss ||
        x.takeProfit !== y.takeProfit
      ) {
        return false;
      }
    }
    return true;
  }

  private areClosedTradesEqual(a: JournalTrade[], b: JournalTrade[]): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    if (a.length === 0) return true;
    const firstSame = a[0]?.ticket === b[0]?.ticket && a[0]?.netProfit === b[0]?.netProfit;
    const lastIdx = a.length - 1;
    const lastSame = a[lastIdx]?.ticket === b[lastIdx]?.ticket && a[lastIdx]?.netProfit === b[lastIdx]?.netProfit;
    if (!firstSame || !lastSame) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].ticket !== b[i].ticket || a[i].netProfit !== b[i].netProfit) {
        return false;
      }
    }
    return true;
  }

  private saveSummaryToCache(
    summary: JournalAccountSummary,
    accountNumber?: string,
    platform?: MetaTraderPlatform
  ): void {
    if (typeof window === 'undefined') return;
    const acc = String(accountNumber || this.activeSession?.accountNumber || '');
    if (!acc) return;
    const plat = platform || this.activeSession?.platform || 'mt5';
    const cacheKey = `${plat}_${acc}_${summary.balance}_${summary.currency || ''}_${summary.tradeMode || ''}`;
    const now = Date.now();
    if (cacheKey === this.lastSummaryCacheKey && now - this.lastSummaryCacheSavedAt < 15000) {
      return;
    }
    this.lastSummaryCacheKey = cacheKey;
    this.lastSummaryCacheSavedAt = now;
    const envelope: CachedSummaryEnvelope = {
      accountNumber: acc,
      platform: plat,
      summary,
      timestamp: now,
    };
    const runSummaryWrite = () => {
      try {
        const raw = JSON.stringify(envelope);
        sessionStorage.setItem(`${STORAGE_KEY_CACHE_SUMMARY}_${acc}`, raw);
        localStorage.setItem(`${STORAGE_KEY_CACHE_SUMMARY}_${acc}`, raw);
        sessionStorage.setItem(STORAGE_KEY_CACHE_SUMMARY, raw);
        localStorage.setItem(STORAGE_KEY_CACHE_SUMMARY, raw);
        this.updateSavedAccountSnapshot(plat, acc, summary);
      } catch {}
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as any).requestIdleCallback(runSummaryWrite, { timeout: 1500 });
    } else {
      setTimeout(runSummaryWrite, 0);
    }
  }

  private saveTradesCacheTimer: number | null = null;

  private saveTradesToCache(
    trades: JournalTrade[],
    openTrades: JournalTrade[],
    accountNumber?: string,
    platform?: MetaTraderPlatform
  ): void {
    const acc = String(accountNumber || this.activeSession?.accountNumber || '');
    if (!acc) return;
    const plat = platform || this.activeSession?.platform || 'mt5';
    this.latestClosedTrades = trades;
    this.latestClosedTradesAccount = acc;
    this.latestClosedTradesPlatform = plat;
    this.latestOpenTrades = openTrades;
    this.latestOpenTradesAccount = acc;
    this.latestOpenTradesPlatform = plat;

    if (typeof window === 'undefined') return;
    if (this.saveTradesCacheTimer !== null) {
      clearTimeout(this.saveTradesCacheTimer);
    }
    this.saveTradesCacheTimer = window.setTimeout(() => {
      this.saveTradesCacheTimer = null;
      const runFlush = () => {
        const curTrades = this.latestClosedTrades;
        const curOpen = this.latestOpenTrades;
        const envelope: CachedTradesEnvelope = {
          accountNumber: acc,
          platform: plat,
          trades: curTrades,
          openTrades: curOpen,
          timestamp: Date.now(),
        };
        try {
          // Remove redundant legacy general copies first to maximize available quota for large histories
          localStorage.removeItem(STORAGE_KEY_CACHE_TRADES);
          sessionStorage.removeItem(STORAGE_KEY_CACHE_TRADES);
          sessionStorage.removeItem(`${STORAGE_KEY_CACHE_TRADES}_${acc}`);

          const raw = JSON.stringify(envelope);
          localStorage.setItem(`${STORAGE_KEY_CACHE_TRADES}_${acc}`, raw);
        } catch {
          // Fallback: if full history exceeds browser storage quota (~5MB), cache openTrades + latest 1000 closed trades
          // while preserving 100% of trades in memory (`this.latestClosedTrades`)
          try {
            const trimmedRaw = JSON.stringify({
              ...envelope,
              trades: curTrades.slice(0, 1000),
            });
            localStorage.setItem(`${STORAGE_KEY_CACHE_TRADES}_${acc}`, trimmedRaw);
          } catch {}
        }
      };
      if ('requestIdleCallback' in window) {
        (window as any).requestIdleCallback(runFlush, { timeout: 2500 });
      } else {
        setTimeout(runFlush, 0);
      }
    }, 350);
  }

  public getCachedTrades(
    expectedAccountNumber?: string,
    expectedPlatform?: MetaTraderPlatform
  ): JournalTrade[] {
    const targetAccount = String(expectedAccountNumber || this.activeSession?.accountNumber || '');
    const targetPlatform = expectedPlatform || this.activeSession?.platform;
    if (!targetAccount) return [];

    if (
      this.latestClosedTradesAccount === targetAccount &&
      (!targetPlatform || !this.latestClosedTradesPlatform || this.latestClosedTradesPlatform === targetPlatform) &&
      this.latestClosedTrades.length > 0
    ) {
      return this.latestClosedTrades;
    }

    if (typeof window === 'undefined') return [];

    try {
      const specificRaw =
        localStorage.getItem(`${STORAGE_KEY_CACHE_TRADES}_${targetAccount}`) ||
        sessionStorage.getItem(`${STORAGE_KEY_CACHE_TRADES}_${targetAccount}`);
      if (specificRaw) {
        const parsed = JSON.parse(specificRaw);
        if (
          parsed &&
          String(parsed.accountNumber) === targetAccount &&
          (!targetPlatform || !parsed.platform || parsed.platform === targetPlatform) &&
          Array.isArray(parsed.trades)
        ) {
          return parsed.trades;
        }
      }

      const generalRaw =
        localStorage.getItem(STORAGE_KEY_CACHE_TRADES) ||
        sessionStorage.getItem(STORAGE_KEY_CACHE_TRADES);
      if (generalRaw) {
        const parsed = JSON.parse(generalRaw);
        if (
          parsed &&
          String(parsed.accountNumber) === targetAccount &&
          (!targetPlatform || !parsed.platform || parsed.platform === targetPlatform) &&
          Array.isArray(parsed.trades)
        ) {
          return parsed.trades;
        }
      }
    } catch {}
    return [];
  }

  public getCachedOpenTrades(
    expectedAccountNumber?: string,
    expectedPlatform?: MetaTraderPlatform
  ): JournalTrade[] {
    if (typeof window === 'undefined') return [];
    const targetAccount = String(expectedAccountNumber || this.activeSession?.accountNumber || '');
    const targetPlatform = expectedPlatform || this.activeSession?.platform;
    if (!targetAccount) return [];

    try {
      const specificRaw =
        sessionStorage.getItem(`${STORAGE_KEY_CACHE_TRADES}_${targetAccount}`) ||
        localStorage.getItem(`${STORAGE_KEY_CACHE_TRADES}_${targetAccount}`);
      if (specificRaw) {
        const parsed = JSON.parse(specificRaw);
        if (
          parsed &&
          String(parsed.accountNumber) === targetAccount &&
          (!targetPlatform || !parsed.platform || parsed.platform === targetPlatform) &&
          Array.isArray(parsed.openTrades)
        ) {
          return parsed.openTrades;
        }
      }

      const generalRaw =
        sessionStorage.getItem(STORAGE_KEY_CACHE_TRADES) ||
        localStorage.getItem(STORAGE_KEY_CACHE_TRADES);
      if (generalRaw) {
        const parsed = JSON.parse(generalRaw);
        if (
          parsed &&
          String(parsed.accountNumber) === targetAccount &&
          (!targetPlatform || !parsed.platform || parsed.platform === targetPlatform) &&
          Array.isArray(parsed.openTrades)
        ) {
          return parsed.openTrades;
        }
      }
    } catch {}
    return [];
  }

  public getCachedSummary(expectedAccountNumber?: string): JournalAccountSummary | null {
    if (typeof window === 'undefined') return null;
    const targetAccount = String(expectedAccountNumber || this.activeSession?.accountNumber || '');
    if (!targetAccount) return null;

    try {
      const specificRaw =
        sessionStorage.getItem(`${STORAGE_KEY_CACHE_SUMMARY}_${targetAccount}`) ||
        localStorage.getItem(`${STORAGE_KEY_CACHE_SUMMARY}_${targetAccount}`);
      if (specificRaw) {
        const parsed = JSON.parse(specificRaw);
        if (parsed && String(parsed.accountNumber) === targetAccount && parsed.summary) {
          return parsed.summary;
        }
      }

      const generalRaw =
        sessionStorage.getItem(STORAGE_KEY_CACHE_SUMMARY) ||
        localStorage.getItem(STORAGE_KEY_CACHE_SUMMARY);
      if (generalRaw) {
        const parsed = JSON.parse(generalRaw);
        if (parsed && String(parsed.accountNumber) === targetAccount && parsed.summary) {
          return parsed.summary;
        }
      }
    } catch {}
    return null;
  }

  private syncMtapiId(nextMtapiId?: string | null): void {
    const clean = typeof nextMtapiId === 'string' ? nextMtapiId.trim() : '';
    if (!clean || !this.activeSession) return;
    if (this.activeSession.mtapiId === clean) return;
    this.activeSession = {
      ...this.activeSession,
      mtapiId: clean,
    };
    this.saveSession(this.activeSession);
  }

  private syncMtapiIdFromResponse(res: Response, bodyMtapiId?: string | null): void {
    const headerId = res.headers?.get?.('x-journal-mtapi-id');
    this.syncMtapiId(bodyMtapiId || headerId);
  }

  private hydrateCredentialsForActiveSession(): ConnectParams | null {
    if (this.savedCredentials) return this.savedCredentials;
    if (!this.activeSession) return null;
    const savedList = this.getSavedAccounts();
    const accNum = String(this.activeSession.accountNumber || '').trim();
    const matched =
      savedList.find(
        (item) => item.platform === this.activeSession!.platform && String(item.accountNumber).trim() === accNum
      ) || savedList.find((item) => String(item.accountNumber).trim() === accNum);
    if (matched && matched.password && (matched.host || matched.serverName)) {
      this.savedCredentials = {
        platform: matched.platform,
        user: matched.accountNumber,
        password: matched.password,
        brokerName: matched.brokerName,
        serverName: matched.serverName,
        host: matched.host,
        port: matched.port || 443,
        accessList: matched.accessList || [],
      };
      return this.savedCredentials;
    }
    return null;
  }

  private isSuspiciousZeroSummary(
    nextSummary: JournalAccountSummary | null | undefined,
    openTradesCount: number = 0
  ): boolean {
    if (!nextSummary) return true;
    const nextBal = Number(nextSummary.balance || 0);
    const nextEq = Number(nextSummary.equity || 0);
    if (nextBal > 0 || nextEq > 0) return false;
    if (openTradesCount > 0) return true;
    if (this.latestSummary && Number(this.latestSummary.balance || 0) > 0) return true;
    const cached = this.activeSession ? this.getCachedSummary(this.activeSession.accountNumber) : null;
    if (cached && Number(cached.balance || 0) > 0) return true;
    return false;
  }

  private getEncodedAuthPayload(): string | undefined {
    const creds = this.hydrateCredentialsForActiveSession();
    if (!creds) return undefined;
    let payload = '';
    try {
      payload = JSON.stringify({
        accountNumber: String(creds.user),
        password: creds.password,
        host: creds.host,
        port: creds.port || 443,
        platform: creds.platform,
        brokerName: creds.brokerName || 'Broker',
        serverName: creds.serverName || creds.host,
        accessList: creds.accessList || [],
        provider: this.activeSession?.provider || 'mrpc',
        ...(this.activeSession?.mrpcRegion ? { mrpcRegion: this.activeSession.mrpcRegion } : {}),
        ...(typeof this.activeSession?.mrpcPingMs === 'number'
          ? { mrpcPingMs: this.activeSession.mrpcPingMs }
          : {}),
        ...(this.activeSession?.mtapiId ? { mtapiId: this.activeSession.mtapiId } : {}),
        ...(this.activeSession?.accountName ? { accountName: this.activeSession.accountName } : {}),
        ...(this.activeSession?.tradeMode ? { tradeMode: this.activeSession.tradeMode } : {}),
        ...(typeof this.activeSession?.isInvestor === 'boolean'
          ? { isInvestor: this.activeSession.isInvestor }
          : {}),
        ...(this.activeSession?.tradingAccessVerified ? { tradingAccessVerified: true } : {}),
      });
      return btoa(
        encodeURIComponent(payload).replace(/%([0-9A-F]{2})/g, (_, p1) =>
          String.fromCharCode(parseInt(p1, 16))
        )
      );
    } catch {
      try {
        return payload ? btoa(payload) : undefined;
      } catch {
        return undefined;
      }
    }
  }

  private getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const encoded = this.getEncodedAuthPayload();
    if (encoded) {
      headers['x-journal-session-auth'] = encoded;
    }
    return headers;
  }

  public async autoRenewSession(force: boolean = false): Promise<boolean> {
    if (this.isRenewing) return false;

    const now = Date.now();
    if (!force && now - this.lastRenewAttempt < 20000) {
      return false;
    }
    this.lastRenewAttempt = now;
    this.isRenewing = true;

    try {
      const bodyPayload = {
        sessionId: this.activeSession?.sessionId,
        ...(this.savedCredentials
          ? {
              user: this.savedCredentials.user,
              password: this.savedCredentials.password,
              host: this.savedCredentials.host,
              port: this.savedCredentials.port,
              platform: this.savedCredentials.platform,
              brokerName: this.savedCredentials.brokerName,
              serverName: this.savedCredentials.serverName,
              accessList: this.savedCredentials.accessList,
            }
          : {}),
      };

      const res = await fetch('/api/journal/renew', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify(bodyPayload),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.sessionId) {
        const nextMtapiId = data.mtapiId || res.headers?.get?.('x-journal-mtapi-id');
        if (this.activeSession) {
          this.activeSession = {
            ...this.activeSession,
            sessionId: data.sessionId,
            ...(nextMtapiId ? { mtapiId: String(nextMtapiId) } : {}),
            ...(data.provider ? { provider: data.provider } : {}),
            ...(data.mrpcRegion === 'sg' || data.mrpcRegion === 'de'
              ? { mrpcRegion: data.mrpcRegion }
              : {}),
            ...(typeof data.mrpcPingMs === 'number' ? { mrpcPingMs: data.mrpcPingMs } : {}),
            renewCount: (this.activeSession.renewCount || 0) + 1,
            lastRenewedAt: Date.now(),
          };
          this.saveSession(this.activeSession);
        }
        this.syncAggregatedQuoteSubscriptions();
        this.requestQuoteResync();
        this.isRenewing = false;
        return true;
      }

      if (this.savedCredentials) {
        const connectRes = await this.connectAccount(this.savedCredentials);
        this.isRenewing = false;
        return connectRes.success;
      }
    } catch {
    } finally {
      this.isRenewing = false;
    }

    return false;
  }

  public async syncAll(force: boolean = true): Promise<{
    success: boolean;
    summaryOk: boolean;
    ordersOk: boolean;
    openTradesOk: boolean;
    summary?: JournalAccountSummary;
    trades: JournalTrade[];
    openTrades: JournalTrade[];
    session?: JournalAccountSession;
    error?: string;
  }> {
    if (!this.activeSession) {
      if (this.savedCredentials) {
        const conn = await this.connectAccount(this.savedCredentials);
        if (!conn.success || !this.activeSession) {
          return {
            success: false,
            summaryOk: false,
            ordersOk: false,
            openTradesOk: false,
            trades: this.getCachedTrades(),
            openTrades: this.getCachedOpenTrades(),
            summary: this.getCachedSummary() || undefined,
            error: conn.error || 'Gagal menyambungkan kembali ke akun MetaTrader.',
          };
        }
      } else {
        return {
          success: false,
          summaryOk: false,
          ordersOk: false,
          openTradesOk: false,
          trades: [],
          openTrades: [],
          error: 'Belum ada akun MetaTrader yang terhubung.',
        };
      }
    }

    try {
      const [liveRes, ordersRes] = await Promise.all([
        this.fetchLiveState(force),
        this.fetchOrders(undefined, undefined, force),
      ]);

      const summaryFallbackRes = liveRes.summary ? null : await this.fetchAccountSummary(force);
      const summaryOk = Boolean(
        liveRes.summary || (summaryFallbackRes && !summaryFallbackRes.fromCache && !summaryFallbackRes.error && summaryFallbackRes.summary)
      );
      const ordersOk = !ordersRes.error && !ordersRes.fromCache;
      const openTradesOk = Boolean(!liveRes.error && Array.isArray(liveRes.openTrades)) || ordersOk;

      const freshSummary =
        liveRes.summary ||
        (summaryFallbackRes && !summaryFallbackRes.fromCache ? summaryFallbackRes.summary : undefined) ||
        this.latestSummary ||
        undefined;
      const freshOpenTrades =
        (!liveRes.error && Array.isArray(liveRes.openTrades) ? liveRes.openTrades : undefined) ||
        (!ordersRes.error && !ordersRes.fromCache ? ordersRes.openTrades : undefined) ||
        this.latestOpenTrades;
      const freshClosedTrades =
        ordersOk ? ordersRes.trades : this.latestClosedTrades;

      return {
        success: summaryOk && ordersOk,
        summaryOk,
        ordersOk,
        openTradesOk,
        summary: freshSummary,
        trades: freshClosedTrades,
        openTrades: freshOpenTrades,
        session: this.activeSession,
        error: ordersRes.error || (!summaryOk ? summaryFallbackRes?.error || liveRes.error : undefined),
      };
    } catch (err: any) {
      return {
        success: false,
        summaryOk: false,
        ordersOk: false,
        openTradesOk: false,
        summary: this.latestSummary || undefined,
        trades: this.latestClosedTrades,
        openTrades: this.latestOpenTrades,
        error: err.message || 'Gagal sinkronisasi data dari MetaTrader',
      };
    }
  }

  public async searchBrokers(
    query: string,
    platform: MetaTraderPlatform
  ): Promise<{ results: JournalBrokerSearchResult[]; popularBrokers: string[] }> {
    const trimmed = (query || '').trim();
    if (!trimmed) {
      return { results: [], popularBrokers: [] };
    }
    try {
      const url = `/api/journal/search-brokers?platform=${platform}&query=${encodeURIComponent(trimmed)}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Gagal mencari broker (${res.status})`);
      }
      const data = await res.json();
      return {
        results: Array.isArray(data.results) ? data.results : [],
        popularBrokers: Array.isArray(data.popularBrokers) ? data.popularBrokers : [],
      };
    } catch {
      return { results: [], popularBrokers: [] };
    }
  }

  public async connectAccount(params: ConnectParams): Promise<{
    success: boolean;
    session?: JournalAccountSession;
    error?: string;
  }> {
    const cleanUser = String(params.user || '').trim();
    const previousSessionId = this.activeSession?.sessionId;
    const isSwitchingAccount =
      !!this.activeSession && String(this.activeSession.accountNumber || '').trim() !== cleanUser;

    if (isSwitchingAccount) {
      this.clearAllCache();
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 52000);

    try {
      const res = await fetch('/api/journal/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...params,
          user: cleanUser,
          previousSessionId,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const rawText = await res.text();
      let data: any = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }

      if (!res.ok || !data.success) {
        let errMsg = data?.error;
        if (!errMsg) {
          if (res.status === 502 || res.status === 504 || res.status === 408) {
            errMsg = 'Koneksi ke server broker melebihi batas waktu (timeout). Silakan coba tekan Hubungkan kembali.';
          } else {
            errMsg = `Gagal menyambungkan akun MetaTrader (HTTP ${res.status}). Periksa server dan password investor Anda.`;
          }
        }
        return {
          success: false,
          error: errMsg,
        };
      }

      if (isSwitchingAccount) {
        this.clearSession();
      }

      const accNum = String(data.account.accountNumber || cleanUser).trim();

      const sessionObj: JournalAccountSession = {
        sessionId: data.sessionId,
        ...(data.mtapiId ? { mtapiId: String(data.mtapiId) } : {}),
        provider: data.provider || 'mrpc',
        ...(data.mrpcRegion === 'sg' || data.mrpcRegion === 'de' || data.account?.mrpcRegion === 'sg' || data.account?.mrpcRegion === 'de'
          ? { mrpcRegion: (data.mrpcRegion || data.account?.mrpcRegion) as 'sg' | 'de' }
          : {}),
        ...(typeof (data.mrpcPingMs ?? data.account?.mrpcPingMs) === 'number'
          ? { mrpcPingMs: Number(data.mrpcPingMs ?? data.account?.mrpcPingMs) }
          : {}),
        accountNumber: accNum,
        platform: data.account.platform,
        brokerName: data.account.brokerName,
        serverName: data.account.serverName,
        ...(data.account.accountName ? { accountName: data.account.accountName } : {}),
        ...(data.account.tradeMode ? { tradeMode: data.account.tradeMode } : {}),
        ...(typeof data.account.isInvestor === 'boolean' ? { isInvestor: data.account.isInvestor } : {}),
        tradingAccessVerified: Boolean(data.account.tradingAccessVerified),
        host: data.account.host,
        port: data.account.port,
        accessList: data.account.accessList || params.accessList || [],
        connectedAt: data.account.connectedAt || Date.now(),
        isAutoRenewActive: true,
        renewCount: 0,
      };

      const normalizedParams: ConnectParams = {
        ...params,
        user: accNum,
      };

      const rawCachedSummary = this.getCachedSummary(accNum);
      const cachedSummary =
        rawCachedSummary && !sessionObj.tradingAccessVerified && sessionObj.isInvestor !== true
          ? (() => {
              const copy = { ...rawCachedSummary };
              delete copy.isInvestor;
              return copy;
            })()
          : rawCachedSummary;

      // Reset verification flags so newly connected session loads authentic live data cleanly
      this.verifiedSummaryAccount = '';
      this.verifiedOrdersAccount = '';
      this.verifiedOpenTradesAccount = '';
      this.verifiedSymbolsAccount = '';
      const isSwitchingPlatform =
        !!this.activeSession && this.activeSession.platform !== data.account.platform;

      if (isSwitchingAccount || isSwitchingPlatform) {
        this.latestSummary = null;
        this.latestOpenTrades = [];
        this.latestOpenTradesAccount = '';
        this.latestOpenTradesPlatform = '';
        this.latestPendingOrders = [];
        this.latestClosedTrades = [];
        this.latestClosedTradesAccount = '';
        this.latestClosedTradesPlatform = '';
        this.brokerSymbols = [];
        this.brokerSymbolsAccount = '';
        clearActiveBrokerSymbolSpecs();
      } else if (!this.latestSummary && cachedSummary) {
        this.latestSummary = cachedSummary;
      }
      this.liveQuotes = {};
      this.probePromise = null;

      this.saveSession(sessionObj, normalizedParams);

      // Persist account profile locally for seamless 1-tap reconnect
      this.saveAccountToLocal({
        id: `${sessionObj.platform}_${accNum}`,
        platform: sessionObj.platform,
        accountNumber: accNum,
        password: params.password,
        brokerName: sessionObj.brokerName,
        serverName: sessionObj.serverName,
        host: sessionObj.host,
        port: sessionObj.port,
        accessList: sessionObj.accessList,
        lastConnectedAt: Date.now(),
        lastBalance: cachedSummary?.balance,
        lastEquity: cachedSummary?.equity,
        lastCurrency: cachedSummary?.currency,
        ...(typeof sessionObj.isInvestor === 'boolean' ? { isInvestor: sessionObj.isInvestor } : {}),
      });

      // Start the persistent stream pipeline automatically and pre-warm broker symbols
      this.startLiveStream();
      this.syncAggregatedQuoteSubscriptions();
      this.fetchBrokerSymbols(true).catch(() => {});
      if (!sessionObj.tradingAccessVerified) {
        this.probeTradingAccess(false).catch(() => {});
      }

      return { success: true, session: sessionObj };
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
      return {
        success: false,
        error: isTimeout
          ? 'Koneksi ke server broker melebihi batas waktu. Silakan coba tekan Hubungkan kembali.'
          : err.message || 'Terjadi kesalahan jaringan saat menghubungkan ke akun.',
      };
    }
  }

  public async checkStatus(): Promise<{ connected: boolean; error?: string }> {
    if (!this.activeSession) {
      return { connected: false };
    }

    try {
      const res = await fetch(
        `/api/journal/status?sessionId=${encodeURIComponent(this.activeSession.sessionId)}`,
        { headers: this.getAuthHeaders() }
      );
      if (res.status === 401) {
        const renewed = await this.autoRenewSession();
        if (renewed && this.activeSession) {
          return this.checkStatus();
        }
        return { connected: false, error: 'Sesi kedaluwarsa' };
      }
      const data = await res.json().catch(() => ({}));
      return { connected: !!data.connected };
    } catch (err: any) {
      return { connected: false, error: err.message };
    }
  }

  public async fetchAccountSummary(force: boolean = false): Promise<{
    summary?: JournalAccountSummary;
    fromCache?: boolean;
    error?: string;
  }> {
    if (!this.activeSession) {
      if (this.savedCredentials) {
        await this.connectAccount(this.savedCredentials);
      }
      if (!this.activeSession) {
        return { error: 'Belum ada akun MetaTrader yang terhubung.' };
      }
    }

    this.summaryFetchCount += 1;
    if (this.summaryFetchCount === 1) {
      this.emitStateChange();
    }

    try {
      const ts = Date.now();
      let res = await fetch(
        `/api/journal/account?sessionId=${encodeURIComponent(this.activeSession.sessionId)}&_t=${ts}`,
        {
          headers: {
            ...this.getAuthHeaders(),
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
          },
          cache: 'no-store',
        }
      );

      if (!res.ok || res.status === 401) {
        const renewed = await this.autoRenewSession(force);
        if (renewed && this.activeSession) {
          res = await fetch(
            `/api/journal/account?sessionId=${encodeURIComponent(this.activeSession.sessionId)}&_t=${Date.now()}`,
            {
              headers: {
                ...this.getAuthHeaders(),
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
              },
              cache: 'no-store',
            }
          );
        }
      }

      if (res.ok) {
        this.syncMtapiIdFromResponse(res);
        const data = await res.json().catch(() => null);
        if (data && data.success && data.summary) {
          const openCount = this.latestOpenTrades.length;
          if (this.isSuspiciousZeroSummary(data.summary, openCount)) {
            const fallbackSummary =
              (this.latestSummary && Number(this.latestSummary.balance || 0) > 0
                ? this.latestSummary
                : this.getCachedSummary(this.activeSession.accountNumber)) || data.summary;
            this.latestSummary = fallbackSummary;
            return { summary: fallbackSummary, fromCache: true };
          }
          this.latestSummary = data.summary;
          this.verifiedSummaryAccount = this.activeSession.accountNumber;
          const nextName = data.summary.accountName || data.accountName || this.activeSession.accountName;
          const nextCompany = data.summary.companyName || this.activeSession.companyName;
          const nextMode = data.summary.tradeMode || data.tradeMode || this.activeSession.tradeMode;
          const nextVerified = Boolean(data.tradingAccessVerified) || this.activeSession.tradingAccessVerified;
          const explicitInvestor =
            typeof data.summary.isInvestor === 'boolean'
              ? data.summary.isInvestor
              : typeof data.isInvestor === 'boolean'
                ? data.isInvestor
                : undefined;
          const nextInvestor =
            typeof explicitInvestor === 'boolean'
              ? explicitInvestor
              : this.activeSession.tradingAccessVerified
                ? this.activeSession.isInvestor
                : undefined;

          if (typeof nextInvestor === 'boolean') {
            data.summary.isInvestor = nextInvestor;
            this.latestSummary = { ...data.summary, isInvestor: nextInvestor };
            this.updateSavedAccountAccess(this.activeSession.platform, this.activeSession.accountNumber, nextInvestor);
          } else if (data.summary.isInvestor !== undefined) {
            const cleanSummary = { ...data.summary };
            delete cleanSummary.isInvestor;
            data.summary = cleanSummary;
            this.latestSummary = cleanSummary;
          }

          if (
            (nextName && nextName !== this.activeSession.accountName) ||
            (nextCompany && nextCompany !== this.activeSession.companyName) ||
            (nextMode && nextMode !== this.activeSession.tradeMode) ||
            nextInvestor !== this.activeSession.isInvestor ||
            nextVerified !== this.activeSession.tradingAccessVerified
          ) {
            const nextSession: JournalAccountSession = {
              ...this.activeSession,
              ...(nextName ? { accountName: nextName } : {}),
              ...(nextCompany ? { companyName: nextCompany } : {}),
              ...(nextMode ? { tradeMode: nextMode } : {}),
              ...(nextVerified ? { tradingAccessVerified: true } : {}),
            };
            if (typeof nextInvestor === 'boolean') {
              nextSession.isInvestor = nextInvestor;
            } else {
              delete nextSession.isInvestor;
            }
            this.activeSession = nextSession;
            this.saveSession(this.activeSession);
          }
          this.saveSummaryToCache(this.latestSummary || data.summary, this.activeSession.accountNumber, this.activeSession.platform);
          this.emitStateChange();
          if (!nextVerified && !this.activeSession.tradingAccessVerified) {
            this.probeTradingAccess(false).catch(() => {});
          }
          return { summary: this.latestSummary || data.summary, fromCache: false };
        }
      }

      const cached = this.getCachedSummary(this.activeSession.accountNumber);
      if (cached) {
        return {
          summary: cached,
          fromCache: true,
          error: 'Gagal memuat saldo akun terbaru dari MetaTrader',
        };
      }

      return { error: 'Gagal memuat saldo akun dari MetaTrader' };
    } catch {
      const cached = this.activeSession ? this.getCachedSummary(this.activeSession.accountNumber) : null;
      if (cached) {
        return {
          summary: cached,
          fromCache: true,
          error: 'Gagal terhubung ke server ringkasan akun',
        };
      }
      return { error: 'Gagal terhubung ke server ringkasan akun' };
    } finally {
      this.summaryFetchCount = Math.max(0, this.summaryFetchCount - 1);
      if (this.summaryFetchCount === 0) {
        this.emitStateChange();
      }
    }
  }

  public async fetchLiveState(force: boolean = false): Promise<{
    summary?: JournalAccountSummary;
    openTrades?: JournalTrade[];
    error?: string;
  }> {
    if (!this.activeSession) {
      if (this.savedCredentials) {
        await this.connectAccount(this.savedCredentials);
      }
      if (!this.activeSession) {
        return { error: 'Belum ada akun MetaTrader yang terhubung.' };
      }
    }

    const reqEpoch = this.liveStateEpoch;
    const targetAccount = String(this.activeSession.accountNumber || '').trim();
    const wasUnverifiedBefore =
      !this.hasVerifiedSummary(targetAccount) || !this.hasVerifiedOpenTrades(targetAccount);
    let newlyVerified = false;
    this.liveFetchCount += 1;
    if (this.liveFetchCount === 1 && (wasUnverifiedBefore || force)) {
      this.emitStateChange();
    }

    try {
      const ts = Date.now();
      let res = await fetch(
        `/api/journal/live?sessionId=${encodeURIComponent(this.activeSession.sessionId)}&_t=${ts}`,
        {
          headers: {
            ...this.getAuthHeaders(),
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
          },
          cache: 'no-store',
        }
      );

      if (!res.ok || res.status === 401) {
        const renewed = await this.autoRenewSession(force);
        if (renewed && this.activeSession) {
          res = await fetch(
            `/api/journal/live?sessionId=${encodeURIComponent(this.activeSession.sessionId)}&_t=${Date.now()}`,
            {
              headers: {
                ...this.getAuthHeaders(),
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
              },
              cache: 'no-store',
            }
          );
        }
      }

      if (res.ok) {
        this.syncMtapiIdFromResponse(res);
        const data = await res.json().catch(() => null);
        if (data && data.success) {
          // If an order was sent/modified/closed while this poll was in flight, discard stale snapshot
          if (reqEpoch !== this.liveStateEpoch) {
            return {
              summary: this.latestSummary || undefined,
              openTrades: this.latestOpenTrades,
            };
          }

          let stateChanged = false;
          const liveOpenCount =
            data.openTradesOk !== false && Array.isArray(data.openTrades)
              ? data.openTrades.length
              : this.latestOpenTrades.length;

          let shouldProbeAccess = false;
          if (data.summary && !this.isSuspiciousZeroSummary(data.summary, liveOpenCount)) {
            const nextName = data.summary.accountName || this.activeSession.accountName;
            const nextCompany = data.summary.companyName || this.activeSession.companyName;
            const nextMode = data.summary.tradeMode || this.activeSession.tradeMode;
            const nextVerified = Boolean(data.tradingAccessVerified) || this.activeSession.tradingAccessVerified;
            const explicitInvestor =
              typeof data.summary.isInvestor === 'boolean'
                ? data.summary.isInvestor
                : typeof data.isInvestor === 'boolean'
                  ? data.isInvestor
                  : undefined;
            const nextInvestor =
              typeof explicitInvestor === 'boolean'
                ? explicitInvestor
                : this.activeSession.tradingAccessVerified
                  ? this.activeSession.isInvestor
                  : undefined;

            if (typeof nextInvestor === 'boolean') {
              data.summary.isInvestor = nextInvestor;
              this.updateSavedAccountAccess(this.activeSession.platform, this.activeSession.accountNumber, nextInvestor);
            } else if (data.summary.isInvestor !== undefined) {
              delete data.summary.isInvestor;
            }

            if (!this.areSummariesEqual(this.latestSummary, data.summary)) {
              this.latestSummary = data.summary;
              stateChanged = true;
            }
            if (this.verifiedSummaryAccount !== this.activeSession.accountNumber) {
              this.verifiedSummaryAccount = this.activeSession.accountNumber;
              newlyVerified = true;
            }

            if (
              (nextName && nextName !== this.activeSession.accountName) ||
              (nextCompany && nextCompany !== this.activeSession.companyName) ||
              (nextMode && nextMode !== this.activeSession.tradeMode) ||
              nextInvestor !== this.activeSession.isInvestor ||
              nextVerified !== this.activeSession.tradingAccessVerified
            ) {
              const nextSession: JournalAccountSession = {
                ...this.activeSession,
                ...(nextName ? { accountName: nextName } : {}),
                ...(nextCompany ? { companyName: nextCompany } : {}),
                ...(nextMode ? { tradeMode: nextMode } : {}),
                ...(nextVerified ? { tradingAccessVerified: true } : {}),
              };
              if (typeof nextInvestor === 'boolean') {
                nextSession.isInvestor = nextInvestor;
              } else {
                delete nextSession.isInvestor;
              }
              this.activeSession = nextSession;
              this.saveSession(this.activeSession);
              stateChanged = true;
            }
            this.saveSummaryToCache(this.latestSummary || data.summary, this.activeSession.accountNumber, this.activeSession.platform);
            if (!nextVerified && !this.activeSession.tradingAccessVerified) {
              shouldProbeAccess = true;
            }
          }
          if (shouldProbeAccess) {
            this.probeTradingAccess(false).catch(() => {});
          }

          let nextOpenTrades = this.latestOpenTrades;
          if (data.openTradesOk !== false) {
            const nowMs = Date.now();
            let freshOpenTrades: JournalTrade[] = Array.isArray(data.openTrades) ? [...data.openTrades] : [];
            let freshPendingOrders: JournalPendingOrder[] = Array.isArray(data.pendingOrders) ? [...data.pendingOrders] : [];

            // Reconcile very recent (<4s) optimistic order mutations in case broker read replica lags by 1 poll
            for (const [key, op] of Array.from(this.recentOptimisticOps.entries())) {
              const isInFlightTemp = key.startsWith('opt_') && this.pendingTempTicketResolvers.has(key);
              if (!isInFlightTemp && nowMs - op.at > 4000) {
                this.recentOptimisticOps.delete(key);
                continue;
              }
              if (op.action === 'remove') {
                freshOpenTrades = freshOpenTrades.filter((t) => String(t.ticket) !== key);
                freshPendingOrders = freshPendingOrders.filter((p) => String(p.ticket) !== key);
              } else if (op.action === 'modify') {
                freshOpenTrades = freshOpenTrades.map((t) => {
                  if (String(t.ticket) !== key) return t;
                  if (typeof op.lots === 'number' && op.lots > 0 && Math.abs(t.lots - op.lots) < 0.0001) {
                    this.recentOptimisticOps.delete(key);
                  }
                  return {
                    ...t,
                    ...(op.stopLoss !== undefined ? { stopLoss: op.stopLoss } : {}),
                    ...(op.takeProfit !== undefined ? { takeProfit: op.takeProfit } : {}),
                    ...(typeof op.lots === 'number' && op.lots > 0 ? { lots: op.lots } : {}),
                  };
                });
                freshPendingOrders = freshPendingOrders.map((p) =>
                  String(p.ticket) === key
                    ? {
                        ...p,
                        ...(op.stopLoss !== undefined ? { stopLoss: op.stopLoss } : {}),
                        ...(op.takeProfit !== undefined ? { takeProfit: op.takeProfit } : {}),
                        ...(typeof op.openPrice === 'number' && op.openPrice > 0
                          ? { openPrice: op.openPrice }
                          : {}),
                      }
                    : p
                );
              } else if (op.action === 'add') {
                if (op.trade) {
                  const exists = freshOpenTrades.some((t) => String(t.ticket) === key);
                  if (exists) {
                    this.recentOptimisticOps.delete(key);
                  } else {
                    freshOpenTrades = [op.trade, ...freshOpenTrades];
                  }
                }
                if (op.pending) {
                  const exists = freshPendingOrders.some((p) => String(p.ticket) === key);
                  if (exists) {
                    this.recentOptimisticOps.delete(key);
                  } else {
                    freshPendingOrders = [op.pending, ...freshPendingOrders];
                  }
                }
              }
            }

            const refSummary = data.summary || this.latestSummary;
            const summaryShowsOpenExposure =
              Boolean(refSummary) &&
              ((typeof refSummary?.margin === 'number' && refSummary.margin > 0.01) ||
                (typeof refSummary?.profit === 'number' && Math.abs(refSummary.profit) >= 0.01) ||
                (typeof refSummary?.equity === 'number' &&
                  typeof refSummary?.balance === 'number' &&
                  Math.abs(refSummary.equity - refSummary.balance) >= 0.05));
            const hasOptimisticRemove = Array.from(this.recentOptimisticOps.values()).some(
              (op) => op.action === 'remove'
            );
            const isInconsistentEmptySnapshot =
              freshOpenTrades.length === 0 && summaryShowsOpenExposure && !hasOptimisticRemove;

            if (!isInconsistentEmptySnapshot) {
              if (!this.areOpenTradesEqual(this.latestOpenTrades, freshOpenTrades)) {
                this.latestOpenTrades = freshOpenTrades;
                stateChanged = true;
              }
              if (!this.arePendingOrdersEqual(this.latestPendingOrders, freshPendingOrders)) {
                this.latestPendingOrders = freshPendingOrders;
                stateChanged = true;
              }
              this.latestOpenTradesAccount = this.activeSession.accountNumber;
              this.latestOpenTradesPlatform = this.activeSession.platform;
              if (this.verifiedOpenTradesAccount !== this.activeSession.accountNumber) {
                this.verifiedOpenTradesAccount = this.activeSession.accountNumber;
                newlyVerified = true;
              }
            }
            nextOpenTrades = this.latestOpenTrades;
          }

          const isTradeCountChanged =
            this.previousOpenTradesCount >= 0 && this.previousOpenTradesCount !== nextOpenTrades.length;
          this.previousOpenTradesCount = nextOpenTrades.length;

          this.streamLatencyMs = Math.max(12, Math.round(Date.now() - ts));
          this.emitStreamStatus('connected', this.streamLatencyMs);

          // Notify live listeners whenever relevant state/count changed or verification completed
          if (stateChanged || isTradeCountChanged || newlyVerified) {
            const summaryToEmit = this.latestSummary || data.summary || null;
            for (const listener of this.liveListeners) {
              try {
                listener(summaryToEmit, nextOpenTrades, isTradeCountChanged);
              } catch {}
            }
            this.emitStateChange();
          }

          return {
            summary: data.summary || undefined,
            openTrades: nextOpenTrades,
          };
        }
      }
      return { error: 'Gagal memuat status live dari MetaTrader' };
    } catch {
      return { error: 'Terjadi gangguan jaringan saat memuat status live' };
    } finally {
      this.liveFetchCount = Math.max(0, this.liveFetchCount - 1);
      if (this.liveFetchCount === 0 && (wasUnverifiedBefore || newlyVerified || force)) {
        this.emitStateChange();
      }
    }
  }

  public async fetchOrders(
    from?: string,
    to?: string,
    force: boolean = false
  ): Promise<{
    trades: JournalTrade[];
    openTrades: JournalTrade[];
    fromCache?: boolean;
    error?: string;
  }> {
    if (!this.activeSession) {
      if (this.savedCredentials) {
        await this.connectAccount(this.savedCredentials);
      }
      if (!this.activeSession) {
        return { trades: [], openTrades: [], error: 'Belum ada akun yang terhubung.' };
      }
    }

    this.ordersFetchCount += 1;
    if (this.ordersFetchCount === 1) {
      this.emitStateChange();
    }

    try {
      const buildUrl = (sessId: string) => {
        let u = `/api/journal/orders?sessionId=${encodeURIComponent(sessId)}&_t=${Date.now()}`;
        if (from) u += `&from=${encodeURIComponent(from)}`;
        if (to) u += `&to=${encodeURIComponent(to)}`;
        return u;
      };

      let res = await fetch(buildUrl(this.activeSession.sessionId), {
        headers: {
          ...this.getAuthHeaders(),
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
        },
        cache: 'no-store',
      });

      if (!res.ok || res.status === 401) {
        const renewed = await this.autoRenewSession(force);
        if (renewed && this.activeSession) {
          res = await fetch(buildUrl(this.activeSession.sessionId), { headers: this.getAuthHeaders() });
        }
      }

      if (res.ok) {
        this.syncMtapiIdFromResponse(res);
        const data = await res.json().catch(() => null);
        if (data && data.success) {
          const freshTrades = Array.isArray(data.trades) ? data.trades : [];
          const hasOpenTradesPayload = data.openTradesOk !== false && Array.isArray(data.openTrades);
          const freshOpenTrades = hasOpenTradesPayload ? data.openTrades : this.latestOpenTrades;
          const freshPendingOrders =
            hasOpenTradesPayload && Array.isArray(data.pendingOrders)
              ? data.pendingOrders
              : this.latestPendingOrders;

          const refSummary = this.latestSummary;
          const summaryShowsOpenExposure =
            Boolean(refSummary) &&
            ((typeof refSummary?.margin === 'number' && refSummary.margin > 0.01) ||
              (typeof refSummary?.profit === 'number' && Math.abs(refSummary.profit) >= 0.01) ||
              (typeof refSummary?.equity === 'number' &&
                typeof refSummary?.balance === 'number' &&
                Math.abs(refSummary.equity - refSummary.balance) >= 0.05));
          const hasOptimisticRemove = Array.from(this.recentOptimisticOps.values()).some(
            (op) => op.action === 'remove'
          );
          const canApplyOpenTrades =
            hasOpenTradesPayload &&
            !(freshOpenTrades.length === 0 && summaryShowsOpenExposure && !hasOptimisticRemove);

          const openChanged =
            canApplyOpenTrades && !this.areOpenTradesEqual(this.latestOpenTrades, freshOpenTrades);
          const pendingChanged =
            canApplyOpenTrades && !this.arePendingOrdersEqual(this.latestPendingOrders, freshPendingOrders);
          const closedChanged =
            this.latestClosedTradesAccount !== this.activeSession.accountNumber ||
            !this.areClosedTradesEqual(this.latestClosedTrades, freshTrades);
          const wasOrdersVerified = this.verifiedOrdersAccount === this.activeSession.accountNumber;
          const wasOpenVerified = this.verifiedOpenTradesAccount === this.activeSession.accountNumber;

          if (openChanged) this.latestOpenTrades = freshOpenTrades;
          if (pendingChanged) this.latestPendingOrders = freshPendingOrders;
          if (closedChanged) this.latestClosedTrades = freshTrades;
          this.latestClosedTradesAccount = this.activeSession.accountNumber;
          this.latestClosedTradesPlatform = this.activeSession.platform;
          this.verifiedOrdersAccount = this.activeSession.accountNumber;
          if (canApplyOpenTrades) {
            this.latestOpenTradesAccount = this.activeSession.accountNumber;
            this.latestOpenTradesPlatform = this.activeSession.platform;
            this.verifiedOpenTradesAccount = this.activeSession.accountNumber;
          }

          if (closedChanged || openChanged) {
            this.saveTradesToCache(
              this.latestClosedTrades,
              this.latestOpenTrades,
              this.activeSession.accountNumber,
              this.activeSession.platform
            );
          }
          if (
            openChanged ||
            pendingChanged ||
            closedChanged ||
            !wasOrdersVerified ||
            (canApplyOpenTrades && !wasOpenVerified)
          ) {
            this.emitStateChange();
          }

          return {
            trades: this.latestClosedTrades,
            openTrades: this.latestOpenTrades,
            fromCache: false,
          };
        }
      }

      const cachedTrades = this.getCachedTrades(this.activeSession.accountNumber);
      const cachedOpenTrades = this.getCachedOpenTrades(this.activeSession.accountNumber);
      if (cachedTrades.length > 0 || cachedOpenTrades.length > 0) {
        return {
          trades: cachedTrades,
          openTrades: cachedOpenTrades,
          fromCache: true,
          error: 'Gagal memuat riwayat transaksi terbaru dari MetaTrader',
        };
      }

      return { trades: [], openTrades: [], error: 'Gagal memuat riwayat transaksi dari MetaTrader' };
    } catch {
      if (this.activeSession) {
        const cachedTrades = this.getCachedTrades(this.activeSession.accountNumber);
        const cachedOpenTrades = this.getCachedOpenTrades(this.activeSession.accountNumber);
        if (cachedTrades.length > 0 || cachedOpenTrades.length > 0) {
          return {
            trades: cachedTrades,
            openTrades: cachedOpenTrades,
            fromCache: true,
            error: 'Terjadi gangguan jaringan saat memuat riwayat transaksi',
          };
        }
      }
      return {
        trades: [],
        openTrades: [],
        error: 'Terjadi gangguan jaringan saat memuat riwayat transaksi',
      };
    } finally {
      this.ordersFetchCount = Math.max(0, this.ordersFetchCount - 1);
      if (this.ordersFetchCount === 0) {
        this.emitStateChange();
      }
    }
  }

  public async disconnectAccount(): Promise<void> {
    const currentSessionId = this.activeSession?.sessionId;
    const authH = this.getAuthHeaders();
    this.stopLiveStream();

    if (currentSessionId) {
      try {
        await fetch(`/api/journal/disconnect?sessionId=${encodeURIComponent(currentSessionId)}`, {
          method: 'POST',
          headers: authH,
          body: JSON.stringify({ sessionId: currentSessionId }),
        });
      } catch {}
    }
    this.clearSession();
    // Preserve the user's selected trading mode even after disconnecting MetaTrader
  }

  // =========================================================================
  // BROKER SYMBOLS, QUOTES, BARS & LIVE ORDER EXECUTION
  // =========================================================================

  public async fetchBrokerSymbols(force: boolean = false): Promise<JournalBrokerSymbol[]> {
    if (!this.activeSession) return [];
    if (
      !force &&
      this.brokerSymbols.length > 0 &&
      this.brokerSymbolsAccount === this.activeSession.accountNumber &&
      this.verifiedSymbolsAccount === this.activeSession.accountNumber
    ) {
      return this.brokerSymbols;
    }
    if (this.fetchSymbolsPromise) {
      return this.fetchSymbolsPromise;
    }

    const sessionAtStart = this.activeSession;
    this.symbolsFetchCount += 1;
    if (this.symbolsFetchCount === 1) {
      this.emitStateChange();
    }
    this.fetchSymbolsPromise = (async () => {
      try {
        const forceQs = force ? '&force=1' : '';
        const url = `/api/journal/symbols?sessionId=${encodeURIComponent(sessionAtStart.sessionId)}${forceQs}&_t=${Date.now()}`;
        let res = await fetch(url, { headers: this.getAuthHeaders(), cache: 'no-store' });
        if (res.status === 401) {
          const renewed = await this.autoRenewSession(true);
          if (renewed && this.activeSession) {
            res = await fetch(
              `/api/journal/symbols?sessionId=${encodeURIComponent(this.activeSession.sessionId)}${forceQs}&_t=${Date.now()}`,
              { headers: this.getAuthHeaders(), cache: 'no-store' }
            );
          }
        }
        if (!res.ok) return this.brokerSymbols;
        this.syncMtapiIdFromResponse(res);
        const data = await res.json().catch(() => null);
        if (data && data.success && Array.isArray(data.symbols) && data.symbols.length > 0) {
          const normalized = normalizeClientBrokerSymbols(data.symbols);
          this.brokerSymbols = normalized;
          this.brokerSymbolsAccount = this.activeSession?.accountNumber || sessionAtStart.accountNumber;
          this.verifiedSymbolsAccount = this.brokerSymbolsAccount;
          setActiveBrokerSymbolSpecs(normalized);
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(
                `${STORAGE_KEY_CACHE_SYMBOLS}_${String(this.brokerSymbolsAccount).trim()}`,
                JSON.stringify(normalized)
              );
            } catch {}
          }
          this.emitStateChange();
          return this.brokerSymbols;
        }
      } catch {
        // ignore network error
      }
      return this.brokerSymbols;
    })().finally(() => {
      this.fetchSymbolsPromise = null;
      this.symbolsFetchCount = Math.max(0, this.symbolsFetchCount - 1);
      if (this.symbolsFetchCount === 0) {
        this.emitStateChange();
      }
    });

    return this.fetchSymbolsPromise;
  }

  public async fetchQuotes(symbols: string[]): Promise<JournalQuote[]> {
    if (!this.activeSession || !symbols.length) return [];
    const unique = Array.from(new Set(symbols.map((s) => String(s || '').trim()).filter(Boolean)));
    if (unique.length === 0) return [];

    try {
      const qs = encodeURIComponent(unique.join(','));
      const url = `/api/journal/quotes?sessionId=${encodeURIComponent(this.activeSession.sessionId)}&symbols=${qs}&_t=${Date.now()}`;
      let res = await fetch(url, { headers: this.getAuthHeaders(), cache: 'no-store' });
      if (res.status === 401) {
        const renewed = await this.autoRenewSession(false);
        if (renewed && this.activeSession) {
          res = await fetch(
            `/api/journal/quotes?sessionId=${encodeURIComponent(this.activeSession.sessionId)}&symbols=${qs}&_t=${Date.now()}`,
            { headers: this.getAuthHeaders(), cache: 'no-store' }
          );
        }
      }
      if (!res.ok) return [];
      this.syncMtapiIdFromResponse(res);
      const data = await res.json().catch(() => null);
      if (data && data.success && Array.isArray(data.quotes)) {
        for (const q of data.quotes as JournalQuote[]) {
          if (q && q.symbol) {
            this.liveQuotes[q.symbol] = q;
          }
        }
        this.emitStateChange();
        return data.quotes as JournalQuote[];
      }
    } catch {
      // ignore
    }
    return [];
  }

  private inflightBrokerBars = new Map<string, Promise<Candle[]>>();

  public async fetchBrokerBars(
    symbol: string,
    timeframeSec: number,
    count: number = 350,
    beforeEpoch?: number
  ): Promise<Candle[]> {
    if (!this.activeSession || !symbol) return [];
    const sessId = this.activeSession.sessionId;
    const endKey = beforeEpoch && beforeEpoch > 0 ? Math.floor(beforeEpoch) : 'latest';
    const dedupeKey = `${sessId}|${symbol.toUpperCase()}|${Math.round(timeframeSec)}|${Math.round(count)}|${endKey}`;
    const existing = this.inflightBrokerBars.get(dedupeKey);
    if (existing) return existing;

    const buildUrl = (activeSessId: string) => {
      const endQuery =
        beforeEpoch && beforeEpoch > 0 ? `&end=${Math.floor(beforeEpoch)}` : '';
      return `/api/journal/bars?sessionId=${encodeURIComponent(activeSessId)}&symbol=${encodeURIComponent(symbol)}&timeframe=${Math.round(timeframeSec)}&count=${Math.round(count)}${endQuery}&_t=${Date.now()}`;
    };

    const reqPromise = (async (): Promise<Candle[]> => {
      try {
        let res = await fetch(buildUrl(sessId), {
          headers: this.getAuthHeaders(),
          cache: 'no-store',
          signal: AbortSignal.timeout(12000),
        });
        if (res.status === 401) {
          const renewed = await this.autoRenewSession(false);
          if (renewed && this.activeSession) {
            res = await fetch(buildUrl(this.activeSession.sessionId), {
              headers: this.getAuthHeaders(),
              cache: 'no-store',
              signal: AbortSignal.timeout(12000),
            });
          }
        }
        if (!res.ok) return [];
        this.syncMtapiIdFromResponse(res);
        const data = await res.json().catch(() => null);
        if (data && data.success) {
          const list = Array.isArray(data.candles) ? data.candles : Array.isArray(data.bars) ? data.bars : null;
          if (list) return list as Candle[];
        }
      } catch {
        // ignore
      } finally {
        this.inflightBrokerBars.delete(dedupeKey);
      }
      return [];
    })();

    this.inflightBrokerBars.set(dedupeKey, reqPromise);
    return reqPromise;
  }

  public async sendOrder(params: {
    symbol: string;
    operation: 'BUY' | 'SELL' | 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP';
    volume: number;
    price?: number | null;
    marketPriceHint?: number | null;
    stopLoss?: number | null;
    takeProfit?: number | null;
    slippage?: number;
    comment?: string;
  }): Promise<JournalOrderActionResult> {
    if (!this.activeSession) {
      return { success: false, error: 'Akun MetaTrader belum terhubung.' };
    }

    const isMarketOp = params.operation === 'BUY' || params.operation === 'SELL';
    const tempKey = `opt_${Date.now()}_${++this.optimisticSeq}`;
    const optimisticPx =
      typeof params.price === 'number' && params.price > 0
        ? params.price
        : typeof params.marketPriceHint === 'number' && params.marketPriceHint > 0
        ? params.marketPriceHint
        : 0;
    const nowIso = new Date().toISOString();

    let resolveTempTicket!: (ticket: string | number | null) => void;
    const tempTicketPromise = new Promise<string | number | null>((resolve) => {
      resolveTempTicket = resolve;
    });
    this.pendingTempTicketResolvers.set(tempKey, tempTicketPromise);

    // Instant 0ms optimistic placement before network request
    this.liveStateEpoch++;
    if (params.operation === 'BUY' || params.operation === 'SELL') {
      const optimisticTrade: JournalTrade = {
        ticket: tempKey,
        symbol: params.symbol,
        type: params.operation,
        lots: params.volume,
        openPrice: optimisticPx,
        closePrice: optimisticPx,
        openTime: nowIso,
        closeTime: '',
        commission: 0,
        swap: 0,
        profit: 0,
        netProfit: 0,
        stopLoss: params.stopLoss ?? 0,
        takeProfit: params.takeProfit ?? 0,
        comment: params.comment || '',
        state: 'open',
      };
      this.recentOptimisticOps.set(tempKey, { at: Date.now(), action: 'add', trade: optimisticTrade });
      this.latestOpenTrades = [optimisticTrade, ...this.latestOpenTrades];
      this.previousOpenTradesCount = this.latestOpenTrades.length;
      this.notifyLiveListeners(true);
    } else {
      const optimisticPending: JournalPendingOrder = {
        ticket: tempKey,
        symbol: params.symbol,
        orderType: params.operation,
        side: params.operation.startsWith('BUY') ? 'BUY' : 'SELL',
        lots: params.volume,
        openPrice: optimisticPx,
        openTime: nowIso,
        stopLoss: params.stopLoss ?? 0,
        takeProfit: params.takeProfit ?? 0,
        comment: params.comment || '',
      };
      this.recentOptimisticOps.set(tempKey, { at: Date.now(), action: 'add', pending: optimisticPending });
      this.latestPendingOrders = [optimisticPending, ...this.latestPendingOrders];
    }
    this.emitStateChange();

    const rollbackOptimisticAdd = () => {
      this.liveStateEpoch++;
      this.recentOptimisticOps.delete(tempKey);
      if (isMarketOp) {
        this.latestOpenTrades = this.latestOpenTrades.filter((t) => String(t.ticket) !== tempKey);
        this.previousOpenTradesCount = this.latestOpenTrades.length;
        this.notifyLiveListeners(true);
      } else {
        this.latestPendingOrders = this.latestPendingOrders.filter((p) => String(p.ticket) !== tempKey);
      }
      this.emitStateChange();
    };

    this.inFlightOrderCount++;
    try {
      const execRequest = async (sessId: string) => {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 18000);
        try {
          return await fetch('/api/journal/order/send', {
            method: 'POST',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({
              sessionId: sessId,
              symbol: params.symbol,
              operation: params.operation,
              volume: params.volume,
              price: params.price ?? undefined,
              marketPriceHint: params.marketPriceHint ?? undefined,
              stopLoss: params.stopLoss ?? undefined,
              takeProfit: params.takeProfit ?? undefined,
              slippage: typeof params.slippage === 'number' && Number.isFinite(params.slippage) ? params.slippage : undefined,
              comment: params.comment,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(tid);
        }
      };

      let res = await execRequest(this.activeSession.sessionId);
      if (res.status === 401) {
        const renewed = await this.autoRenewSession(true);
        if (renewed && this.activeSession) {
          res = await execRequest(this.activeSession.sessionId);
        }
      } else if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 250));
        if (this.activeSession) {
          res = await execRequest(this.activeSession.sessionId);
        }
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const isInvestorErr = Boolean(data?.isReadOnlyInvestor);
        if (isInvestorErr) {
          this.markSessionInvestorReadOnly();
        }
        rollbackOptimisticAdd();
        resolveTempTicket(null);
        return {
          success: false,
          error: data?.error || `Order gagal dieksekusi (HTTP ${res.status})`,
          rawCode: data?.rawCode,
          isReadOnlyInvestor: isInvestorErr,
        };
      }

      const execSym = data.symbol || params.symbol;
      const execPx =
        typeof data.price === 'number' && data.price > 0
          ? data.price
          : optimisticPx;
      const realTicket = data.positionTicket ?? data.ticket ?? data.orderTicket ?? tempKey;
      const realKey = String(realTicket);

      if (realKey !== tempKey) {
        this.tempToRealTicketMap.set(tempKey, realKey);
      }
      resolveTempTicket(realTicket);

      const wasRemovedWhileInFlight = this.recentOptimisticOps.get(tempKey)?.action === 'remove';
      this.recentOptimisticOps.delete(tempKey);
      this.liveStateEpoch++;

      if (wasRemovedWhileInFlight) {
        if (realKey !== tempKey) {
          this.recentOptimisticOps.set(realKey, { at: Date.now(), action: 'remove' });
        }
      } else if (isMarketOp) {
        let reconciledTrade: JournalTrade | undefined;
        this.latestOpenTrades = this.latestOpenTrades.map((t) => {
          if (String(t.ticket) !== tempKey) return t;
          reconciledTrade = {
            ...t,
            ticket: realTicket,
            ...(data.positionTicket !== undefined ? { positionTicket: data.positionTicket } : {}),
            ...(data.orderTicket !== undefined ? { orderTicket: data.orderTicket } : {}),
            ...(data.dealTicket !== undefined ? { dealTicket: data.dealTicket } : {}),
            symbol: execSym,
            openPrice: execPx > 0 ? execPx : t.openPrice,
            closePrice: execPx > 0 ? execPx : t.closePrice,
          };
          return reconciledTrade;
        });
        if (reconciledTrade) {
          this.recentOptimisticOps.set(realKey, { at: Date.now(), action: 'add', trade: reconciledTrade });
        }
        this.previousOpenTradesCount = this.latestOpenTrades.length;
        this.notifyLiveListeners(false);
      } else {
        let reconciledPending: JournalPendingOrder | undefined;
        this.latestPendingOrders = this.latestPendingOrders.map((p) => {
          if (String(p.ticket) !== tempKey) return p;
          reconciledPending = {
            ...p,
            ticket: realTicket,
            symbol: execSym,
            openPrice: execPx > 0 ? execPx : p.openPrice,
          };
          return reconciledPending;
        });
        if (reconciledPending) {
          this.recentOptimisticOps.set(realKey, { at: Date.now(), action: 'add', pending: reconciledPending });
        }
      }
      this.markSessionTradingConfirmed();
      this.emitStateChange();

      // Background non-blocking sync for exact broker equity/margin/floating P&L
      this.fetchLiveState(true).catch(() => {});

      return {
        success: true,
        ticket: data.ticket !== undefined && data.ticket !== null ? data.ticket : undefined,
        ...(data.positionTicket !== undefined ? { positionTicket: data.positionTicket } : {}),
        ...(data.orderTicket !== undefined ? { orderTicket: data.orderTicket } : {}),
        ...(data.dealTicket !== undefined ? { dealTicket: data.dealTicket } : {}),
        price: execPx > 0 ? execPx : data.price,
        symbol: execSym,
      };
    } catch (err: any) {
      rollbackOptimisticAdd();
      resolveTempTicket(null);
      return {
        success: false,
        error: err?.message || 'Gagal mengirim order ke server broker.',
      };
    } finally {
      this.pendingTempTicketResolvers.delete(tempKey);
      this.inFlightOrderCount = Math.max(0, this.inFlightOrderCount - 1);
    }
  }

  public async modifyOrder(params: {
    ticket: string | number;
    symbol?: string;
    stopLoss?: number | null;
    takeProfit?: number | null;
    price?: number | null;
  }): Promise<JournalOrderActionResult> {
    if (!this.activeSession) {
      return { success: false, error: 'Akun MetaTrader belum terhubung.' };
    }

    const initialKey = String(params.ticket);
    const prevOpenTrade = this.latestOpenTrades.find((t) => String(t.ticket) === initialKey);
    const prevPendingOrder = this.latestPendingOrders.find((p) => String(p.ticket) === initialKey);

    // Instant 0ms optimistic SL/TP/price update before network call
    this.liveStateEpoch++;
    this.latestOpenTrades = this.latestOpenTrades.map((t) =>
      String(t.ticket) === initialKey
        ? {
            ...t,
            ...(params.stopLoss !== undefined ? { stopLoss: params.stopLoss ?? 0 } : {}),
            ...(params.takeProfit !== undefined ? { takeProfit: params.takeProfit ?? 0 } : {}),
          }
        : t
    );
    this.latestPendingOrders = this.latestPendingOrders.map((p) =>
      String(p.ticket) === initialKey
        ? {
            ...p,
            ...(params.stopLoss !== undefined ? { stopLoss: params.stopLoss ?? 0 } : {}),
            ...(params.takeProfit !== undefined ? { takeProfit: params.takeProfit ?? 0 } : {}),
            ...(typeof params.price === 'number' && params.price > 0 ? { openPrice: params.price } : {}),
          }
        : p
    );
    this.recentOptimisticOps.set(initialKey, {
      at: Date.now(),
      action: 'modify',
      ...(params.stopLoss !== undefined ? { stopLoss: params.stopLoss ?? 0 } : {}),
      ...(params.takeProfit !== undefined ? { takeProfit: params.takeProfit ?? 0 } : {}),
      ...(typeof params.price === 'number' && params.price > 0 ? { openPrice: params.price } : {}),
    });
    this.emitStateChange();

    const resolvedTicket = await this.resolveOrderTicket(params.ticket);
    if (resolvedTicket === null) {
      return { success: false, error: 'Order gagal dibuat di broker.' };
    }
    const ticketKey = String(resolvedTicket);
    if (ticketKey !== initialKey) {
      const prevOp = this.recentOptimisticOps.get(initialKey);
      if (prevOp) {
        this.recentOptimisticOps.delete(initialKey);
        this.recentOptimisticOps.set(ticketKey, { ...prevOp, at: Date.now() });
      }
    }

    const rollbackModify = () => {
      this.liveStateEpoch++;
      this.recentOptimisticOps.delete(initialKey);
      this.recentOptimisticOps.delete(ticketKey);
      if (prevOpenTrade) {
        this.latestOpenTrades = this.latestOpenTrades.map((t) =>
          String(t.ticket) === initialKey || String(t.ticket) === ticketKey ? prevOpenTrade : t
        );
      }
      if (prevPendingOrder) {
        this.latestPendingOrders = this.latestPendingOrders.map((p) =>
          String(p.ticket) === initialKey || String(p.ticket) === ticketKey ? prevPendingOrder : p
        );
      }
      this.emitStateChange();
    };

    this.inFlightOrderCount++;
    try {
      const execRequest = async (sessId: string) => {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 18000);
        try {
          return await fetch('/api/journal/order/modify', {
            method: 'POST',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({
              sessionId: sessId,
              ticket: resolvedTicket,
              symbol: params.symbol,
              stopLoss: params.stopLoss ?? 0,
              takeProfit: params.takeProfit ?? 0,
              price: params.price ?? undefined,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(tid);
        }
      };

      let res = await execRequest(this.activeSession.sessionId);
      if (res.status === 401) {
        const renewed = await this.autoRenewSession(true);
        if (renewed && this.activeSession) {
          res = await execRequest(this.activeSession.sessionId);
        }
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const isInvestorErr = Boolean(data?.isReadOnlyInvestor);
        if (isInvestorErr) {
          this.markSessionInvestorReadOnly();
        }
        rollbackModify();
        return {
          success: false,
          error: data?.error || `Gagal ubah order (HTTP ${res.status})`,
          rawCode: data?.rawCode,
          isReadOnlyInvestor: isInvestorErr,
        };
      }

      this.markSessionTradingConfirmed();
      this.fetchLiveState(true).catch(() => {});
      return { success: true, ticket: data.ticket ?? resolvedTicket };
    } catch (err: any) {
      rollbackModify();
      return { success: false, error: err?.message || 'Gagal mengubah SL/TP order.' };
    } finally {
      this.inFlightOrderCount = Math.max(0, this.inFlightOrderCount - 1);
    }
  }

  public async closeOrder(params: {
    ticket: string | number;
    lots?: number;
    oppositeTicket?: string | number;
    isPending?: boolean;
  }): Promise<JournalOrderActionResult> {
    if (!this.activeSession) {
      return { success: false, error: 'Akun MetaTrader belum terhubung.' };
    }

    const initialKey = String(params.ticket);
    const initialOppKey = params.oppositeTicket ? String(params.oppositeTicket) : '';
    const requestedLots =
      typeof params.lots === 'number' && Number.isFinite(params.lots) && params.lots > 0
        ? Math.round(params.lots * 10000) / 10000
        : 0;
    const isPartialRequest = requestedLots > 0 && !params.isPending && !params.oppositeTicket;
    const prevOpenTradesSnapshot = [...this.latestOpenTrades];
    const prevPendingOrdersSnapshot = [...this.latestPendingOrders];

    // Instant 0ms optimistic removal/reduction before network call
    this.liveStateEpoch++;
    if (params.isPending) {
      this.recentOptimisticOps.set(initialKey, { at: Date.now(), action: 'remove' });
      this.latestPendingOrders = this.latestPendingOrders.filter((p) => String(p.ticket) !== initialKey);
    } else if (isPartialRequest) {
      this.latestOpenTrades = this.latestOpenTrades
        .map((t) => {
          if (String(t.ticket) !== initialKey) return t;
          const rem = Math.round((t.lots - requestedLots) * 10000) / 10000;
          if (rem <= 0.0001) {
            this.recentOptimisticOps.set(initialKey, { at: Date.now(), action: 'remove' });
            return null;
          }
          this.recentOptimisticOps.set(initialKey, { at: Date.now(), action: 'modify', lots: rem });
          return { ...t, lots: rem };
        })
        .filter((t): t is JournalTrade => t !== null);
    } else {
      this.recentOptimisticOps.set(initialKey, { at: Date.now(), action: 'remove' });
      if (initialOppKey) this.recentOptimisticOps.set(initialOppKey, { at: Date.now(), action: 'remove' });
      this.latestOpenTrades = this.latestOpenTrades.filter(
        (t) => String(t.ticket) !== initialKey && (!initialOppKey || String(t.ticket) !== initialOppKey)
      );
    }
    this.previousOpenTradesCount = this.latestOpenTrades.length;
    this.notifyLiveListeners(true);
    this.emitStateChange();

    const resolvedTicket = await this.resolveOrderTicket(params.ticket);
    if (resolvedTicket === null) {
      return { success: true, ticket: initialKey };
    }
    const resolvedOpposite = params.oppositeTicket
      ? await this.resolveOrderTicket(params.oppositeTicket)
      : undefined;
    if (params.oppositeTicket && resolvedOpposite === null) {
      return { success: false, error: 'Order lawan gagal dibuka di broker.' };
    }

    const ticketKey = String(resolvedTicket);
    const oppKey = resolvedOpposite ? String(resolvedOpposite) : '';
    if (ticketKey !== initialKey) {
      const prevOp = this.recentOptimisticOps.get(initialKey);
      if (prevOp) {
        this.recentOptimisticOps.delete(initialKey);
        this.recentOptimisticOps.set(ticketKey, { ...prevOp, at: Date.now() });
      } else if (!isPartialRequest) {
        this.recentOptimisticOps.set(ticketKey, { at: Date.now(), action: 'remove' });
      }
    }
    if (oppKey && oppKey !== initialOppKey) {
      this.recentOptimisticOps.set(oppKey, { at: Date.now(), action: 'remove' });
    }

    const rollbackClose = () => {
      this.liveStateEpoch++;
      this.recentOptimisticOps.delete(initialKey);
      this.recentOptimisticOps.delete(ticketKey);
      if (initialOppKey) this.recentOptimisticOps.delete(initialOppKey);
      if (oppKey) this.recentOptimisticOps.delete(oppKey);
      if (params.isPending) {
        const restored = prevPendingOrdersSnapshot.find((p) => String(p.ticket) === initialKey || String(p.ticket) === ticketKey);
        if (restored && !this.latestPendingOrders.some((p) => String(p.ticket) === String(restored.ticket))) {
          this.latestPendingOrders = [restored, ...this.latestPendingOrders];
        }
      } else {
        const restoredPrimary = prevOpenTradesSnapshot.find((t) => String(t.ticket) === initialKey || String(t.ticket) === ticketKey);
        const restoredOpp = oppKey
          ? prevOpenTradesSnapshot.find((t) => String(t.ticket) === initialOppKey || String(t.ticket) === oppKey)
          : undefined;
        let nextTrades = [...this.latestOpenTrades];
        if (restoredPrimary) {
          const exists = nextTrades.some((t) => String(t.ticket) === String(restoredPrimary.ticket));
          nextTrades = exists
            ? nextTrades.map((t) => (String(t.ticket) === String(restoredPrimary.ticket) ? restoredPrimary : t))
            : [restoredPrimary, ...nextTrades];
        }
        if (restoredOpp && !nextTrades.some((t) => String(t.ticket) === String(restoredOpp.ticket))) {
          nextTrades = [restoredOpp, ...nextTrades];
        }
        this.latestOpenTrades = nextTrades;
      }
      this.previousOpenTradesCount = this.latestOpenTrades.length;
      this.notifyLiveListeners(true);
      this.emitStateChange();
    };

    this.inFlightOrderCount++;
    try {
      const execRequest = async (sessId: string) => {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 18000);
        try {
          return await fetch('/api/journal/order/close', {
            method: 'POST',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({
              sessionId: sessId,
              ticket: resolvedTicket,
              lots: requestedLots > 0 ? requestedLots : undefined,
              oppositeTicket: resolvedOpposite ?? undefined,
              isPending: params.isPending,
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(tid);
        }
      };

      let res = await execRequest(this.activeSession.sessionId);
      if (res.status === 401) {
        const renewed = await this.autoRenewSession(true);
        if (renewed && this.activeSession) {
          res = await execRequest(this.activeSession.sessionId);
        }
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const isInvestorErr = Boolean(data?.isReadOnlyInvestor);
        if (isInvestorErr) {
          this.markSessionInvestorReadOnly();
        }
        rollbackClose();
        return {
          success: false,
          error: data?.error || `Gagal menutup posisi (HTTP ${res.status})`,
          rawCode: data?.rawCode,
          isReadOnlyInvestor: isInvestorErr,
        };
      }

      this.markSessionTradingConfirmed();
      // Background non-blocking refresh for live equity & closed history (plus brief follow-up for partial close replica lag)
      this.fetchLiveState(true).catch(() => {});
      this.fetchOrders(undefined, undefined, true).catch(() => {});
      if (isPartialRequest) {
        setTimeout(() => {
          if (this.activeSession) {
            this.fetchLiveState(true).catch(() => {});
            this.fetchOrders(undefined, undefined, true).catch(() => {});
          }
        }, 1200);
      }

      return { success: true, ticket: data.ticket ?? resolvedTicket, price: data.price };
    } catch (err: any) {
      rollbackClose();
      return { success: false, error: err?.message || 'Gagal menutup posisi di MetaTrader.' };
    } finally {
      this.inFlightOrderCount = Math.max(0, this.inFlightOrderCount - 1);
    }
  }

  public async closeAllOrders(): Promise<JournalOrderActionResult & { closedCount?: number; failedCount?: number }> {
    if (!this.activeSession) {
      return { success: false, error: 'Akun MetaTrader belum terhubung.' };
    }

    const prevOpenTradesSnapshot = [...this.latestOpenTrades];

    // Instant 0ms optimistic clear before network call
    this.liveStateEpoch++;
    for (const t of prevOpenTradesSnapshot) {
      this.recentOptimisticOps.set(String(t.ticket), { at: Date.now(), action: 'remove' });
    }
    this.latestOpenTrades = [];
    this.previousOpenTradesCount = 0;
    this.notifyLiveListeners(true);
    this.emitStateChange();

    const resolvedTickets = (
      await Promise.all(prevOpenTradesSnapshot.map((t) => this.resolveOrderTicket(t.ticket)))
    ).filter((t): t is string | number => t !== null);

    for (const rt of resolvedTickets) {
      this.recentOptimisticOps.set(String(rt), { at: Date.now(), action: 'remove' });
    }

    if (prevOpenTradesSnapshot.length > 0 && resolvedTickets.length === 0) {
      return { success: true, closedCount: 0, failedCount: 0 };
    }

    const rollbackCloseAll = () => {
      this.liveStateEpoch++;
      for (const t of prevOpenTradesSnapshot) {
        this.recentOptimisticOps.delete(String(t.ticket));
      }
      for (const rt of resolvedTickets) {
        this.recentOptimisticOps.delete(String(rt));
      }
      this.latestOpenTrades = [
        ...prevOpenTradesSnapshot.filter(
          (t) => !this.latestOpenTrades.some((cur) => String(cur.ticket) === String(t.ticket))
        ),
        ...this.latestOpenTrades,
      ];
      this.previousOpenTradesCount = this.latestOpenTrades.length;
      this.notifyLiveListeners(true);
      this.emitStateChange();
    };

    this.inFlightOrderCount++;
    try {
      const execRequest = async (sessId: string) => {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 25000);
        try {
          return await fetch('/api/journal/order/close-all', {
            method: 'POST',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({
              sessionId: sessId,
              ...(resolvedTickets.length > 0 ? { tickets: resolvedTickets } : {}),
            }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(tid);
        }
      };

      let res = await execRequest(this.activeSession.sessionId);
      if (res.status === 401) {
        const renewed = await this.autoRenewSession(true);
        if (renewed && this.activeSession) {
          res = await execRequest(this.activeSession.sessionId);
        }
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const isInvestorErr = Boolean(data?.isReadOnlyInvestor);
        if (isInvestorErr) {
          this.markSessionInvestorReadOnly();
        }
        rollbackCloseAll();
        return {
          success: false,
          error: data?.error || `Gagal menutup semua posisi (HTTP ${res.status})`,
          rawCode: data?.rawCode,
          isReadOnlyInvestor: isInvestorErr,
        };
      }

      this.markSessionTradingConfirmed();
      // Background non-blocking refresh for live equity & closed history
      this.fetchLiveState(true).catch(() => {});
      this.fetchOrders(undefined, undefined, true).catch(() => {});

      return {
        success: true,
        closedCount: data.closedCount,
        failedCount: data.failedCount,
      };
    } catch (err: any) {
      rollbackCloseAll();
      return { success: false, error: err?.message || 'Gagal menutup semua posisi MetaTrader.' };
    } finally {
      this.inFlightOrderCount = Math.max(0, this.inFlightOrderCount - 1);
    }
  }

  public async probeTradingAccess(force: boolean = false): Promise<{
    isInvestor?: boolean;
    verified: boolean;
  }> {
    if (!this.activeSession) {
      return { verified: false };
    }
    if (
      !force &&
      this.activeSession.tradingAccessVerified &&
      typeof this.activeSession.isInvestor === 'boolean'
    ) {
      return {
        isInvestor: this.activeSession.isInvestor,
        verified: true,
      };
    }
    if (this.probePromise) {
      return this.probePromise;
    }

    const run = async (): Promise<{ isInvestor?: boolean; verified: boolean }> => {
      if (!this.activeSession) return { verified: false };
      try {
        const execReq = async (sessId: string) =>
          fetch(`/api/journal/probe-access?sessionId=${encodeURIComponent(sessId)}`, {
            method: 'POST',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({ sessionId: sessId, force }),
          });

        let res = await execReq(this.activeSession.sessionId);
        if (res.status === 401) {
          const renewed = await this.autoRenewSession(true);
          if (renewed && this.activeSession) {
            res = await execReq(this.activeSession.sessionId);
          }
        }

        const data = await res.json().catch(() => null);
        if (res.ok && data?.success && this.activeSession) {
          const nextInvestor = typeof data.isInvestor === 'boolean' ? data.isInvestor : undefined;
          const verified = Boolean(data.verified);
          if (typeof nextInvestor === 'boolean') {
            this.activeSession = {
              ...this.activeSession,
              isInvestor: nextInvestor,
              tradingAccessVerified: verified || true,
            };
            if (this.latestSummary) {
              this.latestSummary = { ...this.latestSummary, isInvestor: nextInvestor };
              this.saveSummaryToCache(
                this.latestSummary,
                this.activeSession.accountNumber,
                this.activeSession.platform
              );
            }
            this.updateSavedAccountAccess(
              this.activeSession.platform,
              this.activeSession.accountNumber,
              nextInvestor
            );
            this.saveSession(this.activeSession);
            this.fetchLiveState(true).catch(() => {});
          }
          return { isInvestor: nextInvestor, verified };
        }
      } catch {
        // ignore network errors
      }
      return {
        isInvestor: this.activeSession?.isInvestor,
        verified: Boolean(this.activeSession?.tradingAccessVerified),
      };
    };

    this.probePromise = run().finally(() => {
      this.probePromise = null;
    });
    return this.probePromise;
  }

  public calculateStats(trades: JournalTrade[]): JournalPerformanceStats {
    if (!trades || trades.length === 0) {
      return {
        totalTrades: 0,
        totalProfit: 0,
        totalLoss: 0,
        netProfit: 0,
        winCount: 0,
        lossCount: 0,
        winRate: 0,
        profitFactor: 0,
        averageProfit: 0,
        averageLoss: 0,
        bestTrade: 0,
        worstTrade: 0,
        largestWinningTrade: null,
        largestLosingTrade: null,
        maxConsecutiveWins: 0,
        maxConsecutiveLosses: 0,
        equityCurve: [],
      };
    }

    const sorted = [...trades].sort((a, b) => {
      const tA = new Date(a.closeTime || a.openTime).getTime() || 0;
      const tB = new Date(b.closeTime || b.openTime).getTime() || 0;
      return tA - tB;
    });

    let totalProfit = 0;
    let totalLoss = 0;
    let winCount = 0;
    let lossCount = 0;
    let bestTrade = -Infinity;
    let worstTrade = Infinity;
    let largestWinningTrade: JournalTrade | null = null;
    let largestLosingTrade: JournalTrade | null = null;

    let curWins = 0;
    let maxConsecutiveWins = 0;
    let curLosses = 0;
    let maxConsecutiveLosses = 0;

    let runningCumulative = 0;
    const equityCurve: Array<{
      date: string;
      ticket: string | number;
      symbol: string;
      netProfit: number;
      cumulativeProfit: number;
    }> = [];

    equityCurve.push({
      date: sorted[0]?.closeTime || sorted[0]?.openTime || new Date().toISOString(),
      ticket: 'START',
      symbol: 'INITIAL',
      netProfit: 0,
      cumulativeProfit: 0,
    });

    for (const trade of sorted) {
      const pnl = trade.netProfit;
      runningCumulative += pnl;

      if (pnl > 0) {
        totalProfit += pnl;
        winCount++;
        curWins++;
        curLosses = 0;
        if (curWins > maxConsecutiveWins) maxConsecutiveWins = curWins;
        if (pnl > bestTrade) {
          bestTrade = pnl;
          largestWinningTrade = trade;
        }
      } else if (pnl < 0) {
        totalLoss += Math.abs(pnl);
        lossCount++;
        curLosses++;
        curWins = 0;
        if (curLosses > maxConsecutiveLosses) maxConsecutiveLosses = curLosses;
        if (pnl < worstTrade) {
          worstTrade = pnl;
          largestLosingTrade = trade;
        }
      }

      equityCurve.push({
        date: trade.closeTime || trade.openTime,
        ticket: trade.ticket,
        symbol: trade.symbol,
        netProfit: pnl,
        cumulativeProfit: runningCumulative,
      });
    }

    const totalTrades = trades.length;
    const netProfit = totalProfit - totalLoss;
    const winRate = totalTrades > 0 ? (winCount / totalTrades) * 100 : 0;
    const profitFactor = totalLoss > 0 ? totalProfit / totalLoss : totalProfit > 0 ? 99.9 : 0;
    const averageProfit = winCount > 0 ? totalProfit / winCount : 0;
    const averageLoss = lossCount > 0 ? totalLoss / lossCount : 0;

    return {
      totalTrades,
      totalProfit,
      totalLoss,
      netProfit,
      winCount,
      lossCount,
      winRate,
      profitFactor,
      averageProfit,
      averageLoss,
      bestTrade: bestTrade === -Infinity ? 0 : bestTrade,
      worstTrade: worstTrade === Infinity ? 0 : worstTrade,
      largestWinningTrade,
      largestLosingTrade,
      maxConsecutiveWins,
      maxConsecutiveLosses,
      equityCurve,
    };
  }

  public getDailyCalendarSummary(trades?: JournalTrade[]): Array<{
    dateStr: string;
    tradeCount: number;
    netPnl: number;
    winCount: number;
    lossCount: number;
  }> {
    const list = trades || this.getCachedTrades();
    if (!list || list.length === 0) return [];
    const map = new Map<string, { tradeCount: number; netPnl: number; winCount: number; lossCount: number }>();
    list.forEach((t) => {
      const rawDate = String(t.closeTime || t.openTime || '').trim();
      if (!rawDate || rawDate.startsWith('0001-01-01') || rawDate.startsWith('1970-01-01')) return;
      const normalized = /^\d{4}\.\d{2}\.\d{2}/.test(rawDate)
        ? rawDate.replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3').replace(' ', 'T')
        : rawDate.includes(' ') && !rawDate.includes('T')
          ? rawDate.replace(' ', 'T')
          : rawDate;
      const parsed = new Date(normalized);
      let d = '';
      if (!isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const day = String(parsed.getDate()).padStart(2, '0');
        d = `${y}-${m}-${day}`;
      } else {
        const match = rawDate.match(/^(\d{4})[-./](\d{2})[-./](\d{2})/);
        d = match ? `${match[1]}-${match[2]}-${match[3]}` : '';
      }
      if (!d) return;
      const curr = map.get(d) || { tradeCount: 0, netPnl: 0, winCount: 0, lossCount: 0 };
      curr.tradeCount++;
      curr.netPnl += t.netProfit;
      if (t.netProfit > 0) curr.winCount++;
      else if (t.netProfit < 0) curr.lossCount++;
      map.set(d, curr);
    });

    return Array.from(map.entries())
      .map(([dateStr, item]) => ({ dateStr, ...item }))
      .sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  }

  public getSnapshot(): {
    session: JournalAccountSession | null;
    summary: JournalAccountSummary | null;
    openTrades: JournalTrade[];
    closedTrades: JournalTrade[];
    stats: JournalPerformanceStats | null;
    dailyCalendar: Array<{
      dateStr: string;
      tradeCount: number;
      netPnl: number;
      winCount: number;
      lossCount: number;
    }>;
  } {
    const session = this.getSession();
    const summary = this.getCachedSummary();
    const openTrades = this.getCachedOpenTrades();
    const closedTrades = this.getCachedTrades();
    const stats = closedTrades.length > 0 ? this.calculateStats(closedTrades) : null;
    const dailyCalendar = this.getDailyCalendarSummary(closedTrades);
    return { session, summary, openTrades, closedTrades, stats, dailyCalendar };
  }
}

export function buildMetaTraderBacktestAccount(
  baseSettings: Pick<BacktestAccountState, 'defaultLots' | 'oneTapTrading' | 'showQuickTradeBar'>,
  summary: JournalAccountSummary | null,
  openTrades: JournalTrade[],
  closedTrades: JournalTrade[],
  pendingOrders: JournalPendingOrder[],
  session: JournalAccountSession | null,
  extraSymbols: SymbolInfo[] = []
): BacktestAccountState {
  const rawCur = String(summary?.currency || 'USD').toUpperCase();
  const currency: BacktestCurrency =
    rawCur === 'IDR' ? 'IDR' : rawCur === 'USC' || rawCur === 'CENT' ? 'CENT' : 'USD';

  const toUnixSec = (raw: string | undefined): number => {
    if (!raw) return Math.floor(Date.now() / 1000);
    const cleaned = raw.trim().replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3');
    const ms = Date.parse(cleaned.includes('T') ? cleaned : cleaned.replace(' ', 'T') + (cleaned.includes('Z') ? '' : 'Z'));
    if (Number.isFinite(ms) && ms > 0) return Math.floor(ms / 1000);
    const fallback = Date.parse(raw);
    return Number.isFinite(fallback) && fallback > 0 ? Math.floor(fallback / 1000) : Math.floor(Date.now() / 1000);
  };

  const symCache = new Map<
    string,
    { symbolId: string; symbolCode: string; symbolName: string; decimals: number }
  >();
  const resolveSym = (rawSymbol: string) => {
    const cached = symCache.get(rawSymbol);
    if (cached) return cached;
    const matched = findAnySymbol(rawSymbol, extraSymbols);
    const resolved = {
      symbolId: matched?.id || `bq_broker_${rawSymbol}`,
      symbolCode: rawSymbol,
      symbolName: matched?.name || rawSymbol,
      decimals: matched?.decimals ?? (/JPY/i.test(rawSymbol) ? 3 : 5),
    };
    symCache.set(rawSymbol, resolved);
    return resolved;
  };

  const parseTicketNum = (t: string | number, idx: number): number => {
    const n = Number(String(t || '').replace(/\D+/g, ''));
    return Number.isFinite(n) && n > 0 ? n : idx + 1;
  };

  const mappedOpen: BacktestPosition[] = getCachedMappedOpenOrders(openTrades, extraSymbols, resolveSym, toUnixSec, parseTicketNum);
  const mappedPending: BacktestPosition[] = getCachedMappedPendingOrders(pendingOrders, extraSymbols, resolveSym, toUnixSec, parseTicketNum);
  const mappedClosed: BacktestPosition[] = getCachedMappedClosedTrades(closedTrades, extraSymbols, resolveSym, toUnixSec, parseTicketNum);

  const modeBadge = summary?.tradeMode || session?.tradeMode || 'REAL';
  const accountLabel = `${session?.platform?.toUpperCase() || 'MT'} ${modeBadge} · ${session?.brokerName || 'Broker'}`;

  return {
    accountNumber: session?.accountNumber || '—',
    accountLabel,
    currency,
    balance: summary?.balance ?? 0,
    initialBalance: summary?.balance ?? 0,
    leverage: summary?.leverage && summary.leverage > 0 ? summary.leverage : 100,
    defaultLots: baseSettings.defaultLots,
    oneTapTrading: Boolean(baseSettings.oneTapTrading),
    showQuickTradeBar: Boolean(baseSettings.showQuickTradeBar),
    nextTicket: mappedOpen.length + mappedPending.length + mappedClosed.length + 1,
    openPositions: mappedOpen,
    pendingOrders: mappedPending,
    closedTrades: mappedClosed,
    transactions: [],
  };
}

export const journalService = new JournalService();

type SymResolver = (rawSymbol: string) => {
  symbolId: string;
  symbolCode: string;
  symbolName: string;
  decimals: number;
};

let lastMappedOpenRef: JournalTrade[] | null = null;
let lastMappedOpenSymsRef: SymbolInfo[] | null = null;
let lastMappedOpenResult: BacktestPosition[] = [];

function getCachedMappedOpenOrders(
  openTrades: JournalTrade[],
  extraSymbols: SymbolInfo[],
  resolveSym: SymResolver,
  toUnixSec: (raw: string | undefined) => number,
  parseTicketNum: (t: string | number, idx: number) => number
): BacktestPosition[] {
  if (openTrades === lastMappedOpenRef && extraSymbols === lastMappedOpenSymsRef) {
    return lastMappedOpenResult;
  }
  const mapped: BacktestPosition[] = openTrades.map((tr, idx) => {
    const sym = resolveSym(tr.symbol);
    const side: 'BUY' | 'SELL' = String(tr.type).toUpperCase().includes('SELL') ? 'SELL' : 'BUY';
    return {
      id: `mt_open_${tr.ticket}`,
      ticket: parseTicketNum(tr.ticket, idx),
      brokerTicket: tr.ticket,
      symbolId: sym.symbolId,
      symbolCode: tr.symbol,
      symbolName: sym.symbolName,
      decimals: sym.decimals,
      side,
      orderType: side,
      lots: tr.lots,
      entryPrice: tr.openPrice,
      openTime: toUnixSec(tr.openTime),
      stopLoss: tr.stopLoss && tr.stopLoss > 0 ? tr.stopLoss : null,
      takeProfit: tr.takeProfit && tr.takeProfit > 0 ? tr.takeProfit : null,
      status: 'open',
      commission: tr.commission,
      swap: tr.swap,
      unrealizedPnl: tr.netProfit,
    };
  });
  lastMappedOpenRef = openTrades;
  lastMappedOpenSymsRef = extraSymbols;
  lastMappedOpenResult = mapped;
  return mapped;
}

let lastMappedPendingRef: JournalPendingOrder[] | null = null;
let lastMappedPendingSymsRef: SymbolInfo[] | null = null;
let lastMappedPendingResult: BacktestPosition[] = [];

function getCachedMappedPendingOrders(
  pendingOrders: JournalPendingOrder[],
  extraSymbols: SymbolInfo[],
  resolveSym: SymResolver,
  toUnixSec: (raw: string | undefined) => number,
  parseTicketNum: (t: string | number, idx: number) => number
): BacktestPosition[] {
  if (pendingOrders === lastMappedPendingRef && extraSymbols === lastMappedPendingSymsRef) {
    return lastMappedPendingResult;
  }
  const mapped: BacktestPosition[] = pendingOrders.map((ord, idx) => {
    const sym = resolveSym(ord.symbol);
    return {
      id: `mt_pend_${ord.ticket}`,
      ticket: parseTicketNum(ord.ticket, idx),
      brokerTicket: ord.ticket,
      symbolId: sym.symbolId,
      symbolCode: ord.symbol,
      symbolName: sym.symbolName,
      decimals: sym.decimals,
      side: ord.side,
      orderType: ord.orderType,
      lots: ord.lots,
      entryPrice: ord.openPrice,
      openTime: toUnixSec(ord.openTime),
      stopLoss: ord.stopLoss && ord.stopLoss > 0 ? ord.stopLoss : null,
      takeProfit: ord.takeProfit && ord.takeProfit > 0 ? ord.takeProfit : null,
      status: 'pending',
    };
  });
  lastMappedPendingRef = pendingOrders;
  lastMappedPendingSymsRef = extraSymbols;
  lastMappedPendingResult = mapped;
  return mapped;
}

let lastMappedClosedRef: JournalTrade[] | null = null;
let lastMappedClosedSymsRef: SymbolInfo[] | null = null;
let lastMappedClosedResult: BacktestPosition[] = [];

function getCachedMappedClosedTrades(
  closedTrades: JournalTrade[],
  extraSymbols: SymbolInfo[],
  resolveSym: SymResolver,
  toUnixSec: (raw: string | undefined) => number,
  parseTicketNum: (t: string | number, idx: number) => number
): BacktestPosition[] {
  if (closedTrades === lastMappedClosedRef && extraSymbols === lastMappedClosedSymsRef) {
    return lastMappedClosedResult;
  }
  const mapped: BacktestPosition[] = closedTrades.map((tr, idx) => {
    const sym = resolveSym(tr.symbol);
    const side: 'BUY' | 'SELL' = String(tr.type).toUpperCase().includes('SELL') ? 'SELL' : 'BUY';
    return {
      id: `mt_closed_${tr.ticket}`,
      ticket: parseTicketNum(tr.ticket, idx),
      brokerTicket: tr.ticket,
      symbolId: sym.symbolId,
      symbolCode: tr.symbol,
      symbolName: sym.symbolName,
      decimals: sym.decimals,
      side,
      orderType: side,
      lots: tr.lots,
      entryPrice: tr.openPrice,
      openTime: toUnixSec(tr.openTime),
      closePrice: tr.closePrice,
      closeTime: toUnixSec(tr.closeTime || tr.openTime),
      stopLoss: tr.stopLoss && tr.stopLoss > 0 ? tr.stopLoss : null,
      takeProfit: tr.takeProfit && tr.takeProfit > 0 ? tr.takeProfit : null,
      status: 'closed',
      realizedPnl: tr.netProfit,
      commission: tr.commission,
      swap: tr.swap,
      closeReason: 'manual',
    };
  });
  lastMappedClosedRef = closedTrades;
  lastMappedClosedSymsRef = extraSymbols;
  lastMappedClosedResult = mapped;
  return mapped;
}
