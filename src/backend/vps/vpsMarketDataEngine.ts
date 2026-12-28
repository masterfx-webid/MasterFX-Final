import { EventEmitter } from 'node:events';
import * as signalR from '@microsoft/signalr';
import WsWebSocket from 'ws';
import type { Candle, VpsMarketSource, VpsSubsystemHealth } from '../../types';
import {
  aggregateCandlesToTimeframe,
  deduplicateCollidingBarsClient,
  getMedianClosePrice,
  getTimeframeBucket,
  hasRecentIntraSessionGap,
  isCandlesMatchingGranularity,
  isPriceRatioOutlier,
  isScheduledMarketClosure,
  mergeCandleArrays,
  sanitizeCrossSymbolOutlierCandles,
} from '../../utils/cache';
import { fetchTradingViewCandles } from '../services/tradingViewService';
import { handleJournalBars, handleJournalQuotes } from '../routes/journal';
import { mrpcStreamManager, type DownstreamStreamEvent } from '../services/mrpcStreamManager';
import { collectStrategySymbolIds } from '../../services/autoSignalEngine';
import { getMaxBarsForTimeframe, VpsStorage } from './vpsStorage';
import {
  buildMarketSeriesKey,
  normalizeSymbolCodeForSource,
  sanitizeVpsUserId,
} from './vpsProtocol';

// Ensure SignalR has global WebSocket in older Node environments
if (typeof (globalThis as any).WebSocket === 'undefined') {
  (globalThis as any).WebSocket = WsWebSocket;
}

export interface MarketSeriesState {
  seriesKey: string;
  source: VpsMarketSource;
  userId?: string;
  symbolCode: string;
  granularity: number;
  candles: Candle[];
  livePrice: number | null;
  prevPrice: number | null;
  dayOpenPrice: number | null;
  lastFetchedAtMs: number;
  lastTickAtMs: number;
  lastLiveTickAtMs: number;
  isFetching: boolean;
}

export interface VerifiedLivePriceResult {
  ok: boolean;
  price: number | null;
  lastTickAtMs: number | null;
  ageMs: number | null;
  isStale: boolean;
  marketClosed: boolean;
  reason: string | null;
}

export interface FeedStatusSummary {
  status: 'live' | 'stale' | 'offline';
  lastTickAtMs: number | null;
  reason: string | null;
}

export interface MarketTickEvent {
  seriesKey: string;
  source: VpsMarketSource;
  userId?: string;
  symbolCode: string;
  granularity: number;
  candle: Candle;
  isNewCandle: boolean;
  livePrice: number;
  prevPrice: number | null;
  dayOpenPrice: number | null;
  bid?: number | null;
  ask?: number | null;
}

export type BrokerSessionResolver = (userId: string) => Promise<string | null>;
export type BrokerSymbolResolver = (userId: string, symbolCode: string) => string;

export const XAUUSD_ALL_TIMEFRAMES = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
const LOAD_MORE_WS_BATCH_LIMIT = 2500;
const FRESHNESS_MS_BY_TF = (tfSec: number) =>
  tfSec <= 60 ? 12_000 : tfSec <= 900 ? 25_000 : tfSec <= 3600 ? 45_000 : 90_000;

export function intervalStringForTf(tfSec: number): string {
  if (tfSec <= 60) return '1m';
  if (tfSec === 180) return '3m';
  if (tfSec === 300) return '5m';
  if (tfSec === 900) return '15m';
  if (tfSec === 1800) return '30m';
  if (tfSec === 3600) return '1h';
  if (tfSec === 14400) return '4h';
  if (tfSec === 86400) return '1d';
  if (tfSec === 604800) return '1w';
  return '5m';
}

export class VpsMarketDataEngine extends EventEmitter {
  private readonly storage: VpsStorage;
  private seriesMap = new Map<string, MarketSeriesState>();
  private inflightLoads = new Map<string, Promise<MarketSeriesState>>();
  private loadEarlierInFlight = new Map<string, Promise<{ candles: Candle[]; olderBars: Candle[]; addedCount: number }>>();
  private exhaustedBeforeEpochMap = new Map<string, number>();

  // TradingView / BiQuote live stream state
  private watchedTvSymbols = new Set<string>(['XAUUSD']);
  private tvLatestPrices = new Map<string, { price: number; prevPrice: number | null; epochSec: number; updatedAtMs: number }>();
  private hubConnection: signalR.HubConnection | null = null;
  private signalRConnected = false;
  private signalRConnecting = false;
  private signalRReconnectAttempt = 0;
  private signalRReconnectTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private brokerPollTimer: NodeJS.Timeout | null = null;
  private xauusdMaintenanceTimer: NodeJS.Timeout | null = null;
  private warmingXauusdPromise: Promise<void> | null = null;
  private backfillInFlight = new Set<string>();
  private lastBackfillAttempt = new Map<string, number>();
  private tvPollInFlight = false;
  private brokerPollInFlight = false;
  private tvFallbackLastAttempt = new Map<string, number>();

  // Persistent user-configured broker feeds (independent of browser WebSockets)
  private persistentBrokerFeeds = new Map<string, { userId: string; brokerSymbol: string }>();
  // Ephemeral UI WebSocket watches (released when browser tab closes, never cancels persistentBrokerFeeds)
  private watchedBrokerFeeds = new Map<string, { userId: string; brokerSymbol: string; refCount: number }>();
  private brokerLatestTicks = new Map<
    string,
    { price: number; bid?: number; ask?: number; updatedAtMs: number; epochSec: number }
  >();
  private brokerSessionResolver: BrokerSessionResolver | null = null;
  private brokerSessionRecoverer: BrokerSessionResolver | null = null;
  private brokerSymbolResolver: BrokerSymbolResolver | null = null;
  private brokerBarFallbackLastAttempt = new Map<string, number>();
  private mrpcStreamSubscriptions = new Map<
    string,
    { sessionId: string; symbolsKey: string; unsub: () => void }
  >();
  private started = false;
  private lastActivityAtMs: number | null = null;
  private lastError: string | null = null;
  private seriesLastPersistedAt = new Map<string, number>();
  private dirtyUnpersistedSeries = new Set<string>();

  constructor(storage: VpsStorage) {
    super();
    this.setMaxListeners(100);
    this.storage = storage;
    this.hydrateFromStorage();
    this.syncPersistentBrokerSubscriptions();
  }

  public setBrokerSessionResolver(resolver: BrokerSessionResolver) {
    this.brokerSessionResolver = resolver;
  }

  public setBrokerSessionRecoverer(recoverer: BrokerSessionResolver) {
    this.brokerSessionRecoverer = recoverer;
  }

  public setBrokerSymbolResolver(resolver: BrokerSymbolResolver) {
    this.brokerSymbolResolver = resolver;
  }

  private hydrateFromStorage() {
    const cached = this.storage.getAllCachedCandles();
    for (const rec of cached) {
      if (!rec || !rec.candles || rec.candles.length === 0) continue;
      const last = rec.candles[rec.candles.length - 1];
      const userId =
        rec.source === 'broker'
          ? sanitizeVpsUserId(rec.cacheKey.split(':')[1])
          : undefined;
      this.seriesMap.set(rec.cacheKey, {
        seriesKey: rec.cacheKey,
        source: rec.source,
        userId,
        symbolCode: rec.symbolCode,
        granularity: rec.granularity,
        candles: rec.candles,
        livePrice: last.close,
        prevPrice: rec.candles.length > 1 ? rec.candles[rec.candles.length - 2].close : last.close,
        dayOpenPrice: this.computeDayOpenPrice(rec.candles, rec.source, rec.symbolCode, userId),
        lastFetchedAtMs: rec.updatedAtMs || 0,
        // Never treat cached disk bars from prior sessions as fresh live ticks
        lastTickAtMs: 0,
        lastLiveTickAtMs: 0,
        isFetching: false,
      });
      if (rec.source === 'tradingview') {
        this.watchedTvSymbols.add(rec.symbolCode.toUpperCase());
      }
    }
  }

  public start() {
    if (this.started) return;
    this.started = true;
    this.syncPersistentBrokerSubscriptions();
    void this.initSignalR();
    void this.warmAllXauusdTimeframes();

    this.pollTimer = setInterval(() => {
      void this.pollStaleTvPrices();
    }, 1000);

    this.brokerPollTimer = setInterval(() => {
      void this.pollWatchedBrokerQuotes();
    }, 500);

    this.xauusdMaintenanceTimer = setInterval(() => {
      this.syncPersistentBrokerSubscriptions();
      void this.warmAllXauusdTimeframes();
    }, 60_000);
  }

