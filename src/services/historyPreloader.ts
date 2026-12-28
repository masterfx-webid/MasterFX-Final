import { Candle, SymbolInfo } from '../types';
import {
  BIQUOTE_SYMBOLS,
  DEFAULT_GRANULARITY,
  DEFAULT_SYMBOL,
  TIMEFRAMES,
  findAnySymbol,
} from '../constants/symbols';
import { deriveBrokerPipSize } from '../utils/brokerUnitMath';
import {
  CACHE_PREFIX,
  aggregateCandlesToTimeframe,
  deduplicateCollidingBarsClient,
  isCandlesMatchingGranularity,
  isWeekendMarketBreak,
  loadCandlesCache,
  loadCandlesCacheAsync,
  markCandlesVerifiedClean,
  memCache,
  mergeCandleArrays,
  saveCandlesCache,
  warmMemoryCacheFromDb,
} from '../utils/cache';
import { marketPriceService } from './marketPriceService';
import { mapGranularityToBiquoteInterval } from './biquoteService';
import { journalService } from './journalService';

const OFFICIAL_TFS = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
const LS_SELECTED_SYMBOLS_KEY = 'masterfx_autosignal_symbols_v1';
const CONCURRENCY_LIMIT = 3;

interface PreloadTask {
  key: string;
  symbol: SymbolInfo;
  granularity: number;
  priority: number;
}

function parseRawBarsFast(rawBars: any[]): Candle[] {
  const out: Candle[] = new Array(rawBars.length);
  let len = 0;
  for (let i = 0; i < rawBars.length; i++) {
    const b = rawBars[i];
    if (!b) continue;
    const time =
      typeof b.epoch === 'number' && b.epoch > 0
        ? b.epoch
        : Math.floor(new Date(b.openTime).getTime() / 1000);
    const close = Number(b.close);
    if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(close) || close <= 0) continue;
    out[len++] = {
      time,
      open: Number(b.open),
      high: Number(b.high),
      low: Number(b.low),
      close,
      volume: Number(b.tickVolume || b.volume || 1),
    };
  }
  out.length = len;
  if (len > 1) {
    out.sort((a, b) => a.time - b.time);
  }
  return out;
}

function extractRawBrokerSymbol(symbol: SymbolInfo): string {
  if (symbol.brokerSymbol) return symbol.brokerSymbol;
  const raw = symbol.id.startsWith('bq_broker_')
    ? symbol.id.slice('bq_broker_'.length)
    : symbol.code || '';
  return raw;
}

function isBrokerSymbolInfo(symbol: SymbolInfo): boolean {
  return Boolean(symbol.isBrokerLive || symbol.id.startsWith('bq_broker_'));
}

function buildBrokerSymbolStub(symbolId: string): SymbolInfo {
  const rawCode = symbolId.startsWith('bq_broker_')
    ? symbolId.slice('bq_broker_'.length)
    : symbolId;
  const canonical = findAnySymbol(rawCode, BIQUOTE_SYMBOLS);
  return {
    id: symbolId,
    code: rawCode,
    brokerSymbol: rawCode,
    name: rawCode,
    nameId: rawCode,
    category: canonical?.category || 'Forex',
    decimals: canonical?.decimals ?? 5,
    pipSize: deriveBrokerPipSize(
      canonical?.decimals ?? 5,
      canonical?.point,
      canonical?.tickSize,
      rawCode,
      canonical?.category,
      canonical?.defaultPrice
    ),
    defaultPrice: canonical?.defaultPrice ?? 1,
    isBrokerLive: true,
  };
}

function readConfiguredRobotSymbolIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_SELECTED_SYMBOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
    }
  } catch {
    // ignore
  }
  return [];
}

class HistoryPreloaderService {
  private isStarted: boolean = false;
  private isPaused: boolean = false;
  private activeWorkers: number = 0;
  private queue: PreloadTask[] = [];
  private queuedKeys: Set<string> = new Set();
  private inflightKeys: Set<string> = new Set();
  private syncedAtMs: Map<string, number> = new Map();
  private completedKeys: Set<string> = new Set();
  private activeSymbolId: string = DEFAULT_SYMBOL;
  private activeGranularity: number = DEFAULT_GRANULARITY;
  private warmStarted: boolean = false;

