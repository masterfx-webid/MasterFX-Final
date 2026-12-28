import * as signalR from '@microsoft/signalr';
import { Candle, ConnectionStatus, SymbolInfo } from '../types';
import { BIQUOTE_SYMBOLS, findCanonicalSymbolForBroker, resolveCanonicalSymbolCode } from '../constants/symbols';
import { journalService } from './journalService';
import {
  saveCandlesCache,
  loadCandlesCache,
  loadCandlesCacheAsync,
  mergeCandleArrays,
  aggregateCandlesToTimeframe,
  getTimeframeBucket,
  isCandlesMatchingGranularity,
  deduplicateCollidingBarsClient,
  hasRecentIntraSessionGap,
  isScheduledMarketClosure,
  isWeekendMarketBreak,
  getMedianClosePrice,
  isPriceRatioOutlier,
  sanitizeCrossSymbolOutlierCandles,
} from '../utils/cache';
import { yieldToMainThread } from '../utils/idleScheduler';

export type HistoryCallback = (candles: Candle[], symbolId?: string, granularity?: number) => void;
export interface LiveCandleMeta {
  isLiveTick: boolean;
  source: 'biquote' | 'broker';
  fromSnapshot?: boolean;
  priceChanged?: boolean;
  tickEpochSec?: number;
  symbolId?: string;
  granularity?: number;
}
export type OHLCUpdateCallback = (candle: Candle, isNewCandle: boolean, meta?: LiveCandleMeta) => void;
export type StatusCallback = (status: ConnectionStatus, latencyMs?: number, errorMsg?: string) => void;
export type PrependHistoryCallback = (candles: Candle[]) => void;

export interface BiquoteTick {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  volume?: number;
  timestamp: string;
  source?: string;
  high?: number;
  low?: number;
  direction?: 'UP' | 'DOWN' | 'FLAT';
  dayDiffPercent?: number;
  description?: string;
  spread?: number;
  mid?: number;
  stale?: boolean;
  marketState?: string;
}

export interface BiquoteBar {
  openTime: string;
  epoch?: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  tickVolume?: number;
  isOpen?: boolean;
}

export interface BiquoteOHLCResponse {
  symbol: string;
  interval: string;
  bars: BiquoteBar[];
  message?: string;
}

// Map seconds to Biquote interval string
export function mapGranularityToBiquoteInterval(granularity: number): {
  fetchInterval: '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
  needsAggregation: boolean;
} {
  switch (granularity) {
    case 60:
      return { fetchInterval: '1m', needsAggregation: false };
    case 300:
      return { fetchInterval: '5m', needsAggregation: false };
    case 900:
      return { fetchInterval: '15m', needsAggregation: false };
    case 1800:
      return { fetchInterval: '30m', needsAggregation: false };
    case 3600:
      return { fetchInterval: '1h', needsAggregation: false };
    case 14400:
      return { fetchInterval: '4h', needsAggregation: false };
    case 86400:
      return { fetchInterval: '1d', needsAggregation: false };
    case 604800: // 1w -> fetch 1d and aggregate (with TradingView 1W history)
      return { fetchInterval: '1d', needsAggregation: true };

    // Multi-minute custom timeframes -> fetch 1m/5m and aggregate
    case 120: // 2m
    case 180: // 3m
      return { fetchInterval: '1m', needsAggregation: true };
    case 600: // 10m
      return { fetchInterval: '5m', needsAggregation: true };

    // Multi-hour custom timeframes -> fetch 1h and aggregate
    case 7200: // 2h
    case 28800: // 8h
      return { fetchInterval: '1h', needsAggregation: true };

    default:
      if (granularity < 300) return { fetchInterval: '1m', needsAggregation: granularity !== 60 };
      if (granularity < 900) return { fetchInterval: '5m', needsAggregation: granularity !== 300 };
      if (granularity < 1800) return { fetchInterval: '15m', needsAggregation: granularity !== 900 };
      if (granularity < 3600) return { fetchInterval: '30m', needsAggregation: granularity !== 1800 };
      if (granularity < 14400) return { fetchInterval: '1h', needsAggregation: granularity !== 3600 };
      if (granularity < 86400) return { fetchInterval: '4h', needsAggregation: granularity !== 14400 };
      return { fetchInterval: '1d', needsAggregation: granularity > 86400 };
  }
}

export type LoadingStateCallback = (isLoading: boolean, isMore: boolean) => void;
export type TickListener = (tick: BiquoteTick, activeCandle: Candle | null, isNewCandle: boolean) => void;
export type LiveCandleListener = (candle: Candle, isNewCandle: boolean, meta?: LiveCandleMeta) => void;
export type PriceListener = (price: number, tick: BiquoteTick) => void;
export type HistoryListener = (candles: Candle[], symbolId: string, granularity: number) => void;
export type StatusListener = (status: ConnectionStatus, latencyMs?: number, errorMsg?: string) => void;

export class BiquoteService {
  private hubConnection: signalR.HubConnection | null = null;
  private currentSymbolId: string = 'bq_XAUUSD';
  private currentSymbolCode: string = 'XAUUSD';
  private currentGranularity: number = 300;
  private isConnected: boolean = false;
  private isDestroyed: boolean = false;
  private currentCandle: Candle | null = null;
  private pollInterval: number | null = null;
  private isPollingActive: boolean = false;
  private lastTickEpoch: number = 0;
  private pingStartTime: number = 0;
  private hasLoadedHistory: boolean = false;
  private latestKnownPrice: number | null = null;
  private latestTick: BiquoteTick | null = null;
  private historyRequestId: number = 0;
  private isSyncingGap: boolean = false;
  private lastSyncGapTime: number = 0;
  private historyRetryTimer: number | null = null;
  private lastBrokerTickMsc: number = 0;
  private lastBrokerTickWasSnapshot: boolean = false;
  private lastBrokerTickDedupKey: string = '';
  private loadMoreInFlight: Map<string, Promise<void>> = new Map();
  private exhaustedHistoryBounds: Map<string, number> = new Map();
  private isPollInFlight: boolean = false;
  private directQuoteFailedAt: number = 0;

  // Single connection subscriber sets (Singleton Event Bus)
  private tickListeners: Set<TickListener> = new Set();
  private liveCandleListeners: Set<LiveCandleListener> = new Set();
  private priceListeners: Set<PriceListener> = new Set();
  private historyListeners: Set<HistoryListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();
  private additionalSymbols: Set<string> = new Set();

  // Legacy single callbacks for backward compatibility
  private onHistoryCallback: HistoryCallback | null = null;
  private onLiveUpdateCallback: OHLCUpdateCallback | null = null;
  private onStatusCallback: StatusCallback | null = null;
  private onEarlierHistoryCallback: PrependHistoryCallback | null = null;
  private onLoadingStateCallback: LoadingStateCallback | null = null;

  constructor(symbolId: string = 'bq_XAUUSD', granularity: number = 60) {
    this.currentSymbolId = symbolId;
    this.currentSymbolCode = this.extractCode(symbolId);
    this.currentGranularity = granularity;

    if (typeof window !== 'undefined') {
      const handleAppResume = () => {
        if (this.isDestroyed) return;
        if (document.visibilityState === 'visible') {
          // Immediately check if user exited and returned after an interval
          const nowSec = Math.floor(Date.now() / 1000);
          const lastTime = this.currentCandle?.time || 0;
          if (lastTime > 0 && nowSec - lastTime > Math.max(this.currentGranularity * 1.5, 90)) {
            if (!isScheduledMarketClosure(lastTime, nowSec)) {
              this.syncGap(true);
            }
          }

          if (!this.isBrokerChartActive()) {
            // Ensure SignalR connection is active (reconnect if suspended by mobile OS)
            if (!this.hubConnection || this.hubConnection.state !== signalR.HubConnectionState.Connected) {
              this.initSignalRConnection().catch(() => {});
            }

            // Poll immediately for fresh tick
            this.startFallbackPolling();
          }
        }
      };

      document.addEventListener('visibilitychange', handleAppResume);
      window.addEventListener('focus', handleAppResume);
      window.addEventListener('pageshow', handleAppResume);
      window.addEventListener('online', handleAppResume);
    }
  }

