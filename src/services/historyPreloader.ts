import {
  Candle,
  SymbolInfo,
} from '../types';
import { BIQUOTE_SYMBOLS, TIMEFRAMES, DEFAULT_SYMBOL, DEFAULT_GRANULARITY } from '../constants/symbols';
import {
  saveCandlesCache,
  loadCandlesCache,
  loadCandlesCacheAsync,
  warmMemoryCacheFromDb,
  mergeCandleArrays,
  aggregateCandlesToTimeframe,
  isCandlesMatchingGranularity,
  isWeekendMarketBreak,
  memCache,
  CACHE_PREFIX,
} from '../utils/cache';
import { marketPriceService } from './marketPriceService';
import { idleScheduler, TaskPriority, waitUntilIdle, yieldToMainThread } from '../utils/idleScheduler';
import { mapGranularityToBiquoteInterval } from './biquoteService';
import { autoSignalService } from './autoSignalService';
import { journalService } from './journalService';

interface PreloadTask {
  symbol: SymbolInfo;
  granularity: number;
  priority: number;
}

async function parseRawBarsCooperatively(rawBars: any[]): Promise<Candle[]> {
  const out: Candle[] = [];
  const CHUNK_SIZE = 2500;
  for (let i = 0; i < rawBars.length; i++) {
    const b = rawBars[i];
    if (b) {
      const time =
        typeof b.epoch === 'number' && b.epoch > 0
          ? b.epoch
          : Math.floor(new Date(b.openTime).getTime() / 1000);
      const close = Number(b.close);
      if (!isNaN(time) && time > 0 && !isNaN(close) && close > 0) {
        out.push({
          time,
          open: Number(b.open),
          high: Number(b.high),
          low: Number(b.low),
          close,
          volume: Number(b.tickVolume || b.volume || 1),
        });
      }
    }
    if (i > 0 && i % CHUNK_SIZE === 0) {
      await waitUntilIdle();
    }
  }
  if (out.length > 1) {
    out.sort((a, b) => a.time - b.time);
  }
  return out;
}

function getPreloadFreshTtlMs(tfSec: number): number {
  if (tfSec <= 60) return 60_000;
  if (tfSec <= 300) return 2 * 60_000;
  if (tfSec <= 1800) return 5 * 60_000;
  if (tfSec <= 14400) return 15 * 60_000;
  return 30 * 60_000;
}

function getPreloadInitialLimit(tfSec: number): number {
  if (tfSec <= 300) return 15000;
  if (tfSec <= 1800) return 10000;
  if (tfSec <= 14400) return 6500;
  return 4000;
}

class HistoryPreloaderService {
  private isPreloading: boolean = false;
  private queue: PreloadTask[] = [];
  private completedKeys: Set<string> = new Set();
  private inFlightKeys: Set<string> = new Set();
  private syncedAtMap: Map<string, number> = new Map();
  private isPaused: boolean = false;
  private activeSymbolId: string = 'bq_XAUUSD';
  private activeGranularity: number = 300;

  private isKeyFresh(symbolId: string, tf: number): boolean {
    const k = `${symbolId}_${tf}`;
    const last = this.syncedAtMap.get(k);
    if (!last) return false;
    return Date.now() - last < getPreloadFreshTtlMs(tf);
  }

  private markKeySynced(symbolId: string, tf: number, candles: Candle[]) {
    const k = `${symbolId}_${tf}`;
    this.syncedAtMap.set(k, Date.now());
    this.completedKeys.add(`live_ws_synced_${k}`);
    if (candles.length > 0) {
      autoSignalService.syncPreloadedCandles(symbolId, tf, candles);
    }
  }