  /**
   * Immediately warms memory cache from IndexedDB and launches a fast,
   * parallel background download pool (no artificial 250ms/idle delays)
   * covering:
   *  1) Active symbol × all 9 timeframes (both BiQuote & MetaTrader broker!)
   *  2) Configured Robot Sinyal symbols × core timeframes
   *  3) Core BiQuote watchlist symbols × default timeframe
   */
  public startPreload(activeSymbolId: string, activeGranularity: number, extraSymbol?: SymbolInfo) {
    this.activeSymbolId = activeSymbolId;
    this.activeGranularity = activeGranularity;
    this.isPaused = false;

    if (!this.warmStarted) {
      this.warmStarted = true;
      void warmMemoryCacheFromDb(activeSymbolId).catch(() => {});
    }

    this.isStarted = true;
    this.enqueueMatrix(activeSymbolId, activeGranularity, extraSymbol);
    this.pumpQueue();
  }

  /**
   * Dynamically reprioritizes & immediately kicks off fast background preloading
   * when user switches symbol or timeframe.
   */
  public reprioritizeQueue(activeSymbolId: string, activeGranularity: number, extraSymbol?: SymbolInfo) {
    this.activeSymbolId = activeSymbolId;
    this.activeGranularity = activeGranularity;
    this.isPaused = false;

    const existingPriorityBoost = new Set<string>();
    for (const tf of OFFICIAL_TFS) {
      existingPriorityBoost.add(`${activeSymbolId}_${tf}`);
    }

    for (const task of this.queue) {
      if (task.symbol.id === activeSymbolId && task.granularity === activeGranularity) {
        task.priority = 300;
      } else if (existingPriorityBoost.has(task.key)) {
        task.priority = [60, 300, 900, 3600, 14400].includes(task.granularity) ? 220 : 180;
      }
    }

    this.enqueueMatrix(activeSymbolId, activeGranularity, extraSymbol);
    this.queue.sort((a, b) => b.priority - a.priority);
    this.pumpQueue();
  }

  /**
   * Explicitly preloads all 9 timeframes for a list of Robot Sinyal symbols
   * so strategy changes and Robot History view have instant local candle data.
   */
  public preloadRobotSymbols(symbols: SymbolInfo[]) {
    if (!symbols || symbols.length === 0) return;
    this.isPaused = false;
    const coreTfs = [60, 300, 900, 3600, 14400, 86400, 180, 1800, 604800];
    for (const sym of symbols) {
      if (!sym?.id) continue;
      for (const tf of coreTfs) {
        const isCore = [60, 300, 900, 3600].includes(tf);
        this.enqueueTask(sym, tf, isCore ? 150 : 110);
      }
    }
    this.queue.sort((a, b) => b.priority - a.priority);
    this.pumpQueue();
  }

  private resolveSymbol(symbolId: string, extraSymbol?: SymbolInfo): SymbolInfo | null {
    if (extraSymbol && extraSymbol.id === symbolId) return extraSymbol;
    if (symbolId.startsWith('bq_broker_')) return buildBrokerSymbolStub(symbolId);
    return (
      BIQUOTE_SYMBOLS.find((s) => s.id === symbolId) ||
      findAnySymbol(symbolId, BIQUOTE_SYMBOLS) ||
      BIQUOTE_SYMBOLS.find((s) => s.id === DEFAULT_SYMBOL) ||
      BIQUOTE_SYMBOLS[0] ||
      null
    );
  }

  private enqueueMatrix(activeSymbolId: string, activeGranularity: number, extraSymbol?: SymbolInfo) {
    const activeSym = this.resolveSymbol(activeSymbolId, extraSymbol);
    if (activeSym) {
      // Priority 1: Active symbol × active timeframe first, then all remaining 8 timeframes
      this.enqueueTask(activeSym, activeGranularity, 300);
      for (const tf of OFFICIAL_TFS) {
        if (tf === activeGranularity) continue;
        const isCore = [60, 300, 900, 3600, 14400].includes(tf);
        this.enqueueTask(activeSym, tf, isCore ? 220 : 180);
      }
    }

    // Priority 2: Configured Robot Sinyal watchlist symbols × core timeframes
    const robotIds = readConfiguredRobotSymbolIds();
    const robotCoreTfs = [300, 900, 3600, 60, 14400, 86400];
    for (const symId of robotIds) {
      if (symId === activeSymbolId) continue;
      if (symId.startsWith('bq_broker_') && !journalService.getSession()) continue;
      const sym = this.resolveSymbol(symId);
      if (!sym) continue;
      for (const tf of robotCoreTfs) {
        this.enqueueTask(sym, tf, tf === 300 || tf === 900 ? 120 : 90);
      }
    }

    // Priority 3: Default watchlist BiQuote symbols × 5m (fast chart switching)
    for (const sym of BIQUOTE_SYMBOLS) {
      if (sym.id === activeSymbolId) continue;
      this.enqueueTask(sym, DEFAULT_GRANULARITY, 40);
      this.enqueueTask(sym, TIMEFRAMES[0]?.value || 60, 20);
    }

    this.queue.sort((a, b) => b.priority - a.priority);
  }