  private isBrokerChartActive(): boolean {
    return this.currentSymbolId.startsWith('bq_broker_') && Boolean(journalService.getSession());
  }

  private extractRawBrokerSymbol(symbolIdOrCode: string): string {
    return (symbolIdOrCode || '').replace(/^bq_broker_/, '').trim();
  }

  private extractCode(symbolIdOrCode: string): string {
    const raw = (symbolIdOrCode || 'XAUUSD').trim();
    if (raw.startsWith('bq_broker_')) {
      const brokerSym = raw.slice('bq_broker_'.length);
      const canonical = findCanonicalSymbolForBroker(brokerSym);
      if (canonical) return canonical.code.toUpperCase();
      return resolveCanonicalSymbolCode(brokerSym).toUpperCase();
    }
    return raw.replace(/^bq_/, '').toUpperCase();
  }

  public setCallbacks(
    onHistory: HistoryCallback,
    onLiveUpdate: OHLCUpdateCallback,
    onStatus: StatusCallback,
    _onCandlesBatch?: any,
    onEarlierHistory?: PrependHistoryCallback,
    onLoadingState?: LoadingStateCallback
  ) {
    this.onHistoryCallback = onHistory;
    this.onLiveUpdateCallback = onLiveUpdate;
    this.onStatusCallback = onStatus;
    if (onEarlierHistory) {
      this.onEarlierHistoryCallback = onEarlierHistory;
    }
    if (onLoadingState) {
      this.onLoadingStateCallback = onLoadingState;
    }
  }

  // --- Singleton Event Bus Registration Methods ---
  public getCurrentSymbolId(): string {
    return this.currentSymbolId;
  }

  public getCurrentGranularity(): number {
    return this.currentGranularity;
  }

  public isDestroyedState(): boolean {
    return this.isDestroyed;
  }

  public onTick(listener: TickListener): () => void {
    this.tickListeners.add(listener);
    if (!this.isDestroyed && this.latestTick && this.currentCandle) {
      try {
        listener(this.latestTick, this.currentCandle, false);
      } catch {}
    }
    return () => this.tickListeners.delete(listener);
  }

  public onLiveCandle(listener: LiveCandleListener): () => void {
    this.liveCandleListeners.add(listener);
    if (!this.isDestroyed && this.currentCandle) {
      try {
        listener(this.currentCandle, false, {
          isLiveTick: false,
          source: this.isBrokerChartActive() ? 'broker' : 'biquote',
          fromSnapshot: true,
        });
      } catch {}
    }
    return () => this.liveCandleListeners.delete(listener);
  }

  public onPrice(listener: PriceListener): () => void {
    this.priceListeners.add(listener);
    if (!this.isDestroyed && this.latestKnownPrice !== null && this.latestTick) {
      try {
        listener(this.latestKnownPrice, this.latestTick);
      } catch {}
    }
    return () => this.priceListeners.delete(listener);
  }

  public onHistory(listener: HistoryListener): () => void {
    this.historyListeners.add(listener);
    return () => this.historyListeners.delete(listener);
  }

  public onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  public setAdditionalSymbols(codes: string[]) {
    const cleanCodes = codes.map((c) => c.replace(/^bq_/i, '').toUpperCase().trim()).filter(Boolean);
    this.additionalSymbols = new Set(cleanCodes);

    if (this.hubConnection && this.isConnected) {
      const activeList = Array.from(new Set([this.currentSymbolCode, ...cleanCodes]));
      this.hubConnection.invoke('Subscribe', activeList).catch(() => {});
    }
  }

  public getCurrentCandle(): Candle | null {
    return this.currentCandle ? { ...this.currentCandle } : null;
  }

  public getLatestPrice(): number | null {
    return this.latestKnownPrice;
  }

  public getLatestTick(): BiquoteTick | null {
    return this.latestTick;
  }

  public syncExternalBrokerContext(
    symbolId: string,
    granularity: number,
    latestCandle?: Candle | null
  ) {
    this.isDestroyed = false;
    this.currentSymbolId = symbolId;
    this.currentSymbolCode = this.extractCode(symbolId);
    this.currentGranularity = Math.max(1, granularity);
    if (latestCandle && latestCandle.time > 0 && latestCandle.close > 0) {
      this.currentCandle = { ...latestCandle };
      this.hasLoadedHistory = true;
    }
  }

  public async connect(symbolId: string, granularity: number) {
    this.isDestroyed = false;
    this.currentSymbolId = symbolId;
    this.currentSymbolCode = this.extractCode(symbolId);
    this.currentGranularity = granularity;
    this.currentCandle = null;
    this.hasLoadedHistory = false;
    this.latestKnownPrice = null;
    this.lastBrokerTickMsc = 0;
    this.lastBrokerTickWasSnapshot = false;
    this.lastBrokerTickDedupKey = '';

    this.emitStatus('connecting');

    const isBrokerMode = symbolId.startsWith('bq_broker_') && Boolean(journalService.getSession());
    const historyPromise = this.loadHistoryCandles(this.currentSymbolCode, this.currentGranularity);

    if (isBrokerMode) {
      this.stopFallbackPolling();
      await Promise.allSettled([historyPromise]);
      return;
    }

    // Concurrently fetch snapshot price + historical OHLC bars and initialize WebSocket pipeline
    const signalRPromise = this.initSignalRConnection();
    const snapshotPromise = this.fetchPriceSnapshot(this.currentSymbolCode);

    await Promise.allSettled([historyPromise, signalRPromise, snapshotPromise]);

    // Thermal-safe fallback polling (dormant while WebSocket is pushing ticks)
    this.startFallbackPolling();
  }

