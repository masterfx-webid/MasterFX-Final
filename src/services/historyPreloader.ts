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
import { journalService } from './journalService';

interface PreloadTask {
  symbol: SymbolInfo;
  granularity: number;
  priority: number;
}

async function parseRawBarsCooperatively(rawBars: any[]): Promise<Candle[]> {
  const out: Candle[] = [];
  const CHUNK_SIZE = 4000;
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

class HistoryPreloaderService {
  private isPreloading: boolean = false;
  private queue: PreloadTask[] = [];
  private completedKeys: Set<string> = new Set();
  private isPaused: boolean = false;
  private activeSymbolId: string = 'bq_XAUUSD';
  private activeGranularity: number = 300;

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

    // 1. Cooperative idle warming of memory cache from localStorage
    this.warmMemoryCacheSliced();

    // 2. Skip TradingView/BiQuote background matrix preload in MetaTrader mode or for broker symbols
    if (activeSymbolId.startsWith('bq_broker_') || journalService.getTradingMode() === 'metatrader') {
      this.preloadIndicatorsInIdleSlices(activeSymbolId, activeGranularity);
      return;
    }

    // 3. Preload all timeframes for active BiQuote symbol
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
   * Dynamically adjusts task priority when user switches symbol or timeframe
   */
  public reprioritizeQueue(activeSymbolId: string, activeGranularity: number) {
    this.activeSymbolId = activeSymbolId;
    this.activeGranularity = activeGranularity;

    // Reprioritize idle scheduler tasks
    idleScheduler.prioritize((task) => task.id.includes(activeSymbolId));

    if (activeSymbolId.startsWith('bq_broker_') || journalService.getTradingMode() === 'metatrader') {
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
   * Preloads and processes ALL timeframes for a Biquote symbol
   * in cooperative idle slices with zero UI performance impact.
   * If stored cached candles already exist, ONLY downloads the incremental delta.
   */
  private preloadBiquoteSymbolAllTimeframes(symbol: SymbolInfo, activeGran: number) {
    // 9 official timeframes: 1m, 3m, 5m, 15m, 30m, 1h, 4h, 1d, 1w
    const officialTfs = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
    const orderedTfs = [activeGran, ...officialTfs.filter((t) => t !== activeGran)];
    const uniqueTfs = Array.from(new Set(orderedTfs));

    for (const tf of uniqueTfs) {
      const isHigh = tf === activeGran;
      const isNormal = [60, 180, 300, 900, 3600].includes(tf);
      const priority = isHigh ? TaskPriority.HIGH : isNormal ? TaskPriority.NORMAL : TaskPriority.LOW;

      idleScheduler.enqueue(
        `preload_biquote_${symbol.id}_${tf}`,
        priority,
        async () => {
          try {
            if (this.isPaused) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

            // Check full cache (memory + IndexedDB) so already-loaded deep history is NEVER re-fetched
            let cached = loadCandlesCache(symbol.id, tf);
            if (!cached || cached.length <= 350) {
              const fullCached = await loadCandlesCacheAsync(symbol.id, tf);
              if (fullCached && fullCached.length > (cached?.length || 0)) {
                cached = fullCached;
              }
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
                this.completedKeys.add(`live_ws_synced_${symbol.id}_${tf}`);
                if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                  this.syncMarketStatsFromCandles(symbol, cached);
                }
                return;
              }

              // Case B: Deep cache exists -> fetch incremental delta (up to 5000 bars instead of wiping/re-fetching 50k)
              const deltaLimit = Math.min(5000, missingBars + 10);
              const deltaStart = Math.max(1, latestTime - tf * 3);
              const deltaUrl = `/api/tradingview/history?symbol=${symbol.code}&interval=${fetchInterval}&start=${deltaStart}&limit=${deltaLimit}&granularity=${tf}`;
              const resDelta = await fetch(deltaUrl, { signal: AbortSignal.timeout(8000) });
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
                    this.completedKeys.add(`live_ws_synced_${symbol.id}_${tf}`);
                    if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                      this.syncMarketStatsFromCandles(symbol, merged);
                    }
                    return;
                  }
                }
                return;
              }
            }

            // Case C: No deep cache exists -> fetch full dataset from TradingView
            const res = await fetch(
              `/api/tradingview/history?symbol=${symbol.code}&interval=${fetchInterval}&limit=50000&granularity=${tf}`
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
                  this.completedKeys.add(`live_ws_synced_${symbol.id}_${tf}`);
                  if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                    this.syncMarketStatsFromCandles(symbol, finalToSave);
                  }
                }
              }
            }
          } catch {
            // Handled gracefully
          }

          // Non-blocking cooperative pacing between timeframe requests: 250ms pause to ensure smooth 60fps UI
          await new Promise((resolve) => setTimeout(resolve, 250));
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