  /**
   * Initializes non-blocking background fetching and comprehensive processing
   * for all timeframes, indicators, and market data upon opening the application.
   * Everything executes in cooperative browser idle slices to preserve 60/120fps UI fluidity.
   */
  public startPreload(activeSymbolId: string, activeGranularity: number) {
    this.activeSymbolId = activeSymbolId;
    this.activeGranularity = activeGranularity;

    if (this.isPreloading) {
      this.reprioritizeQueue(activeSymbolId, activeGranularity);
      return;
    }

    this.isPreloading = true;
    this.buildFullMatrixQueue(activeSymbolId, activeGranularity);

    // 1. Cooperative idle warming of memory cache from IndexedDB & localStorage
    this.warmMemoryCacheSliced();

    // 2. If user is actively viewing a MetaTrader broker symbol, preload all 9 TFs directly from broker session
    if (activeSymbolId.startsWith('bq_broker_')) {
      this.preloadBrokerSymbolAllTimeframes(activeSymbolId, activeGranularity);
      this.preloadIndicatorsInIdleSlices(activeSymbolId, activeGranularity);
      return;
    }

    // 3. Preload all timeframes for active BiQuote symbol (skips any already loaded & fresh TF)
    const activeBqSym =
      BIQUOTE_SYMBOLS.find((s) => s.id === activeSymbolId) ||
      BIQUOTE_SYMBOLS.find((s) => s.id === DEFAULT_SYMBOL) ||
      BIQUOTE_SYMBOLS[0];
    if (activeBqSym) {
      this.preloadBiquoteSymbolAllTimeframes(activeBqSym, activeGranularity);
    }

    // 4. Preload technical indicator calculations in idle time
    this.preloadIndicatorsInIdleSlices(activeSymbolId, activeGranularity);
  }

  /**
   * Dynamically adjusts task priority when user switches symbol or timeframe.
   * Never re-fetches timeframes that are already loaded and fresh in this session.
   */
  public reprioritizeQueue(activeSymbolId: string, activeGranularity: number) {
    this.activeSymbolId = activeSymbolId;
    this.activeGranularity = activeGranularity;

    // Reprioritize idle scheduler tasks
    idleScheduler.prioritize((task) => task.id.includes(activeSymbolId));

    if (activeSymbolId.startsWith('bq_broker_')) {
      this.preloadBrokerSymbolAllTimeframes(activeSymbolId, activeGranularity);
      return;
    }

    const activeBqSym =
      BIQUOTE_SYMBOLS.find((s) => s.id === activeSymbolId) ||
      BIQUOTE_SYMBOLS.find((s) => s.id === DEFAULT_SYMBOL) ||
      BIQUOTE_SYMBOLS[0];
    if (activeBqSym) {
      this.preloadBiquoteSymbolAllTimeframes(activeBqSym, activeGranularity);
    }
  }

  /**
   * Cooperatively preloads all 9 timeframes (1m–1w) for a connected MetaTrader broker symbol.
   * Skips already-loaded fresh timeframes so switching views never triggers redundant broker calls.
   */
  private preloadBrokerSymbolAllTimeframes(symbolId: string, activeGran: number) {
    const brokerCode = symbolId.replace(/^bq_broker_/, '').trim();
    if (!brokerCode || !journalService.getSession()) return;

    const officialTfs = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
    const orderedTfs = Array.from(new Set([activeGran, ...officialTfs.filter((t) => t !== activeGran)]));

    for (const tf of orderedTfs) {
      const pairKey = `${symbolId}_${tf}`;
      if (this.inFlightKeys.has(pairKey) || this.isKeyFresh(symbolId, tf)) {
        continue;
      }

      const priority = tf === activeGran ? TaskPriority.HIGH : TaskPriority.LOW;
      idleScheduler.enqueue(
        `preload_broker_${symbolId}_${tf}`,
        priority,
        async () => {
          if (this.isPaused || this.inFlightKeys.has(pairKey) || this.isKeyFresh(symbolId, tf)) return;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          if (!journalService.getSession()) return;

          this.inFlightKeys.add(pairKey);
          try {
            const syncMem = loadCandlesCache(symbolId, tf);
            const idbCached =
              syncMem && syncMem.length > 400
                ? null
                : await loadCandlesCacheAsync(symbolId, tf);
            const cached =
              idbCached && idbCached.length > 0 && isCandlesMatchingGranularity(idbCached, tf)
                ? idbCached
                : syncMem && syncMem.length > 0 && isCandlesMatchingGranularity(syncMem, tf)
                  ? syncMem
                  : null;

            const nowSec = Math.floor(Date.now() / 1000);
            if (cached && cached.length >= 250) {
              const latestTime = cached[cached.length - 1].time;
              const missingBars = Math.ceil(Math.max(0, nowSec - latestTime) / tf);
              if (missingBars <= 1 || isWeekendMarketBreak(latestTime, nowSec)) {
                this.markKeySynced(symbolId, tf, cached);
                return;
              }
            }

            await waitUntilIdle();
            const res = await journalService.fetchBrokerBarsWithStatus(brokerCode, tf, 1000);
            if (!res.ok) return;
            let candles: Candle[] = res.candles
              .map((c) => ({
                time: Number(c.time),
                open: Number(c.open),
                high: Number(c.high),
                low: Number(c.low),
                close: Number(c.close),
                volume: Number(c.volume || 1),
              }))
              .filter(
                (c) =>
                  Number.isFinite(c.time) &&
                  c.time > 0 &&
                  Number.isFinite(c.close) &&
                  c.close > 0
              )
              .sort((a, b) => a.time - b.time);

            await yieldToMainThread();
            if (tf > 60 && candles.length > 1 && !isCandlesMatchingGranularity(candles, tf)) {
              candles = aggregateCandlesToTimeframe(candles, tf);
            }
            if (candles.length > 0 && isCandlesMatchingGranularity(candles, tf)) {
              const finalCandles =
                cached && cached.length > 0
                  ? mergeCandleArrays(cached, candles, tf)
                  : candles;
              saveCandlesCache(symbolId, tf, finalCandles);
              this.markKeySynced(symbolId, tf, finalCandles);
            }
          } catch {
            // Silently defer transient broker errors
          } finally {
            this.inFlightKeys.delete(pairKey);
          }

          await new Promise((resolve) => setTimeout(resolve, 350));
          await waitUntilIdle();
        },
        `Preload Broker ${brokerCode} ${tf}s`
      );
    }
  }