  /**
   * Fast snapshot price fetch for 0-latency Cold Start
   */
  private async fetchQuoteFast(symbolCode: string): Promise<BiquoteTick | null> {
    const directUrl = `https://biquote.io/api/${encodeURIComponent(symbolCode)}`;
    const proxyUrl = `/api/biquote/quote?symbol=${encodeURIComponent(symbolCode)}`;
    const skipDirect = this.directQuoteFailedAt > 0 && Date.now() - this.directQuoteFailedAt < 30_000;

    if (!skipDirect) {
      try {
        const res = await fetch(directUrl, { signal: AbortSignal.timeout(1200), cache: 'no-store' });
        if (res.ok) {
          this.directQuoteFailedAt = 0;
          return await res.json();
        }
        this.directQuoteFailedAt = Date.now();
      } catch {
        this.directQuoteFailedAt = Date.now();
      }
    }

    try {
      const resP = await fetch(proxyUrl, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
      if (resP.ok) {
        return await resP.json();
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async fetchPriceSnapshot(symbolCode: string): Promise<number | null> {
    if (this.isBrokerChartActive()) return null;
    try {
      const tick = await this.fetchQuoteFast(symbolCode);

      if (tick && tick.symbol && String(tick.symbol).toUpperCase() === symbolCode.toUpperCase()) {
        if (tick.stale === true || String(tick.marketState || '').toLowerCase() === 'closed') return null;
        const quoteAge = (tick as any).quoteAgeSeconds;
        if (typeof quoteAge === 'number' && quoteAge > 45) return null;

        const price = typeof tick.mid === 'number' && tick.mid > 0
          ? tick.mid
          : typeof tick.bid === 'number' && typeof tick.ask === 'number' && tick.bid > 0 && tick.ask > 0
            ? (tick.bid + tick.ask) / 2
            : typeof tick.bid === 'number' && tick.bid > 0
              ? tick.bid
              : typeof tick.last === 'number' && tick.last > 0 && tick.marketState !== 'closed'
                ? tick.last
                : 0;

        const nowSec = Math.floor(Date.now() / 1000);
        const tickEpoch = tick.timestamp
          ? Math.floor(new Date(tick.timestamp).getTime() / 1000)
          : nowSec;
        if (nowSec - tickEpoch > 45) return null;

        if (price > 0) {
          const baselinePrice = this.latestKnownPrice ?? this.currentCandle?.close ?? null;
          const priceChanged = baselinePrice !== null ? baselinePrice !== price : false;
          this.lastTickEpoch = tickEpoch;
          this.latestKnownPrice = price;
          this.latestTick = tick;
          for (const listener of this.tickListeners) {
            try {
              listener(tick, this.currentCandle, false);
            } catch {}
          }
          this.emitPrice(price, tick);

          // Route through updateLiveCandle (snapshot is not an active subscribe push)
          if (this.hasLoadedHistory) {
            this.updateLiveCandle(price, tickEpoch, 'biquote', {
              isLiveTick: false,
              source: 'biquote',
              fromSnapshot: true,
              priceChanged,
              tickEpochSec: tickEpoch,
            });
          }
          return price;
        }
      }
    } catch {}
    return null;
  }

  /**
   * 1. Pipa Data WebSocket Langsung & 2. Bypass Negosiasi HTTP (skipNegotiation: true)
   * Opens persistent two-way WebSocket to BiQuote SignalR hub (wss://biquote.io/hubs/tick)
   * with skipNegotiation: true and pure WebSockets transport for sub-millisecond push latency.
   */
  private async initSignalRConnection() {
    if (this.hubConnection) {
      try {
        await this.hubConnection.stop();
      } catch {
        // ignore cleanup error
      }
      this.hubConnection = null;
    }

    try {
      this.pingStartTime = Date.now();
      // Primary: Pure WebSockets + skipNegotiation: true bypasses initial HTTP handshake
      const connection = new signalR.HubConnectionBuilder()
        .withUrl('https://biquote.io/hubs/tick', {
          skipNegotiation: true,
          transport: signalR.HttpTransportType.WebSockets,
        })
        .withAutomaticReconnect([0, 1000, 2000, 5000, 10000])
        .configureLogging(signalR.LogLevel.None)
        .build();

      connection.on('ReceiveTick', (tick: BiquoteTick) => {
        this.handleIncomingTick(tick);
      });

      connection.on('ReceiveSubscriptionState', (states: Array<{ symbol?: string; state?: string; quoteAgeSeconds?: number }>) => {
        if (!Array.isArray(states) || this.isBrokerChartActive()) return;
        const activeState = states.find(
          (s) => String(s?.symbol || '').toUpperCase() === this.currentSymbolCode
        );
        if (activeState && String(activeState.state || '').toLowerCase() === 'open') {
          this.emitStatus('connected', 20);
        }
      });

      connection.onreconnecting(() => {
        if (!this.isDestroyed) {
          this.isConnected = false;
          this.emitStatus('connecting');
        }
      });

      connection.onreconnected(async () => {
        if (!this.isDestroyed) {
          this.isConnected = true;
          this.emitStatus('connected', 20);
          try {
            const symbolsToSub = Array.from(new Set([this.currentSymbolCode, ...this.additionalSymbols]));
            await connection.invoke('Subscribe', symbolsToSub);
          } catch {
            // ignore
          }
        }
      });

      connection.onclose(() => {
        if (!this.isDestroyed) {
          this.isConnected = false;
          this.emitStatus('disconnected');
        }
      });

      await connection.start();
      this.hubConnection = connection;
      this.isConnected = true;
      const latency = Math.max(10, Date.now() - this.pingStartTime);
      this.emitStatus('connected', Math.min(latency, 100));

      // Subscribe to active symbol ticks and additional symbols on BiQuote SignalR Hub
      const symbolsToSub = Array.from(new Set([this.currentSymbolCode, ...this.additionalSymbols]));
      await connection.invoke('Subscribe', symbolsToSub);
    } catch (err: any) {
      // Graceful fallback: If skipNegotiation is rejected in restrictive proxies, retry with negotiation
      try {
        const fallbackConn = new signalR.HubConnectionBuilder()
          .withUrl('https://biquote.io/hubs/tick', {
            skipNegotiation: false,
            transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.ServerSentEvents | signalR.HttpTransportType.LongPolling,
          })
          .withAutomaticReconnect([0, 1000, 2000, 5000, 10000])
          .configureLogging(signalR.LogLevel.None)
          .build();

        fallbackConn.on('ReceiveTick', (tick: BiquoteTick) => {
          this.handleIncomingTick(tick);
        });

        fallbackConn.on('ReceiveSubscriptionState', (states: Array<{ symbol?: string; state?: string }>) => {
          if (!Array.isArray(states) || this.isBrokerChartActive()) return;
          const activeState = states.find(
            (s) => String(s?.symbol || '').toUpperCase() === this.currentSymbolCode
          );
          if (activeState && String(activeState.state || '').toLowerCase() === 'open') {
            this.emitStatus('connected', 35);
          }
        });

        fallbackConn.onreconnecting(() => {
          if (!this.isDestroyed) {
            this.isConnected = false;
            this.emitStatus('connecting');
          }
        });

        fallbackConn.onreconnected(async () => {
          if (!this.isDestroyed) {
            this.isConnected = true;
            this.emitStatus('connected', 35);
            try {
              const symbolsToSub = Array.from(new Set([this.currentSymbolCode, ...this.additionalSymbols]));
              await fallbackConn.invoke('Subscribe', symbolsToSub);
            } catch {}
          }
        });

        fallbackConn.onclose(() => {
          if (!this.isDestroyed) {
            this.isConnected = false;
            this.emitStatus('disconnected');
          }
        });

        await fallbackConn.start();
        this.hubConnection = fallbackConn;
        this.isConnected = true;
        this.emitStatus('connected', 35);
        const symbolsToSub = Array.from(new Set([this.currentSymbolCode, ...this.additionalSymbols]));
        await fallbackConn.invoke('Subscribe', symbolsToSub);
      } catch (fallbackErr) {
        this.isConnected = false;
        this.emitStatus('connected', 70, 'Fallback Fast-Polling Active');
      }
    }
  }

  private handleIncomingTick(tick: BiquoteTick, isSnapshotFallback = false) {
    if (!tick || !tick.symbol) return;
    if (tick.stale === true || String(tick.marketState || '').toLowerCase() === 'closed') return;
    const quoteAge = Number((tick as any).quoteAgeSeconds);
    if (isSnapshotFallback && Number.isFinite(quoteAge) && quoteAge > 45) return;

    const tickSymbol = String(tick.symbol).toUpperCase();

    // Calculate mid market price with fallback to bid/ask/last
    const price = typeof tick.mid === 'number' && tick.mid > 0
      ? tick.mid
      : typeof tick.bid === 'number' && typeof tick.ask === 'number' && tick.bid > 0 && tick.ask > 0
        ? (tick.bid + tick.ask) / 2
        : typeof tick.bid === 'number' && tick.bid > 0
          ? tick.bid
          : typeof tick.last === 'number' && tick.last > 0
            ? tick.last
            : 0;

    if (price <= 0) return;

    const nowSec = Math.floor(Date.now() / 1000);
    const tickEpoch = tick.timestamp
      ? Math.floor(new Date(tick.timestamp).getTime() / 1000)
      : nowSec;
    const baselinePrice = this.latestKnownPrice ?? this.currentCandle?.close ?? null;
    const priceChanged = baselinePrice !== null ? baselinePrice !== price : false;

    if (isSnapshotFallback) {
      if (nowSec - tickEpoch > 45) return;
      if (!priceChanged && this.lastTickEpoch >= tickEpoch) return;
    }

    // Broadcast tick across the singleton channel (for pair lists, quote tickers, etc.)
    this.latestTick = tick;
    for (const listener of this.tickListeners) {
      try {
        listener(tick, this.currentCandle, false);
      } catch {}
    }

    // If tick is for currently charted pair (and NOT in broker chart mode), micro-update the active candle in O(1)
    if (!this.isBrokerChartActive() && tickSymbol === this.currentSymbolCode) {
      this.lastTickEpoch = tickEpoch;
      this.latestKnownPrice = price;
      this.emitPrice(price, tick);
      const isExpiredBar = Boolean(
        this.currentCandle && nowSec >= this.currentCandle.time + Math.max(1, this.currentGranularity) + 15
      );
      const isFreshSnapshot = isSnapshotFallback && nowSec - tickEpoch <= 15;
      const isLiveTick = !isSnapshotFallback || isFreshSnapshot || (priceChanged && !isExpiredBar && nowSec - tickEpoch <= 45);
      this.updateLiveCandle(price, tickEpoch, 'biquote', {
        isLiveTick,
        source: 'biquote',
        fromSnapshot: isSnapshotFallback,
        priceChanged,
        tickEpochSec: tickEpoch,
      });
    }
  }

  /**
   * 3. Pembaruan Grafis Inkremental (candlestickSeries.update)
   * Updates ONLY the 1 active candle (High, Low, Close) in O(1) time complexity.
   * Completely avoids full-array re-draws and delivers solid 60 FPS fluidity.
   */
  public pushBrokerTick(
    symbolOrId: string,
    tickData: {
      bid?: number;
      ask?: number;
      last?: number;
      volume?: number;
      time?: number;
      timeMsc?: number;
      fromSnapshot?: boolean;
    },
    allowExternalFallback = false
  ): boolean {
    if (this.isDestroyed || (!allowExternalFallback && !this.isBrokerChartActive())) return false;
    const incomingSym = this.extractRawBrokerSymbol(symbolOrId);
    const activeSym = this.extractRawBrokerSymbol(this.currentSymbolId);
    if (!incomingSym || !activeSym) return false;
    if (incomingSym !== activeSym && incomingSym.toLowerCase() !== activeSym.toLowerCase()) {
      return false;
    }

    const bid = Number(tickData.bid ?? 0);
    const ask = Number(tickData.ask ?? 0);
    const last = Number(tickData.last ?? 0);
    const validBid = Number.isFinite(bid) && bid > 0;
    const validAsk = Number.isFinite(ask) && ask > 0;
    const validLast = Number.isFinite(last) && last > 0;
    if (!validBid && !validAsk && !validLast) return false;
    if (validBid && validAsk) {
      if (ask < bid * 0.98 || (ask - bid) / bid > 0.15) return false;
    }

    // MetaTrader historical OHLC bars use Bid prices
    const price = validBid ? bid : validLast ? last : ask;
    if (!Number.isFinite(price) || price <= 0) return false;

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const rawMsc = Number(tickData.timeMsc ?? 0);
    const rawSec = Number(tickData.time ?? 0);
    let timeMsc =
      Number.isFinite(rawMsc) && rawMsc > 1e11
        ? Math.floor(rawMsc)
        : Number.isFinite(rawSec) && rawSec > 31_536_000
        ? Math.floor((rawSec > 1e11 ? rawSec / 1000 : rawSec) * 1000)
        : nowMs;
    if (timeMsc > nowMs + 120_000) timeMsc = nowMs;

    const dedupKey = `${activeSym}|${timeMsc}|${bid}|${ask}`;
    const baselinePrice = this.latestKnownPrice ?? this.currentCandle?.close ?? null;
    const priceChanged = baselinePrice !== null ? baselinePrice !== price : false;
    if (!tickData.fromSnapshot && !this.lastBrokerTickWasSnapshot) {
      if (this.lastBrokerTickMsc > 0 && timeMsc < this.lastBrokerTickMsc - (priceChanged ? 5000 : 1500)) {
        return false;
      }
      if (this.lastBrokerTickDedupKey === dedupKey) {
        return false;
      }
    }

    const monotonicMsc =
      this.lastBrokerTickMsc > 0 && !this.lastBrokerTickWasSnapshot
        ? Math.max(this.lastBrokerTickMsc, timeMsc)
        : timeMsc;
    const epochSec = Math.floor(monotonicMsc / 1000);
    const quoteAgeSec = nowSec - epochSec;
    const isExpiredBar = Boolean(
      this.currentCandle && nowSec >= this.currentCandle.time + Math.max(1, this.currentGranularity) + 15
    );

    if (tickData.fromSnapshot && !priceChanged && quoteAgeSec > 15 && (this.lastBrokerTickMsc >= monotonicMsc || quoteAgeSec > 45 || isExpiredBar)) {
      return false;
    }

    this.lastBrokerTickMsc = monotonicMsc;
    this.lastBrokerTickWasSnapshot = Boolean(tickData.fromSnapshot);
    this.lastBrokerTickDedupKey = dedupKey;
    this.lastTickEpoch = epochSec;
    this.latestKnownPrice = price;

    const tick: BiquoteTick = {
      symbol: activeSym,
      bid: validBid ? bid : price,
      ask: validAsk ? ask : price,
      last: price,
      mid: price,
      volume: typeof tickData.volume === 'number' ? tickData.volume : 1,
      timestamp: new Date(monotonicMsc).toISOString(),
      source: 'mrpc',
    };
    this.latestTick = tick;

    for (const listener of this.tickListeners) {
      try {
        listener(tick, this.currentCandle, false);
      } catch {}
    }
    this.emitPrice(price, tick);
    this.emitStatus('connected', 15);

    if (this.hasLoadedHistory) {
      const isFreshSnapshot = Boolean(tickData.fromSnapshot) && quoteAgeSec <= 15;
      const isLiveTick = !tickData.fromSnapshot || isFreshSnapshot || (priceChanged && !isExpiredBar && quoteAgeSec <= 45);
      this.updateLiveCandle(price, epochSec, 'broker', {
        isLiveTick,
        source: 'broker',
        fromSnapshot: Boolean(tickData.fromSnapshot),
        priceChanged,
        tickEpochSec: epochSec,
      });
    }
    return true;
  }

  private updateLiveCandle(
    price: number,
    epoch: number,
    source: 'biquote' | 'broker' = 'biquote',
    meta?: LiveCandleMeta
  ) {
    if (this.isDestroyed || price <= 0) return;
    if (source === 'biquote' && this.isBrokerChartActive()) return;
    // Reject cross-symbol price contamination (e.g. BTCUSD ~49,500 leaking into XAUUSD ~3,600)
    if (
      this.currentCandle &&
      this.currentCandle.close > 0 &&
      isPriceRatioOutlier(price, this.currentCandle.close, 2.5)
    ) {
      return;
    }
    this.latestKnownPrice = price;

    // Do not create synthetic or orphaned live candles until historical data has arrived
    if (!this.hasLoadedHistory) {
      return;
    }

    const emitMeta: LiveCandleMeta = {
      ...(meta ?? {
        isLiveTick: true,
        source,
        tickEpochSec: epoch,
      }),
      symbolId: this.currentSymbolId,
      granularity: this.currentGranularity,
    };

    const gran = Math.max(1, this.currentGranularity);
    const bucketTime = getTimeframeBucket(epoch, gran);

    if (
      this.currentCandle &&
      (bucketTime < this.currentCandle.time ||
        (gran > 60 && bucketTime - this.currentCandle.time < gran * 0.7))
    ) {
      // Prevent regressing backward on clock skew or creating phantom bars from broker/UTC bucket offsets
      this.currentCandle.high = Math.max(this.currentCandle.high, price);
      this.currentCandle.low = Math.min(this.currentCandle.low, price);
      this.currentCandle.close = price;
      if (this.currentCandle.volume) {
        this.currentCandle.volume += 1;
      }
      this.emitLiveCandle(this.currentCandle, false, emitMeta);
      return;
    }

    if (!this.currentCandle || this.currentCandle.time !== bucketTime) {
      // Check if there is an intra-session gap between the last candle and incoming live tick (at least 120s for sub-minute TFs)
      if (this.currentCandle && bucketTime - this.currentCandle.time > Math.max(gran * 1.8, 120)) {
        if (!isScheduledMarketClosure(this.currentCandle.time, bucketTime) && Date.now() - this.lastSyncGapTime > 5000) {
          // Gap detected (e.g. app returned from background / sleep). Backfill missing data with cooldown guard.
          this.lastSyncGapTime = Date.now();
          this.syncGap(false);
          return;
        }
      }

      const isNew = this.currentCandle !== null;
      const openPrice = this.currentCandle ? this.currentCandle.close : price;
      this.currentCandle = {
        time: bucketTime,
        open: openPrice,
        high: Math.max(openPrice, price),
        low: Math.min(openPrice, price),
        close: price,
        volume: 1,
      };
      this.emitLiveCandle(this.currentCandle, isNew, emitMeta);
    } else {
      // O(1) Micro-update of High, Low, Close
      this.currentCandle.high = Math.max(this.currentCandle.high, price);
      this.currentCandle.low = Math.min(this.currentCandle.low, price);
      this.currentCandle.close = price;
      if (this.currentCandle.volume) {
        this.currentCandle.volume += 1;
      }
      this.emitLiveCandle(this.currentCandle, false, emitMeta);
    }
  }

  private emitLiveCandle(candle: Candle, isNew: boolean, meta?: LiveCandleMeta) {
    this.onLiveUpdateCallback?.(candle, isNew, meta);
    for (const listener of this.liveCandleListeners) {
      try {
        listener(candle, isNew, meta);
      } catch {}
    }
  }

  private emitPrice(price: number, tick: BiquoteTick) {
    for (const listener of this.priceListeners) {
      try {
        listener(price, tick);
      } catch {}
    }
  }

  private emitStatus(status: ConnectionStatus, latencyMs?: number, msg?: string) {
    this.onStatusCallback?.(status, latencyMs, msg);
    for (const listener of this.statusListeners) {
      try {
        listener(status, latencyMs, msg);
      } catch {}
    }
  }

  private emitHistory(candles: Candle[], symbolId: string, granularity: number) {
    this.onHistoryCallback?.(candles, symbolId, granularity);
    for (const listener of this.historyListeners) {
      try {
        listener(candles, symbolId, granularity);
      } catch {}
    }
  }

  /**
   * Loads authentic historical OHLC candles from Biquote with zero synthetic padding.
   * If stored cached candles exist, immediately renders them (0ms delay) and fetches
   * authentic full history or incremental delta from the server.
   */
  public async loadHistoryCandles(symbolCode: string, granularity: number, forceRefresh: boolean = false) {
    const reqId = ++this.historyRequestId;
    const targetSymbolId = this.currentSymbolId;
    const { fetchInterval } = mapGranularityToBiquoteInterval(granularity);

    if (this.historyRetryTimer !== null) {
      clearTimeout(this.historyRetryTimer);
      this.historyRetryTimer = null;
    }

    try {
      this.onLoadingStateCallback?.(true, false);

      // 1. First check local memory tier & IndexedDB cache for immediate zero-latency display
      let cached = loadCandlesCache(targetSymbolId, granularity);
      if (!cached || cached.length < 50) {
        cached = await loadCandlesCacheAsync(targetSymbolId, granularity);
      }

      // Drop stale request if user already switched to another timeframe
      if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity) {
        return;
      }

      if (cached && cached.length >= 20 && !isCandlesMatchingGranularity(cached, granularity)) {
        if (granularity > 60) {
          const aggregated = aggregateCandlesToTimeframe(cached, granularity);
          if (isCandlesMatchingGranularity(aggregated, granularity)) {
            cached = aggregated;
            saveCandlesCache(targetSymbolId, granularity, cached);
          } else {
            cached = null;
          }
        } else {
          cached = null;
        }
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const isBrokerChart = targetSymbolId.startsWith('bq_broker_') && Boolean(journalService.getSession());
      const minDeepThreshold = isBrokerChart || granularity >= 604800 ? 10 : 20;

      if (cached && cached.length >= minDeepThreshold && isCandlesMatchingGranularity(cached, granularity)) {
        const hasGap = hasRecentIntraSessionGap(cached, granularity);
        const latestTime = cached[cached.length - 1].time;
        const elapsedSec = Math.max(0, nowSec - latestTime);
        const missingBars = Math.ceil(elapsedSec / granularity);
        const isWeekendGap = isWeekendMarketBreak(latestTime, nowSec);

        // ALWAYS display existing valid cached candles immediately (0ms stale-while-revalidate)
        // so users never get stuck on "MEMUAT DATA CHART LIVE..." while delta refreshes in background
        this.currentCandle = { ...cached[cached.length - 1] };
        this.hasLoadedHistory = true;
        this.emitHistory(cached, targetSymbolId, granularity);
        this.emitStatus('connected');
        this.onLoadingStateCallback?.(false, false);

        if (!hasGap && !forceRefresh && (missingBars <= 500 || isWeekendGap || cached.length >= 200)) {
          if ((isBrokerChart || cached.length >= 200) && (missingBars <= 1 || isWeekendGap)) {
            return;
          }

          if (isBrokerChart) {
            const neededBroker = Math.min(1000, Math.max(120, missingBars + 30));
            const brokerCandles = await this.fetchAndNormalizeBrokerCandles(targetSymbolId, granularity, neededBroker);
            if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity || this.currentSymbolId !== targetSymbolId) {
              return;
            }
            if (brokerCandles.length > 0) {
              const merged = mergeCandleArrays(cached, brokerCandles, granularity);
              const lastCandle = merged[merged.length - 1];
              this.currentCandle = { ...lastCandle };
              this.hasLoadedHistory = true;
              saveCandlesCache(targetSymbolId, granularity, merged, { immediate: true });
              this.emitHistory(merged, targetSymbolId, granularity);
              this.emitStatus('connected');
              return;
            }
            return;
          }

          // Cache exists without internal gap -> fetch ONLY incremental delta instead of reloading 50,000 bars
          const deltaStart = Math.max(1, latestTime - granularity * 3);
          const deltaLimit = Math.min(50000, Math.max(150, missingBars + 30));
          const deltaUrl = `/api/tradingview/history?symbol=${symbolCode}&interval=${fetchInterval}&start=${deltaStart}&limit=${deltaLimit}&granularity=${granularity}`;
          try {
            const resDelta = await fetch(deltaUrl, { signal: AbortSignal.timeout(12000) });
            if (resDelta.ok) {
              const deltaData: BiquoteOHLCResponse = await resDelta.json();
              if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity) {
                return;
              }

              if (deltaData && Array.isArray(deltaData.bars) && deltaData.bars.length > 0) {
                if (deltaData.bars.length > 1000) await yieldToMainThread();
                let deltaCandles: Candle[] = deltaData.bars
                  .map((b) => ({
                    time:
                      typeof b.epoch === 'number' && b.epoch > 0
                        ? b.epoch
                        : Math.floor(new Date(b.openTime).getTime() / 1000),
                    open: Number(b.open),
                    high: Number(b.high),
                    low: Number(b.low),
                    close: Number(b.close),
                    volume: Number(b.tickVolume || b.volume || 1),
                  }))
                  .filter((c) => !isNaN(c.time) && c.time > 0 && !isNaN(c.close) && c.close > 0)
                  .sort((a, b) => a.time - b.time);

                if (granularity > 60 && deltaCandles.length > 1 && !isCandlesMatchingGranularity(deltaCandles, granularity)) {
                  deltaCandles = aggregateCandlesToTimeframe(deltaCandles, granularity);
                }

                if (deltaCandles.length > 0) {
                  const merged = mergeCandleArrays(cached, deltaCandles, granularity);
                  if (!hasRecentIntraSessionGap(merged, granularity)) {
                    const lastCandle = merged[merged.length - 1];
                    this.currentCandle = { ...lastCandle };
                    this.hasLoadedHistory = true;
                    saveCandlesCache(targetSymbolId, granularity, merged);
                    this.emitHistory(merged, targetSymbolId, granularity);
                    this.emitStatus('connected');
                    this.onLoadingStateCallback?.(false, false);
                    return;
                  }
                }
              }
            }
          } catch {
            // Fallback to full fetch below if delta failed
          }
        }
      }

      // BROKER-ONLY: When viewing a MetaTrader broker symbol (bq_broker_*), exclusively use authentic broker OHLC bars.
      // Never fallback to TradingView/OANDA prices or pollute broker cache keys with third-party feeds.
      if (isBrokerChart) {
        const brokerCandles = await this.fetchAndNormalizeBrokerCandles(targetSymbolId, granularity, 1000);
        if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity || this.currentSymbolId !== targetSymbolId) {
          return;
        }
        if (brokerCandles.length > 0) {
          const canMergeCache = Boolean(
            cached &&
            cached.length > 0 &&
            isCandlesMatchingGranularity(cached, granularity) &&
            !hasRecentIntraSessionGap(cached, granularity) &&
            cached[0].time < brokerCandles[0].time
          );
          const finalBroker = canMergeCache
            ? mergeCandleArrays(cached!, brokerCandles, granularity)
            : brokerCandles;

          this.currentCandle = { ...finalBroker[finalBroker.length - 1] };
          this.hasLoadedHistory = true;
          saveCandlesCache(targetSymbolId, granularity, finalBroker, { immediate: true });
          this.emitHistory(finalBroker, targetSymbolId, granularity);
          this.emitStatus('connected');
          return;
        }
        return;
      }

      // Query TradingView WebSocket history directly for historical candles (non-broker charts)
      let data: BiquoteOHLCResponse | null = null;
      const tvUrl = `/api/tradingview/history?symbol=${symbolCode}&interval=${fetchInterval}&limit=50000&granularity=${granularity}`;
      const maxTvAttempts = 3;
      const tvTimeoutMs = 25000;

      for (let attempt = 0; attempt < maxTvAttempts; attempt++) {
        if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity) {
          return;
        }
        try {
          const resTv = await fetch(tvUrl, { signal: AbortSignal.timeout(tvTimeoutMs) });
          if (resTv.ok) {
            const parsed: BiquoteOHLCResponse = await resTv.json();
            if (parsed && Array.isArray(parsed.bars) && parsed.bars.length > 0) {
              data = parsed;
              break;
            }
          }
        } catch {
          // Retry on slow connection or transient timeout
        }
        if (attempt < maxTvAttempts - 1) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }

      if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity) {
        return;
      }

      if (data && Array.isArray(data.bars) && data.bars.length > 0) {
        const rawCandles: Candle[] = data.bars
          .map((b) => {
            const time = Math.floor(new Date(b.openTime).getTime() / 1000);
            return {
              time,
              open: Number(b.open),
              high: Number(b.high),
              low: Number(b.low),
              close: Number(b.close),
              volume: Number(b.tickVolume || b.volume || 1),
            };
          })
          .filter((c) => !isNaN(c.time) && c.time > 0 && !isNaN(c.close) && c.close > 0)
          .sort((a, b) => a.time - b.time);

        let finalCandles = sanitizeCrossSymbolOutlierCandles(rawCandles, null, granularity);
        if (granularity > 60 && finalCandles.length > 1) {
          if (!isCandlesMatchingGranularity(finalCandles, granularity)) {
            finalCandles = aggregateCandlesToTimeframe(finalCandles, granularity);
          }
          finalCandles = deduplicateCollidingBarsClient(finalCandles, granularity);
        }

        // Only merge with cached if cached genuinely matches this granularity and has older data
        if (
          cached &&
          cached.length > 0 &&
          isCandlesMatchingGranularity(cached, granularity) &&
          finalCandles.length > 0 &&
          cached[0].time < finalCandles[0].time
        ) {
          const freshAnchor = getMedianClosePrice(finalCandles.slice(-Math.min(finalCandles.length, 60)));
          const cleanCached = sanitizeCrossSymbolOutlierCandles(cached, freshAnchor, granularity);
          if (cleanCached.length > 0) {
            finalCandles = mergeCandleArrays(cleanCached, finalCandles, granularity);
          }
        }

        if (this.historyRequestId !== reqId || this.isDestroyed || this.currentGranularity !== granularity || this.currentSymbolId !== targetSymbolId) {
          return;
        }

        if (finalCandles.length > 0 && isCandlesMatchingGranularity(finalCandles, granularity)) {
          // Harmonize latest candle with latest known price if in the same bucket and price regime
          const lastCandle = finalCandles[finalCandles.length - 1];
          if (
            this.latestKnownPrice &&
            this.latestKnownPrice > 0 &&
            !isPriceRatioOutlier(this.latestKnownPrice, lastCandle.close, 2.5)
          ) {
            const gran = Math.max(1, granularity);
            const tickEpoch = this.latestTick?.timestamp
              ? Math.floor(new Date(this.latestTick.timestamp).getTime() / 1000)
              : Math.floor(Date.now() / 1000);
            const tickBucket = getTimeframeBucket(tickEpoch, gran);
            if (lastCandle.time === tickBucket) {
              lastCandle.close = this.latestKnownPrice;
              lastCandle.high = Math.max(lastCandle.high, this.latestKnownPrice);
              lastCandle.low = Math.min(lastCandle.low, this.latestKnownPrice);
            }
          }

          this.currentCandle = { ...lastCandle };
          this.hasLoadedHistory = true;
          saveCandlesCache(targetSymbolId, granularity, finalCandles, { immediate: true });
          this.emitHistory(finalCandles, targetSymbolId, granularity);
          this.emitStatus('connected');
        }
      }
    } catch {
      // Handled below via retry guard
    } finally {
      if (this.historyRequestId === reqId) {
        if (this.hasLoadedHistory) {
          this.onLoadingStateCallback?.(false, false);
        } else if (!this.isDestroyed && this.currentGranularity === granularity && this.currentSymbolId === targetSymbolId) {
          // Keep loading screen visible until data completes, and auto-retry quickly
          this.onLoadingStateCallback?.(true, false);
          this.historyRetryTimer = window.setTimeout(() => {
            this.historyRetryTimer = null;
            if (
              this.historyRequestId === reqId &&
              !this.isDestroyed &&
              !this.hasLoadedHistory &&
              this.currentGranularity === granularity &&
              this.currentSymbolId === targetSymbolId
            ) {
              this.loadHistoryCandles(symbolCode, granularity, true);
            }
          }, 1200);
        }
      }
    }
  }

  private async fetchAndNormalizeBrokerCandles(
    targetSymbolId: string,
    granularity: number,
    count: number = 600,
    beforeEpoch?: number
  ): Promise<Candle[]> {
    const rawBrokerSym = this.extractRawBrokerSymbol(targetSymbolId);
    if (!rawBrokerSym || !journalService.getSession()) return [];
    const brokerCandles = await journalService.fetchBrokerBars(rawBrokerSym, granularity, count, beforeEpoch);
    if (!brokerCandles || brokerCandles.length === 0) return [];
    if (brokerCandles.length > 600) {
      await yieldToMainThread();
    }

    let cleanedBroker = brokerCandles
      .filter((c) => typeof c.time === 'number' && c.time > 0 && typeof c.close === 'number' && c.close > 0)
      .sort((a, b) => a.time - b.time);

    if (granularity > 60 && cleanedBroker.length > 1 && !isCandlesMatchingGranularity(cleanedBroker, granularity)) {
      cleanedBroker = aggregateCandlesToTimeframe(cleanedBroker, granularity);
    }
    if (granularity > 60) {
      cleanedBroker = deduplicateCollidingBarsClient(cleanedBroker, granularity);
    }

    return cleanedBroker;
  }

  /**
   * Fast Polling Fallback (only activates if SignalR is disconnected or stalled)
   */
  private startFallbackPolling() {
    this.stopFallbackPolling();
    this.isPollingActive = true;

    const poll = async () => {
      if (!this.isPollingActive || this.isDestroyed || this.isPollInFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      // Skip HTTP fetch only while SignalR is actively pushing fresh ticks (within last 1.5s)
      const nowSec = Math.floor(Date.now() / 1000);
      if (this.isConnected && this.lastTickEpoch > 0 && nowSec - this.lastTickEpoch < 1.5) {
        return;
      }

      this.isPollInFlight = true;
      const code = this.currentSymbolCode;
      try {
        const tickData = await this.fetchQuoteFast(code);

        if (tickData && tickData.symbol && code && String(tickData.symbol).toUpperCase() === String(code).toUpperCase()) {
          if (tickData.stale === true || String(tickData.marketState || '').toLowerCase() === 'closed') {
            return;
          }
          this.handleIncomingTick(tickData, true);
          if (!this.isConnected) {
            this.emitStatus('connected', 30);
          }
        }
      } catch {
        // ignore
      } finally {
        this.isPollInFlight = false;
      }
    };

    // First immediate poll
    void poll();
    this.pollInterval = window.setInterval(poll, 900);
  }

  private stopFallbackPolling() {
    this.isPollingActive = false;
    if (this.pollInterval !== null) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  public async loadMoreHistory(oldestEpochSec: number) {
    const reqSymbolId = this.currentSymbolId;
    const reqSymbolCode = this.currentSymbolCode;
    const reqGranularity = this.currentGranularity;
    const boundaryEpoch = Math.floor(Number(oldestEpochSec) || 0);
    if (boundaryEpoch <= 0) {
      this.onLoadingStateCallback?.(false, true);
      return;
    }

    const seriesKey = `${reqSymbolId}_${reqGranularity}`;
    const exhaustedBound = this.exhaustedHistoryBounds.get(seriesKey);
    if (exhaustedBound !== undefined && boundaryEpoch <= exhaustedBound) {
      this.onLoadingStateCallback?.(false, true);
      return;
    }

    const inflightKey = `${seriesKey}_${boundaryEpoch}`;
    const existingPromise = this.loadMoreInFlight.get(inflightKey);
    if (existingPromise) {
      return existingPromise;
    }

    const run = (async () => {
      try {
        this.onLoadingStateCallback?.(true, true);

        // 1. Cache-first: Always check memory + FULL IndexedDB for already-loaded older bars before hitting network
        let cached = loadCandlesCache(reqSymbolId, reqGranularity);
        if (!cached || cached.length <= 350) {
          const fullCached = await loadCandlesCacheAsync(reqSymbolId, reqGranularity);
          if (fullCached && fullCached.length > (cached?.length || 0)) {
            cached = fullCached;
          }
        }
        if (this.currentSymbolId !== reqSymbolId || this.currentGranularity !== reqGranularity || this.isDestroyed) {
          return;
        }
        if (cached && cached.length > 0 && isCandlesMatchingGranularity(cached, reqGranularity)) {
          const cachedOlder = cached.filter((c) => c.time < boundaryEpoch);
          if (cachedOlder.length >= 100) {
            await yieldToMainThread();
            if (this.currentSymbolId === reqSymbolId && this.currentGranularity === reqGranularity && !this.isDestroyed) {
              this.onEarlierHistoryCallback?.(cachedOlder.slice(-3000));
            }
            return;
          }
        }

        const isBrokerChart = reqSymbolId.startsWith('bq_broker_') && Boolean(journalService.getSession());
        if (isBrokerChart) {
          const fetchBeforeEpoch =
            cached && cached.length > 0 && cached[0].time < boundaryEpoch
              ? cached[0].time
              : boundaryEpoch;
          const brokerCandles = await this.fetchAndNormalizeBrokerCandles(reqSymbolId, reqGranularity, 1000, fetchBeforeEpoch);
          if (this.currentSymbolId !== reqSymbolId || this.currentGranularity !== reqGranularity || this.isDestroyed) {
            return;
          }
          const earlierBroker = brokerCandles.filter((c) => c.time < fetchBeforeEpoch);
          if (earlierBroker.length > 0) {
            const combinedBroker =
              cached && cached.length > 0
                ? mergeCandleArrays(earlierBroker, cached, reqGranularity)
                : earlierBroker;
            saveCandlesCache(reqSymbolId, reqGranularity, combinedBroker);
            this.onEarlierHistoryCallback?.(combinedBroker.filter((c) => c.time < boundaryEpoch).slice(-3000));
          } else if (cached && cached.some((c) => c.time < boundaryEpoch)) {
            this.onEarlierHistoryCallback?.(cached.filter((c) => c.time < boundaryEpoch).slice(-3000));
          } else {
            this.exhaustedHistoryBounds.set(seriesKey, fetchBeforeEpoch);
          }
          return;
        }

        const { fetchInterval } = mapGranularityToBiquoteInterval(reqGranularity);
        // Fetch bounded 3,000-bar batch so JSON transfer & chart prepend stay fast and lag-free on infinite scroll
        const tvUrl = `/api/tradingview/history?symbol=${reqSymbolCode}&interval=${fetchInterval}&limit=3000&end=${boundaryEpoch}&granularity=${reqGranularity}`;
        let data: BiquoteOHLCResponse | null = null;
        try {
          const resTv = await fetch(tvUrl, { signal: AbortSignal.timeout(15000) });
          if (resTv.ok) {
            data = await resTv.json();
          }
        } catch {
          // ignore
        }

        if (this.currentSymbolId !== reqSymbolId || this.currentGranularity !== reqGranularity || this.isDestroyed) {
          return;
        }

        if (data && Array.isArray(data.bars) && data.bars.length > 0) {
          if (data.bars.length > 800) {
            await yieldToMainThread();
          }
          let earlier: Candle[] = data.bars
            .map((b) => ({
              time:
                typeof b.epoch === 'number' && b.epoch > 0
                  ? b.epoch
                  : Math.floor(new Date(b.openTime).getTime() / 1000),
              open: Number(b.open),
              high: Number(b.high),
              low: Number(b.low),
              close: Number(b.close),
              volume: Number(b.tickVolume || b.volume || 1),
            }))
            .filter((c) => c.time < boundaryEpoch && !isNaN(c.time) && !isNaN(c.close) && c.close > 0)
            .sort((a, b) => a.time - b.time);

          if (reqGranularity > 60 && earlier.length > 1) {
            if (!isCandlesMatchingGranularity(earlier, reqGranularity)) {
              earlier = aggregateCandlesToTimeframe(earlier, reqGranularity);
            }
            earlier = deduplicateCollidingBarsClient(earlier, reqGranularity);
          }

          if (this.currentSymbolId !== reqSymbolId || this.currentGranularity !== reqGranularity || this.isDestroyed) {
            return;
          }

          if (earlier.length > 0) {
            const combinedTv =
              cached && cached.length > 0
                ? mergeCandleArrays(earlier, cached, reqGranularity)
                : earlier;
            saveCandlesCache(reqSymbolId, reqGranularity, combinedTv);
            this.onEarlierHistoryCallback?.(combinedTv.filter((c) => c.time < boundaryEpoch).slice(-3000));
          } else {
            this.exhaustedHistoryBounds.set(seriesKey, boundaryEpoch);
          }
        } else if (data && Array.isArray(data.bars) && data.bars.length === 0) {
          this.exhaustedHistoryBounds.set(seriesKey, boundaryEpoch);
        }
      } catch {
        // ignore
      } finally {
        this.loadMoreInFlight.delete(inflightKey);
        this.onLoadingStateCallback?.(false, true);
      }
    })();

    this.loadMoreInFlight.set(inflightKey, run);
    return run;
  }

  /**
   * Seamlessly fetches and backfills missing bars when returning from background or when a gap is detected.
   * Completely loads until all data is finished ("memuat sampai semua data selesai") without changing UI.
   */
  public async syncGap(force = false) {
    if (this.isSyncingGap && !force) return;
    this.isSyncingGap = true;

    try {
      this.onLoadingStateCallback?.(true, false);
      const symbolCode = this.currentSymbolCode;
      const targetSymbolId = this.currentSymbolId;
      const granularity = this.currentGranularity;
      const isBrokerChart = targetSymbolId.startsWith('bq_broker_') && Boolean(journalService.getSession());

      if (isBrokerChart) {
        const brokerCandles = await this.fetchAndNormalizeBrokerCandles(targetSymbolId, granularity, 600);
        if (this.isDestroyed || this.currentGranularity !== granularity || this.currentSymbolId !== targetSymbolId) {
          return;
        }
        if (brokerCandles.length > 0) {
          const cached = loadCandlesCache(targetSymbolId, granularity);
          const canMergeCache = Boolean(
            cached &&
            cached.length > 0 &&
            isCandlesMatchingGranularity(cached, granularity) &&
            !hasRecentIntraSessionGap(cached, granularity) &&
            cached[0].time < brokerCandles[0].time
          );
          const finalCandles = canMergeCache
            ? mergeCandleArrays(cached!, brokerCandles, granularity)
            : brokerCandles;

          this.currentCandle = { ...finalCandles[finalCandles.length - 1] };
          this.hasLoadedHistory = true;
          saveCandlesCache(targetSymbolId, granularity, finalCandles);
          this.emitHistory(finalCandles, targetSymbolId, granularity);
          this.emitStatus('connected');
        }
        return;
      }

      const { fetchInterval } = mapGranularityToBiquoteInterval(granularity);
      const tvUrl = `/api/tradingview/history?symbol=${symbolCode}&interval=${fetchInterval}&limit=50000&granularity=${granularity}`;
      let data: BiquoteOHLCResponse | null = null;
      try {
        const resTv = await fetch(tvUrl, { signal: AbortSignal.timeout(8000) });
        if (resTv.ok) {
          data = await resTv.json();
        }
      } catch {}

      if (this.isDestroyed || this.currentGranularity !== granularity || this.currentSymbolId !== targetSymbolId) {
        return;
      }

      if (data && Array.isArray(data.bars) && data.bars.length > 0) {
        let freshCandles: Candle[] = data.bars
          .map((b) => ({
            time: Math.floor(new Date(b.openTime).getTime() / 1000),
            open: Number(b.open),
            high: Number(b.high),
            low: Number(b.low),
            close: Number(b.close),
            volume: Number(b.tickVolume || b.volume || 1),
          }))
          .filter((c) => !isNaN(c.time) && c.time > 0 && !isNaN(c.close) && c.close > 0)
          .sort((a, b) => a.time - b.time);

        freshCandles = sanitizeCrossSymbolOutlierCandles(freshCandles, null, granularity);
        if (granularity > 60 && freshCandles.length > 1) {
          if (!isCandlesMatchingGranularity(freshCandles, granularity)) {
            freshCandles = aggregateCandlesToTimeframe(freshCandles, granularity);
          }
          freshCandles = deduplicateCollidingBarsClient(freshCandles, granularity);
        }

        // Guard against stale async syncGap responses arriving after the user switched symbol/timeframe
        if (
          this.isDestroyed ||
          this.currentSymbolId !== targetSymbolId ||
          this.currentGranularity !== granularity
        ) {
          return;
        }

        if (freshCandles.length > 0 && isCandlesMatchingGranularity(freshCandles, granularity)) {
          const cached = loadCandlesCache(targetSymbolId, granularity);
          let finalCandles = freshCandles;
          if (
            cached &&
            cached.length > 0 &&
            isCandlesMatchingGranularity(cached, granularity) &&
            cached[0].time < freshCandles[0].time
          ) {
            const freshAnchor = getMedianClosePrice(freshCandles.slice(-Math.min(freshCandles.length, 60)));
            const cleanCached = sanitizeCrossSymbolOutlierCandles(cached, freshAnchor, granularity);
            if (cleanCached.length > 0) {
              finalCandles = mergeCandleArrays(cleanCached, freshCandles, granularity);
            }
          }

          const lastCandle = finalCandles[finalCandles.length - 1];
          if (
            this.latestKnownPrice &&
            this.latestKnownPrice > 0 &&
            !isPriceRatioOutlier(this.latestKnownPrice, lastCandle.close, 2.5)
          ) {
            const gran = Math.max(1, granularity);
            const tickEpoch = this.latestTick?.timestamp
              ? Math.floor(new Date(this.latestTick.timestamp).getTime() / 1000)
              : Math.floor(Date.now() / 1000);
            const tickBucket = getTimeframeBucket(tickEpoch, gran);
            if (lastCandle.time === tickBucket) {
              lastCandle.close = this.latestKnownPrice;
              lastCandle.high = Math.max(lastCandle.high, this.latestKnownPrice);
              lastCandle.low = Math.min(lastCandle.low, this.latestKnownPrice);
            }
          }

          this.currentCandle = { ...lastCandle };
          this.hasLoadedHistory = true;
          saveCandlesCache(targetSymbolId, granularity, finalCandles);
          this.emitHistory(finalCandles, targetSymbolId, granularity);
          this.emitStatus('connected');
        }
      }
    } catch {
    } finally {
      this.isSyncingGap = false;
      this.onLoadingStateCallback?.(false, false);
    }
  }

  public changeSubscription(symbolId: string, granularity: number) {
    this.isDestroyed = false;
    if (this.historyRetryTimer !== null) {
      clearTimeout(this.historyRetryTimer);
      this.historyRetryTimer = null;
    }
    const newCode = this.extractCode(symbolId);
    const symbolChanged = newCode !== this.currentSymbolCode;
    const oldCode = this.currentSymbolCode;
    this.currentSymbolId = symbolId;
    this.currentSymbolCode = newCode;
    this.currentGranularity = granularity;
    this.currentCandle = null;
    this.hasLoadedHistory = false;
    this.latestKnownPrice = null;
    this.latestTick = null;
    this.lastTickEpoch = 0;
    this.lastBrokerTickMsc = 0;
    this.lastBrokerTickWasSnapshot = false;
    this.lastBrokerTickDedupKey = '';

    const isBrokerMode = symbolId.startsWith('bq_broker_') && Boolean(journalService.getSession());
    if (isBrokerMode) {
      this.stopFallbackPolling();
      if (this.hubConnection && this.isConnected && !this.additionalSymbols.has(oldCode)) {
        this.hubConnection.invoke('Unsubscribe', [oldCode]).catch(() => {});
      }
    } else {
      if (!this.hubConnection) {
        this.initSignalRConnection();
        this.startFallbackPolling();
      } else if (this.isConnected && symbolChanged) {
        if (!this.additionalSymbols.has(oldCode)) {
          this.hubConnection.invoke('Unsubscribe', [oldCode]).catch(() => {});
        }
        const activeList = Array.from(new Set([newCode, ...this.additionalSymbols]));
        this.hubConnection.invoke('Subscribe', activeList).catch(() => {});
      } else if (!this.isPollingActive) {
        this.startFallbackPolling();
      }
    }

    // Instant cold start for new symbol/timeframe
    this.loadHistoryCandles(newCode, granularity);
    if (!isBrokerMode) {
      this.fetchPriceSnapshot(newCode);
    }
  }

  public reconnect() {
    this.exhaustedHistoryBounds.clear();
    this.loadMoreInFlight.clear();
    this.disconnect();
    this.isDestroyed = false;
    this.connect(this.currentSymbolId, this.currentGranularity);
  }

  public disconnect() {
    this.isDestroyed = true;
    this.stopFallbackPolling();
    if (this.historyRetryTimer !== null) {
      clearTimeout(this.historyRetryTimer);
      this.historyRetryTimer = null;
    }

    this.currentCandle = null;
    this.hasLoadedHistory = false;
    this.latestKnownPrice = null;
    this.latestTick = null;
    this.lastTickEpoch = 0;

    if (this.hubConnection) {
      try {
        this.hubConnection.invoke('Unsubscribe', [this.currentSymbolCode]).catch(() => {});
        this.hubConnection.stop().catch(() => {});
      } catch {
        // ignore
      }
      this.hubConnection = null;
    }
    this.isConnected = false;
  }
}

export const biquoteService = new BiquoteService();