  private enqueueTask(symbol: SymbolInfo, granularity: number, priority: number) {
    const key = `${symbol.id}_${granularity}`;
    if (this.inflightKeys.has(key)) return;

    // Skip if freshly synced recently
    const lastSync = this.syncedAtMs.get(key) || 0;
    const minIntervalMs = granularity <= 60 ? 25_000 : granularity <= 300 ? 45_000 : 120_000;
    if (Date.now() - lastSync < minIntervalMs) return;

    if (this.queuedKeys.has(key)) {
      const existing = this.queue.find((t) => t.key === key);
      if (existing && priority > existing.priority) {
        existing.priority = priority;
      }
      return;
    }

    this.queuedKeys.add(key);
    this.queue.push({ key, symbol, granularity, priority });
  }

  private pumpQueue() {
    if (this.isPaused) return;
    while (this.activeWorkers < CONCURRENCY_LIMIT && this.queue.length > 0) {
      const task = this.queue.shift()!;
      this.queuedKeys.delete(task.key);
      if (this.inflightKeys.has(task.key)) continue;
      this.inflightKeys.add(task.key);
      this.activeWorkers += 1;
      void this.runTask(task).finally(() => {
        this.inflightKeys.delete(task.key);
        this.activeWorkers -= 1;
        if (!this.isPaused && this.queue.length > 0) {
          this.pumpQueue();
        }
      });
    }
  }

  private async runTask(task: PreloadTask): Promise<void> {
    const { symbol, granularity: tf, key } = task;
    try {
      const isBroker = isBrokerSymbolInfo(symbol);

      // 1. Check memory + IndexedDB cache first (instant 0ms hit if already deep & fresh)
      let cached = loadCandlesCache(symbol.id, tf);
      if (!cached || cached.length < 350) {
        const idb = await loadCandlesCacheAsync(symbol.id, tf);
        if (idb && idb.length > (cached?.length || 0)) {
          cached = idb;
        }
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const minDeepThreshold = isBroker ? 200 : tf >= 86400 ? 350 : 1500;

      if (cached && cached.length >= minDeepThreshold && isCandlesMatchingGranularity(cached, tf)) {
        const latestTime = cached[cached.length - 1].time;
        const elapsedSec = Math.max(0, nowSec - latestTime);
        const missingBars = Math.ceil(elapsedSec / tf);

        if (missingBars <= 1 || isWeekendMarketBreak(latestTime, nowSec)) {
          this.syncedAtMs.set(key, Date.now());
          this.completedKeys.add(key);
          if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
            this.syncMarketStatsFromCandles(symbol, cached);
          }
          return;
        }

        // Fast incremental delta update
        if (isBroker) {
          if (!journalService.getSession()) return;
          const brokerCode = extractRawBrokerSymbol(symbol);
          const deltaCount = Math.min(1000, Math.max(100, missingBars + 20));
          const delta = await this.fetchBrokerNormalized(brokerCode, tf, deltaCount);
          if (delta.length > 0) {
            const merged = mergeCandleArrays(cached, delta, tf);
            markCandlesVerifiedClean(merged, tf);
            saveCandlesCache(symbol.id, tf, merged, { immediate: true });
            this.syncedAtMs.set(key, Date.now());
            this.completedKeys.add(key);
            if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
              this.syncMarketStatsFromCandles(symbol, merged);
            }
          }
          return;
        }

        const { fetchInterval } = mapGranularityToBiquoteInterval(tf);
        const deltaLimit = Math.min(5000, Math.max(80, missingBars + 15));
        const deltaStart = Math.max(1, latestTime - tf * 3);
        const deltaUrl = `/api/tradingview/history?symbol=${symbol.code}&interval=${fetchInterval}&start=${deltaStart}&limit=${deltaLimit}&granularity=${tf}`;
        const resDelta = await fetch(deltaUrl, { signal: AbortSignal.timeout(9000) });
        if (resDelta.ok) {
          const deltaData = await resDelta.json();
          if (deltaData && Array.isArray(deltaData.bars) && deltaData.bars.length > 0) {
            let deltaCandles = parseRawBarsFast(deltaData.bars);
            if (tf > 60 && deltaCandles.length > 1 && !isCandlesMatchingGranularity(deltaCandles, tf)) {
              deltaCandles = aggregateCandlesToTimeframe(deltaCandles, tf);
            }
            if (deltaCandles.length > 0 && isCandlesMatchingGranularity(deltaCandles, tf)) {
              const merged = mergeCandleArrays(cached, deltaCandles, tf);
              markCandlesVerifiedClean(merged, tf);
              saveCandlesCache(symbol.id, tf, merged, { immediate: true });
              this.syncedAtMs.set(key, Date.now());
              this.completedKeys.add(key);
              if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
                this.syncMarketStatsFromCandles(symbol, merged);
              }
            }
          }
        }
        return;
      }