  public stop() {
    this.started = false;
    if (this.signalRReconnectTimer) {
      clearTimeout(this.signalRReconnectTimer);
      this.signalRReconnectTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.brokerPollTimer) {
      clearInterval(this.brokerPollTimer);
      this.brokerPollTimer = null;
    }
    if (this.xauusdMaintenanceTimer) {
      clearInterval(this.xauusdMaintenanceTimer);
      this.xauusdMaintenanceTimer = null;
    }
    for (const sub of this.mrpcStreamSubscriptions.values()) {
      try {
        sub.unsub();
      } catch {}
    }
    this.mrpcStreamSubscriptions.clear();
    if (this.hubConnection) {
      this.hubConnection.stop().catch(() => {});
      this.hubConnection = null;
    }
    this.signalRConnected = false;
    this.signalRConnecting = false;
    for (const dirtyKey of this.dirtyUnpersistedSeries) {
      const series = this.seriesMap.get(dirtyKey);
      if (series && series.candles.length > 0) {
        this.storage.saveCachedCandles({
          cacheKey: series.seriesKey,
          source: series.source,
          symbolCode: series.symbolCode,
          granularity: series.granularity,
          candles: series.candles,
          updatedAtMs: Date.now(),
        });
      }
    }
    this.dirtyUnpersistedSeries.clear();
  }

