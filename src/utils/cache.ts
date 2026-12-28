import { Candle, SymbolInfo } from '../types';
import { BIQUOTE_SYMBOLS, DEFAULT_SYMBOL, DEFAULT_BIQUOTE_SYMBOL } from '../constants/symbols';
import { idleScheduler, waitUntilIdle } from './idleScheduler';

export const CACHE_PREFIX = 'chart_candles_cache_v32_tv_only_';
const DB_NAME = 'MasterFxCandlesDB_v1';
const DB_VERSION = 5;
const STORE_NAME = 'candles_store';

// Defer legacy key cleanup into idle time after startup UI settles
if (typeof window !== 'undefined') {
  const purgeLegacyCacheKeys = () => {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith('chart_candles_cache_') && !key.startsWith(CACHE_PREFIX)) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // ignore
    }
  };
  if ('requestIdleCallback' in window) {
    (window as any).requestIdleCallback(purgeLegacyCacheKeys, { timeout: 4000 });
  } else {
    setTimeout(purgeLegacyCacheKeys, 3000);
  }
}

// In-memory ultra-fast tier cache to guarantee 0ms synchronous access (LRU-bounded to prevent RAM bloat on multi-pair)
const MAX_MEM_CACHE_ENTRIES = 240;
export const memCache = new Map<string, Candle[]>();
const pendingSaveTimers = new Map<string, any>();
// Track keys whose full history has been hydrated from IndexedDB (distinguishes 200-bar localStorage cold-boot slices from full IDB history)
const idbHydratedKeys = new Set<string>();
const lastLocalStorageStamp = new Map<string, string>();
const lastLocalStorageSaveAtMs = new Map<string, number>();
// Track arrays already validated & deduplicated for their target granularity to prevent O(N) re-cloning on reads
const verifiedCleanArrays = new WeakMap<Candle[], number>();

export type CandlesCacheUpdatedListener = (symbolId: string, granularity: number, candles: Candle[]) => void;
const cacheUpdatedListeners = new Set<CandlesCacheUpdatedListener>();

export function subscribeCandlesCacheUpdated(listener: CandlesCacheUpdatedListener): () => void {
  cacheUpdatedListeners.add(listener);
  return () => {
    cacheUpdatedListeners.delete(listener);
  };
}

function notifyCandlesCacheUpdated(symbolId: string, granularity: number, candles: Candle[]): void {
  if (cacheUpdatedListeners.size === 0) return;
  for (const listener of cacheUpdatedListeners) {
    try {
      listener(symbolId, granularity, candles);
    } catch {
      // ignore subscriber errors
    }
  }
}

function setMemCacheEntry(key: string, candles: Candle[]): void {
  if (memCache.has(key)) {
    memCache.delete(key);
  } else {
    while (memCache.size >= MAX_MEM_CACHE_ENTRIES) {
      const oldestKey = memCache.keys().next().value;
      if (!oldestKey) break;
      memCache.delete(oldestKey);
    }
  }
  memCache.set(key, candles);
}

export function markCandlesVerifiedClean(candles: Candle[], granularity: number): void {
  if (candles && candles.length > 0 && granularity > 0) {
    verifiedCleanArrays.set(candles, granularity);
  }
}

let warmDbPromise: Promise<void> | null = null;

// ================= IndexedDB Engine =================
let idbInstance: Promise<IDBDatabase | null> | null = null;

function getIndexedDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (!idbInstance) {
    idbInstance = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e: any) => {
          const db = e.target.result;
          if (db.objectStoreNames.contains(STORE_NAME)) {
            db.deleteObjectStore(STORE_NAME);
          }
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return idbInstance;
}