  /**
   * Preloads and processes ALL timeframes for a Biquote symbol
   * in cooperative idle slices with zero UI performance impact.
   * If stored cached candles already exist, ONLY downloads the incremental delta.
   * Already-loaded fresh timeframes are skipped completely.
   */
  private preloadBiquoteSymbolAllTimeframes(symbol: SymbolInfo, activeGran: number) {
    // 9 official timeframes: 1m, 3m, 5m, 15m, 30m, 1h, 4h, 1d, 1w
    const officialTfs = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
    const orderedTfs = [activeGran, ...officialTfs.filter((t) => t !== activeGran)];
    const uniqueTfs = Array.from(new Set(orderedTfs));

    for (const tf of uniqueTfs) {
      const pairKey = `${symbol.id}_${tf}`;
      if (this.inFlightKeys.has(pairKey) || this.isKeyFresh(symbol.id, tf)) {
        continue;
      }

      const isHigh = tf === activeGran;
      const isNormal = [60, 180, 300, 900, 3600].includes(tf);
      const priority = isHigh ? TaskPriority.HIGH : isNormal ? TaskPriority.NORMAL : TaskPriority.LOW;

      idleScheduler.enqueue(
        `preload_biquote_${symbol.id}_${tf}`,
        priority,
        async () => {
          if (this.isPaused || this.inFlightKeys.has(pairKey) || this.isKeyFresh(symbol.id, tf)) return;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

          this.inFlightKeys.add(pairKey);
          try {
            // Check full IndexedDB cache whenever localStorage slice looks compact (<= 400 bars)
            const syncCached = loadCandlesCache(symbol.id, tf);
            const idbCached =
              syncCached && syncCached.length > 400
                ? null
                : await loadCandlesCacheAsync(symbol.id, tf);
            let cached: Candle[] | null =
              idbCached && idbCached.length > 0 ? idbCached : syncCached;
            if (
              syncCached &&
              syncCached.length > 0 &&
              (!cached || syncCached.length > cached.length)
            ) {
              cached = syncCached;
            }

            const nowSec = Math.floor(Date.now() / 1000);
            const { fetchInterval } = mapGranularityToBiquoteInterval(tf);
            const minDeepThreshold = tf >= 86400 ? 350 : 2000;

            // Case A: Cache exists and is DEEP, genuine timeframe match, and already fresh (or weekend break)
            if (cached && cached.length >= minDeepThreshold && isCandlesMatchingGranularity(cached, tf)) {
              const latestTime = cached[cached.length - 1].time;
              const elapsedSec = Math.max(0, nowSec - latestTime);
              const missingBars = Math.ceil(elapsedSec / tf);

              if (missingBars <= 1 || isWeekendMarketBreak(latestTime, nowSec)) {
                this.markKeySynced(symbol.id, tf, cached);
                if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                  this.syncMarketStatsFromCandles(symbol, cached);
                }
                return;
              }

              // Case B: Deep cache exists -> fetch incremental delta only
              const deltaLimit = Math.min(5000, missingBars + 10);
              const deltaStart = Math.max(1, latestTime - tf * 3);
              const deltaUrl = `/api/tradingview/history?symbol=${encodeURIComponent(symbol.code)}&interval=${fetchInterval}&start=${deltaStart}&limit=${deltaLimit}&granularity=${tf}`;
              const resDelta = await fetch(deltaUrl, { signal: AbortSignal.timeout(12000) });
              if (resDelta.ok) {
                const deltaData = await resDelta.json();
                await yieldToMainThread();
                if (deltaData && Array.isArray(deltaData.bars) && deltaData.bars.length > 0) {
                  await waitUntilIdle();
                  if (this.isPaused) return;
                  let deltaCandles = await parseRawBarsCooperatively(deltaData.bars);

                  await yieldToMainThread();

                  if (tf > 60 && deltaCandles.length > 1) {
                    if (!isCandlesMatchingGranularity(deltaCandles, tf)) {
                      deltaCandles = aggregateCandlesToTimeframe(deltaCandles, tf);
                    }
                  }

                  if (deltaCandles.length > 0 && isCandlesMatchingGranularity(deltaCandles, tf)) {
                    const merged = mergeCandleArrays(cached, deltaCandles, tf);
                    saveCandlesCache(symbol.id, tf, merged);
                    this.markKeySynced(symbol.id, tf, merged);
                    if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                      this.syncMarketStatsFromCandles(symbol, merged);
                    }
                    return;
                  }
                }
                this.markKeySynced(symbol.id, tf, cached);
                return;
              }
            }

            // Case C: No deep cache exists -> fetch balanced initial dataset from TradingView
            const initialLimit = getPreloadInitialLimit(tf);
            const res = await fetch(
              `/api/tradingview/history?symbol=${encodeURIComponent(symbol.code)}&interval=${fetchInterval}&limit=${initialLimit}&granularity=${tf}`,
              { signal: AbortSignal.timeout(22000) }
            );
            if (res.ok) {
              const data = await res.json();
              await waitUntilIdle();
              if (this.isPaused) return;
              if (data && Array.isArray(data.bars) && data.bars.length > 0) {
                let candles = await parseRawBarsCooperatively(data.bars);

                await yieldToMainThread();

                if (tf > 60 && candles.length > 1) {
                  if (!isCandlesMatchingGranularity(candles, tf)) {
                    candles = aggregateCandlesToTimeframe(candles, tf);
                  }
                }

                if (candles.length > 0 && isCandlesMatchingGranularity(candles, tf)) {
                  const finalToSave = (cached && cached.length > 0 && isCandlesMatchingGranularity(cached, tf) && cached[0].time < candles[0].time)
                    ? mergeCandleArrays(cached, candles, tf)
                    : candles;
                  saveCandlesCache(symbol.id, tf, finalToSave);
                  this.markKeySynced(symbol.id, tf, finalToSave);
                  if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                    this.syncMarketStatsFromCandles(symbol, finalToSave);
                  }
                }
              }
            }
          } catch {
            // Handled gracefully
          } finally {
            this.inFlightKeys.delete(pairKey);
          }

          // Non-blocking cooperative pacing between timeframe requests: 320ms pause to ensure smooth 60/120fps UI
          await new Promise((resolve) => setTimeout(resolve, 320));
          await waitUntilIdle();
        },
        `Preload BiQuote ${symbol.name} ${tf}s`
      );
    }
  }

  /**
   * Pre-calculates indicators (SMA, RSI) in idle slices
   * so opening indicator panels or switching timeframes has 0ms latency.
   */
  private preloadIndicatorsInIdleSlices(symbolId: string, granularity: number) {
    idleScheduler.enqueue(
      `preload_indicators_${symbolId}_${granularity}`,
      TaskPriority.LOW,
      async () => {
        try {
          if (this.isPaused) return;
          const candles = loadCandlesCache(symbolId, granularity);
          if (!candles || candles.length < 20) return;

          const len = candles.length;

          // SMA 20 computed directly from trailing slice (O(20), zero large array allocation)
          if (len >= 20) {
            let sum = 0;
            for (let i = len - 20; i < len; i++) sum += candles[i].close;
            const sma20 = sum / 20;
            (window as any)[`__indicator_cache_${symbolId}_${granularity}_sma20`] = sma20;
          }

          // RSI 14 computed directly from trailing bars
          if (len >= 15) {
            let gains = 0;
            let losses = 0;
            for (let i = len - 14; i < len; i++) {
              const diff = candles[i].close - candles[i - 1].close;
              if (diff > 0) gains += diff;
              else losses += Math.abs(diff);
            }
            const avgGain = gains / 14;
            const avgLoss = losses / 14;
            const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
            const rsi14 = 100 - 100 / (1 + rs);
            (window as any)[`__indicator_cache_${symbolId}_${granularity}_rsi14`] = rsi14;
          }

          await yieldToMainThread();
        } catch {
          // ignore
        }
      },
      `Preload Indicators for ${symbolId}`
    );
  }

  /**
   * Builds prioritized queue of BiQuote symbols × timeframes.
   */
  private buildFullMatrixQueue(activeSymbolId: string, activeGranularity: number) {
    this.queue = [];

    const activeSym =
      BIQUOTE_SYMBOLS.find((s) => s.id === activeSymbolId) ||
      BIQUOTE_SYMBOLS.find((s) => s.id === DEFAULT_SYMBOL) ||
      BIQUOTE_SYMBOLS[0];

    // Priority 1: Active symbol timeframe & 5m
    this.queue.push({
      symbol: activeSym,
      granularity: activeGranularity,
      priority: 120,
    });

    if (activeGranularity !== DEFAULT_GRANULARITY) {
      this.queue.push({
        symbol: activeSym,
        granularity: DEFAULT_GRANULARITY,
        priority: 110,
      });
    }

    // Priority 2: Other major timeframes for active symbol
    for (const tf of TIMEFRAMES) {
      if (tf.value === activeGranularity || tf.value === DEFAULT_GRANULARITY) continue;
      this.queue.push({
        symbol: activeSym,
        granularity: tf.value,
        priority: 90,
      });
    }

    // Priority 3: Remaining symbols
    for (const sym of BIQUOTE_SYMBOLS) {
      if (sym.id === activeSymbolId) continue;
      this.queue.push({
        symbol: sym,
        granularity: DEFAULT_GRANULARITY,
        priority: 30,
      });
    }

    this.queue.sort((a, b) => b.priority - a.priority);
  }

  /**
   * Warm memory cache from IndexedDB & persistent storage in cooperative slices.
   */
  private warmMemoryCacheSliced() {
    idleScheduler.enqueue(
      'warm_memory_cache',
      TaskPriority.NORMAL,
      async () => {
        if (this.isPaused) return;
        // Hydrate all stored timeframes from IndexedDB into memCache cooperatively
        await warmMemoryCacheFromDb();

        for (const item of this.queue) {
          if (this.isPaused) return;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          const cacheKey = `${CACHE_PREFIX}${item.symbol.id}_${item.granularity}`;
          const cached = memCache.get(cacheKey) || loadCandlesCache(item.symbol.id, item.granularity);
          if (cached && cached.length >= 10) {
            memCache.set(cacheKey, cached);
            this.completedKeys.add(`live_ws_synced_${item.symbol.id}_${item.granularity}`);
            this.syncMarketStatsFromCandles(item.symbol, cached);
          }
          await waitUntilIdle();
        }
      },
      'Warm Memory Cache'
    );
  }

  /**
   * Pre-calculates 24h market stats for instant Pair Page rendering.
   */
  private syncMarketStatsFromCandles(symbol: SymbolInfo, candlesList: Candle[]) {
    if (!candlesList || candlesList.length === 0) return;
    const last = candlesList[candlesList.length - 1];
    if (!last) return;

    const nowEpoch = Math.floor(Date.now() / 1000);
    const oneDayAgo = nowEpoch - 86400;

    let open24h = symbol.defaultPrice || 100;
    let high24h = last.high;
    let low24h = last.low;

    for (let i = candlesList.length - 1; i >= 0; i--) {
      const c = candlesList[i];
      if (c.time >= oneDayAgo) {
        high24h = Math.max(high24h, c.high);
        low24h = Math.min(low24h, c.low);
      }
      if (c.time <= oneDayAgo) {
        open24h = c.open;
        break;
      }
    }

    marketPriceService.updateSymbolDailyStats(symbol.id, last.close, open24h, high24h, low24h);
  }

  public pause() {
    this.isPaused = true;
  }

  public resume(activeSymbolId?: string, activeGranularity?: number) {
    this.isPaused = false;
    if (activeSymbolId && activeGranularity) {
      this.startPreload(activeSymbolId, activeGranularity);
    }
  }
}

export const historyPreloader = new HistoryPreloaderService();