      // 2. Full initial download (broker vs TradingView/BiQuote)
      if (isBroker) {
        if (!journalService.getSession()) return;
        const brokerCode = extractRawBrokerSymbol(symbol);
        let brokerCandles = await this.fetchBrokerNormalized(brokerCode, tf, 1000);

        // MT4 fallback: derive 3m from cached/fetched 1m if native 3m is unavailable
        if (tf === 180 && brokerCandles.length === 0) {
          const base1m =
            loadCandlesCache(symbol.id, 60) ||
            (await this.fetchBrokerNormalized(brokerCode, 60, 1000));
          if (base1m.length >= 20) {
            brokerCandles = deduplicateCollidingBarsClient(
              aggregateCandlesToTimeframe(base1m, 180),
              180
            );
          }
        }

        if (brokerCandles.length > 0 && isCandlesMatchingGranularity(brokerCandles, tf)) {
          const finalToSave =
            cached && cached.length > 0 && isCandlesMatchingGranularity(cached, tf) && cached[0].time < brokerCandles[0].time
              ? mergeCandleArrays(cached, brokerCandles, tf)
              : brokerCandles;
          markCandlesVerifiedClean(finalToSave, tf);
          saveCandlesCache(symbol.id, tf, finalToSave, { immediate: true });
          this.syncedAtMs.set(key, Date.now());
          this.completedKeys.add(key);
          if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
            this.syncMarketStatsFromCandles(symbol, finalToSave);
          }
        }
        return;
      }

      const { fetchInterval } = mapGranularityToBiquoteInterval(tf);
      const res = await fetch(
        `/api/tradingview/history?symbol=${symbol.code}&interval=${fetchInterval}&limit=50000&granularity=${tf}`,
        { signal: AbortSignal.timeout(15000) }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !Array.isArray(data.bars) || data.bars.length === 0) return;

      let candles = parseRawBarsFast(data.bars);
      if (tf > 60 && candles.length > 1) {
        if (!isCandlesMatchingGranularity(candles, tf)) {
          candles = aggregateCandlesToTimeframe(candles, tf);
        }
        candles = deduplicateCollidingBarsClient(candles, tf);
      }

      if (candles.length > 0 && isCandlesMatchingGranularity(candles, tf)) {
        const finalToSave =
          cached && cached.length > 0 && isCandlesMatchingGranularity(cached, tf) && cached[0].time < candles[0].time
            ? mergeCandleArrays(cached, candles, tf)
            : candles;
        markCandlesVerifiedClean(finalToSave, tf);
        saveCandlesCache(symbol.id, tf, finalToSave, { immediate: true });
        this.syncedAtMs.set(key, Date.now());
        this.completedKeys.add(key);
        if (tf === this.activeGranularity && symbol.id === this.activeSymbolId) {
          this.syncMarketStatsFromCandles(symbol, finalToSave);
        }
      }
    } catch {
      // Fail silently — next reprioritize or chart switch will retry automatically
    }
  }

  private async fetchBrokerNormalized(
    brokerCode: string,
    tf: number,
    count: number
  ): Promise<Candle[]> {
    if (!brokerCode || !journalService.getSession()) return [];
    const raw = await journalService.fetchBrokerBars(brokerCode, tf, count);
    if (!raw || raw.length === 0) return [];
    let cleaned = raw
      .filter((c) => typeof c.time === 'number' && c.time > 0 && typeof c.close === 'number' && c.close > 0)
      .sort((a, b) => a.time - b.time);
    if (tf > 60 && cleaned.length > 1 && !isCandlesMatchingGranularity(cleaned, tf)) {
      cleaned = aggregateCandlesToTimeframe(cleaned, tf);
    }
    if (tf > 60) {
      cleaned = deduplicateCollidingBarsClient(cleaned, tf);
    }
    return cleaned;
  }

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

  public getPreloadStats(): { queued: number; active: number; completed: number } {
    return {
      queued: this.queue.length,
      active: this.activeWorkers,
      completed: this.completedKeys.size,
    };
  }

  public pause() {
    this.isPaused = true;
  }

  public resume(activeSymbolId?: string, activeGranularity?: number, extraSymbol?: SymbolInfo) {
    this.isPaused = false;
    if (activeSymbolId && activeGranularity) {
      this.startPreload(activeSymbolId, activeGranularity, extraSymbol);
    } else if (this.isStarted) {
      this.pumpQueue();
    }
  }
}

export const historyPreloader = new HistoryPreloaderService();