  public async warmAllXauusdTimeframes(): Promise<void> {
    if (!this.started) return;
    if (this.warmingXauusdPromise) return this.warmingXauusdPromise;

    this.warmingXauusdPromise = (async () => {
      try {
        for (const tfSec of XAUUSD_ALL_TIMEFRAMES) {
          if (!this.started) break;
          const existing = this.getSeriesIfLoaded('tradingview', 'XAUUSD', tfSec);
          const needsLoad =
            !existing ||
            existing.candles.length < (tfSec >= 86400 ? 150 : 400) ||
            hasRecentIntraSessionGap(existing.candles, tfSec) ||
            Date.now() - existing.lastFetchedAtMs > Math.max(FRESHNESS_MS_BY_TF(tfSec) * 2, 120_000);

          if (needsLoad) {
            await this.ensureSeriesLoaded({
              source: 'tradingview',
              symbolCode: 'XAUUSD',
              granularity: tfSec,
              limit: tfSec >= 86400 ? 1000 : 2000,
              forceRefresh: Boolean(existing && hasRecentIntraSessionGap(existing.candles, tfSec)),
            }).catch(() => null);
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      } finally {
        this.warmingXauusdPromise = null;
      }
    })();

    return this.warmingXauusdPromise;
  }

  public getHealth(): VpsSubsystemHealth & {
    signalRConnected: boolean;
    activeSeriesCount: number;
    error: string | null;
  } {
    return {
      status: !this.started
        ? 'stopped'
        : this.signalRConnected || (this.lastActivityAtMs && Date.now() - this.lastActivityAtMs < 20_000)
          ? 'running'
          : 'degraded',
      lastActivityAtMs: this.lastActivityAtMs,
      detail: this.signalRConnected
        ? `Feed Harga Live aktif (${this.seriesMap.size} seri)`
        : `Feed Harga HTTP aktif (${this.seriesMap.size} seri)`,
      error: this.lastError,
      signalRConnected: this.signalRConnected,
      activeSeriesCount: this.seriesMap.size,
    };
  }

  public registerWatchedTvSymbols(codes: string[]) {
    let added = false;
    for (const raw of codes) {
      const clean = normalizeSymbolCodeForSource('tradingview', raw);
      if (clean && !this.watchedTvSymbols.has(clean)) {
        this.watchedTvSymbols.add(clean);
        added = true;
      }
    }
    if (added && this.hubConnection && this.signalRConnected) {
      this.hubConnection
        .invoke('Subscribe', Array.from(this.watchedTvSymbols))
        .catch(() => {});
    }
  }

  /**
   * Persistent Subscription Manager (100% decoupled from browser WebSockets):
   * Collects every configured broker symbol, open broker position symbol, and TV symbol from persisted user states.
   */
  public syncPersistentBrokerSubscriptions(): string[] {
    const nextBroker = new Map<string, { userId: string; brokerSymbol: string }>();
    const tvCodes: string[] = [];

    for (const uid of this.storage.getUserIds()) {
      const userState = this.storage.getUserState(uid);
      const hasAccount = Boolean(userState.mtCredentials?.accountNumber);
      const hasCreds = Boolean(userState.mtCredentials?.accountNumber && userState.mtCredentials?.password);

      const watchedIds = collectStrategySymbolIds(userState.indicatorConfig, {
        enabledOnly: true,
        fallbackSymbolIds: userState.signalScope.symbolIds,
      });
      for (const rawId of Array.from(new Set([...watchedIds, ...userState.signalScope.symbolIds]))) {
        if (typeof rawId !== 'string' || !rawId.trim()) continue;
        if (rawId.startsWith('bq_broker_')) {
          if (hasAccount) {
            const sym = normalizeSymbolCodeForSource('broker', rawId, rawId);
            if (sym) {
              nextBroker.set(`${uid}::${sym}`, { userId: uid, brokerSymbol: sym });
            }
          }
        } else {
          tvCodes.push(normalizeSymbolCodeForSource('tradingview', rawId));
        }
      }

      if (userState.activeChart?.symbolId) {
        if (userState.activeChart.source === 'broker' || userState.activeChart.symbolId.startsWith('bq_broker_')) {
          if (hasAccount) {
            const sym = normalizeSymbolCodeForSource(
              'broker',
              userState.activeChart.symbolCode || userState.activeChart.symbolId,
              userState.activeChart.brokerSymbol
            );
            if (sym) {
              nextBroker.set(`${uid}::${sym}`, { userId: uid, brokerSymbol: sym });
            }
          }
        } else {
          tvCodes.push(normalizeSymbolCodeForSource('tradingview', userState.activeChart.symbolCode));
        }
      }

      if (hasAccount || hasCreds) {
        for (const rec of userState.records) {
          if (rec.status === 'ordered' && rec.brokerSymbol) {
            const sym = normalizeSymbolCodeForSource('broker', rec.brokerSymbol, rec.brokerSymbol);
            if (sym) {
              nextBroker.set(`${uid}::${sym}`, { userId: uid, brokerSymbol: sym });
            }
          }
        }
      }
    }

    this.persistentBrokerFeeds = nextBroker;
    if (tvCodes.length > 0) {
      this.registerWatchedTvSymbols(tvCodes);
    }
    return Array.from(nextBroker.values()).map((e) => `${e.userId}:${e.brokerSymbol}`);
  }

  public getPersistentFeedSymbols(userId?: string): string[] {
    const uid = userId ? sanitizeVpsUserId(userId) : null;
    const out = new Set<string>();
    for (const tv of this.watchedTvSymbols) {
      out.add(tv);
    }
    for (const entry of this.persistentBrokerFeeds.values()) {
      if (!uid || entry.userId === uid) {
        out.add(`broker:${entry.brokerSymbol}`);
      }
    }
    return Array.from(out);
  }

  public retainBrokerFeed(userId: string, brokerSymbol: string): () => void {
    const uid = sanitizeVpsUserId(userId);
    const rawClean = normalizeSymbolCodeForSource('broker', brokerSymbol, brokerSymbol);
    const resolvedSym = this.brokerSymbolResolver ? this.brokerSymbolResolver(uid, rawClean) : rawClean;
    const cleanSym = (resolvedSym || rawClean).trim();
    if (!cleanSym) return () => {};
    const key = `${uid}::${cleanSym}`;
    const existing = this.watchedBrokerFeeds.get(key);
    let isNewWatch = false;
    if (existing) {
      existing.refCount += 1;
    } else {
      this.watchedBrokerFeeds.set(key, { userId: uid, brokerSymbol: cleanSym, refCount: 1 });
      isNewWatch = true;
    }
    if (isNewWatch && this.started) {
      queueMicrotask(() => {
        void this.pollWatchedBrokerQuotes();
      });
    }
    return () => {
      const cur = this.watchedBrokerFeeds.get(key);
      if (!cur) return;
      cur.refCount -= 1;
      if (cur.refCount <= 0) {
        this.watchedBrokerFeeds.delete(key);
      }
    };
  }

  public getSeriesIfLoaded(
    source: VpsMarketSource,
    symbolCode: string,
    granularity: number,
    userId?: string
  ): MarketSeriesState | undefined {
    const key = buildMarketSeriesKey(source, symbolCode, granularity, userId);
    return this.seriesMap.get(key);
  }

  public getLivePrice(
    source: VpsMarketSource,
    symbolCode: string,
    userId?: string
  ): number | null {
    const verified = this.getVerifiedLivePrice(source, symbolCode, userId, 45_000);
    return verified.ok ? verified.price : null;
  }

  public getVerifiedLivePrice(
    source: VpsMarketSource,
    symbolCode: string,
    userId?: string,
    maxStaleMs = 35_000
  ): VerifiedLivePriceResult {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);

    if (source === 'tradingview') {
      const clean = normalizeSymbolCodeForSource('tradingview', symbolCode);
      const tv = this.tvLatestPrices.get(clean);
      if (tv && tv.price > 0 && tv.updatedAtMs > 0) {
        const ageMs = Math.max(0, nowMs - tv.updatedAtMs);
        const closed = isScheduledMarketClosure(tv.epochSec, nowSec);
        if (ageMs <= maxStaleMs) {
          return {
            ok: true,
            price: tv.price,
            lastTickAtMs: tv.updatedAtMs,
            ageMs,
            isStale: false,
            marketClosed: false,
            reason: null,
          };
        }
        return {
          ok: false,
          price: tv.price,
          lastTickAtMs: tv.updatedAtMs,
          ageMs,
          isStale: true,
          marketClosed: closed,
          reason: closed
            ? `Pasar ${clean} sedang tutup akhir pekan`
            : `Data harga live ${clean} stale (${Math.round(ageMs / 1000)} dtk tanpa tick baru)`,
        };
      }
      let latestSeries: MarketSeriesState | null = null;
      for (const s of this.seriesMap.values()) {
        if (s.source === 'tradingview' && s.symbolCode === clean && s.lastLiveTickAtMs > 0) {
          if (!latestSeries || s.lastLiveTickAtMs > latestSeries.lastLiveTickAtMs) {
            latestSeries = s;
          }
        }
      }
      if (latestSeries && latestSeries.livePrice && latestSeries.livePrice > 0) {
        const ageMs = Math.max(0, nowMs - latestSeries.lastLiveTickAtMs);
        const lastBarTime = latestSeries.candles[latestSeries.candles.length - 1]?.time ?? Math.floor(latestSeries.lastLiveTickAtMs / 1000);
        const closed = isScheduledMarketClosure(lastBarTime, nowSec);
        if (ageMs <= maxStaleMs) {
          return {
            ok: true,
            price: latestSeries.livePrice,
            lastTickAtMs: latestSeries.lastLiveTickAtMs,
            ageMs,
            isStale: false,
            marketClosed: false,
            reason: null,
          };
        }
        return {
          ok: false,
          price: latestSeries.livePrice,
          lastTickAtMs: latestSeries.lastLiveTickAtMs,
          ageMs,
          isStale: true,
          marketClosed: closed,
          reason: closed
            ? `Pasar ${clean} sedang tutup akhir pekan`
            : `Data harga live ${clean} stale (${Math.round(ageMs / 1000)} dtk tanpa tick baru)`,
        };
      }
      return {
        ok: false,
        price: null,
        lastTickAtMs: null,
        ageMs: null,
        isStale: true,
        marketClosed: false,
        reason: `Belum ada tick harga live terverifikasi untuk ${clean}`,
      };
    }

    const uid = sanitizeVpsUserId(userId);
    const clean = normalizeSymbolCodeForSource('broker', symbolCode, symbolCode);
    const brokerKey = `${uid}::${clean}`;
    const tick = this.brokerLatestTicks.get(brokerKey);
    if (tick && tick.price > 0 && tick.updatedAtMs > 0) {
      const ageMs = Math.max(0, nowMs - tick.updatedAtMs);
      const closed = isScheduledMarketClosure(tick.epochSec, nowSec);
      if (ageMs <= maxStaleMs) {
        return {
          ok: true,
          price: tick.price,
          lastTickAtMs: tick.updatedAtMs,
          ageMs,
          isStale: false,
          marketClosed: false,
          reason: null,
        };
      }
      return {
        ok: false,
        price: tick.price,
        lastTickAtMs: tick.updatedAtMs,
        ageMs,
        isStale: true,
        marketClosed: closed,
        reason: closed
          ? `Pasar broker ${clean} tutup akhir pekan`
          : `Feed broker ${clean} stale (${Math.round(ageMs / 1000)} dtk tanpa quote baru)`,
      };
    }

    let latestBrokerSeries: MarketSeriesState | null = null;
    for (const s of this.seriesMap.values()) {
      if (s.source === 'broker' && s.userId === uid && s.symbolCode === clean && s.lastLiveTickAtMs > 0) {
        if (!latestBrokerSeries || s.lastLiveTickAtMs > latestBrokerSeries.lastLiveTickAtMs) {
          latestBrokerSeries = s;
        }
      }
    }
    if (latestBrokerSeries && latestBrokerSeries.livePrice && latestBrokerSeries.livePrice > 0) {
      const ageMs = Math.max(0, nowMs - latestBrokerSeries.lastLiveTickAtMs);
      if (ageMs <= maxStaleMs) {
        return {
          ok: true,
          price: latestBrokerSeries.livePrice,
          lastTickAtMs: latestBrokerSeries.lastLiveTickAtMs,
          ageMs,
          isStale: false,
          marketClosed: false,
          reason: null,
        };
      }
      return {
        ok: false,
        price: latestBrokerSeries.livePrice,
        lastTickAtMs: latestBrokerSeries.lastLiveTickAtMs,
        ageMs,
        isStale: true,
        marketClosed: false,
        reason: `Feed broker ${clean} stale (${Math.round(ageMs / 1000)} dtk tanpa quote baru)`,
      };
    }

    return {
      ok: false,
      price: null,
      lastTickAtMs: null,
      ageMs: null,
      isStale: true,
      marketClosed: false,
      reason: `Belum ada quote live terverifikasi dari broker untuk ${clean}`,
    };
  }

  public getBrokerBidAsk(
    userId: string,
    brokerSymbol: string,
    maxAgeMs = 20_000
  ): { bid: number; ask: number; spread: number; updatedAtMs: number } | null {
    const uid = sanitizeVpsUserId(userId);
    const clean = normalizeSymbolCodeForSource('broker', brokerSymbol, brokerSymbol);
    const tick = this.brokerLatestTicks.get(`${uid}::${clean}`);
    if (!tick || tick.updatedAtMs <= 0) return null;
    if (Date.now() - tick.updatedAtMs > maxAgeMs) return null;
    const bid = tick.bid && tick.bid > 0 ? tick.bid : tick.price > 0 ? tick.price : 0;
    const ask = tick.ask && tick.ask > 0 ? tick.ask : bid;
    if (bid <= 0 && ask <= 0) return null;
    const spread = bid > 0 && ask > bid ? ask - bid : 0;
    return { bid, ask, spread, updatedAtMs: tick.updatedAtMs };
  }

  public getFeedStatusSummary(
    userId: string,
    symbolIds: string[],
    maxStaleMs = 35_000
  ): FeedStatusSummary {
    if (!this.started) {
      return { status: 'offline', lastTickAtMs: null, reason: 'Market engine belum aktif' };
    }
    const uid = sanitizeVpsUserId(userId);
    const nowMs = Date.now();
    let newestTickAtMs: number | null = null;
    let firstProblem: string | null = null;
    let hasAnyFresh = false;
    let hasAnySeen = false;

    const list = symbolIds.length > 0 ? symbolIds : ['bq_XAUUSD'];
    for (const symId of list) {
      const src: VpsMarketSource = symId.startsWith('bq_broker_') ? 'broker' : 'tradingview';
      const code = normalizeSymbolCodeForSource(src, symId, symId);
      const res = this.getVerifiedLivePrice(src, code, src === 'broker' ? uid : undefined, maxStaleMs);
      if (res.lastTickAtMs && (!newestTickAtMs || res.lastTickAtMs > newestTickAtMs)) {
        newestTickAtMs = res.lastTickAtMs;
      }
      if (res.lastTickAtMs) hasAnySeen = true;
      if (res.ok) hasAnyFresh = true;
      else if (!firstProblem && res.reason) firstProblem = res.reason;
    }

    if (newestTickAtMs === null) {
      for (const tv of this.tvLatestPrices.values()) {
        if (tv.updatedAtMs > 0 && (!newestTickAtMs || tv.updatedAtMs > newestTickAtMs)) {
          newestTickAtMs = tv.updatedAtMs;
          hasAnySeen = true;
          if (nowMs - tv.updatedAtMs <= maxStaleMs) hasAnyFresh = true;
        }
      }
    }

    if (hasAnyFresh) {
      return { status: 'live', lastTickAtMs: newestTickAtMs, reason: null };
    }
    if (hasAnySeen) {
      return { status: 'stale', lastTickAtMs: newestTickAtMs, reason: firstProblem || 'Feed harga tidak menerima tick terbaru' };
    }
    return { status: 'offline', lastTickAtMs: null, reason: firstProblem || 'Menunggu tick harga pertama' };
  }

  private computeDayOpenPrice(
    candles: Candle[],
    source: VpsMarketSource,
    symbolCode: string,
    userId?: string
  ): number | null {
    if (candles.length === 0) return null;
    // Prefer 1D cached bar if already loaded in same source
    const dailyKey = buildMarketSeriesKey(source, symbolCode, 86400, userId);
    const dailySeries = this.seriesMap.get(dailyKey);
    if (dailySeries && dailySeries.candles.length > 0) {
      const dLast = dailySeries.candles[dailySeries.candles.length - 1];
      if (dLast && dLast.open > 0) return dLast.open;
    }
    const latest = candles[candles.length - 1];
    const dayBucket = getTimeframeBucket(latest.time, 86400);
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i].time < dayBucket) {
        const firstToday = candles[i + 1];
        return firstToday ? firstToday.open : latest.open;
      }
    }
    return candles[0].open;
  }

  public async ensureSeriesLoaded(params: {
    source: VpsMarketSource;
    symbolCode: string;
    granularity: number;
    userId?: string;
    limit?: number;
    forceRefresh?: boolean;
  }): Promise<MarketSeriesState> {
    const source = params.source;
    const gran = Math.max(60, Math.round(Number(params.granularity) || 300));
    const userId = source === 'broker' ? sanitizeVpsUserId(params.userId) : undefined;
    const cleanCode = normalizeSymbolCodeForSource(source, params.symbolCode, params.symbolCode);
    const seriesKey = buildMarketSeriesKey(source, cleanCode, gran, userId);

    if (source === 'tradingview') {
      this.registerWatchedTvSymbols([cleanCode]);
    }

    const existing = this.seriesMap.get(seriesKey);
    const nowMs = Date.now();
    const freshness = FRESHNESS_MS_BY_TF(gran);

    if (
      existing &&
      !params.forceRefresh &&
      existing.candles.length >= 20 &&
      nowMs - existing.lastFetchedAtMs < freshness &&
      !hasRecentIntraSessionGap(existing.candles, gran)
    ) {
      return existing;
    }

    const inflight = this.inflightLoads.get(seriesKey);
    if (inflight) return inflight;

    const loadPromise = (async () => {
      const fetchStartMs = Date.now();
      try {
        let resolvedBrokerCode =
          source === 'broker' && userId && this.brokerSymbolResolver
            ? this.brokerSymbolResolver(userId, cleanCode) || cleanCode
            : cleanCode;
        let fetchedCandles =
          source === 'broker'
            ? await this.fetchBrokerBarsInternal(userId!, resolvedBrokerCode, gran, params.limit || 900)
            : await this.fetchTvBarsInternal(cleanCode, gran, params.limit || 2000);
        if (source === 'broker' && userId && fetchedCandles.length === 0 && this.brokerSymbolResolver) {
          const postRecoverBrokerCode = this.brokerSymbolResolver(userId, cleanCode) || cleanCode;
          if (postRecoverBrokerCode && postRecoverBrokerCode !== resolvedBrokerCode) {
            resolvedBrokerCode = postRecoverBrokerCode;
            fetchedCandles = await this.fetchBrokerBarsInternal(
              userId,
              resolvedBrokerCode,
              gran,
              params.limit || 900
            );
          }
        }

        const cleanFetched = sanitizeCrossSymbolOutlierCandles(fetchedCandles, null, gran);
        const prev = this.seriesMap.get(seriesKey);
        let merged = cleanFetched;
        if (prev && prev.candles.length > 0 && cleanFetched.length > 0) {
          const freshAnchor = getMedianClosePrice(cleanFetched.slice(-Math.min(cleanFetched.length, 60)));
          // Keep only strictly older, price-consistent cached bars before cleanFetched[0]
          const olderPrev = sanitizeCrossSymbolOutlierCandles(
            prev.candles.filter((c) => c.time < cleanFetched[0].time),
            freshAnchor,
            gran
          );
          if (olderPrev.length > 0 && !hasRecentIntraSessionGap(olderPrev, gran)) {
            merged = mergeCandleArrays(olderPrev, cleanFetched, gran);
          }
        } else if (cleanFetched.length === 0 && prev && prev.candles.length > 0) {
          merged = sanitizeCrossSymbolOutlierCandles(prev.candles, null, gran);
        }

        const maxBars = getMaxBarsForTimeframe(gran);
        if (merged.length > maxBars) {
          merged = merged.slice(-maxBars);
        }

        const latestCandle = merged[merged.length - 1];
        const hasNewerLiveTick = Boolean(prev && prev.lastTickAtMs >= fetchStartMs);
        const tvLatest = source === 'tradingview' ? this.tvLatestPrices.get(cleanCode) : undefined;
        const brokerLatest =
          source === 'broker' && userId
            ? this.brokerLatestTicks.get(`${userId}::${resolvedBrokerCode}`) ??
              this.brokerLatestTicks.get(`${userId}::${cleanCode}`)
            : undefined;
        const hasFreshBrokerTick = Boolean(
          brokerLatest &&
            brokerLatest.price > 0 &&
            Date.now() - brokerLatest.updatedAtMs < 120_000 &&
            (brokerLatest.updatedAtMs >= fetchStartMs ||
              !latestCandle ||
              brokerLatest.epochSec >= latestCandle.time)
        );
        const hasFreshTvTick = Boolean(
          tvLatest &&
            tvLatest.price > 0 &&
            Date.now() - tvLatest.updatedAtMs < 120_000 &&
            (tvLatest.updatedAtMs >= fetchStartMs ||
              !latestCandle ||
              tvLatest.epochSec >= latestCandle.time)
        );

        let livePrice =
          (source === 'tradingview' && hasFreshTvTick
            ? tvLatest!.price
            : source === 'broker' && hasFreshBrokerTick
              ? brokerLatest!.price
              : hasNewerLiveTick
                ? prev?.livePrice
                : undefined) ??
          latestCandle?.close ??
          null;

        if (
          latestCandle &&
          livePrice &&
          livePrice > 0 &&
          (hasNewerLiveTick || hasFreshTvTick || hasFreshBrokerTick)
        ) {
          const tickBucket = getTimeframeBucket(Math.floor(Date.now() / 1000), gran);
          if (latestCandle.time === tickBucket) {
            latestCandle.close = livePrice;
            latestCandle.high = Math.max(latestCandle.high, livePrice);
            latestCandle.low = Math.min(latestCandle.low, livePrice);
          }
        }

        const prevLiveTickMs = prev?.lastLiveTickAtMs || 0;
        const tvTickMs =
          source === 'tradingview' && tvLatest && tvLatest.updatedAtMs > 0
            ? tvLatest.updatedAtMs
            : 0;
        const brokerTickMs =
          source === 'broker' && brokerLatest && brokerLatest.updatedAtMs > 0
            ? brokerLatest.updatedAtMs
            : 0;
        const resolvedLiveTickAtMs = Math.max(prevLiveTickMs, tvTickMs, brokerTickMs);

        const nextState: MarketSeriesState = {
          seriesKey,
          source,
          userId,
          symbolCode: cleanCode,
          granularity: gran,
          candles: merged,
          livePrice,
          prevPrice:
            prev?.prevPrice ??
            (merged.length > 1 ? merged[merged.length - 2].close : latestCandle?.close ?? null),
          dayOpenPrice: this.computeDayOpenPrice(merged, source, cleanCode, userId),
          lastFetchedAtMs: Date.now(),
          lastTickAtMs: resolvedLiveTickAtMs,
          lastLiveTickAtMs: resolvedLiveTickAtMs,
          isFetching: false,
        };

        this.seriesMap.set(seriesKey, nextState);
        if (merged.length > 0) {
          const savedAt = Date.now();
          this.seriesLastPersistedAt.set(seriesKey, savedAt);
          this.dirtyUnpersistedSeries.delete(seriesKey);
          this.storage.saveCachedCandles({
            cacheKey: seriesKey,
            source,
            symbolCode: cleanCode,
            granularity: gran,
            candles: merged,
            updatedAtMs: savedAt,
          });
          this.lastActivityAtMs = savedAt;
          this.lastError = null;
        }
        return nextState;
      } catch (err: any) {
        this.lastError = err?.message || `Gagal memuat data ${cleanCode}`;
        const fallback = this.seriesMap.get(seriesKey);
        if (fallback) return fallback;
        return {
          seriesKey,
          source,
          userId,
          symbolCode: cleanCode,
          granularity: gran,
          candles: [],
          livePrice: null,
          prevPrice: null,
          dayOpenPrice: null,
          lastFetchedAtMs: Date.now(),
          lastTickAtMs: 0,
          lastLiveTickAtMs: 0,
          isFetching: false,
        };
      } finally {
        this.inflightLoads.delete(seriesKey);
      }
    })();

    this.inflightLoads.set(seriesKey, loadPromise);
    return loadPromise;
  }

  public async loadEarlierCandles(params: {
    source: VpsMarketSource;
    symbolCode: string;
    granularity: number;
    beforeEpoch: number;
    userId?: string;
  }): Promise<{ candles: Candle[]; olderBars: Candle[]; addedCount: number }> {
    const source = params.source;
    const gran = Math.max(60, Math.round(Number(params.granularity) || 300));
    const userId = source === 'broker' ? sanitizeVpsUserId(params.userId) : undefined;
    const cleanCode = normalizeSymbolCodeForSource(source, params.symbolCode, params.symbolCode);
    const seriesKey = buildMarketSeriesKey(source, cleanCode, gran, userId);
    const beforeEpoch = Math.floor(Number(params.beforeEpoch) || 0);
    if (beforeEpoch <= 0) {
      const cur = this.seriesMap.get(seriesKey);
      return { candles: cur?.candles || [], olderBars: [], addedCount: 0 };
    }

    const inflightKey = `${seriesKey}:${beforeEpoch}`;
    const pending = this.loadEarlierInFlight.get(inflightKey);
    if (pending) return pending;

    const job = (async () => {
      const existing = await this.ensureSeriesLoaded({
        source,
        symbolCode: cleanCode,
        granularity: gran,
        userId,
      });

      // 1. Cache-first: If in-memory/SQLite cache already holds bars older than beforeEpoch,
      // serve a bounded slice immediately with ZERO network reload!
      if (existing.candles.length > 0) {
        const cachedOlder = existing.candles.filter((c) => c.time < beforeEpoch);
        if (cachedOlder.length >= 250) {
          return {
            candles: existing.candles,
            olderBars: cachedOlder.slice(-LOAD_MORE_WS_BATCH_LIMIT),
            addedCount: 0,
          };
        }
        // Check if upstream was already proven exhausted at or before existing earliest bar
        const exhaustedBound = this.exhaustedBeforeEpochMap.get(seriesKey);
        const targetFetchBefore = existing.candles[0]?.time
          ? Math.min(beforeEpoch, existing.candles[0].time)
          : beforeEpoch;
        if (exhaustedBound !== undefined && targetFetchBefore <= exhaustedBound) {
          return {
            candles: existing.candles,
            olderBars: cachedOlder.slice(-LOAD_MORE_WS_BATCH_LIMIT),
            addedCount: 0,
          };
        }
      }

      const exhaustedBound = this.exhaustedBeforeEpochMap.get(seriesKey);
      const upstreamBeforeEpoch =
        existing.candles.length > 0 && existing.candles[0].time < beforeEpoch
          ? existing.candles[0].time
          : beforeEpoch;

      if (exhaustedBound !== undefined && upstreamBeforeEpoch <= exhaustedBound) {
        const cachedOlder = existing.candles.filter((c) => c.time < beforeEpoch);
        return {
          candles: existing.candles,
          olderBars: cachedOlder.slice(-LOAD_MORE_WS_BATCH_LIMIT),
          addedCount: 0,
        };
      }

      try {
        const resolvedBrokerCode =
          source === 'broker' && userId && this.brokerSymbolResolver
            ? this.brokerSymbolResolver(userId, cleanCode) || cleanCode
            : cleanCode;
        const olderBarsFetched =
          source === 'broker'
            ? await this.fetchBrokerBarsInternal(userId!, resolvedBrokerCode, gran, 1000, upstreamBeforeEpoch)
            : await this.fetchTvBarsInternal(cleanCode, gran, 3000, upstreamBeforeEpoch);

        const existingAnchor = getMedianClosePrice(existing.candles.slice(0, Math.min(existing.candles.length, 60)));
        const strictlyOlder = sanitizeCrossSymbolOutlierCandles(
          olderBarsFetched.filter((c) => c.time < upstreamBeforeEpoch),
          existingAnchor,
          gran
        );
        if (strictlyOlder.length === 0) {
          this.exhaustedBeforeEpochMap.set(seriesKey, upstreamBeforeEpoch);
          const cachedOlder = existing.candles.filter((c) => c.time < beforeEpoch);
          return {
            candles: existing.candles,
            olderBars: cachedOlder.slice(-LOAD_MORE_WS_BATCH_LIMIT),
            addedCount: 0,
          };
        }

        const prevLen = existing.candles.length;
        const merged = mergeCandleArrays(strictlyOlder, existing.candles, gran);
        const maxBars = getMaxBarsForTimeframe(gran);
        const trimmed = merged.length > maxBars ? merged.slice(-maxBars) : merged;
        existing.candles = trimmed;
        const savedAt = Date.now();
        existing.lastFetchedAtMs = savedAt;
        this.seriesLastPersistedAt.set(seriesKey, savedAt);
        this.dirtyUnpersistedSeries.delete(seriesKey);
        this.storage.saveCachedCandles({
          cacheKey: seriesKey,
          source,
          symbolCode: cleanCode,
          granularity: gran,
          candles: trimmed,
          updatedAtMs: savedAt,
        });
        const olderBars = trimmed.filter((c) => c.time < beforeEpoch).slice(-LOAD_MORE_WS_BATCH_LIMIT);
        return {
          candles: trimmed,
          olderBars,
          addedCount: Math.max(0, trimmed.length - prevLen),
        };
      } catch {
        const cachedOlder = existing.candles.filter((c) => c.time < beforeEpoch);
        return {
          candles: existing.candles,
          olderBars: cachedOlder.slice(-LOAD_MORE_WS_BATCH_LIMIT),
          addedCount: 0,
        };
      }
    })();

    this.loadEarlierInFlight.set(inflightKey, job);
    try {
      return await job;
    } finally {
      this.loadEarlierInFlight.delete(inflightKey);
    }
  }

  private async fetchTvBarsInternal(
    cleanCode: string,
    gran: number,
    limit = 2000,
    endEpoch?: number
  ): Promise<Candle[]> {
    const bars = await fetchTradingViewCandles(
      cleanCode,
      intervalStringForTf(gran),
      limit,
      endEpoch,
      gran
    );
    let candles: Candle[] = bars
      .map((b) => ({
        time: Number(b.epoch),
        open: Number(b.open),
        high: Number(b.high),
        low: Number(b.low),
        close: Number(b.close),
        volume: Number(b.tickVolume || b.volume || 1),
      }))
      .filter((c) => Number.isFinite(c.time) && c.time > 0 && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.time - b.time);

    if (gran > 60 && candles.length > 1) {
      if (!isCandlesMatchingGranularity(candles, gran)) {
        candles = aggregateCandlesToTimeframe(candles, gran);
      }
      candles = deduplicateCollidingBarsClient(candles, gran);
    }
    return candles;
  }

  private async fetchBrokerBarsInternal(
    userId: string,
    brokerSymbol: string,
    gran: number,
    count = 900,
    beforeEpoch?: number
  ): Promise<Candle[]> {
    if (!this.brokerSessionResolver) return [];
    let sessionId = await this.brokerSessionResolver(userId);
    if (!sessionId && this.brokerSessionRecoverer) {
      sessionId = await this.brokerSessionRecoverer(userId).catch(() => null);
    }
    if (!sessionId) {
      this.lastError = `Sesi MT belum tersedia untuk memuat candle ${brokerSymbol}`;
      return [];
    }

    const requestBars = async (sid: string, sym: string) => {
      const resolvedSym = this.brokerSymbolResolver ? this.brokerSymbolResolver(userId, sym) || sym : sym;
      const endQuery =
        beforeEpoch && beforeEpoch > 0 ? `&end=${encodeURIComponent(String(Math.floor(beforeEpoch)))}` : '';
      const urlStr = `http://127.0.0.1/api/journal/bars?sessionId=${encodeURIComponent(
        sid
      )}&symbol=${encodeURIComponent(resolvedSym)}&timeframe=${encodeURIComponent(
        String(gran)
      )}&count=${encodeURIComponent(String(count))}${endQuery}`;
      const res = await handleJournalBars(new Request(urlStr, { method: 'GET' }), new URL(urlStr));
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        candles?: any[];
        error?: string;
      } | null;
      return { res, json };
    };

    let { res, json } = await requestBars(sessionId, brokerSymbol);
    if (
      (res.status === 401 || (!json?.success && /session|expired|not found|sesi/i.test(String(json?.error || '')))) &&
      this.brokerSessionRecoverer
    ) {
      const recoveredId = await this.brokerSessionRecoverer(userId).catch(() => null);
      if (recoveredId) {
        sessionId = recoveredId;
        ({ res, json } = await requestBars(sessionId, brokerSymbol));
      }
    }

    if (!json?.success || !Array.isArray(json.candles)) {
      if (json?.error) {
        this.lastError = `Candle broker ${brokerSymbol}: ${json.error}`;
      }
      return [];
    }

    let cleaned: Candle[] = json.candles
      .map((c) => ({
        time: Number(c.time),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Number(c.volume || 1),
      }))
      .filter((c) => Number.isFinite(c.time) && c.time > 0 && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.time - b.time);

    if (gran > 60 && cleaned.length > 1) {
      if (!isCandlesMatchingGranularity(cleaned, gran)) {
        cleaned = aggregateCandlesToTimeframe(cleaned, gran);
      }
      cleaned = deduplicateCollidingBarsClient(cleaned, gran);
    }
    return cleaned;
  }

  private scheduleSignalRReconnect() {
    if (!this.started || this.signalRReconnectTimer) return;
    const delayMs = Math.min(10_000, 500 * Math.pow(2, Math.min(this.signalRReconnectAttempt, 4)));
    this.signalRReconnectAttempt += 1;
    this.signalRReconnectTimer = setTimeout(() => {
      this.signalRReconnectTimer = null;
      if (this.started && !this.signalRConnected) {
        void this.initSignalR();
      }
    }, delayMs);
  }

  private async initSignalR() {
    if (!this.started || this.signalRConnecting) return;
    this.signalRConnecting = true;
    try {
      if (this.hubConnection) {
        await this.hubConnection.stop().catch(() => {});
        this.hubConnection = null;
      }

      const createNativeFetchHttpClient = () => {
        class NativeFetchSignalRHttpClient extends signalR.HttpClient {
          async send(request: signalR.HttpRequest): Promise<signalR.HttpResponse> {
            if (request.abortSignal && request.abortSignal.aborted) {
              throw new signalR.AbortError();
            }
            if (!request.method) throw new Error('No method defined.');
            if (!request.url) throw new Error('No url defined.');

            const controller = new AbortController();
            let timeoutId: ReturnType<typeof setTimeout> | null = null;
            let abortReason: Error | null = null;

            const onExternalAbort = () => {
              abortReason = new signalR.AbortError();
              controller.abort();
            };
            if (request.abortSignal) {
              request.abortSignal.onabort = onExternalAbort;
            }
            if (request.timeout) {
              timeoutId = setTimeout(() => {
                abortReason = new signalR.TimeoutError();
                controller.abort();
              }, request.timeout);
            }

            const headers: Record<string, string> = {
              'X-Requested-With': 'XMLHttpRequest',
              ...(request.headers || {}),
            };
            const body = request.content === '' ? undefined : request.content;
            if (body) {
              headers['Content-Type'] =
                body instanceof ArrayBuffer
                  ? 'application/octet-stream'
                  : 'text/plain;charset=UTF-8';
            }

            try {
              const res = await fetch(request.url, {
                method: request.method,
                headers,
                body: body as BodyInit | undefined,
                redirect: 'follow',
                signal: controller.signal,
              });
              if (!res.ok) {
                const errText = await res.text().catch(() => '');
                throw new signalR.HttpError(errText || res.statusText, res.status);
              }
              const payload =
                request.responseType === 'arraybuffer'
                  ? await res.arrayBuffer()
                  : await res.text();
              return new signalR.HttpResponse(res.status, res.statusText, payload);
            } catch (err) {
              if (abortReason) throw abortReason;
              throw err;
            } finally {
              if (timeoutId) clearTimeout(timeoutId);
              if (request.abortSignal && request.abortSignal.onabort === onExternalAbort) {
                request.abortSignal.onabort = null;
              }
            }
          }
          getCookieString(): string {
            return '';
          }
        }
        return new NativeFetchSignalRHttpClient();
      };

      const connectWithSkipNeg = async (skipNegotiation: boolean) => {
        const conn = new signalR.HubConnectionBuilder()
          .withUrl('https://biquote.io/hubs/tick', {
            skipNegotiation,
            transport: skipNegotiation
              ? signalR.HttpTransportType.WebSockets
              : signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling,
            WebSocket: WsWebSocket,
            httpClient: createNativeFetchHttpClient(),
          } as signalR.IHttpConnectionOptions)
          .withAutomaticReconnect([0, 1000, 2500, 5000, 10000])
          .configureLogging(signalR.LogLevel.None)
          .build();

        conn.on('ReceiveTick', (tick: any) => {
          this.handleIncomingTvTick(tick);
        });

        conn.onreconnecting(() => {
          this.signalRConnected = false;
        });

        conn.onreconnected(async () => {
          this.signalRConnected = true;
          this.lastError = null;
          this.signalRReconnectAttempt = 0;
          try {
            await conn.invoke('Subscribe', Array.from(this.watchedTvSymbols));
          } catch {
            // ignore
          }
        });

        conn.onclose((err?: Error) => {
          this.signalRConnected = false;
          if (err?.message) {
            this.lastError = err.message;
          }
          this.scheduleSignalRReconnect();
        });

        await conn.start();
        this.hubConnection = conn;
        this.signalRConnected = true;
        this.lastError = null;
        this.signalRReconnectAttempt = 0;
        if (this.signalRReconnectTimer) {
          clearTimeout(this.signalRReconnectTimer);
          this.signalRReconnectTimer = null;
        }
        await conn.invoke('Subscribe', Array.from(this.watchedTvSymbols)).catch(() => {});
      };

      try {
        await connectWithSkipNeg(true);
      } catch (firstErr: any) {
        try {
          await connectWithSkipNeg(false);
        } catch (err: any) {
          this.signalRConnected = false;
          this.lastError = err?.message || firstErr?.message || 'Live feed fallback ke HTTP polling';
          this.scheduleSignalRReconnect();
        }
      }
    } finally {
      this.signalRConnecting = false;
    }
  }

  private handleIncomingTvTick(tick: any, fromStream = true) {
    if (!tick || !tick.symbol) return;
    if (tick.stale === true || String(tick.marketState || '').toLowerCase() === 'closed') return;
    const cleanCode = String(tick.symbol).replace(/^bq_/i, '').trim().toUpperCase();
    const price =
      typeof tick.mid === 'number' && tick.mid > 0
        ? tick.mid
        : typeof tick.bid === 'number' && typeof tick.ask === 'number' && tick.bid > 0 && tick.ask > 0
          ? (tick.bid + tick.ask) / 2
          : typeof tick.bid === 'number' && tick.bid > 0
            ? tick.bid
            : typeof tick.last === 'number' && tick.last > 0
              ? tick.last
              : 0;
    if (!Number.isFinite(price) || price <= 0) return;

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const tickEpoch = tick.timestamp
      ? Math.floor(new Date(tick.timestamp).getTime() / 1000)
      : nowSec;
    if (!Number.isFinite(tickEpoch) || tickEpoch <= 0) return;

    const quoteAgeSec = Number((tick as any).quoteAgeSeconds);
    const prevEntry = this.tvLatestPrices.get(cleanCode);
    const priceChanged = !prevEntry || prevEntry.price !== price;

    if (!fromStream) {
      if (Number.isFinite(quoteAgeSec) && quoteAgeSec > 45) return;
      if (nowSec - tickEpoch > 45) return;
      if (prevEntry && !priceChanged && tickEpoch <= prevEntry.epochSec) return;
    }

    const prevPrice = prevEntry?.price ?? null;
    this.tvLatestPrices.set(cleanCode, {
      price,
      prevPrice,
      epochSec: tickEpoch,
      updatedAtMs: nowMs,
    });
    this.lastActivityAtMs = nowMs;

    // Update all loaded TradingView series for this symbol
    for (const series of this.seriesMap.values()) {
      if (series.source !== 'tradingview' || series.symbolCode !== cleanCode) continue;
      this.applyTickToSeries(series, price, tickEpoch);
    }
  }

  private applyTickToSeries(series: MarketSeriesState, price: number, tickEpoch: number) {
    if (!Number.isFinite(price) || price <= 0) return;
    if (series.candles.length > 0) {
      const anchorClose = series.candles[series.candles.length - 1].close;
      if (anchorClose > 0 && isPriceRatioOutlier(price, anchorClose, 2.5)) {
        return;
      }
    }
    const now = Date.now();
    series.prevPrice = series.livePrice ?? price;
    series.livePrice = price;
    series.lastTickAtMs = now;
    series.lastLiveTickAtMs = now;

    if (series.candles.length === 0) return;

    const gran = Math.max(60, series.granularity);
    const bucketTime = getTimeframeBucket(tickEpoch, gran);
    const lastCandle = series.candles[series.candles.length - 1];

    if (bucketTime < lastCandle.time) {
      const backwardDiff = lastCandle.time - bucketTime;
      if (backwardDiff <= Math.max(gran, 120)) {
        // Minor clock skew protection: update latest candle in place
        lastCandle.high = Math.max(lastCandle.high, price);
        lastCandle.low = Math.min(lastCandle.low, price);
        lastCandle.close = price;
        lastCandle.volume = (lastCandle.volume || 0) + 1;
        this.emitTickEvent(series, lastCandle, false);
        return;
      }
      // Significant backward mismatch indicates server timezone or stale cache — trigger full reload cleanly
      const lastTry = this.lastBackfillAttempt.get(series.seriesKey) || 0;
      if (!this.backfillInFlight.has(series.seriesKey) && Date.now() - lastTry > 20_000) {
        this.backfillInFlight.add(series.seriesKey);
        this.lastBackfillAttempt.set(series.seriesKey, Date.now());
        void this.ensureSeriesLoaded({
          source: series.source,
          symbolCode: series.symbolCode,
          granularity: series.granularity,
          userId: series.userId,
          forceRefresh: true,
        }).finally(() => {
          this.backfillInFlight.delete(series.seriesKey);
        });
      }
      return;
    }

    if (
      bucketTime === lastCandle.time ||
      (gran > 60 && bucketTime > lastCandle.time && bucketTime - lastCandle.time < gran * 0.7)
    ) {
      lastCandle.high = Math.max(lastCandle.high, price);
      lastCandle.low = Math.min(lastCandle.low, price);
      lastCandle.close = price;
      lastCandle.volume = (lastCandle.volume || 0) + 1;
      const lastPersisted = this.seriesLastPersistedAt.get(series.seriesKey) || 0;
      if (now - lastPersisted >= 30_000) {
        this.seriesLastPersistedAt.set(series.seriesKey, now);
        this.dirtyUnpersistedSeries.delete(series.seriesKey);
        this.storage.saveCachedCandles({
          cacheKey: series.seriesKey,
          source: series.source,
          symbolCode: series.symbolCode,
          granularity: series.granularity,
          candles: series.candles,
          updatedAtMs: now,
        });
      } else {
        this.dirtyUnpersistedSeries.add(series.seriesKey);
      }
      this.emitTickEvent(series, lastCandle, false);
      return;
    }

    // New bar opened -> check for intra-session gap
    if (
      bucketTime - lastCandle.time > Math.max(gran * 1.8, 120) &&
      !isScheduledMarketClosure(lastCandle.time, bucketTime)
    ) {
      const lastTry = this.lastBackfillAttempt.get(series.seriesKey) || 0;
      if (!this.backfillInFlight.has(series.seriesKey) && Date.now() - lastTry > 5_000) {
        this.backfillInFlight.add(series.seriesKey);
        this.lastBackfillAttempt.set(series.seriesKey, Date.now());
        void this.ensureSeriesLoaded({
          source: series.source,
          symbolCode: series.symbolCode,
          granularity: series.granularity,
          userId: series.userId,
          forceRefresh: true,
        }).finally(() => {
          this.backfillInFlight.delete(series.seriesKey);
        });
      }
      // Do NOT append a synthetic gap-bridging candle; wait for backfill to reconcile missing bars
      return;
    }

    const isAfterClosure = isScheduledMarketClosure(lastCandle.time, bucketTime);
    const barOpen = series.source === 'broker' || isAfterClosure ? price : lastCandle.close;
    const nextBar: Candle = {
      time: bucketTime,
      open: barOpen,
      high: Math.max(barOpen, price),
      low: Math.min(barOpen, price),
      close: price,
      volume: 1,
    };
    series.candles = [...series.candles, nextBar];
    const maxBars = getMaxBarsForTimeframe(gran);
    if (series.candles.length > maxBars) {
      series.candles = series.candles.slice(-maxBars);
    }
    if (gran >= 86400) {
      series.dayOpenPrice = nextBar.open;
    }

    this.seriesLastPersistedAt.set(series.seriesKey, now);
    this.dirtyUnpersistedSeries.delete(series.seriesKey);
    this.storage.saveCachedCandles({
      cacheKey: series.seriesKey,
      source: series.source,
      symbolCode: series.symbolCode,
      granularity: series.granularity,
      candles: series.candles,
      updatedAtMs: now,
    });
    this.emitTickEvent(series, nextBar, true);
  }

  private emitTickEvent(series: MarketSeriesState, candle: Candle, isNewCandle: boolean) {
    const brokerQuote =
      series.source === 'broker' && series.userId
        ? this.getBrokerBidAsk(series.userId, series.symbolCode, 60_000)
        : null;
    const evt: MarketTickEvent = {
      seriesKey: series.seriesKey,
      source: series.source,
      userId: series.userId,
      symbolCode: series.symbolCode,
      granularity: series.granularity,
      candle: { ...candle },
      isNewCandle,
      livePrice: series.livePrice ?? candle.close,
      prevPrice: series.prevPrice,
      dayOpenPrice: series.dayOpenPrice,
      ...(brokerQuote ? { bid: brokerQuote.bid, ask: brokerQuote.ask } : {}),
    };
    this.emit('tick', evt);
  }

  private async pollStaleTvPrices() {
    if (!this.started || this.watchedTvSymbols.size === 0 || this.tvPollInFlight) return;
    this.tvPollInFlight = true;
    try {
      const nowMs = Date.now();
      const staleCodes = Array.from(this.watchedTvSymbols).filter((code) => {
        const latest = this.tvLatestPrices.get(code);
        return !this.signalRConnected || !latest || nowMs - latest.updatedAtMs > 2000;
      });
      if (staleCodes.length === 0) return;

      const freshFromBatch = new Set<string>();
      try {
        const params = new URLSearchParams();
        for (const c of staleCodes.slice(0, 20)) {
          params.append('symbols', c);
        }
        const res = await fetch(`https://biquote.io/api/latest?${params.toString()}`, {
          headers: { 'User-Agent': 'MasterFX-VPS-Engine/2.0' },
          signal: AbortSignal.timeout(1800),
          cache: 'no-store',
        });
        if (res.ok) {
          const json = (await res.json()) as Record<string, any>;
          for (const [k, v] of Object.entries(json || {})) {
            if (!v || v.stale === true || String(v.marketState || '').toLowerCase() === 'closed') continue;
            if (typeof v.quoteAgeSeconds === 'number' && v.quoteAgeSeconds > 45) continue;
            const norm = normalizeSymbolCodeForSource('tradingview', k);
            this.handleIncomingTvTick({ ...v, symbol: k }, false);
            freshFromBatch.add(norm);
          }
        }
      } catch {
        // fallback below will recover any still-stale symbols
      }

      const afterBatchNowMs = Date.now();
      const afterBatchNowSec = Math.floor(afterBatchNowMs / 1000);
      const stillStale = staleCodes.filter((code) => {
        if (freshFromBatch.has(code)) return false;
        const latest = this.tvLatestPrices.get(code);
        return !latest || afterBatchNowMs - latest.updatedAtMs > 10_000;
      });

      for (const code of stillStale.slice(0, 4)) {
        const lastTry = this.tvFallbackLastAttempt.get(code) || 0;
        if (afterBatchNowMs - lastTry < 2500) continue;
        this.tvFallbackLastAttempt.set(code, afterBatchNowMs);

        let updated = false;
        try {
          const qRes = await fetch(`https://biquote.io/api/${encodeURIComponent(code)}`, {
            headers: { 'User-Agent': 'MasterFX-VPS-Engine/2.0' },
            signal: AbortSignal.timeout(1500),
            cache: 'no-store',
          });
          if (qRes.ok) {
            const qJson = (await qRes.json()) as Record<string, any>;
            const tsEpoch = qJson?.timestamp
              ? Math.floor(new Date(qJson.timestamp).getTime() / 1000)
              : afterBatchNowSec;
            const qClosed = String(qJson?.marketState || '').toLowerCase() === 'closed';
            const qAge = Number(qJson?.quoteAgeSeconds);
            if (
              qJson &&
              qJson.stale !== true &&
              !qClosed &&
              (!Number.isFinite(qAge) || qAge <= 45) &&
              afterBatchNowSec - tsEpoch <= 45
            ) {
              this.handleIncomingTvTick({ ...qJson, symbol: code }, false);
              updated = true;
              this.lastError = null;
            }
          }
        } catch {
          // fall through to TradingView WS 1m fallback
        }

        if (!updated) {
          try {
            const bars = await fetchTradingViewCandles(code, '1m', 3, undefined, 60);
            const latestBar = bars.length > 0 ? bars[bars.length - 1] : null;
            if (
              latestBar &&
              Number.isFinite(latestBar.close) &&
              latestBar.close > 0 &&
              Number.isFinite(latestBar.epoch) &&
              latestBar.epoch + 60 > afterBatchNowSec - 15
            ) {
              this.handleIncomingTvTick(
                {
                  symbol: code,
                  mid: latestBar.close,
                  timestamp: latestBar.epoch * 1000,
                },
                false
              );
              this.lastError = null;
            }
          } catch {
            // ignore transient fallback errors
          }
        }
      }
    } finally {
      this.tvPollInFlight = false;
    }
  }

  private applyBrokerPriceFromFeed(
    uid: string,
    sym: string,
    price: number,
    tickEpoch: number,
    bid?: number,
    ask?: number,
    options?: { fromStream?: boolean }
  ) {
    if (!sym || !Number.isFinite(price) || price <= 0) return;
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const key = `${uid}::${sym}`;
    const prev = this.brokerLatestTicks.get(key);
    const resolvedBid = bid && Number.isFinite(bid) && bid > 0 ? bid : prev?.bid;
    const resolvedAsk = ask && Number.isFinite(ask) && ask > 0 ? ask : prev?.ask;
    const priceChanged =
      !prev ||
      prev.price !== price ||
      (typeof bid === 'number' && bid > 0 && prev.bid !== bid) ||
      (typeof ask === 'number' && ask > 0 && prev.ask !== ask);

    if (!options?.fromStream) {
      if (prev && !priceChanged && tickEpoch <= prev.epochSec) {
        return;
      }
      if (!prev && tickEpoch > 0 && nowSec - tickEpoch > 45) {
        return;
      }
    }

    this.brokerLatestTicks.set(key, {
      price,
      bid: resolvedBid,
      ask: resolvedAsk,
      updatedAtMs: nowMs,
      epochSec: tickEpoch,
    });
    this.lastActivityAtMs = nowMs;
    const symUpper = sym.toUpperCase();
    for (const series of this.seriesMap.values()) {
      if (series.source !== 'broker' || series.userId !== uid) continue;
      const resolvedSeriesSym = this.brokerSymbolResolver
        ? this.brokerSymbolResolver(uid, series.symbolCode)
        : series.symbolCode;
      if (
        series.symbolCode === sym ||
        series.symbolCode.toUpperCase() === symUpper ||
        resolvedSeriesSym === sym ||
        resolvedSeriesSym.toUpperCase() === symUpper
      ) {
        if (!options?.fromStream) {
          const lastBar = series.candles[series.candles.length - 1];
          const isExpiredBar = Boolean(
            lastBar && nowSec >= lastBar.time + Math.max(60, series.granularity) + 15
          );
          if (!priceChanged && isExpiredBar) {
            continue;
          }
        }
        this.applyTickToSeries(series, price, tickEpoch);
      }
    }
  }

  private handleMrpcStreamEvent(uid: string, ev: DownstreamStreamEvent) {
    if (!this.started) return;
    const nowSec = Math.floor(Date.now() / 1000);
    if (ev.type === 'tick' && ev.quote) {
      const bid = Number(ev.quote.bid || 0);
      const ask = Number(ev.quote.ask || 0);
      const price = bid > 0 ? bid : ask;
      const tickEpoch = ev.quote.time > 0 ? ev.quote.time : nowSec;
      this.applyBrokerPriceFromFeed(uid, ev.quote.symbol, price, tickEpoch, bid, ask, {
        fromStream: true,
      });
      return;
    }
    if ((ev.type === 'snapshot' || ev.type === 'resync') && Array.isArray(ev.quotes)) {
      for (const q of ev.quotes) {
        const bid = Number(q.bid || 0);
        const ask = Number(q.ask || 0);
        const price = bid > 0 ? bid : ask;
        const tickEpoch = q.time > 0 ? q.time : nowSec;
        this.applyBrokerPriceFromFeed(uid, q.symbol, price, tickEpoch, bid, ask, {
          fromStream: false,
        });
      }
    }
  }

  private async pollWatchedBrokerQuotes() {
    if (!this.started || !this.brokerSessionResolver || this.brokerPollInFlight) return;
    this.brokerPollInFlight = true;
    try {
      const byUser = new Map<string, Set<string>>();
      for (const entry of this.persistentBrokerFeeds.values()) {
        let set = byUser.get(entry.userId);
        if (!set) {
          set = new Set<string>();
          byUser.set(entry.userId, set);
        }
        set.add(entry.brokerSymbol);
      }
      for (const entry of this.watchedBrokerFeeds.values()) {
        let set = byUser.get(entry.userId);
        if (!set) {
          set = new Set<string>();
          byUser.set(entry.userId, set);
        }
        set.add(entry.brokerSymbol);
      }

      // Tear down stream subscriptions for users with no active broker symbols
      for (const [uid, existing] of Array.from(this.mrpcStreamSubscriptions.entries())) {
        if (!byUser.has(uid)) {
          try {
            existing.unsub();
          } catch {}
          this.mrpcStreamSubscriptions.delete(uid);
        }
      }

      if (byUser.size === 0) return;

      for (const [uid, symbolSet] of byUser.entries()) {
        const symbols = Array.from(symbolSet).sort();
        try {
          let sessionId = await this.brokerSessionResolver(uid);
          if (!sessionId && this.brokerSessionRecoverer) {
            sessionId = await this.brokerSessionRecoverer(uid).catch(() => null);
          }
          if (!sessionId || symbols.length === 0) continue;

          // Maintain 1 shared MRPC OnSymbolTick subscription per user session
          const symbolsKey = symbols.join(',');
          const existingSub = this.mrpcStreamSubscriptions.get(uid);
          if (!existingSub || existingSub.sessionId !== sessionId) {
            if (existingSub) {
              try {
                existingSub.unsub();
              } catch {}
            }
            const unsub = mrpcStreamManager.subscribeClient({
              sessionId,
              clientId: `vps_${uid}`,
              symbols,
              emit: (ev) => this.handleMrpcStreamEvent(uid, ev),
            });
            this.mrpcStreamSubscriptions.set(uid, { sessionId, symbolsKey, unsub });
          } else if (existingSub.symbolsKey !== symbolsKey) {
            mrpcStreamManager.updateClientSymbols({
              sessionId,
              clientId: `vps_${uid}`,
              symbols,
            });
            existingSub.symbolsKey = symbolsKey;
          }

          // Bounded REST fallback: dormant while MRPC OnSymbolTick WS is active; fast fallback if WS is down
          const diag = mrpcStreamManager.getStreamDiagnostics(sessionId);
          const nowMs = Date.now();
          const nowSec = Math.floor(nowMs / 1000);
          const staleThresholdMs = diag?.upstreamOpen ? 2_000 : 500;
          const staleSymbols = symbols.filter((sym) => {
            const latest = this.brokerLatestTicks.get(`${uid}::${sym}`);
            const ageMs = latest ? nowMs - latest.updatedAtMs : Infinity;
            return ageMs >= staleThresholdMs;
          });

          if (staleSymbols.length === 0) continue;

          const fetchQuotesForSession = async (sid: string) => {
            const urlStr = `http://127.0.0.1/api/journal/quotes?sessionId=${encodeURIComponent(
              sid
            )}&symbols=${encodeURIComponent(staleSymbols.slice(0, 12).join(','))}`;
            return await handleJournalQuotes(new Request(urlStr, { method: 'GET' }), new URL(urlStr));
          };

          let res = await fetchQuotesForSession(sessionId);
          if (res.status === 401 && this.brokerSessionRecoverer) {
            const recoveredId = await this.brokerSessionRecoverer(uid).catch(() => null);
            if (recoveredId) {
              sessionId = recoveredId;
              res = await fetchQuotesForSession(sessionId);
            }
          }

          const json = (await res.json().catch(() => null)) as { success?: boolean; quotes?: any[] } | null;
          if (!json?.success || !Array.isArray(json.quotes)) continue;

          const receivedSyms = new Set<string>();

          for (const q of json.quotes) {
            const sym = String(q?.symbol || '').trim();
            const bid = Number(q?.bid || 0);
            const ask = Number(q?.ask || 0);
            // Match MT4/MT5 Bid-based historical OHLC candles cleanly
            const price = bid > 0 ? bid : ask;
            if (!sym || !Number.isFinite(price) || price <= 0) continue;
            receivedSyms.add(sym);

            const tickEpoch =
              typeof q?.time === 'number' && q.time > 0
                ? q.time > 1e12
                  ? Math.floor(q.time / 1000)
                  : Math.floor(q.time)
                : nowSec;

            this.applyBrokerPriceFromFeed(uid, sym, price, tickEpoch, bid, ask, {
              fromStream: false,
            });
          }

          // Fallback to latest active M1 bar close for any watched symbol whose tick response was empty
          const missingSyms = staleSymbols.slice(0, 4).filter((s) => !receivedSyms.has(s));
          for (const sym of missingSyms) {
            const attemptKey = `${uid}::${sym}`;
            const lastAttempt = this.brokerBarFallbackLastAttempt.get(attemptKey) || 0;
            if (nowMs - lastAttempt < 8000) continue;
            this.brokerBarFallbackLastAttempt.set(attemptKey, nowMs);

            const barUrlStr = `http://127.0.0.1/api/journal/bars?sessionId=${encodeURIComponent(
              sessionId
            )}&symbol=${encodeURIComponent(sym)}&timeframe=60&count=3`;
            const barRes = await handleJournalBars(
              new Request(barUrlStr, { method: 'GET' }),
              new URL(barUrlStr)
            ).catch(() => null);
            const barJson = (await barRes?.json().catch(() => null)) as {
              success?: boolean;
              candles?: any[];
            } | null;
            const candles = Array.isArray(barJson?.candles) ? barJson!.candles : [];
            const latestBar = candles.length > 0 ? candles[candles.length - 1] : null;
            const barClose = Number(latestBar?.close || 0);
            const barTime = Number(latestBar?.time || 0);
            if (barJson?.success && barClose > 0 && barTime > 0 && barTime + 60 > nowSec - 15) {
              this.applyBrokerPriceFromFeed(uid, sym, barClose, barTime, undefined, undefined, {
                fromStream: false,
              });
            }
          }
        } catch {
          // ignore isolated user quote error
        }
      }
    } finally {
      this.brokerPollInFlight = false;
    }
  }
}