export async function getFromIndexedDb(key: string): Promise<Candle[] | null> {
  const db = await getIndexedDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result;
        if (res && Array.isArray(res.candles) && res.candles.length > 0) {
          resolve(res.candles);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveToIndexedDb(
  key: string,
  symbolId: string,
  granularity: number,
  candles: Candle[]
): Promise<void> {
  const db = await getIndexedDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const oldestTime = candles[0]?.time || 0;
      const newestTime = candles[candles.length - 1]?.time || 0;
      store.put({
        key,
        symbolId,
        granularity,
        candles,
        updatedAt: Date.now(),
        oldestTime,
        newestTime,
        count: candles.length,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Hydrates stored timeframe candles from IndexedDB into memCache rapidly
 * in parallel batches so startup, chart switching, and robot history are instant.
 */
export async function warmMemoryCacheFromDb(prioritySymbolId?: string): Promise<void> {
  if (warmDbPromise && !prioritySymbolId) return warmDbPromise;
  const runWarm = async () => {
    const db = await getIndexedDb();
    if (!db) return;

    const allKeys = await new Promise<string[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAllKeys();
        req.onsuccess = () => {
          const raw = Array.isArray(req.result) ? req.result : [];
          resolve(raw.filter((k): k is string => typeof k === 'string'));
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    if (allKeys.length === 0) return;

    // Prioritize active symbol keys first for immediate chart & timeframe switching
    if (prioritySymbolId) {
      const prefix = `${CACHE_PREFIX}${prioritySymbolId}_`;
      allKeys.sort((a, b) => {
        const aPrio = a.startsWith(prefix) ? 0 : 1;
        const bPrio = b.startsWith(prefix) ? 0 : 1;
        return aPrio - bPrio;
      });
    }

    const BATCH_SIZE = 4;
    for (let i = 0; i < allKeys.length; i += BATCH_SIZE) {
      if (memCache.size >= MAX_MEM_CACHE_ENTRIES) break;
      if (idleScheduler.getIsInteracting()) {
        await waitUntilIdle(8);
      }
      const slice = allKeys.slice(i, i + BATCH_SIZE).filter((k) => !idbHydratedKeys.has(k));
      if (slice.length === 0) continue;

      const results = await Promise.all(
        slice.map(async (key) => ({
          key,
          candles: await getFromIndexedDb(key),
        }))
      );

      for (const { key, candles } of results) {
        if (memCache.size >= MAX_MEM_CACHE_ENTRIES) break;
        idbHydratedKeys.add(key);
        if (candles && candles.length > 0) {
          const curMem = memCache.get(key);
          if (!curMem || curMem.length === 0) {
            setMemCacheEntry(key, candles);
          } else if (candles[0].time < curMem[0].time || candles.length > curMem.length) {
            const granMatch = key.match(/_(\d+)$/);
            const gran = granMatch ? Number(granMatch[1]) : undefined;
            const merged = mergeCandleArrays(candles, curMem, gran);
            if (gran && gran > 0) verifiedCleanArrays.set(merged, gran);
            setMemCacheEntry(key, merged);
          }
        }
      }

      // Yield briefly to keep UI responsive without stalling background hydration
      await new Promise((r) => setTimeout(r, 16));
    }
  };

  if (prioritySymbolId) {
    return runWarm();
  }
  warmDbPromise = runWarm();
  return warmDbPromise;
}

/**
 * Accurately aggregates higher timeframe candles from finer granularity candles.
 * Respects real market boundaries and produces authentic OHLC data.
 * Optimized linear O(N) single-pass bucket aggregation with zero sorting overhead.
 */
export function getTimeframeBucket(epochSec: number, granularitySec: number): number {
  if (granularitySec === 604800) {
    // 1970-01-01 was Thursday; 1970-01-05 (345600s) is the first Monday 00:00:00 UTC
    const MONDAY_OFFSET = 345600;
    return Math.floor((epochSec - MONDAY_OFFSET) / 604800) * 604800 + MONDAY_OFFSET;
  }
  return Math.floor(epochSec / granularitySec) * granularitySec;
}

export function aggregateCandlesToTimeframe(
  baseCandles: Candle[],
  targetGranularity: number
): Candle[] {
  if (!baseCandles || baseCandles.length === 0 || targetGranularity <= 0) return [];

  const len = baseCandles.length;
  const result: Candle[] = [];
  let currentBucket: Candle | null = null;

  for (let i = 0; i < len; i++) {
    const c = baseCandles[i];
    if (!c || typeof c.time !== 'number' || isNaN(c.time) || typeof c.close !== 'number') continue;

    const bucketTime = getTimeframeBucket(c.time, targetGranularity);

    if (currentBucket && currentBucket.time === bucketTime) {
      if (c.high > currentBucket.high) currentBucket.high = c.high;
      if (c.low < currentBucket.low) currentBucket.low = c.low;
      currentBucket.close = c.close;
    } else if (currentBucket && bucketTime > currentBucket.time) {
      result.push(currentBucket);
      currentBucket = {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      };
    } else if (!currentBucket) {
      currentBucket = {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      };
    } else {
      // Out of order edge case fallback: Map-based aggregation
      const map = new Map<number, Candle>();
      for (const b of result) map.set(b.time, b);
      if (currentBucket) map.set(currentBucket.time, currentBucket);
      for (let j = i; j < len; j++) {
        const item = baseCandles[j];
        if (!item || typeof item.time !== 'number') continue;
        const bTime = getTimeframeBucket(item.time, targetGranularity);
        const exist = map.get(bTime);
        if (!exist) {
          map.set(bTime, { time: bTime, open: item.open, high: item.high, low: item.low, close: item.close });
        } else {
          if (item.high > exist.high) exist.high = item.high;
          if (item.low < exist.low) exist.low = item.low;
          exist.close = item.close;
        }
      }
      return Array.from(map.values()).sort((a, b) => a.time - b.time);
    }
  }

  if (currentBucket) {
    result.push(currentBucket);
  }

  return result;
}

/**
 * Deduplicates colliding candles that are spaced closer than 70% of the timeframe interval.
 * Solves collisions between TradingView session-close candles (e.g. 21:00 UTC) and BiQuote midnight candles (00:00 UTC),
 * seamlessly merging them into a single coherent authentic OHLC bar.
 */
export function deduplicateCollidingBarsClient(candles: Candle[], granularity: number): Candle[] {
  if (!candles || candles.length < 2 || granularity <= 60) return candles || [];
  const minInterval = granularity * 0.70;

  // Fast zero-allocation pass: check if array is already clean and collision-free
  let prevTime = -Infinity;
  let needsMutation = false;
  for (let i = 0; i < candles.length; i++) {
    const cur = candles[i];
    if (
      !cur ||
      typeof cur.time !== 'number' ||
      isNaN(cur.time) ||
      cur.time <= 0 ||
      typeof cur.close !== 'number' ||
      isNaN(cur.close) ||
      cur.close <= 0
    ) {
      needsMutation = true;
      break;
    }
    if (prevTime > -Infinity && cur.time - prevTime < minInterval) {
      needsMutation = true;
      break;
    }
    prevTime = cur.time;
  }
  if (!needsMutation) {
    return candles;
  }

  const result: Candle[] = [];

  for (let i = 0; i < candles.length; i++) {
    const cur = candles[i];
    if (
      !cur ||
      typeof cur.time !== 'number' ||
      isNaN(cur.time) ||
      cur.time <= 0 ||
      typeof cur.close !== 'number' ||
      isNaN(cur.close) ||
      cur.close <= 0
    ) {
      continue;
    }

    if (result.length === 0) {
      result.push({ ...cur });
      continue;
    }

    const prev = result[result.length - 1];
    const diff = cur.time - prev.time;

    if (diff < minInterval) {
      // Collision detected (diff is less than 70% of timeframe)!
      // Merge colliding candles into a single authentic OHLC bar
      prev.open = typeof prev.open === 'number' && !isNaN(prev.open) ? prev.open : cur.open;
      prev.high = Math.max(prev.high, cur.high);
      prev.low = Math.min(prev.low, cur.low);
      prev.close = cur.close;
      prev.volume = (prev.volume || 1) + (cur.volume || 1);
      prev.time = cur.time;
    } else {
      result.push({ ...cur });
    }
  }

  return result;
}

/**
 * Checks whether the time gap between two epochs corresponds to a normal weekend market closure.
 * Forex & Metals: Closes Friday ~21:00-22:00 UTC and reopens Sunday ~21:00-22:00 UTC (~48h, min 36h).
 */
export function isWeekendMarketBreak(prevEpochSec: number, nextEpochSec: number): boolean {
  if (nextEpochSec <= prevEpochSec) return false;
  const diff = nextEpochSec - prevEpochSec;
  if (diff < 36 * 3600) return false;
  const pDate = new Date(prevEpochSec * 1000);
  const nDate = new Date(nextEpochSec * 1000);
  const pDay = pDate.getUTCDay(); // 5 = Friday, 6 = Saturday
  const nDay = nDate.getUTCDay(); // 0 = Sunday, 1 = Monday
  return (pDay === 5 || pDay === 6) && (nDay === 0 || nDay === 1);
}

const WEEKEND_24_7_CRYPTO_RE =
  /^(BTC|XBT|ETH|SOL|XRP|ADA|DOGE|BNB|LTC|BCH|AVAX|DOT|LINK|MATIC|POL|SHIB|PEPE|UNI|ATOM|NEAR|APT|ARB|OP|SUI|TON|FIL|ETC|ICP|RNDR|RENDER|INJ|TRX|XLM|HBAR|VET|EOS|ALGO|AAVE|MKR|CRV|LDO|FTM|KAVA|SNX|ZRX|BAT|MANA|SAND|AXS|GALA|CHZ|WIF|FLOKI|BONK|SEI|TIA|JUP|PYTH|FET|GRT|PAXG)/;

/**
 * Checks whether an instrument trades 24/7 (cryptocurrencies).
 */
export function is24x7CryptoMarket(symbolCode?: string | null, category?: string | null): boolean {
  const cat = String(category || '').toLowerCase().trim();
  if (cat === 'crypto' || cat === 'kripto') return true;
  const clean = String(symbolCode || '')
    .toUpperCase()
    .trim()
    .replace(/^BQ_BROKER_/i, '')
    .replace(/^BQ_/i, '')
    .replace(/^BROKER_/i, '')
    .replace(/^(FX_IDC|OANDA|BINANCE|FOREX|TVC|FX|CAPITALCOM|PEPPERSTONE|EXNESS|ICMARKETS):/i, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!clean) return false;
  if (clean.startsWith('XAU') || clean.startsWith('XAG') || clean.startsWith('XPT') || clean.startsWith('XPD')) {
    return false;
  }
  return (
    WEEKEND_24_7_CRYPTO_RE.test(clean) ||
    (clean.length >= 6 && (clean.endsWith('USDT') || clean.endsWith('USDC') || clean.endsWith('BUSD')))
  );
}

/**
 * Checks whether an epoch timestamp falls inside the standard global weekend market closure
 * for non-24/7 markets (Forex, Metals like XAUUSD/XAGUSD, Oil, Indices, Stocks):
 * Friday 22:00 UTC -> Sunday 21:00 UTC (Saturday all day, Sunday before 21:00 UTC / Monday 04:00 WIB).
 * Crypto (24/7) always returns false.
 */
export function isWeekendClosedTimestamp(
  epochSec: number,
  symbolCode?: string | null,
  category?: string | null
): boolean {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return false;
  if (is24x7CryptoMarket(symbolCode, category)) return false;
  const d = new Date(epochSec * 1000);
  const utcDay = d.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const utcHour = d.getUTCHours();
  if (utcDay === 6) return true; // All Saturday UTC
  if (utcDay === 5 && utcHour >= 22) return true; // Late Friday after NY close
  if (utcDay === 0 && utcHour < 21) return true; // Sunday before Sydney/global reopen (21:00 UTC summer / 22:00-23:00 UTC winter)
  return false;
}

/**
 * Checks whether the time gap corresponds to a normal scheduled market closure:
 * - Weekend closure (Fri/Sat -> Sun/Mon, >= 36h)
 * - Daily Forex/Metals rollover maintenance closure (~20:45-00:30 UTC, 40m to 3.5h)
 */
export function isScheduledMarketClosure(prevEpochSec: number, nextEpochSec: number): boolean {
  if (isWeekendMarketBreak(prevEpochSec, nextEpochSec)) return true;
  if (nextEpochSec <= prevEpochSec) return false;
  const diff = nextEpochSec - prevEpochSec;
  if (diff < 40 * 60 || diff > 3.5 * 3600) return false;
  const pDate = new Date(prevEpochSec * 1000);
  const nDate = new Date(nextEpochSec * 1000);
  const pHour = pDate.getUTCHours();
  const nHour = nDate.getUTCHours();
  return (pHour >= 20 || pHour === 0) && (nHour >= 21 || nHour <= 1);
}

/**
 * Detects whether an array of candles contains an abnormal intra-session gap in recent bars.
 * Solves the issue where exiting and returning to the app left missing candles between last session and now.
 */
export function hasRecentIntraSessionGap(candles: Candle[], granularity: number): boolean {
  if (!candles || candles.length < 2) return false;
  const gran = Math.max(1, granularity);
  const checkCount = Math.min(candles.length, 300);
  const startIdx = candles.length - checkCount;

  for (let i = candles.length - 1; i > startIdx; i--) {
    const prev = candles[i - 1];
    const curr = candles[i];
    if (!prev || !curr) continue;
    const diff = curr.time - prev.time;
    // An abnormal gap is any missing gap greater than 1.8 * timeframe (and at least 120s)
    // that is NOT a normal weekend or daily rollover market closure.
    if (diff > Math.max(gran * 1.8, 120)) {
      if (!isScheduledMarketClosure(prev.time, curr.time)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns true if price deviates wildly from anchorPrice (> maxFactor or < 1/maxFactor),
 * indicating cross-symbol data contamination rather than legitimate market movement.
 */
export function isPriceRatioOutlier(
  price: number,
  anchorPrice: number | null | undefined,
  maxFactor = 2.5
): boolean {
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    typeof anchorPrice !== 'number' ||
    !Number.isFinite(anchorPrice) ||
    anchorPrice <= 0
  ) {
    return false;
  }
  const factor = Math.max(1.2, maxFactor);
  const ratio = price / anchorPrice;
  return ratio > factor || ratio < 1 / factor;
}

/**
 * Alias for checking whether a signal's entry price belongs to a different symbol's price regime.
 */
export function isSignalPriceContaminated(
  entryPrice: number,
  anchorPrice: number | null | undefined,
  maxFactor = 2.5
): boolean {
  return isPriceRatioOutlier(entryPrice, anchorPrice, maxFactor);
}

export function getMedianClosePrice(candles: Candle[]): number | null {
  if (!Array.isArray(candles) || candles.length === 0) return null;
  const vals: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]?.close;
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
      vals.push(c);
    }
  }
  if (vals.length === 0) return null;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length / 2)];
}

/**
 * Removes cross-symbol contaminated candle bars (e.g. BTCUSD ~49,500 leaked into XAUUSD ~3,600)
 * while preserving legitimate long-term growth on higher timeframes (D1/W1).
 */
export function sanitizeCrossSymbolOutlierCandles(
  candles: Candle[],
  referencePrice?: number | null,
  granularity?: number,
  maxFactor = 2.5
): Candle[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const isIntraday = typeof granularity !== 'number' || granularity <= 3600;
  const hasRef =
    typeof referencePrice === 'number' &&
    Number.isFinite(referencePrice) &&
    referencePrice > 0;

  let anchor = hasRef ? (referencePrice as number) : null;
  if (!anchor) {
    const allMedian = getMedianClosePrice(candles);
    const tailSlice = candles.slice(-Math.min(candles.length, 60));
    const tailMedian = getMedianClosePrice(tailSlice);
    // If tail disagrees massively with the bulk of the series (e.g. contaminated tail injected),
    // anchor on the bulk median rather than the contaminated tail.
    if (allMedian && tailMedian && isPriceRatioOutlier(tailMedian, allMedian, maxFactor)) {
      anchor = allMedian;
    } else {
      anchor = tailMedian ?? allMedian;
    }
  }
  if (!anchor) return candles;

  if (isIntraday) {
    const filtered = candles.filter((c) => {
      if (!c || !Number.isFinite(c.close) || c.close <= 0) return false;
      if (isPriceRatioOutlier(c.close, anchor, maxFactor)) return false;
      if (Number.isFinite(c.open) && c.open > 0 && isPriceRatioOutlier(c.open, anchor, maxFactor)) {
        return false;
      }
      return true;
    });
    // Never wipe an entire valid series if referencePrice itself was stale/wrong without majority consensus
    if (filtered.length === 0 && hasRef && candles.length >= 20) {
      return sanitizeCrossSymbolOutlierCandles(candles, null, granularity, maxFactor);
    }
    return filtered;
  }

  // Higher timeframes (H4/D1/W1): use a wider global bound so legitimate multi-year crypto rallies stay intact
  const wideFactor = Math.max(maxFactor * 4, 12);
  const filtered = candles.filter((c) => {
    if (!c || !Number.isFinite(c.close) || c.close <= 0) return false;
    return !isPriceRatioOutlier(c.close, anchor, wideFactor);
  });
  return filtered.length > 0 ? filtered : candles;
}

/**
 * Merges existing stored candles with newly fetched incremental/differential candles.
 * Handles deduplication, updates current open candle, appends new closed candles,
 * and maintains chronological ascending order without splicing mismatched OHLC feeds.
 */
export function mergeCandleArrays(existing: Candle[], incoming: Candle[], granularity?: number): Candle[] {
  if (!existing || existing.length === 0) {
    const inc = incoming ? [...incoming] : [];
    return granularity && granularity > 60 ? deduplicateCollidingBarsClient(inc, granularity) : inc;
  }
  if (!incoming || incoming.length === 0) {
    const ex = existing ? [...existing] : [];
    return granularity && granularity > 60 ? deduplicateCollidingBarsClient(ex, granularity) : ex;
  }

  const gran = granularity && granularity > 0 ? granularity : 60;
  const firstExistingTime = existing[0].time;
  const lastExistingTime = existing[existing.length - 1].time;
  const firstIncomingTime = incoming[0].time;
  const lastIncomingTime = incoming[incoming.length - 1].time;
  const minGap = gran > 60 ? gran * 0.70 : 1;

  // Fast path 0: strictly older historical bars being prepended (infinite scroll-left)
  if (lastIncomingTime < firstExistingTime && firstExistingTime - lastIncomingTime >= minGap) {
    const seamDiff = firstExistingTime - lastIncomingTime;
    const isBothClean =
      verifiedCleanArrays.get(incoming) === gran &&
      verifiedCleanArrays.get(existing) === gran;
    const combined = incoming.concat(existing);
    if (isBothClean || gran <= 60) {
      if (isBothClean) verifiedCleanArrays.set(combined, gran);
      return combined;
    }
    if (seamDiff <= Math.max(gran * 1.8, 120) || isScheduledMarketClosure(lastIncomingTime, firstExistingTime)) {
      return deduplicateCollidingBarsClient(combined, gran);
    }
    return deduplicateCollidingBarsClient(combined, gran);
  }

  // Fast path 1: strictly newer candles with NO GAP (consecutive contiguous interval)
  const maxContiguousGap = Math.max(gran * 1.6, 90);
  if (firstIncomingTime - lastExistingTime >= minGap && firstIncomingTime - lastExistingTime <= maxContiguousGap) {
    const combined = existing.concat(incoming);
    return gran > 60 ? deduplicateCollidingBarsClient(combined, gran) : combined;
  }

  // Fast path 2: exactly 1 incoming candle updating the latest candle
  if (incoming.length === 1 && firstIncomingTime === lastExistingTime) {
    const updated = [...existing];
    const prev = updated[updated.length - 1];
    const inc = incoming[0];
    const openDiverged =
      typeof prev.open === 'number' &&
      prev.open > 0 &&
      typeof inc.open === 'number' &&
      inc.open > 0 &&
      Math.abs(prev.open - inc.open) / Math.max(inc.open, 1e-9) > 0.0005;

    if (openDiverged) {
      updated[updated.length - 1] = {
        time: inc.time,
        open: inc.open,
        high: inc.high,
        low: inc.low,
        close: inc.close,
        volume: inc.volume || prev.volume || 1,
      };
    } else {
      updated[updated.length - 1] = {
        time: prev.time,
        open: prev.open,
        high: Math.max(prev.high, inc.high),
        low: Math.min(prev.low, inc.low),
        close: inc.close,
        volume: (prev.volume || 0) + (inc.volume || 1),
      };
    }
    return updated;
  }

  // If incoming is a multi-bar authoritative history fetch and there's an unbridgeable gap
  // after existing candles (outside normal market closures), discard stale tail and return incoming cleanly.
  if (incoming.length > 1 && firstIncomingTime > lastExistingTime) {
    const seamDiff = firstIncomingTime - lastExistingTime;
    if (seamDiff > Math.max(gran * 1.8, 120) && !isScheduledMarketClosure(lastExistingTime, firstIncomingTime)) {
      return gran > 60 ? deduplicateCollidingBarsClient([...incoming], gran) : [...incoming];
    }
  }

  // General path: Map-based deduplication & merge where authoritative incoming bars replace overlapping bars cleanly
  const candleMap = new Map<number, Candle>();

  for (let i = 0; i < existing.length; i++) {
    const c = existing[i];
    if (c && typeof c.time === 'number' && c.time > 0 && typeof c.close === 'number' && c.close > 0) {
      candleMap.set(c.time, c);
    }
  }

  for (let i = 0; i < incoming.length; i++) {
    const inc = incoming[i];
    if (!inc || typeof inc.time !== 'number' || inc.time <= 0 || typeof inc.close !== 'number' || inc.close <= 0) continue;
    const exist = candleMap.get(inc.time);
    if (!exist || incoming.length > 1) {
      // Multi-bar incoming fetch represents authoritative historical OHLC bars — replace intact without mixing opens/closes
      candleMap.set(inc.time, {
        time: inc.time,
        open: typeof inc.open === 'number' && !isNaN(inc.open) && inc.open > 0 ? inc.open : inc.close,
        high: typeof inc.high === 'number' && !isNaN(inc.high) ? inc.high : inc.close,
        low: typeof inc.low === 'number' && !isNaN(inc.low) ? inc.low : inc.close,
        close: inc.close,
        volume: inc.volume || exist?.volume || 1,
      });
    } else {
      const openDiverged =
        typeof exist.open === 'number' &&
        exist.open > 0 &&
        typeof inc.open === 'number' &&
        inc.open > 0 &&
        Math.abs(exist.open - inc.open) / Math.max(inc.open, 1e-9) > 0.0005;

      candleMap.set(inc.time, openDiverged
        ? {
            time: inc.time,
            open: inc.open,
            high: inc.high,
            low: inc.low,
            close: inc.close,
            volume: inc.volume || exist.volume || 1,
          }
        : {
            time: inc.time,
            open: typeof exist.open === 'number' && !isNaN(exist.open) ? exist.open : inc.open,
            high: Math.max(exist.high, inc.high),
            low: Math.min(exist.low, inc.low),
            close: inc.close,
            volume: inc.volume || exist.volume || 1,
          });
    }
  }

  let sorted = Array.from(candleMap.values()).sort((a, b) => a.time - b.time);
  if (gran > 60) {
    sorted = deduplicateCollidingBarsClient(sorted, gran);
  }
  return sorted;
}

/**
 * Accurately validates that a list of candles genuinely matches the expected granularity/interval.
 * Prevents 5-minute candles from masquerading as 15-minute, 1-hour, or 1-minute candles.
 * Uses robust median step sampling across non-gap intervals.
 */
export function isCandlesMatchingGranularity(candles: Candle[], targetGranularity: number): boolean {
  if (!candles || candles.length < 2 || targetGranularity <= 0) return true;

  // Sample consecutive time steps (up to 60 latest bars)
  const steps: number[] = [];
  const maxGap = Math.max(86400 * 2, targetGranularity * 4);
  const sampleStart = Math.max(1, candles.length - 60);

  for (let i = candles.length - 1; i >= sampleStart; i--) {
    const diff = candles[i].time - candles[i - 1].time;
    if (diff > 0 && diff <= maxGap) {
      steps.push(diff);
    }
  }

  if (steps.length === 0) {
    // If we have at least 2 bars but couldn't find a single valid step within maxGap, it's not a match
    return false;
  }

  // Calculate median step
  steps.sort((a, b) => a - b);
  const medianStep = steps[Math.floor(steps.length / 2)];

  // A candle dataset matches targetGranularity if its median step is within [0.70 * gran, 1.40 * gran]
  if (medianStep < targetGranularity * 0.70 || medianStep > targetGranularity * 1.40) {
    return false;
  }
  return true;
}

export interface SaveCandlesCacheOptions {
  /** Persist immediately to IndexedDB & localStorage without debounce delay (used by background preloader) */
  immediate?: boolean;
  /** Suppress cache-updated listener notification */
  silent?: boolean;
}

/**
 * Fast non-blocking save to memory tier (0ms) + IndexedDB + compact localStorage slice.
 * Safely preserves deep historical candle backfill and never overwrites long history with a short slice.
 */
export function saveCandlesCache(
  symbolId: string,
  granularity: number,
  candles: Candle[],
  options?: SaveCandlesCacheOptions
): void {
  if (!candles || candles.length === 0 || granularity <= 0) return;

  // Ensure candles strictly match target granularity; auto-aggregate ONLY if finer dataset is passed
  let candlesToStore = sanitizeCrossSymbolOutlierCandles(candles, null, granularity);
  if (candlesToStore.length === 0) return;
  const alreadyVerified =
    candlesToStore === candles && verifiedCleanArrays.get(candlesToStore) === granularity;

  if (!alreadyVerified) {
    if (!isCandlesMatchingGranularity(candlesToStore, granularity)) {
      if (granularity > 60) {
        candlesToStore = aggregateCandlesToTimeframe(candlesToStore, granularity);
        candlesToStore = deduplicateCollidingBarsClient(candlesToStore, granularity);
      } else {
        // Do not corrupt cache with mismatched higher-timeframe candles
        return;
      }
      // Re-verify after aggregation; if it still does not match, abort save immediately
      if (!isCandlesMatchingGranularity(candlesToStore, granularity)) {
        return;
      }
    } else if (granularity > 60) {
      candlesToStore = deduplicateCollidingBarsClient(candlesToStore, granularity);
    }
  }

  const cacheKey = `${CACHE_PREFIX}${symbolId}_${granularity}`;
  const existing = memCache.get(cacheKey);
  const freshAnchor = getMedianClosePrice(candlesToStore.slice(-Math.min(candlesToStore.length, 60)));

  // ALWAYS preserve strictly older bars already loaded in memory (regardless of batch size!)
  if (
    existing &&
    existing.length > 0 &&
    candlesToStore.length > 0 &&
    (existing[0].time < candlesToStore[0].time ||
      (existing.length > candlesToStore.length && candlesToStore.length < 100))
  ) {
    if (verifiedCleanArrays.get(existing) === granularity || isCandlesMatchingGranularity(existing, granularity)) {
      const cleanExisting = sanitizeCrossSymbolOutlierCandles(existing, freshAnchor, granularity);
      if (cleanExisting.length > 0) {
        candlesToStore = mergeCandleArrays(cleanExisting, candlesToStore, granularity);
        if (granularity > 60) {
          candlesToStore = deduplicateCollidingBarsClient(candlesToStore, granularity);
        }
      }
    }
  }

  // Final sanity check before putting in memory: must genuinely match granularity
  if (verifiedCleanArrays.get(candlesToStore) !== granularity && !isCandlesMatchingGranularity(candlesToStore, granularity)) {
    return;
  }

  verifiedCleanArrays.set(candlesToStore, granularity);
  // Update in-memory cache instantly (0ms LRU-bounded)
  setMemCacheEntry(cacheKey, candlesToStore);

  if (!options?.silent) {
    notifyCandlesCacheUpdated(symbolId, granularity, candlesToStore);
  }

  const nowMs = Date.now();
  const prevTimer = pendingSaveTimers.get(cacheKey);
  if (prevTimer) {
    // Keep existing debounce for non-immediate live ticks so bursts coalesce into a single write
    if (!options?.immediate) {
      return;
    }
    clearTimeout(prevTimer);
    pendingSaveTimers.delete(cacheKey);
  }

  const flushPersist = async () => {
    // Wait until user stops tapping/scrolling before touching disk or IndexedDB
    if (idleScheduler.getIsInteracting()) {
      const retryTimer = setTimeout(() => {
        pendingSaveTimers.delete(cacheKey);
        void flushPersist();
      }, 600);
      pendingSaveTimers.set(cacheKey, retryTimer);
      return;
    }

    let dataToPersist = memCache.get(cacheKey) || candlesToStore;
    // If IndexedDB hasn't been hydrated yet for this key, merge with any deeper stored history
    // so a short/recent batch NEVER overwrites older history saved locally in IndexedDB!
    if (!idbHydratedKeys.has(cacheKey)) {
      try {
        const idbExisting = await getFromIndexedDb(cacheKey);
        idbHydratedKeys.add(cacheKey);
        if (
          idbExisting &&
          idbExisting.length > 0 &&
          dataToPersist.length > 0 &&
          idbExisting[0].time < dataToPersist[0].time &&
          isCandlesMatchingGranularity(idbExisting, granularity)
        ) {
          const persistAnchor = getMedianClosePrice(dataToPersist.slice(-Math.min(dataToPersist.length, 60)));
          const cleanIdbExisting = sanitizeCrossSymbolOutlierCandles(idbExisting, persistAnchor, granularity);
          if (cleanIdbExisting.length > 0) {
            dataToPersist = mergeCandleArrays(cleanIdbExisting, dataToPersist, granularity);
            if (granularity > 60) {
              dataToPersist = deduplicateCollidingBarsClient(dataToPersist, granularity);
            }
            verifiedCleanArrays.set(dataToPersist, granularity);
            setMemCacheEntry(cacheKey, dataToPersist);
          }
        }
      } catch {
        // ignore
      }
    }
    // 1. Asynchronously save full deep dataset to IndexedDB
    saveToIndexedDb(cacheKey, symbolId, granularity, dataToPersist).catch(() => {});

    // 2. Throttle synchronous localStorage slice writes (max once per 10s per key unless immediate)
    try {
      const lastBar = dataToPersist[dataToPersist.length - 1];
      const sliceLen = dataToPersist.length >= 200 ? 200 : dataToPersist.length;
      const stamp = `${lastBar?.time || 0}:${lastBar?.close || 0}:${sliceLen}`;
      const lastWriteAt = lastLocalStorageSaveAtMs.get(cacheKey) || 0;
      const minIntervalMs = options?.immediate ? 1500 : 10_000;
      if (
        lastLocalStorageStamp.get(cacheKey) !== stamp &&
        Date.now() - lastWriteAt >= minIntervalMs
      ) {
        lastLocalStorageStamp.set(cacheKey, stamp);
        lastLocalStorageSaveAtMs.set(cacheKey, Date.now());
        const lightSlice = dataToPersist.slice(-200);
        localStorage.setItem(cacheKey, JSON.stringify(lightSlice));
      }
    } catch {
      // Quota exceeded or private mode, safely ignored as IndexedDB holds full data
    }
  };

  const scheduleIdleFlush = () => {
    pendingSaveTimers.delete(cacheKey);
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as any).requestIdleCallback(() => {
        void flushPersist();
      }, { timeout: options?.immediate ? 1200 : 3500 });
    } else {
      setTimeout(() => {
        void flushPersist();
      }, 0);
    }
  };

  // Coalesce rapid live ticks (~2s) and stagger immediate preloader saves (250ms) off the active frame
  const delayMs = options?.immediate
    ? (nowMs % 3) * 120 + 250
    : 2000;
  const timer = setTimeout(scheduleIdleFlush, delayMs);
  pendingSaveTimers.set(cacheKey, timer);
}

/**
 * Loads cached real candles for a symbol and granularity.
 * Returns synchronously from memCache or localStorage.
 * Automatically validates and aggregates if data is finer than requested timeframe.
 */
export function loadCandlesCache(
  symbolId: string,
  granularity: number
): Candle[] | null {
  const cacheKey = `${CACHE_PREFIX}${symbolId}_${granularity}`;

  if (memCache.has(cacheKey)) {
    let memData = memCache.get(cacheKey)!;
    if (memData && memData.length >= 10) {
      // Ultra-fast O(1) path: already verified & deduplicated for this granularity
      if (verifiedCleanArrays.get(memData) === granularity) {
        setMemCacheEntry(cacheKey, memData);
        return memData;
      }
      if (!isCandlesMatchingGranularity(memData, granularity)) {
        if (granularity > 60) {
          memData = aggregateCandlesToTimeframe(memData, granularity);
          if (isCandlesMatchingGranularity(memData, granularity)) {
            memData = deduplicateCollidingBarsClient(memData, granularity);
            verifiedCleanArrays.set(memData, granularity);
            setMemCacheEntry(cacheKey, memData);
            return memData;
          }
        }
        memCache.delete(cacheKey);
        return null;
      }
      const cleanMemBase = granularity > 60 ? deduplicateCollidingBarsClient(memData, granularity) : memData;
      const cleanMem = sanitizeCrossSymbolOutlierCandles(cleanMemBase, null, granularity);
      if (cleanMem.length === 0) {
        memCache.delete(cacheKey);
        return null;
      }
      verifiedCleanArrays.set(cleanMem, granularity);
      setMemCacheEntry(cacheKey, cleanMem);
      return cleanMem;
    }
  }

  try {
    const raw = localStorage.getItem(cacheKey);
    if (!raw) return null;
    let parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length >= 10) {
      const first = parsed[0];
      const last = parsed[parsed.length - 1];
      if (
        first &&
        last &&
        typeof first.close === 'number' &&
        typeof last.close === 'number' &&
        first.close > 0 &&
        last.close > 0 &&
        typeof first.time === 'number' &&
        typeof last.time === 'number' &&
        first.time > 0 &&
        last.time >= first.time
      ) {
        if (!isCandlesMatchingGranularity(parsed, granularity)) {
          if (granularity > 60) {
            parsed = aggregateCandlesToTimeframe(parsed, granularity);
            if (!isCandlesMatchingGranularity(parsed, granularity)) {
              localStorage.removeItem(cacheKey);
              return null;
            }
          } else {
            localStorage.removeItem(cacheKey);
            return null;
          }
        }
        const cleanBase = granularity > 60 ? deduplicateCollidingBarsClient(parsed, granularity) : parsed;
        const clean = sanitizeCrossSymbolOutlierCandles(cleanBase, null, granularity);
        if (clean.length < 10) {
          localStorage.removeItem(cacheKey);
          return null;
        }
        verifiedCleanArrays.set(clean, granularity);
        setMemCacheEntry(cacheKey, clean);
        return clean;
      }
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

/**
 * Asynchronously loads the FULL cached candles from IndexedDB (never returning just a 300-bar localStorage slice).
 */
export async function loadCandlesCacheAsync(
  symbolId: string,
  granularity: number
): Promise<Candle[] | null> {
  const cacheKey = `${CACHE_PREFIX}${symbolId}_${granularity}`;
  const sync = loadCandlesCache(symbolId, granularity);
  // Only short-circuit if this key has already been hydrated from IndexedDB
  if (idbHydratedKeys.has(cacheKey) && sync && sync.length >= 10) return sync;

  const idbData = await getFromIndexedDb(cacheKey);
  idbHydratedKeys.add(cacheKey);
  if (idbData && idbData.length >= 10) {
    let finalData = sanitizeCrossSymbolOutlierCandles(idbData, null, granularity);
    if (finalData.length < 10) {
      return sync && sync.length >= 10 ? sync : null;
    }
    if (!isCandlesMatchingGranularity(finalData, granularity)) {
      if (granularity > 60) {
        finalData = aggregateCandlesToTimeframe(finalData, granularity);
        if (!isCandlesMatchingGranularity(finalData, granularity)) {
          return sync && sync.length >= 10 ? sync : null;
        }
      } else {
        return sync && sync.length >= 10 ? sync : null;
      }
    }
    const curMem = memCache.get(cacheKey);
    if (curMem && curMem.length > 0 && isCandlesMatchingGranularity(curMem, granularity)) {
      const memAnchor = getMedianClosePrice(curMem.slice(-Math.min(curMem.length, 60)));
      const cleanIdb = sanitizeCrossSymbolOutlierCandles(finalData, memAnchor, granularity);
      const cleanMem = sanitizeCrossSymbolOutlierCandles(curMem, memAnchor, granularity);
      finalData = mergeCandleArrays(cleanIdb, cleanMem, granularity);
    }
    if (granularity > 60) {
      finalData = deduplicateCollidingBarsClient(finalData, granularity);
    }
    verifiedCleanArrays.set(finalData, granularity);
    setMemCacheEntry(cacheKey, finalData);
    return finalData;
  }
  return sync && sync.length >= 10 ? sync : null;
}

/**
 * Returns latest candle timestamp and bar count for a symbol/granularity.
 */
export function getCacheTimeInfo(
  symbolId: string,
  granularity: number
): { latestTime: number; count: number } | null {
  const cached = loadCandlesCache(symbolId, granularity);
  if (!cached || cached.length === 0) return null;
  return {
    latestTime: cached[cached.length - 1].time,
    count: cached.length,
  };
}

/**
 * Returns initial candles for the chart.
 * Returns authentic cached candles if available. If no direct cache exists for a higher timeframe,
 * seamlessly aggregates from available finer timeframe caches (e.g. 15m, 5m, or 1m) for instant display,
 * without contaminating the master cache so that network fetch can populate authentic bars.
 */
export function getInitialCandles(
  symbol: SymbolInfo,
  granularity: number,
  targetPrice?: number,
  targetEndTime?: number
): Candle[] {
  let cached = loadCandlesCache(symbol.id, granularity);

  // If no direct cache for this timeframe, check finer timeframes and aggregate instantly for preview
  if ((!cached || cached.length < 20) && granularity > 60) {
    // Search finer official timeframes in order of closest finer to finest (must evenly divide target granularity)
    const candidates = [86400, 14400, 3600, 1800, 900, 300, 180, 60].filter((g) => g < granularity && granularity % g === 0);
    for (const candGran of candidates) {
      const finerCandles = loadCandlesCache(symbol.id, candGran);
      if (finerCandles && finerCandles.length >= 20 && isCandlesMatchingGranularity(finerCandles, candGran)) {
        const aggregated = aggregateCandlesToTimeframe(finerCandles, granularity);
        if (aggregated.length >= 10 && isCandlesMatchingGranularity(aggregated, granularity)) {
          cached = deduplicateCollidingBarsClient(aggregated, granularity);
          // Note: we do NOT save aggregated to master memCache to prevent blocking full authentic fetch!
          break;
        }
      }
    }
  }

  // If authentic cached candles exist with sufficient depth (>= 20 bars) and strictly match granularity
  if (cached && cached.length >= 20 && (verifiedCleanArrays.get(cached) === granularity || isCandlesMatchingGranularity(cached, granularity))) {
    let result =
      verifiedCleanArrays.get(cached) === granularity || granularity <= 60
        ? cached
        : deduplicateCollidingBarsClient(cached, granularity);
    if (targetEndTime && targetEndTime > 0) {
      const filtered = result.filter((c) => c.time <= targetEndTime);
      if (filtered.length >= 20) result = filtered;
    }
    return result;
  }

  return [];
}

/**
 * Synchronous 0ms lookup returning direct cached candles OR aggregated preview
 * from a finer cached timeframe so charts never flash a blank loading skeleton
 * when usable history already exists locally.
 */
export function getCachedCandlesInstant(
  symbolId: string,
  granularity: number
): Candle[] | null {
  if (!symbolId || granularity <= 0) return null;
  const direct = loadCandlesCache(symbolId, granularity);
  if (
    direct &&
    direct.length >= 10 &&
    (verifiedCleanArrays.get(direct) === granularity || isCandlesMatchingGranularity(direct, granularity))
  ) {
    return verifiedCleanArrays.get(direct) === granularity || granularity <= 60
      ? direct
      : deduplicateCollidingBarsClient(direct, granularity);
  }
  if (granularity > 60) {
    const candidates = [86400, 14400, 3600, 1800, 900, 300, 180, 60].filter(
      (g) => g < granularity && granularity % g === 0
    );
    for (const candGran of candidates) {
      const finer = loadCandlesCache(symbolId, candGran);
      if (finer && finer.length >= 20 && isCandlesMatchingGranularity(finer, candGran)) {
        const aggregated = aggregateCandlesToTimeframe(finer, granularity);
        if (aggregated.length >= 10 && isCandlesMatchingGranularity(aggregated, granularity)) {
          return deduplicateCollidingBarsClient(aggregated, granularity);
        }
      }
    }
  }
  return null;
}
