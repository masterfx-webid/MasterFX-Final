import {
  Candle,
  SmcMtfSettings,
  SmcCalculatedOutput,
  SmcOrderBlockItem,
  SmcLiquidityLevelItem,
  SmcFvgItem,
  SmcTrendlineItem,
  SmcFibonacciState,
  MsnrLevelKind,
  MsnrLevelStatus,
  SmcSupportResistanceZoneItem,
  SmcKramatBarPoint,
  SmcKramatSeriesItem,
  SmcVolumeProfileRow,
  SmcVolumeProfileBoxItem,
  SmcObOsBarPoint,
  SmcObOsSeriesItem,
  SmcButterflyVertex,
  SmcButterflyPatternItem,
  SmcOclItem,
  SmcDailyBiasItem,
  DailyBiasDirection,
  DailyBiasMethod,
  DailyBiasAmdPhaseType,
  DailyBiasAmdBox,
  DailyBiasCrtPattern,
  SmcCandlePatternItem,
  BbmaSignalKind,
  SmcBbmaBarPoint,
  SmcBbmaSeriesItem,
  SmcMovingAverageSeriesItem,
  SmcRallyOutput,
  SmcMarketStructureOutput,
} from '../types';
import { aggregateCandlesToTimeframe, getTimeframeBucket, loadCandlesCache } from '../utils/cache';
import { calculateIctKillzones } from './ictKillzonesEngine';
import { detectPatternsForTimeframe } from './patternEngine';
import { detectInstitutionalCandlePatterns } from './candlePatternEngine';
import {
  calculateMovingAverageSeriesForTimeframe,
  resolveMaConfigsForTf,
} from './movingAverageEngine';
import { calculateRallySmcEngine, resolveRallyModuleTfCodes } from './rallySmcEngine';
import {
  calculateMarketStructureForTimeframe,
  mergeMarketStructureTfOutputs,
} from './marketStructureEngine';
import {
  isChartMtfIndicatorActive,
  resolveIndicatorTimeframes,
  resolveIndicatorTimeframeSlots,
} from '../utils/chartTimeframeUtils';

/**
 * Converts Pine Script timeframe string to seconds
 */
export function parseTimeframeToSeconds(tfStr: string, currentGranularity: number): number {
  if (!tfStr || tfStr.trim() === '') {
    return currentGranularity;
  }
  const s = tfStr.trim().toLowerCase();
  if (s === '1' || s === '1m') return 60;
  if (s === '2' || s === '2m') return 120;
  if (s === '3' || s === '3m') return 180;
  if (s === '5' || s === '5m') return 300;
  if (s === '10' || s === '10m') return 600;
  if (s === '15' || s === '15m') return 900;
  if (s === '30' || s === '30m') return 1800;
  if (s === '45' || s === '45m') return 2700;
  if (s === '60' || s === '1h' || s === 'h') return 3600;
  if (s === '120' || s === '2h') return 7200;
  if (s === '180' || s === '3h') return 10800;
  if (s === '240' || s === '4h') return 14400;
  if (s === '480' || s === '8h') return 28800;
  if (s === 'd' || s === '1d' || s === '1440') return 86400;
  if (s === 'w' || s === '1w') return 604800;
  if (s === 'm' || s === '1mon') return 2592000;

  const num = parseInt(s, 10);
  if (!isNaN(num) && num > 0) {
    if (s.endsWith('s')) return num;
    if (s.endsWith('m')) return num * 60;
    if (s.endsWith('h')) return num * 3600;
    if (s.endsWith('d')) return num * 86400;
    return num <= 1440 ? num * 60 : num;
  }
  return currentGranularity;
}

/**
 * Formats timeframe to human-readable label matching Pine Script
 */
export function formatTfLabel(tfStr: string, currentGranularity: number): string {
  const sec = parseTimeframeToSeconds(tfStr, currentGranularity);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `m${Math.round(sec / 60)}`;
  if (sec < 86400) return `h${Math.round(sec / 3600)}`;
  if (sec < 604800) return `d${Math.round(sec / 86400)}`;
  return `w${Math.round(sec / 604800)}`;
}

/**
 * High-performance binary search to slice sorted candles up to maxAllowedTime in O(log N)
 */
function sliceUpToTime(candles: Candle[], maxTime: number): Candle[] {
  if (!candles || candles.length === 0) return [];
  const len = candles.length;
  if (!isFinite(maxTime) || candles[len - 1].time <= maxTime) return candles;
  if (candles[0].time > maxTime) return [];

  let low = 0;
  let high = len - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time <= maxTime) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return candles.slice(0, low);
}

/**
 * High-performance binary search to find the first candle index where candle.time >= targetTime.
 * Runs in O(log N) time for arrays sorted by timestamp.
 */
export function findFirstCandleIndexAtOrAfter(candles: Candle[], targetTime: number): number {
  let low = 0;
  let high = candles.length - 1;
  let result = candles.length;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time >= targetTime) {
      result = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return result;
}

/**
 * Splits sorted candles strictly before `activeBucket` in O(log N) so Replay
 * never receives unfinished HTF candles containing future high/low/close values.
 * Only exposes `activeOpen` from the active bucket because period open occurs at bucket start.
 */
function sliceCompletedBeforeBucket(
  candles: Candle[] | null | undefined,
  activeBucket: number,
  tfSeconds: number
): { completed: Candle[]; activeOpen?: number } {
  if (!candles || candles.length === 0) {
    return { completed: [], activeOpen: undefined };
  }
  if (!isFinite(activeBucket)) {
    return { completed: candles, activeOpen: undefined };
  }
  const splitIdx = findFirstCandleIndexAtOrAfter(candles, activeBucket);
  const completed = splitIdx === candles.length ? candles : candles.slice(0, splitIdx);
  let activeOpen: number | undefined;
  if (splitIdx < candles.length) {
    const candidate = candles[splitIdx];
    if (
      candidate &&
      getTimeframeBucket(candidate.time, tfSeconds) === activeBucket &&
      Number.isFinite(candidate.open) &&
      candidate.open > 0
    ) {
      activeOpen = candidate.open;
    }
  }
  return { completed, activeOpen };
}

/**
 * Reconstructs missing early portion [firstAggBucket .. min(maxAllowedTime, firstBaseTime - 1)]
 * of the active HTF candle strictly from completed past 1D bars (for Weekly+) and finer intraday bars <= maxAllowedTime.
 */
function buildPreBasePrefixInBucket(
  symbolId: string | undefined,
  tfSeconds: number,
  firstAggBucket: number,
  firstBaseTime: number,
  maxAllowedTime: number,
  cacheMap?: Map<string, any>
): Candle | null {
  if (!symbolId || !isFinite(maxAllowedTime) || firstBaseTime <= firstAggBucket) {
    return null;
  }

  const parts: Candle[] = [];
  let coveredUpTo = firstAggBucket;

  // For Daily+ multi-day HTF (e.g. 1W), pull strictly completed past days (< todayBucket) inside firstAggBucket
  if (tfSeconds > 86400 && tfSeconds % 86400 === 0) {
    const cached1d = resolveCachedCandles(symbolId, 86400, cacheMap);
    if (cached1d && cached1d.length > 0) {
      const todayBucket = getTimeframeBucket(maxAllowedTime, 86400);
      const dayCutoff = Math.min(todayBucket, firstBaseTime);
      if (dayCutoff > firstAggBucket) {
        const startIdx = findFirstCandleIndexAtOrAfter(cached1d, firstAggBucket);
        for (let i = startIdx; i < cached1d.length; i++) {
          const d = cached1d[i];
          if (d.time >= dayCutoff) break;
          if (d.time >= firstAggBucket) {
            parts.push(d);
            coveredUpTo = Math.max(coveredUpTo, d.time + 86400);
          }
        }
      }
    }
  }

  const intradayCutoff = Math.min(maxAllowedTime, firstBaseTime - 1);
  if (intradayCutoff >= coveredUpTo) {
    let addedFiner = false;
    if (tfSeconds >= 300 && tfSeconds % 300 === 0) {
      const cached5m = resolveCachedCandles(symbolId, 300, cacheMap);
      if (cached5m && cached5m.length > 0) {
        const startIdx = findFirstCandleIndexAtOrAfter(cached5m, coveredUpTo);
        for (let i = startIdx; i < cached5m.length; i++) {
          const c = cached5m[i];
          if (c.time > intradayCutoff) break;
          if (c.time >= coveredUpTo) {
            parts.push(c);
            addedFiner = true;
          }
        }
      }
    }
    if (!addedFiner) {
      const cached1m = resolveCachedCandles(symbolId, 60, cacheMap);
      if (cached1m && cached1m.length > 0) {
        const startIdx = findFirstCandleIndexAtOrAfter(cached1m, coveredUpTo);
        for (let i = startIdx; i < cached1m.length; i++) {
          const c = cached1m[i];
          if (c.time > intradayCutoff) break;
          if (c.time >= coveredUpTo) {
            parts.push(c);
          }
        }
      }
    }
  }

  if (parts.length === 0) return null;

  let open = parts[0].open;
  let high = parts[0].high;
  let low = parts[0].low;
  let close = parts[0].close;
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    if (p.high > high) high = p.high;
    if (p.low < low) low = p.low;
    close = p.close;
  }

  return {
    time: firstAggBucket,
    open,
    high,
    low,
    close,
  };
}

/**
 * Merges historical completed cached HTF candles with freshly aggregated candles from baseCandles
 * so MTF indicators never lag in live mode AND never leak future OHLC values during Replay.
 */
function mergeHtfHistoryWithBaseAgg(
  completedCachedHtf: Candle[],
  baseCandles: Candle[],
  aggFromBase: Candle[],
  tfSeconds: number,
  maxAllowedTime: number = Infinity,
  activeBucketOpen?: number,
  preBasePrefix?: Candle | null
): Candle[] {
  const effectiveMaxTime = isFinite(maxAllowedTime)
    ? maxAllowedTime
    : baseCandles && baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time
      : Infinity;
  const activeBucket = isFinite(effectiveMaxTime)
    ? getTimeframeBucket(effectiveMaxTime, tfSeconds)
    : Infinity;

  if (!aggFromBase || aggFromBase.length === 0) {
    return completedCachedHtf || [];
  }

  const tail = aggFromBase.map((c) => ({ ...c }));
  const firstAggBucket = getTimeframeBucket(tail[0].time, tfSeconds);
  const startsMidFirstBucket = baseCandles.length > 0 && baseCandles[0].time > firstAggBucket;

  // Apply safe pre-base prefix & active open when the first aggregated bucket is the active bucket
  if (startsMidFirstBucket && firstAggBucket >= activeBucket) {
    if (preBasePrefix && preBasePrefix.time === firstAggBucket) {
      tail[0] = {
        time: firstAggBucket,
        open: preBasePrefix.open,
        high: Math.max(preBasePrefix.high, tail[0].high),
        low: Math.min(preBasePrefix.low, tail[0].low),
        close: tail[0].close,
      };
    } else if (activeBucketOpen !== undefined && Number.isFinite(activeBucketOpen) && activeBucketOpen > 0) {
      tail[0] = {
        ...tail[0],
        open: activeBucketOpen,
        high: Math.max(activeBucketOpen, tail[0].high),
        low: Math.min(activeBucketOpen, tail[0].low),
      };
    }
  }

  if (!completedCachedHtf || completedCachedHtf.length === 0) {
    return tail;
  }

  const lastCached = completedCachedHtf[completedCachedHtf.length - 1];
  const lastAgg = tail[tail.length - 1];
  const lastCachedBucket = getTimeframeBucket(lastCached.time, tfSeconds);

  // Only short-circuit to cached history if it extends cleanly BEFORE activeBucket (never past maxAllowedTime)
  if (lastCached.time > lastAgg.time && lastCachedBucket < activeBucket) {
    return completedCachedHtf;
  }

  // Case 1: Gap between cached history and baseCandles start
  if (firstAggBucket > lastCachedBucket) {
    return [...completedCachedHtf, ...tail];
  }

  // Case 2: baseCandles overlaps completedCachedHtf — preserve historical completed HTF before firstAggBucket.
  // Only blend cachedAtBoundary high/low when firstAggBucket < activeBucket (strictly completed historical period).
  const prefix = completedCachedHtf.filter((c) => getTimeframeBucket(c.time, tfSeconds) < firstAggBucket);
  if (startsMidFirstBucket && firstAggBucket < activeBucket) {
    const cachedAtBoundary = completedCachedHtf.find(
      (c) => getTimeframeBucket(c.time, tfSeconds) === firstAggBucket
    );
    if (cachedAtBoundary && getTimeframeBucket(tail[0].time, tfSeconds) === firstAggBucket) {
      tail[0] = {
        time: firstAggBucket,
        open: cachedAtBoundary.open,
        high: Math.max(cachedAtBoundary.high, tail[0].high),
        low: Math.min(cachedAtBoundary.low, tail[0].low),
        close: tail[0].close,
      };
    }
  }

  const combined = [...prefix, ...tail];
  // Guarantee strictly ascending timestamps
  const deduped: Candle[] = [];
  for (let i = 0; i < combined.length; i++) {
    const cur = combined[i];
    if (deduped.length === 0 || cur.time > deduped[deduped.length - 1].time) {
      deduped.push(cur);
    } else if (cur.time === deduped[deduped.length - 1].time) {
      deduped[deduped.length - 1] = cur;
    }
  }
  return deduped;
}

// Allows passing preloaded HTF caches (e.g., from Web Worker) keyed by the per-cycle tfCacheMap
const htfCacheRegistry = new WeakMap<Map<string, any>, Record<number, Candle[]>>();

export function registerHtfCacheForMap(
  cacheMap: Map<string, any>,
  htfCaches: Record<number, Candle[]>
): void {
  htfCacheRegistry.set(cacheMap, htfCaches);
}

function resolveCachedCandles(
  symbolId: string | undefined,
  tfSeconds: number,
  cacheMap?: Map<string, any>
): Candle[] | null {
  if (cacheMap) {
    const provided = htfCacheRegistry.get(cacheMap);
    if (provided && Object.prototype.hasOwnProperty.call(provided, tfSeconds)) {
      const arr = provided[tfSeconds];
      return arr && arr.length > 0 ? arr : null;
    }
  }
  if (!symbolId || typeof window === 'undefined') return null;
  return loadCandlesCache(symbolId, tfSeconds);
}

/**
 * Prepares authentic candle dataset for a specific multi-timeframe.
 * Strictly obeys `maxAllowedTime` (the Replay cursor or live candle timestamp)
 * so HTF indicators & Daily Bias never leak future OHLC values during Replay.
 */
export function getCandlesForTimeframe(
  baseCandles: Candle[],
  tfStr: string,
  currentGranularity: number,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { excludeUnclosedHtf?: boolean; maxAllowedCloseTime?: number }
): { candles: Candle[]; tfSeconds: number; label: string } {
  const tfSeconds = parseTimeframeToSeconds(tfStr, currentGranularity);
  const label = formatTfLabel(tfStr, currentGranularity);

  const maxAllowedTime = baseCandles && baseCandles.length > 0
    ? baseCandles[baseCandles.length - 1].time
    : Infinity;
  const excludeUnclosedHtf = Boolean(options?.excludeUnclosedHtf);
  const maxAllowedCloseTime =
    options?.maxAllowedCloseTime ??
    (isFinite(maxAllowedTime) ? maxAllowedTime + Math.max(1, currentGranularity) : Infinity);

  const cacheKey = `${symbolId || ''}_${tfStr}_${currentGranularity}_${maxAllowedTime}_${baseCandles.length}${excludeUnclosedHtf ? `_closed_${maxAllowedCloseTime}` : ''}`;
  if (cacheMap && cacheMap.has(cacheKey)) {
    return cacheMap.get(cacheKey)!;
  }

  const storeAndReturn = (res: { candles: Candle[]; tfSeconds: number; label: string }) => {
    let finalRes = res;
    if (
      excludeUnclosedHtf &&
      res.tfSeconds > currentGranularity &&
      isFinite(maxAllowedCloseTime) &&
      res.candles.length > 0
    ) {
      let cutEnd = res.candles.length;
      while (cutEnd > 0 && res.candles[cutEnd - 1].time + res.tfSeconds > maxAllowedCloseTime) {
        cutEnd--;
      }
      if (cutEnd < res.candles.length) {
        finalRes = {
          ...res,
          candles: res.candles.slice(0, cutEnd),
        };
      }
    }
    if (cacheMap) {
      cacheMap.set(cacheKey, finalRes);
    }
    return finalRes;
  };

  // 1. If target timeframe matches the current chart timeframe exactly
  if (tfSeconds === currentGranularity) {
    if (baseCandles && baseCandles.length > 0) {
      return storeAndReturn({ candles: baseCandles, tfSeconds, label });
    }
    if (symbolId) {
      const cached = resolveCachedCandles(symbolId, tfSeconds, cacheMap);
      if (cached && cached.length > 0) {
        const filtered = isFinite(maxAllowedTime) ? sliceUpToTime(cached, maxAllowedTime) : cached;
        if (filtered.length > 0) {
          return storeAndReturn({ candles: filtered, tfSeconds, label });
        }
      }
    }
    return storeAndReturn({ candles: baseCandles, tfSeconds, label });
  }

  const isHigherTf = tfSeconds > currentGranularity;
  const activeBucket = isHigherTf && isFinite(maxAllowedTime)
    ? getTimeframeBucket(maxAllowedTime, tfSeconds)
    : Infinity;

  // Precompute aggregated HTF candles from visible baseCandles when target TF is coarser
  const aggFromBase =
    isHigherTf && baseCandles && baseCandles.length > 0
      ? aggregateCandlesToTimeframe(baseCandles, tfSeconds)
      : null;

  // 2. Look up cached/preloaded historical candles for this specific target timeframe.
  // When target TF > chart TF, strip strictly BEFORE `activeBucket` so unfinished HTF future highs/lows/closes never leak!
  let completedTarget: Candle[] | null = null;
  let activeTargetOpen: number | undefined;
  let preBasePrefix: Candle | null = null;

  if (symbolId && isFinite(maxAllowedTime)) {
    const cachedTarget = resolveCachedCandles(symbolId, tfSeconds, cacheMap);
    if (cachedTarget && cachedTarget.length > 0) {
      if (isHigherTf) {
        const split = sliceCompletedBeforeBucket(cachedTarget, activeBucket, tfSeconds);
        activeTargetOpen = split.activeOpen;
        if (split.completed.length > 0) {
          completedTarget = split.completed;
        }
      } else {
        const filtered = sliceUpToTime(cachedTarget, maxAllowedTime);
        if (filtered.length >= 5) {
          completedTarget = filtered;
        }
      }
    }
  }

  if (isHigherTf && aggFromBase && aggFromBase.length > 0 && baseCandles.length > 0) {
    const firstAggBucket = getTimeframeBucket(aggFromBase[0].time, tfSeconds);
    if (baseCandles[0].time > firstAggBucket && firstAggBucket >= activeBucket) {
      preBasePrefix = buildPreBasePrefixInBucket(
        symbolId,
        tfSeconds,
        firstAggBucket,
        baseCandles[0].time,
        maxAllowedTime,
        cacheMap
      );
    }
  }

  // When target TF > current chart TF, ALWAYS merge completed HTF history with aggFromBase
  // so Replay & live ticks stay 100% anchored to maxAllowedTime with zero future leakage.
  if (isHigherTf && aggFromBase && aggFromBase.length > 0) {
    if (completedTarget && completedTarget.length > 0) {
      if (tfSeconds % currentGranularity !== 0) {
        // Non-multiple TF (e.g. 5m on 3m): check if cached1m <= maxAllowedTime is fresh
        const cached1m = symbolId ? resolveCachedCandles(symbolId, 60, cacheMap) : null;
        if (cached1m && cached1m.length >= 15) {
          const f1m = sliceUpToTime(cached1m, maxAllowedTime);
          if (f1m.length >= 8 && f1m[f1m.length - 1].time >= maxAllowedTime - tfSeconds) {
            const agg1m = aggregateCandlesToTimeframe(f1m, tfSeconds);
            const merged = mergeHtfHistoryWithBaseAgg(
              completedTarget,
              f1m,
              agg1m,
              tfSeconds,
              maxAllowedTime,
              activeTargetOpen
            );
            if (merged.length >= 4 || (tfSeconds >= 86400 && merged.length >= 2)) {
              return storeAndReturn({ candles: merged, tfSeconds, label });
            }
          }
        }
      }

      const merged = mergeHtfHistoryWithBaseAgg(
        completedTarget,
        baseCandles,
        aggFromBase,
        tfSeconds,
        maxAllowedTime,
        activeTargetOpen,
        preBasePrefix
      );
      if (merged.length >= 4 || (tfSeconds >= 86400 && merged.length >= 2)) {
        return storeAndReturn({ candles: merged, tfSeconds, label });
      }
    }

    if (tfSeconds % currentGranularity === 0 && aggFromBase.length >= 20) {
      const normalized = mergeHtfHistoryWithBaseAgg(
        [],
        baseCandles,
        aggFromBase,
        tfSeconds,
        maxAllowedTime,
        activeTargetOpen,
        preBasePrefix
      );
      return storeAndReturn({ candles: normalized, tfSeconds, label });
    }
  }

  // If target TF is finer than or equal to chart TF, check if filteredTarget is reasonably fresh
  const freshnessFloor = maxAllowedTime - Math.max(currentGranularity * 2, tfSeconds * 2);
  if (!isHigherTf && completedTarget && completedTarget[completedTarget.length - 1].time >= freshnessFloor) {
    return storeAndReturn({ candles: completedTarget, tfSeconds, label });
  }

  // 3. Check cached authentic 1m (60s), 5m (300s), or completed 1d (86400s) candles to build/extend target TF
  let bestFinerAgg: Candle[] | null = null;
  if (symbolId && isFinite(maxAllowedTime)) {
    const cached1m = resolveCachedCandles(symbolId, 60, cacheMap);
    if (cached1m && cached1m.length >= 15) {
      const filtered1m = sliceUpToTime(cached1m, maxAllowedTime);
      if (filtered1m.length >= 8) {
        const agg = aggregateCandlesToTimeframe(filtered1m, tfSeconds);
        if (agg.length >= 4 || (tfSeconds >= 86400 && agg.length >= 2)) {
          const baseAligned = isHigherTf && aggFromBase && aggFromBase.length > 0
            ? mergeHtfHistoryWithBaseAgg(
                sliceCompletedBeforeBucket(agg, activeBucket, tfSeconds).completed,
                baseCandles,
                aggFromBase,
                tfSeconds,
                maxAllowedTime,
                activeTargetOpen,
                preBasePrefix
              )
            : agg;
          bestFinerAgg = completedTarget
            ? mergeHtfHistoryWithBaseAgg(
                completedTarget,
                isHigherTf ? baseCandles : filtered1m,
                baseAligned,
                tfSeconds,
                maxAllowedTime,
                activeTargetOpen,
                preBasePrefix
              )
            : baseAligned;
          if (bestFinerAgg[bestFinerAgg.length - 1].time >= freshnessFloor) {
            return storeAndReturn({ candles: bestFinerAgg, tfSeconds, label });
          }
        }
      }
    }

    const cached5m = resolveCachedCandles(symbolId, 300, cacheMap);
    if (cached5m && cached5m.length >= 15 && tfSeconds >= 300 && tfSeconds % 300 === 0) {
      const filtered5m = sliceUpToTime(cached5m, maxAllowedTime);
      if (filtered5m.length >= 8) {
        const agg = aggregateCandlesToTimeframe(filtered5m, tfSeconds);
        if (agg.length >= 4 || (tfSeconds >= 86400 && agg.length >= 2)) {
          const baseAligned = isHigherTf && aggFromBase && aggFromBase.length > 0
            ? mergeHtfHistoryWithBaseAgg(
                sliceCompletedBeforeBucket(agg, activeBucket, tfSeconds).completed,
                baseCandles,
                aggFromBase,
                tfSeconds,
                maxAllowedTime,
                activeTargetOpen,
                preBasePrefix
              )
            : agg;
          const merged5m = completedTarget
            ? mergeHtfHistoryWithBaseAgg(
                completedTarget,
                isHigherTf ? baseCandles : filtered5m,
                baseAligned,
                tfSeconds,
                maxAllowedTime,
                activeTargetOpen,
                preBasePrefix
              )
            : baseAligned;
          if (
            !bestFinerAgg ||
            merged5m[merged5m.length - 1].time > bestFinerAgg[bestFinerAgg.length - 1].time
          ) {
            bestFinerAgg = merged5m;
          }
          if (bestFinerAgg[bestFinerAgg.length - 1].time >= freshnessFloor) {
            return storeAndReturn({ candles: bestFinerAgg, tfSeconds, label });
          }
        }
      }
    }

    const cached1d = resolveCachedCandles(symbolId, 86400, cacheMap);
    if (cached1d && cached1d.length >= 15 && tfSeconds >= 86400 && tfSeconds % 86400 === 0) {
      // Strictly exclude today's un-truncated 1D bar so future intraday highs/lows/closes never leak into Weekly+
      const todayBucket = getTimeframeBucket(maxAllowedTime, 86400);
      const completed1d = sliceCompletedBeforeBucket(cached1d, todayBucket, 86400).completed;
      if (completed1d.length >= 4) {
        const aggCompleted = aggregateCandlesToTimeframe(completed1d, tfSeconds);
        const completedFrom1d = sliceCompletedBeforeBucket(aggCompleted, activeBucket, tfSeconds).completed;
        const combined1d = aggFromBase && aggFromBase.length > 0
          ? mergeHtfHistoryWithBaseAgg(
              completedFrom1d,
              baseCandles,
              aggFromBase,
              tfSeconds,
              maxAllowedTime,
              activeTargetOpen,
              preBasePrefix
            )
          : completedFrom1d;
        const merged1d = completedTarget
          ? mergeHtfHistoryWithBaseAgg(
              completedTarget,
              baseCandles,
              combined1d,
              tfSeconds,
              maxAllowedTime,
              activeTargetOpen,
              preBasePrefix
            )
          : combined1d;
        if (
          merged1d.length >= 2 &&
          (!bestFinerAgg ||
            merged1d[merged1d.length - 1].time >= bestFinerAgg[bestFinerAgg.length - 1].time)
        ) {
          bestFinerAgg = merged1d;
        }
        if (bestFinerAgg && bestFinerAgg.length >= 2 && bestFinerAgg[bestFinerAgg.length - 1].time >= freshnessFloor) {
          return storeAndReturn({ candles: bestFinerAgg, tfSeconds, label });
        }
      }
    }
  }

  // 4. Return whichever candidate has the freshest & Replay-accurate data
  if (aggFromBase && (aggFromBase.length >= 4 || (tfSeconds >= 86400 && aggFromBase.length >= 2))) {
    const normalized = mergeHtfHistoryWithBaseAgg(
      completedTarget || [],
      baseCandles,
      aggFromBase,
      tfSeconds,
      maxAllowedTime,
      activeTargetOpen,
      preBasePrefix
    );
    return storeAndReturn({ candles: normalized, tfSeconds, label });
  }
  if (bestFinerAgg && (bestFinerAgg.length >= 4 || (tfSeconds >= 86400 && bestFinerAgg.length >= 2))) {
    return storeAndReturn({ candles: bestFinerAgg, tfSeconds, label });
  }
  if (
    !isHigherTf &&
    completedTarget &&
    (!bestFinerAgg || completedTarget[completedTarget.length - 1].time >= bestFinerAgg[bestFinerAgg.length - 1].time)
  ) {
    return storeAndReturn({ candles: completedTarget, tfSeconds, label });
  }

  // 5. Fallback if no specific timeframe candles exist
  return storeAndReturn({
    candles: baseCandles,
    tfSeconds: currentGranularity,
    label,
  });
}

function touchLruMap<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function areCandlesAllValidOhlc(candles: Candle[]): boolean {
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (
      !c ||
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close)
    ) {
      return false;
    }
  }
  return true;
}

function candleTailFingerprint(candles: Candle[]): string {
  const len = candles.length;
  if (len === 0) return '0';
  const first = candles[0];
  const mid = candles[len >> 1];
  const prev = len > 1 ? candles[len - 2] : undefined;
  const last = candles[len - 1];
  return `${len}|${first.time}|${mid.time}:${mid.close}|${prev ? `${prev.time}:${prev.open}:${prev.high}:${prev.low}:${prev.close}:${prev.volume ?? ''}` : ''}|${last.time}:${last.open}:${last.high}:${last.low}:${last.close}:${last.volume ?? ''}`;
}

interface AtrCacheEntry {
  period: number;
  len: number;
  firstTime: number;
  midTime: number;
  prevTime: number;
  prevClose: number;
  lastTime: number;
  lastOpen: number;
  lastHigh: number;
  lastLow: number;
  lastClose: number;
  atrs: number[];
}

const atrWeakCache = new WeakMap<Candle[], Map<number, number[]>>();
const atrTailCache = new Map<string, AtrCacheEntry>();
const ATR_TAIL_CACHE_MAX = 24;

/**
 * Calculates Average True Range (ATR) with WeakMap & O(1) incremental live-tick update.
 */
export function computeAtr(candles: Candle[], period: number = 14): number[] {
  const len = candles.length;
  if (len === 0) return [];
  if (len < 2) return new Array(len).fill(0);

  let perArrMap = atrWeakCache.get(candles);
  const weakHit = perArrMap?.get(period);
  if (weakHit && weakHit.length === len) {
    return weakHit;
  }

  const first = candles[0];
  const mid = candles[len >> 1];
  const prev = candles[len - 2];
  const last = candles[len - 1];
  const p = Math.min(period, len);
  const tailKey = `${period}|${len}|${first.time}|${mid.time}|${prev.time}`;
  const cached = atrTailCache.get(tailKey);

  if (
    cached &&
    cached.period === period &&
    cached.len === len &&
    cached.firstTime === first.time &&
    cached.midTime === mid.time &&
    cached.prevTime === prev.time &&
    cached.prevClose === prev.close &&
    cached.lastTime === last.time
  ) {
    if (
      cached.lastHigh === last.high &&
      cached.lastLow === last.low &&
      cached.lastClose === last.close
    ) {
      if (!perArrMap) {
        perArrMap = new Map();
        atrWeakCache.set(candles, perArrMap);
      }
      perArrMap.set(period, cached.atrs);
      return cached.atrs;
    }

    // O(1) incremental update for intra-bar live tick on last candle
    if (len > p) {
      const nextAtrs = cached.atrs.slice();
      const lastTr = Math.max(
        last.high - last.low,
        Math.abs(last.high - prev.close),
        Math.abs(last.low - prev.close)
      );
      nextAtrs[len - 1] = (nextAtrs[len - 2] * (p - 1) + lastTr) / p;
      const updatedEntry: AtrCacheEntry = {
        period,
        len,
        firstTime: first.time,
        midTime: mid.time,
        prevTime: prev.time,
        prevClose: prev.close,
        lastTime: last.time,
        lastOpen: last.open,
        lastHigh: last.high,
        lastLow: last.low,
        lastClose: last.close,
        atrs: nextAtrs,
      };
      touchLruMap(atrTailCache, tailKey, updatedEntry, ATR_TAIL_CACHE_MAX);
      if (!perArrMap) {
        perArrMap = new Map();
        atrWeakCache.set(candles, perArrMap);
      }
      perArrMap.set(period, nextAtrs);
      return nextAtrs;
    }
  }

  const atrs: number[] = new Array(len).fill(0);
  let sum = candles[0].high - candles[0].low;
  if (p === 1) {
    atrs[0] = sum;
  }

  for (let i = 1; i < len; i++) {
    const c = candles[i];
    const pBar = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - pBar.close),
      Math.abs(c.low - pBar.close)
    );
    if (i < p) {
      sum += tr;
      if (i === p - 1) {
        atrs[i] = sum / p;
      }
    } else {
      atrs[i] = (atrs[i - 1] * (p - 1) + tr) / p;
    }
  }

  touchLruMap(
    atrTailCache,
    tailKey,
    {
      period,
      len,
      firstTime: first.time,
      midTime: mid.time,
      prevTime: prev.time,
      prevClose: prev.close,
      lastTime: last.time,
      lastOpen: last.open,
      lastHigh: last.high,
      lastLow: last.low,
      lastClose: last.close,
      atrs,
    },
    ATR_TAIL_CACHE_MAX
  );
  if (!perArrMap) {
    perArrMap = new Map();
    atrWeakCache.set(candles, perArrMap);
  }
  perArrMap.set(period, atrs);
  return atrs;
}

const obResultCache = new Map<string, SmcOrderBlockItem[]>();
const obSwingsCache = new Map<
  string,
  {
    prefixKey: string;
    highs: Array<{ index: number; price: number; time: number }>;
    lows: Array<{ index: number; price: number; time: number }>;
  }
>();
const liqResultCache = new Map<string, SmcLiquidityLevelItem[]>();
const liqSwingsCache = new Map<
  string,
  {
    prefixKey: string;
    highIndices: number[];
    lowIndices: number[];
  }
>();
const srResultCache = new Map<string, SmcSupportResistanceZoneItem[]>();
const oclResultCache = new Map<string, SmcOclItem[]>();
interface SrMsnrClosedZoneSnapshot {
  base: InternalSrZone;
  inZone: boolean;
  eligibleForLiveTick: boolean;
}
const srMsnrClosedCache = new Map<
  string,
  {
    closedKey: string;
    latestAtr: number;
    snapshots: SrMsnrClosedZoneSnapshot[];
  }
>();
interface OclClosedCandidateSnapshot {
  type: 'bullish' | 'bearish';
  linePrice: number;
  top: number;
  bottom: number;
  c1Close: number;
  c2Open: number;
  mappedStartTime: number;
  c2Time: number;
  confirmedTime: number;
  atr: number;
  status: 'fresh' | 'used' | 'broken';
  touchCount: number;
  inZone: boolean;
  firstTouchTime?: number;
  breakTime?: number;
  brokenEarly: boolean;
  minCheckTime: number;
}
const oclClosedCache = new Map<
  string,
  {
    closedKey: string;
    tfLabel: string;
    snapshots: OclClosedCandidateSnapshot[];
  }
>();
const SMC_RESULT_CACHE_MAX = 12;
const SMC_SWINGS_CACHE_MAX = 16;

/**
 * 1. MULTI-TIMEFRAME ORDER BLOCKS & BREAKER BLOCKS
 */
export function calculateOrderBlocks(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { causalSignalMode?: boolean }
): SmcOrderBlockItem[] {
  if (!settings.showOBs && !settings.showBBs) return [];
  if (!baseCandles || baseCandles.length < 20) return [];

  const causalMode = Boolean(options?.causalSignalMode);
  const baseMaxCloseTime =
    baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time + Math.max(1, currentGranularity)
      : Infinity;

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'ob');
  if (timeframes.length === 0) return [];

  const rawOrderBlocks: SmcOrderBlockItem[] = [];

  const swingLen =
    settings.swingLengthOption === 'SHORT'
      ? 10
      : settings.swingLengthOption === 'MID'
      ? 28
      : settings.swingLengthOption === 'LONG'
      ? 50
      : Math.max(3, settings.swingLength || 10);

  const maxBull = Math.max(1, settings.zoneCountBullish ?? 1);
  const maxBear = Math.max(1, settings.zoneCountBearish ?? 1);

  const obResultKey = `${symbolId || ''}|${currentGranularity}|${causalMode ? 1 : 0}|${settings.showOBs ? 1 : 0}|${settings.showBBs ? 1 : 0}|${settings.combineOBs ? 1 : 0}|${settings.obEndMethod || ''}|${swingLen}|${maxBull}|${maxBear}|${timeframes.map((t) => `${t.slot}:${t.tfStr}`).join(',')}|${candleTailFingerprint(baseCandles)}`;
  const obCachedResult = obResultCache.get(obResultKey);
  if (obCachedResult) {
    return obCachedResult;
  }

  timeframes.forEach(({ tfStr, slot }) => {
    const { candles: tfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      currentGranularity,
      symbolId,
      cacheMap,
      causalMode ? { excludeUnclosedHtf: true, maxAllowedCloseTime: baseMaxCloseTime } : undefined
    );
    if (tfCandles.length < swingLen * 2 + 5) return;

    const atrs = computeAtr(tfCandles, 10);
    const getCausalAtr = (idx: number): number => {
      for (let k = idx; k >= 0; k--) {
        if (atrs[k] > 0) return atrs[k];
      }
      const c = tfCandles[idx];
      return Math.max(1e-9, c ? Math.max(c.high - c.low, c.close * 0.005) : 1);
    };
    const maxAtrMult = 3.5;

    // Detect swing points on this timeframe (closed-bar prefix cached for fast intra-bar ticks)
    const tfLen = tfCandles.length;
    const scanEnd = tfLen - swingLen;
    const stableEnd = Math.max(swingLen, scanEnd - 1);
    const prevClosed = tfLen > 1 ? tfCandles[tfLen - 2] : tfCandles[0];
    const swingPrefixKey = `${symbolId || ''}|${tfStr}|${tfSeconds}|${swingLen}|${tfLen}|${tfCandles[0].time}|${prevClosed.time}:${prevClosed.high}:${prevClosed.low}`;
    let swingHighs: Array<{ index: number; price: number; time: number; crossed: boolean }>;
    let swingLows: Array<{ index: number; price: number; time: number; crossed: boolean }>;
    const cachedSwings = obSwingsCache.get(swingPrefixKey);

    if (cachedSwings && cachedSwings.prefixKey === swingPrefixKey) {
      swingHighs = cachedSwings.highs.map((s) => ({ index: s.index, price: s.price, time: s.time, crossed: false }));
      swingLows = cachedSwings.lows.map((s) => ({ index: s.index, price: s.price, time: s.time, crossed: false }));
      // Check only the final index whose right window touches the forming bar
      for (let i = stableEnd; i < scanEnd; i++) {
        let isHigh = true;
        let isLow = true;
        const c = tfCandles[i];
        for (let k = 1; k <= swingLen; k++) {
          if (isHigh && (tfCandles[i - k].high >= c.high || tfCandles[i + k].high > c.high)) isHigh = false;
          if (isLow && (tfCandles[i - k].low <= c.low || tfCandles[i + k].low < c.low)) isLow = false;
          if (!isHigh && !isLow) break;
        }
        if (isHigh) swingHighs.push({ index: i, price: c.high, time: c.time, crossed: false });
        if (isLow) swingLows.push({ index: i, price: c.low, time: c.time, crossed: false });
      }
    } else {
      const stableHighs: Array<{ index: number; price: number; time: number }> = [];
      const stableLows: Array<{ index: number; price: number; time: number }> = [];
      swingHighs = [];
      swingLows = [];
      for (let i = swingLen; i < scanEnd; i++) {
        let isHigh = true;
        let isLow = true;
        const c = tfCandles[i];

        for (let k = 1; k <= swingLen; k++) {
          if (isHigh && (tfCandles[i - k].high >= c.high || tfCandles[i + k].high > c.high)) isHigh = false;
          if (isLow && (tfCandles[i - k].low <= c.low || tfCandles[i + k].low < c.low)) isLow = false;
          if (!isHigh && !isLow) break;
        }

        if (isHigh) {
          swingHighs.push({ index: i, price: c.high, time: c.time, crossed: false });
          if (i < stableEnd) stableHighs.push({ index: i, price: c.high, time: c.time });
        }
        if (isLow) {
          swingLows.push({ index: i, price: c.low, time: c.time, crossed: false });
          if (i < stableEnd) stableLows.push({ index: i, price: c.low, time: c.time });
        }
      }
      touchLruMap(
        obSwingsCache,
        swingPrefixKey,
        { prefixKey: swingPrefixKey, highs: stableHighs, lows: stableLows },
        SMC_SWINGS_CACHE_MAX
      );
    }

    const currentTfOBs: SmcOrderBlockItem[] = [];

    // Bullish OB: When price crosses above swing high, the lowest candle in the pullback before impulse
    for (const sh of swingHighs) {
      const lookaheadEnd = tfCandles.length;
      for (let i = sh.index + 1; i < lookaheadEnd; i++) {
        if (!sh.crossed && tfCandles[i].close > sh.price) {
          sh.crossed = true;

          // Find the lowest candle between swing high and breakout
          let lowestIdx = i - 1;
          let lowestLow = tfCandles[lowestIdx].low;
          for (let k = sh.index; k < i; k++) {
            if (tfCandles[k].low < lowestLow) {
              lowestLow = tfCandles[k].low;
              lowestIdx = k;
            }
          }

          const obCandle = tfCandles[lowestIdx];
          const top = obCandle.high;
          const bottom = obCandle.low;
          const obSize = Math.abs(top - bottom);

          if (obSize <= getCausalAtr(i) * maxAtrMult && obSize > 0) {
            // Check breaker status against future candles (skipped in causalSignalMode because breakers are tracked bar-by-bar)
            let isBreaker = false;
            let breakTime: number | undefined;

            if (!causalMode) {
              const breakerEnd = tfCandles.length;
              for (let j = lowestIdx + 1; j < breakerEnd; j++) {
                const testPrice = settings.obEndMethod === 'Wick' ? tfCandles[j].low : Math.min(tfCandles[j].open, tfCandles[j].close);
                if (testPrice < bottom) {
                  isBreaker = true;
                  breakTime = tfCandles[j].time;
                  break;
                }
              }
            }

            const baseLastTime = baseCandles && baseCandles.length > 0
              ? baseCandles[baseCandles.length - 1].time
              : tfCandles[tfCandles.length - 1].time;
            const targetFutureTime = baseLastTime + 10 * currentGranularity;

            // Map HTF startTime and breakTime to exact baseCandles if higher timeframe
            let obStartTime = obCandle.time;
            let obBreakTime = breakTime;

            if (baseCandles && baseCandles.length > 0 && tfSeconds > currentGranularity) {
              const startIdx = findFirstCandleIndexAtOrAfter(baseCandles, obCandle.time);
              const endWindow = obCandle.time + tfSeconds;
              for (let k = startIdx; k < baseCandles.length; k++) {
                const bc = baseCandles[k];
                if (bc.time >= endWindow) break;
                if (Math.abs(bc.low - obCandle.low) < 0.0001 || bc.low <= obCandle.low) {
                  obStartTime = bc.time;
                  break;
                }
              }
              if (!causalMode && isBreaker && breakTime && breakTime > 0) {
                const breakStartIdx = findFirstCandleIndexAtOrAfter(baseCandles, breakTime);
                const breakEndWindow = breakTime + tfSeconds;
                for (let k = breakStartIdx; k < baseCandles.length; k++) {
                  const bc = baseCandles[k];
                  if (bc.time >= breakEndWindow) break;
                  const testP = settings.obEndMethod === 'Wick' ? bc.low : Math.min(bc.open, bc.close);
                  if (testP < bottom) {
                    obBreakTime = bc.time;
                    break;
                  }
                }
              }
            }

            const causalConfirmIdx = Math.min(tfCandles.length - 1, Math.max(i, sh.index + swingLen));

            currentTfOBs.push({
              id: `ob_bull_${tfLabel}_${obCandle.time}`,
              type: 'Bull',
              top,
              bottom,
              openPrice: obCandle.open,
              closePrice: obCandle.close,
              startTime: obStartTime,
              endTime: targetFutureTime,
              timeframeStr: tfLabel,
              tfSlot: slot,
              breaker: isBreaker,
              breakTime: obBreakTime,
              confirmedTime: tfCandles[causalConfirmIdx].time + tfSeconds,
            });
          }
          break;
        }
      }
    }

    // Bearish OB: When price crosses below swing low, the highest candle in the pullback before impulse
    for (const sl of swingLows) {
      const lookaheadEnd = tfCandles.length;
      for (let i = sl.index + 1; i < lookaheadEnd; i++) {
        if (!sl.crossed && tfCandles[i].close < sl.price) {
          sl.crossed = true;

          let highestIdx = i - 1;
          let highestHigh = tfCandles[highestIdx].high;
          for (let k = sl.index; k < i; k++) {
            if (tfCandles[k].high > highestHigh) {
              highestHigh = tfCandles[k].high;
              highestIdx = k;
            }
          }

          const obCandle = tfCandles[highestIdx];
          const top = obCandle.high;
          const bottom = obCandle.low;
          const obSize = Math.abs(top - bottom);

          if (obSize <= getCausalAtr(i) * maxAtrMult && obSize > 0) {
            let isBreaker = false;
            let breakTime: number | undefined;

            if (!causalMode) {
              const breakerEnd = tfCandles.length;
              for (let j = highestIdx + 1; j < breakerEnd; j++) {
                const testPrice = settings.obEndMethod === 'Wick' ? tfCandles[j].high : Math.max(tfCandles[j].open, tfCandles[j].close);
                if (testPrice > top) {
                  isBreaker = true;
                  breakTime = tfCandles[j].time;
                  break;
                }
              }
            }

            const baseLastTime = baseCandles && baseCandles.length > 0
              ? baseCandles[baseCandles.length - 1].time
              : tfCandles[tfCandles.length - 1].time;
            const targetFutureTime = baseLastTime + 10 * currentGranularity;

            // Map HTF startTime and breakTime to exact baseCandles if higher timeframe
            let obStartTime = obCandle.time;
            let obBreakTime = breakTime;

            if (baseCandles && baseCandles.length > 0 && tfSeconds > currentGranularity) {
              const startIdx = findFirstCandleIndexAtOrAfter(baseCandles, obCandle.time);
              const endWindow = obCandle.time + tfSeconds;
              for (let k = startIdx; k < baseCandles.length; k++) {
                const bc = baseCandles[k];
                if (bc.time >= endWindow) break;
                if (Math.abs(bc.high - obCandle.high) < 0.0001 || bc.high >= obCandle.high) {
                  obStartTime = bc.time;
                  break;
                }
              }
              if (!causalMode && isBreaker && breakTime && breakTime > 0) {
                const breakStartIdx = findFirstCandleIndexAtOrAfter(baseCandles, breakTime);
                const breakEndWindow = breakTime + tfSeconds;
                for (let k = breakStartIdx; k < baseCandles.length; k++) {
                  const bc = baseCandles[k];
                  if (bc.time >= breakEndWindow) break;
                  const testP = settings.obEndMethod === 'Wick' ? bc.high : Math.max(bc.open, bc.close);
                  if (testP > top) {
                    obBreakTime = bc.time;
                    break;
                  }
                }
              }
            }

            const causalConfirmIdx = Math.min(tfCandles.length - 1, Math.max(i, sl.index + swingLen));

            currentTfOBs.push({
              id: `ob_bear_${tfLabel}_${obCandle.time}`,
              type: 'Bear',
              top,
              bottom,
              openPrice: obCandle.open,
              closePrice: obCandle.close,
              startTime: obStartTime,
              endTime: targetFutureTime,
              timeframeStr: tfLabel,
              tfSlot: slot,
              breaker: isBreaker,
              breakTime: obBreakTime,
              confirmedTime: tfCandles[causalConfirmIdx].time + tfSeconds,
            });
          }
          break;
        }
      }
    }

    // Filter by maxBull / maxBear per TF and respect showOBs / showBBs
    const bulls = currentTfOBs.filter((o) => o.type === 'Bull');
    const bears = currentTfOBs.filter((o) => o.type === 'Bear');

    if (causalMode) {
      rawOrderBlocks.push(...bulls, ...bears);
      return;
    }

    // Keep all breakers across history when showBBs is active, while respecting showOBs and maxBull / maxBear for unbroken zones
    const validBulls = settings.showBBs
      ? [...bulls.filter((o) => o.breaker), ...bulls.filter((o) => !o.breaker && settings.showOBs).slice(-maxBull)]
      : bulls.filter((o) => !o.breaker && settings.showOBs).slice(-maxBull);
    const validBears = settings.showBBs
      ? [...bears.filter((o) => o.breaker), ...bears.filter((o) => !o.breaker && settings.showOBs).slice(-maxBear)]
      : bears.filter((o) => !o.breaker && settings.showOBs).slice(-maxBear);

    rawOrderBlocks.push(...validBulls, ...validBears);
  });

  if (causalMode) {
    return rawOrderBlocks;
  }

  // Combine overlapping OBs if combineOBs enabled
  let combinedBlocks = rawOrderBlocks;
  if (settings.combineOBs && rawOrderBlocks.length > 1) {
    const result: SmcOrderBlockItem[] = [];
    const visited = new Set<number>();

    for (let i = 0; i < rawOrderBlocks.length; i++) {
      if (visited.has(i)) continue;
      let merged = { ...rawOrderBlocks[i] };

      for (let j = i + 1; j < rawOrderBlocks.length; j++) {
        if (visited.has(j)) continue;
        const other = rawOrderBlocks[j];
        if (merged.type !== other.type) continue;

        // Check overlap
        const overlapTop = Math.min(merged.top, other.top);
        const overlapBottom = Math.max(merged.bottom, other.bottom);

        if (overlapTop >= overlapBottom) {
          // They touch / overlap
          visited.add(j);
          merged.top = Math.max(merged.top, other.top);
          merged.bottom = Math.min(merged.bottom, other.bottom);
          merged.startTime = Math.min(merged.startTime, other.startTime);
          merged.endTime = Math.max(merged.endTime, other.endTime);
          merged.confirmedTime = Math.max(merged.confirmedTime ?? 0, other.confirmedTime ?? 0);
          merged.breaker = merged.breaker || other.breaker;
          merged.combined = true;
          if (!merged.timeframeStr.includes(other.timeframeStr)) {
            merged.timeframeStr = `${merged.timeframeStr} & ${other.timeframeStr}`;
          }
        }
      }
      result.push(merged);
    }
    combinedBlocks = result;
  }

  // Strictly enforce max Bullish and Bearish limits per timeframe for active unbroken OBs while preserving breakers across history
  const groupMap = new Map<string, SmcOrderBlockItem[]>();
  for (const item of combinedBlocks) {
    const key = item.timeframeStr || `slot_${item.tfSlot ?? 0}`;
    const arr = groupMap.get(key);
    if (arr) arr.push(item);
    else groupMap.set(key, [item]);
  }
  const finalBlocks: SmcOrderBlockItem[] = [];
  groupMap.forEach((groupItems) => {
    const bullList = groupItems.filter((o) => o.type === 'Bull');
    const bearList = groupItems.filter((o) => (o.type as string) !== 'Bull');
    if (settings.showBBs) {
      finalBlocks.push(
        ...bullList.filter((o) => o.breaker),
        ...bullList.filter((o) => !o.breaker).slice(-maxBull),
        ...bearList.filter((o) => o.breaker),
        ...bearList.filter((o) => !o.breaker).slice(-maxBear)
      );
    } else {
      finalBlocks.push(...bullList.slice(-maxBull), ...bearList.slice(-maxBear));
    }
  });
  touchLruMap(obResultCache, obResultKey, finalBlocks, SMC_RESULT_CACHE_MAX);
  return finalBlocks;
}

/**
 * 2. MULTI-TIMEFRAME LIQUIDITY LEVELS
 */
export function calculateLiquidityLevels(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcLiquidityLevelItem[] {
  if (!settings.showLiquidity) return [];
  if (!baseCandles || baseCandles.length < 20) return [];

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'liq');
  if (timeframes.length === 0) return [];

  const lookback =
    settings.liquidityLengthOption === 'SHORT'
      ? 10
      : settings.liquidityLengthOption === 'MID'
      ? 28
      : settings.liquidityLengthOption === 'LONG'
      ? 50
      : Math.max(3, settings.liquidityswingLength || 10);

  const limitBuy = Math.max(1, settings.displayLimitBuy ?? 1);
  const limitSell = Math.max(1, settings.displayLimitSell ?? 1);

  const liqResultKey = `${symbolId || ''}|${currentGranularity}|${lookback}|${limitBuy}|${limitSell}|${settings.combineLiquidity ? 1 : 0}|${settings.mitiOptions || ''}|${settings._candleType || ''}|${settings.box_width ?? -3}|${settings.length_extend_liq ?? 20}|${timeframes.map((t) => `${t.slot}:${t.tfStr}`).join(',')}|${candleTailFingerprint(baseCandles)}`;
  const liqCachedResult = liqResultCache.get(liqResultKey);
  if (liqCachedResult) {
    return liqCachedResult;
  }

  const buySides: SmcLiquidityLevelItem[] = [];
  const sellSides: SmcLiquidityLevelItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {
    const { candles: tfCandles, label: tfLabel } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      currentGranularity,
      symbolId,
      cacheMap
    );
    if (tfCandles.length < lookback * 2 + 5) return;

    const atrs = computeAtr(tfCandles, 50);
    const lastAtr = atrs[atrs.length - 1] || tfCandles[tfCandles.length - 1].close * 0.003;
    const baseLastTime = baseCandles && baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time
      : tfCandles[tfCandles.length - 1].time;
    const targetFutureTime = baseLastTime + 10 * currentGranularity;

    const tfLen = tfCandles.length;
    const scanEnd = tfLen - lookback;
    const stableEnd = Math.max(lookback, scanEnd - 1);
    const prevClosed = tfLen > 1 ? tfCandles[tfLen - 2] : tfCandles[0];
    const swingPrefixKey = `${symbolId || ''}|${tfStr}|${lookback}|${tfLen}|${tfCandles[0].time}|${prevClosed.time}:${prevClosed.high}:${prevClosed.low}`;
    const cachedSwings = liqSwingsCache.get(swingPrefixKey);

    let highIndices: number[];
    let lowIndices: number[];
    if (cachedSwings && cachedSwings.prefixKey === swingPrefixKey) {
      highIndices = cachedSwings.highIndices.slice();
      lowIndices = cachedSwings.lowIndices.slice();
      for (let i = stableEnd; i < scanEnd; i++) {
        let isHigh = true;
        let isLow = true;
        const c = tfCandles[i];
        for (let k = 1; k <= lookback; k++) {
          if (isHigh && (tfCandles[i - k].high >= c.high || tfCandles[i + k].high > c.high)) isHigh = false;
          if (isLow && (tfCandles[i - k].low <= c.low || tfCandles[i + k].low < c.low)) isLow = false;
          if (!isHigh && !isLow) break;
        }
        if (isHigh) highIndices.push(i);
        if (isLow) lowIndices.push(i);
      }
    } else {
      const stableHighIdx: number[] = [];
      const stableLowIdx: number[] = [];
      highIndices = [];
      lowIndices = [];
      for (let i = lookback; i < scanEnd; i++) {
        let isHigh = true;
        let isLow = true;
        const c = tfCandles[i];
        for (let k = 1; k <= lookback; k++) {
          if (isHigh && (tfCandles[i - k].high >= c.high || tfCandles[i + k].high > c.high)) isHigh = false;
          if (isLow && (tfCandles[i - k].low <= c.low || tfCandles[i + k].low < c.low)) isLow = false;
          if (!isHigh && !isLow) break;
        }
        if (isHigh) {
          highIndices.push(i);
          if (i < stableEnd) stableHighIdx.push(i);
        }
        if (isLow) {
          lowIndices.push(i);
          if (i < stableEnd) stableLowIdx.push(i);
        }
      }
      touchLruMap(
        liqSwingsCache,
        swingPrefixKey,
        { prefixKey: swingPrefixKey, highIndices: stableHighIdx, lowIndices: stableLowIdx },
        SMC_SWINGS_CACHE_MAX
      );
    }

    const candidates: Array<{ i: number; isHigh: boolean; isLow: boolean }> = [];
    let hPtr = 0;
    let lPtr = 0;
    while (hPtr < highIndices.length || lPtr < lowIndices.length) {
      const hIdx = hPtr < highIndices.length ? highIndices[hPtr] : Infinity;
      const lIdx = lPtr < lowIndices.length ? lowIndices[lPtr] : Infinity;
      if (hIdx === lIdx) {
        candidates.push({ i: hIdx, isHigh: true, isLow: true });
        hPtr++;
        lPtr++;
      } else if (hIdx < lIdx) {
        candidates.push({ i: hIdx, isHigh: true, isLow: false });
        hPtr++;
      } else {
        candidates.push({ i: lIdx, isHigh: false, isLow: true });
        lPtr++;
      }
    }

    for (let ci = 0; ci < candidates.length; ci++) {
      const { i, isHigh, isLow } = candidates[ci];
      const c = tfCandles[i];

      // Buy Side Liquidity (BSL)
      if (isHigh) {
        let isMitigated = false;
        let mitTime = 0;
        for (let j = i + 1; j < tfCandles.length; j++) {
          const test = settings._candleType === 'Close' ? tfCandles[j].close : tfCandles[j].high;
          if (test > c.high) {
            isMitigated = true;
            mitTime = tfCandles[j].time;
            break;
          }
        }

        if (!isMitigated || settings.mitiOptions === 'Show') {
          const actualEndTime = isMitigated && mitTime > 0 ? mitTime : targetFutureTime;
          const causalLiqConfirmTime = tfCandles[Math.min(tfCandles.length - 1, i + lookback)].time;
          buySides.push({
            id: `liq_buy_${tfLabel}_${c.time}`,
            type: 'buy',
            price: c.high,
            boxTop: c.high,
            boxBottom: c.high - (atrs[i] || lastAtr) * (Math.abs(settings.box_width || -3) / 10),
            startTime: c.time,
            endTime: actualEndTime,
            timeframeStr: tfLabel,
            tfSlot: slot,
            volume: 120,
            volumePercent: 88,
            mitigated: isMitigated,
            confirmedTime: causalLiqConfirmTime,
          });
        }
      }

      // Sell Side Liquidity (SSL)
      if (isLow) {
        let isMitigated = false;
        let mitTime = 0;
        for (let j = i + 1; j < tfCandles.length; j++) {
          const test = settings._candleType === 'Close' ? tfCandles[j].close : tfCandles[j].low;
          if (test < c.low) {
            isMitigated = true;
            mitTime = tfCandles[j].time;
            break;
          }
        }

        if (!isMitigated || settings.mitiOptions === 'Show') {
          const actualEndTime = isMitigated && mitTime > 0 ? mitTime : targetFutureTime;
          const causalLiqConfirmTime = tfCandles[Math.min(tfCandles.length - 1, i + lookback)].time;
          sellSides.push({
            id: `liq_sell_${tfLabel}_${c.time}`,
            type: 'sell',
            price: c.low,
            boxTop: c.low + (atrs[i] || lastAtr) * (Math.abs(settings.box_width || -3) / 10),
            boxBottom: c.low,
            startTime: c.time,
            endTime: actualEndTime,
            timeframeStr: tfLabel,
            tfSlot: slot,
            volume: 110,
            volumePercent: 85,
            mitigated: isMitigated,
            confirmedTime: causalLiqConfirmTime,
          });
        }
      }
    }
  });

  // Combine overlapping Liquidity levels if combineLiquidity enabled (default true)
  const combineLiquidityList = (list: SmcLiquidityLevelItem[]): SmcLiquidityLevelItem[] => {
    if (!settings.combineLiquidity || list.length <= 1) return list;
    const result: SmcLiquidityLevelItem[] = [];
    const visited = new Set<number>();

    for (let i = 0; i < list.length; i++) {
      if (visited.has(i)) continue;
      let merged = { ...list[i] };

      for (let j = i + 1; j < list.length; j++) {
        if (visited.has(j)) continue;
        const other = list[j];
        if (merged.type !== other.type) continue;

        // Check vertical box overlap or near-identical price level (within 0.08%)
        const overlapTop = Math.min(merged.boxTop, other.boxTop);
        const overlapBottom = Math.max(merged.boxBottom, other.boxBottom);
        const priceDiff = Math.abs(merged.price - other.price) / Math.max(merged.price, other.price, 0.0001);

        if (overlapTop >= overlapBottom || priceDiff < 0.0008) {
          visited.add(j);
          merged.boxTop = Math.max(merged.boxTop, other.boxTop);
          merged.boxBottom = Math.min(merged.boxBottom, other.boxBottom);
          merged.price = merged.type === 'buy' ? Math.max(merged.price, other.price) : Math.min(merged.price, other.price);
          merged.startTime = Math.min(merged.startTime, other.startTime);
          merged.endTime = Math.max(merged.endTime, other.endTime);
          merged.mitigated = merged.mitigated && other.mitigated;
          if (!merged.timeframeStr.includes(other.timeframeStr)) {
            merged.timeframeStr = `${merged.timeframeStr} & ${other.timeframeStr}`;
          }
        }
      }
      result.push(merged);
    }
    return result;
  };

  const combinedBuySides = combineLiquidityList(buySides);
  const combinedSellSides = combineLiquidityList(sellSides);

  const filterLiqByTf = (levels: SmcLiquidityLevelItem[], limit: number) => {
    const groupMap = new Map<string, SmcLiquidityLevelItem[]>();
    for (const item of levels) {
      const key = item.timeframeStr || `slot_${item.tfSlot ?? 0}`;
      const arr = groupMap.get(key);
      if (arr) arr.push(item);
      else groupMap.set(key, [item]);
    }
    const out: SmcLiquidityLevelItem[] = [];
    groupMap.forEach((groupItems) => {
      if (settings.mitiOptions === 'Show') {
        out.push(...groupItems);
      } else {
        out.push(...groupItems.slice(-limit));
      }
    });
    return out;
  };

  const finalLiq = [
    ...filterLiqByTf(combinedBuySides, limitBuy),
    ...filterLiqByTf(combinedSellSides, limitSell),
  ];
  touchLruMap(liqResultCache, liqResultKey, finalLiq, SMC_RESULT_CACHE_MAX);
  return finalLiq;
}

/**
 * 3. MULTI-TIMEFRAME FAIR VALUE GAPS (FVG)
 */
export function calculateFvgGaps(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { causalSignalMode?: boolean }
): SmcFvgItem[] {
  if (!settings.show_fvg && !settings.show_fvg2) return [];
  if (!baseCandles || baseCandles.length < 15) return [];

  const causalMode = Boolean(options?.causalSignalMode);
  const baseMaxCloseTime =
    baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time + Math.max(1, currentGranularity)
      : Infinity;

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'fvg');
  if (timeframes.length === 0) return [];

  const maxBull = Math.max(1, settings.max_bullish_fvg ?? 1);
  const maxBear = Math.max(1, settings.max_bearish_fvg ?? 1);

  const bullishGaps: SmcFvgItem[] = [];
  const bearishGaps: SmcFvgItem[] = [];

  const baseLastTime = baseCandles && baseCandles.length > 0
    ? baseCandles[baseCandles.length - 1].time
    : 0;
  const targetFutureTime = baseLastTime > 0
    ? baseLastTime + 10 * currentGranularity
    : 0;

  timeframes.forEach(({ tfStr, slot }) => {
    const { candles: tfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      currentGranularity,
      symbolId,
      cacheMap,
      causalMode ? { excludeUnclosedHtf: true, maxAllowedCloseTime: baseMaxCloseTime } : undefined
    );
    if (tfCandles.length < 10) return;

    const widthPct = Math.max(0.1, settings.max_width_fvg || 1.0) / 100;
    let staticRangeThreshold = 0;
    let causalRangeThresholds: Float64Array | null = null;

    if (causalMode) {
      if (settings.remove_small) {
        causalRangeThresholds = new Float64Array(tfCandles.length);
        const maxDeque: number[] = [];
        const minDeque: number[] = [];
        let maxHead = 0;
        let minHead = 0;
        for (let idx = 0; idx < tfCandles.length; idx++) {
          const winFloor = idx - 99;
          while (maxHead < maxDeque.length && maxDeque[maxHead] < winFloor) maxHead++;
          while (minHead < minDeque.length && minDeque[minHead] < winFloor) minHead++;
          const hi = tfCandles[idx].high;
          const lo = tfCandles[idx].low;
          while (maxDeque.length > maxHead && tfCandles[maxDeque[maxDeque.length - 1]].high <= hi) {
            maxDeque.pop();
          }
          maxDeque.push(idx);
          while (minDeque.length > minHead && tfCandles[minDeque[minDeque.length - 1]].low >= lo) {
            minDeque.pop();
          }
          minDeque.push(idx);
          const rollingHi = tfCandles[maxDeque[maxHead]].high;
          const rollingLo = tfCandles[minDeque[minHead]].low;
          causalRangeThresholds[idx] = Math.max(0, rollingHi - rollingLo) * widthPct;
        }
      }
    } else {
      let highest = -Infinity;
      let lowest = Infinity;
      const sliceStart = Math.max(0, tfCandles.length - 100);
      for (let k = sliceStart; k < tfCandles.length; k++) {
        const c = tfCandles[k];
        if (c.high > highest) highest = c.high;
        if (c.low < lowest) lowest = c.low;
      }
      if (highest === -Infinity) highest = 100;
      if (lowest === Infinity) lowest = 0;
      staticRangeThreshold = (highest - lowest) * widthPct;
    }

    const filtMode = (settings.mittigation_filt_fvg || 'Wicks').trim().toLowerCase();

    for (let i = 2; i < tfCandles.length; i++) {
      const c1 = tfCandles[i - 2];
      const c2 = tfCandles[i - 1];
      const c3 = tfCandles[i];
      const fvgCompleteTime = c3.time + (tfSeconds > 0 ? tfSeconds : currentGranularity);
      const barRangeThreshold = causalRangeThresholds ? causalRangeThresholds[i] : staticRangeThreshold;

      // Bullish FVG (BISI): c3.low > c1.high
      if (c3.low > c1.high) {
        const gapSize = c3.low - c1.high;
        if (!settings.remove_small || gapSize >= barRangeThreshold) {
          const upper = c3.low;
          const lower = c1.high;
          const mid = lower + (upper - lower) / 2;

          if (causalMode) {
            bullishGaps.push({
              id: `fvg_bull_${tfLabel}_${c2.time}`,
              type: 'bullish',
              top: upper,
              bottom: lower,
              mid,
              startTime: c2.time,
              endTime: targetFutureTime || (tfCandles[tfCandles.length - 1].time + 10 * currentGranularity),
              timeframeStr: tfLabel,
              tfSlot: slot,
              volume: 100,
              percentage: 65,
              mitigated: false,
              mitigatedPrice: upper,
              confirmedTime: fvgCompleteTime,
            });
          } else {

          let isMitigated = false;
          let mitPrice = upper;
          let mitTime = 0;

          // 1. Primary check: scan actual chart base candles to detect precise bar-level mitigation
          if (baseCandles && baseCandles.length > 0) {
            const minCheckTime = Math.max(fvgCompleteTime, c3.time);
            const startBIdx = findFirstCandleIndexAtOrAfter(baseCandles, minCheckTime);
            for (let bIdx = startBIdx; bIdx < baseCandles.length; bIdx++) {
              const b = baseCandles[bIdx];
              if (filtMode === 'touch' && b.low <= upper) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.low;
                break;
              } else if ((filtMode === 'wicks' || filtMode === 'wick') && (b.low <= lower || b.close <= lower)) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.low;
                break;
              } else if (filtMode === 'close' && b.close <= lower) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.close;
                break;
              } else if (filtMode === 'average' && b.low <= mid) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.low;
                break;
              }
            }
          }

          // 2. Secondary check: scan all subsequent tfCandles across full dataset (no 250-bar limit)
          if (!isMitigated) {
            for (let j = i + 1; j < tfCandles.length; j++) {
              const next = tfCandles[j];
              if (filtMode === 'touch' && next.low <= upper) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.low;
                break;
              } else if ((filtMode === 'wicks' || filtMode === 'wick') && (next.low <= lower || next.close <= lower)) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.low;
                break;
              } else if (filtMode === 'close' && next.close <= lower) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.close;
                break;
              } else if (filtMode === 'average' && next.low <= mid) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.low;
                break;
              }
            }
          }

          if (!isMitigated || settings.show_mitigated_fvg) {
            const finalEndTime = isMitigated && mitTime > 0
              ? mitTime
              : (targetFutureTime || (tfCandles[tfCandles.length - 1].time + 10 * currentGranularity));

            bullishGaps.push({
              id: `fvg_bull_${tfLabel}_${c2.time}`,
              type: 'bullish',
              top: upper,
              bottom: lower,
              mid,
              startTime: c2.time,
              endTime: finalEndTime,
              timeframeStr: tfLabel,
              tfSlot: slot,
              volume: 100,
              percentage: 65,
              mitigated: isMitigated,
              mitigatedPrice: mitPrice,
              confirmedTime: fvgCompleteTime,
            });
          }
          }
        }
      }

      // Bearish FVG (SIBI): c1.low > c3.high
      if (c1.low > c3.high) {
        const gapSize = c1.low - c3.high;
        if (!settings.remove_small || gapSize >= barRangeThreshold) {
          const upper = c1.low;
          const lower = c3.high;
          const mid = lower + (upper - lower) / 2;

          if (causalMode) {
            bearishGaps.push({
              id: `fvg_bear_${tfLabel}_${c2.time}`,
              type: 'bearish',
              top: upper,
              bottom: lower,
              mid,
              startTime: c2.time,
              endTime: targetFutureTime || (tfCandles[tfCandles.length - 1].time + 10 * currentGranularity),
              timeframeStr: tfLabel,
              tfSlot: slot,
              volume: 100,
              percentage: 65,
              mitigated: false,
              mitigatedPrice: lower,
              confirmedTime: fvgCompleteTime,
            });
          } else {

          let isMitigated = false;
          let mitPrice = lower;
          let mitTime = 0;

          // 1. Primary check: scan actual chart base candles to detect precise bar-level mitigation
          if (baseCandles && baseCandles.length > 0) {
            const minCheckTime = Math.max(fvgCompleteTime, c3.time);
            const startBIdx = findFirstCandleIndexAtOrAfter(baseCandles, minCheckTime);
            for (let bIdx = startBIdx; bIdx < baseCandles.length; bIdx++) {
              const b = baseCandles[bIdx];
              if (filtMode === 'touch' && b.high >= lower) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.high;
                break;
              } else if ((filtMode === 'wicks' || filtMode === 'wick') && (b.high >= upper || b.close >= upper)) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.high;
                break;
              } else if (filtMode === 'close' && b.close >= upper) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.close;
                break;
              } else if (filtMode === 'average' && b.high >= mid) {
                isMitigated = true;
                mitTime = b.time;
                mitPrice = b.high;
                break;
              }
            }
          }

          // 2. Secondary check: scan all subsequent tfCandles across full dataset (no 250-bar limit)
          if (!isMitigated) {
            for (let j = i + 1; j < tfCandles.length; j++) {
              const next = tfCandles[j];
              if (filtMode === 'touch' && next.high >= lower) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.high;
                break;
              } else if ((filtMode === 'wicks' || filtMode === 'wick') && (next.high >= upper || next.close >= upper)) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.high;
                break;
              } else if (filtMode === 'close' && next.close >= upper) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.close;
                break;
              } else if (filtMode === 'average' && next.high >= mid) {
                isMitigated = true;
                mitTime = next.time;
                mitPrice = next.high;
                break;
              }
            }
          }

          if (!isMitigated || settings.show_mitigated_fvg) {
            const finalEndTime = isMitigated && mitTime > 0
              ? mitTime
              : (targetFutureTime || (tfCandles[tfCandles.length - 1].time + 10 * currentGranularity));

            bearishGaps.push({
              id: `fvg_bear_${tfLabel}_${c2.time}`,
              type: 'bearish',
              top: upper,
              bottom: lower,
              mid,
              startTime: c2.time,
              endTime: finalEndTime,
              timeframeStr: tfLabel,
              tfSlot: slot,
              volume: 100,
              percentage: 65,
              mitigated: isMitigated,
              mitigatedPrice: mitPrice,
              confirmedTime: fvgCompleteTime,
            });
          }
          }
        }
      }
    }
  });

  if (causalMode) {
    return [...bullishGaps, ...bearishGaps];
  }

  // Combine overlapping FVGs if combineFVG enabled (default true)
  const combineFvgList = (list: SmcFvgItem[]): SmcFvgItem[] => {
    if (!settings.combineFVG || list.length <= 1) return list;
    const result: SmcFvgItem[] = [];
    const visited = new Set<number>();

    for (let i = 0; i < list.length; i++) {
      if (visited.has(i)) continue;
      let merged = { ...list[i] };

      for (let j = i + 1; j < list.length; j++) {
        if (visited.has(j)) continue;
        const other = list[j];
        if (merged.type !== other.type) continue;

        // Check vertical price overlap
        const overlapTop = Math.min(merged.top, other.top);
        const overlapBottom = Math.max(merged.bottom, other.bottom);

        if (overlapTop >= overlapBottom) {
          visited.add(j);
          merged.top = Math.max(merged.top, other.top);
          merged.bottom = Math.min(merged.bottom, other.bottom);
          merged.mid = merged.bottom + (merged.top - merged.bottom) / 2;
          merged.startTime = Math.min(merged.startTime, other.startTime);
          merged.endTime = Math.max(merged.endTime, other.endTime);
          merged.confirmedTime = Math.max(merged.confirmedTime ?? 0, other.confirmedTime ?? 0);
          merged.mitigated = merged.mitigated && other.mitigated;
          if (!merged.timeframeStr.includes(other.timeframeStr)) {
            merged.timeframeStr = `${merged.timeframeStr} & ${other.timeframeStr}`;
          }
        }
      }
      result.push(merged);
    }
    return result;
  };

  const combinedBullishGaps = combineFvgList(bullishGaps);
  const combinedBearishGaps = combineFvgList(bearishGaps);

  const filterFvgByTf = (gaps: SmcFvgItem[], limit: number) => {
    const groupMap = new Map<string, SmcFvgItem[]>();
    for (const item of gaps) {
      const key = item.timeframeStr || `slot_${item.tfSlot ?? 0}`;
      const arr = groupMap.get(key);
      if (arr) arr.push(item);
      else groupMap.set(key, [item]);
    }
    const out: SmcFvgItem[] = [];
    groupMap.forEach((groupItems) => {
      if (settings.show_mitigated_fvg) {
        out.push(...groupItems);
      } else {
        out.push(...groupItems.slice(-limit));
      }
    });
    return out;
  };

  return [
    ...filterFvgByTf(combinedBullishGaps, maxBull),
    ...filterFvgByTf(combinedBearishGaps, maxBear),
  ];
}

/**
 * 4. TRENDLINES (WITH ANGLES & PARALLEL CHANNEL - DUO MULTI-TIMEFRAME)
 */
function calculateTrendlinesForTf(
  candles: Candle[],
  settings: SmcMtfSettings,
  tfStr: string,
  tfSlot: 1 | 2,
  currentGranularity?: number,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcTrendlineItem[] {
  const { candles: targetCandles, label: tfLabel } = getCandlesForTimeframe(
    candles,
    tfStr,
    currentGranularity || 60,
    symbolId,
    cacheMap
  );

  if (!targetCandles || targetCandles.length < 6) return [];

  const len =
    settings.lengthOptionTL === 'SHORT'
      ? 15
      : settings.lengthOptionTL === 'MID'
      ? 35
      : settings.lengthOptionTL === 'LONG'
      ? 60
      : Math.max(3, settings.lengthCustomTL || 5);

  const maxBull = Math.max(1, settings.maxBullishCountTL ?? 1);
  const maxBear = Math.max(1, settings.maxBearishCountTL ?? 1);

  let highest = -Infinity;
  let lowest = Infinity;
  for (let i = 0; i < targetCandles.length; i++) {
    const c = targetCandles[i];
    if (c.high > highest) highest = c.high;
    if (c.low < lowest) lowest = c.low;
  }
  if (highest === -Infinity) highest = 100;
  if (lowest === Infinity) lowest = 0;
  const yAxis = highest - lowest || 1;
  const bars = Math.min(500, targetCandles.length);
  const height = bars;

  const result: SmcTrendlineItem[] = [];

  // Find pivot highs and lows
  const phs: Array<{ idx: number; price: number; time: number }> = [];
  const pls: Array<{ idx: number; price: number; time: number }> = [];

  const searchLen = Math.max(2, Math.min(len, Math.max(2, Math.floor(targetCandles.length / 5))));
  for (let i = searchLen; i < targetCandles.length - searchLen; i++) {
    let isH = true;
    let isL = true;
    for (let k = 1; k <= searchLen; k++) {
      if (targetCandles[i - k].high >= targetCandles[i].high || targetCandles[i + k].high > targetCandles[i].high) isH = false;
      if (targetCandles[i - k].low <= targetCandles[i].low || targetCandles[i + k].low < targetCandles[i].low) isL = false;
    }
    if (isH) phs.push({ idx: i, price: targetCandles[i].high, time: targetCandles[i].time });
    if (isL) pls.push({ idx: i, price: targetCandles[i].low, time: targetCandles[i].time });
  }

  // Fallback to local extremes if not enough pivots found on HTF
  if (phs.length < 2 && targetCandles.length >= 6) {
    for (let i = 1; i < targetCandles.length - 1; i++) {
      if (targetCandles[i].high > targetCandles[i - 1].high && targetCandles[i].high >= targetCandles[i + 1].high) {
        if (!phs.some((p) => p.idx === i)) {
          phs.push({ idx: i, price: targetCandles[i].high, time: targetCandles[i].time });
        }
      }
    }
    phs.sort((a, b) => a.idx - b.idx);
  }
  if (pls.length < 2 && targetCandles.length >= 6) {
    for (let i = 1; i < targetCandles.length - 1; i++) {
      if (targetCandles[i].low < targetCandles[i - 1].low && targetCandles[i].low <= targetCandles[i + 1].low) {
        if (!pls.some((p) => p.idx === i)) {
          pls.push({ idx: i, price: targetCandles[i].low, time: targetCandles[i].time });
        }
      }
    }
    pls.sort((a, b) => a.idx - b.idx);
  }

  const gran = targetCandles[1]?.time - targetCandles[0]?.time || (currentGranularity || 60);
  const minPriceBound = lowest - yAxis * 0.15;
  const maxPriceBound = highest + yAxis * 0.15;

  // Downtrendlines (Bearish)
  if (phs.length >= 2) {
    for (let i = phs.length - 1; i >= 1; i--) {
      const p1 = phs[i - 1];
      const p2 = phs[i];
      if (p2.price < p1.price && p2.idx > p1.idx) {
        const diffX = p2.idx - p1.idx;
        const diffY = p1.price - p2.price;
        const diffY_to_Yaxis = yAxis / Math.abs(diffY || 0.0001);
        const normSlope = height / diffY_to_Yaxis / Math.max(1, diffX);
        const angle = Math.round((Math.atan(normSlope) * 180) / Math.PI);

        if (
          !settings.useAngleFilterTL ||
          (Math.abs(angle) >= settings.anglATL && Math.abs(angle) <= settings.anglBTL)
        ) {
          const slope = diffY / diffX;
          let termTime = targetCandles[targetCandles.length - 1].time + 10 * gran;
          let termPrice = p1.price + slope * (targetCandles.length - 1 + 10 - p1.idx);

          for (let k = p2.idx + 1; k < targetCandles.length; k++) {
            const linePriceAtK = p1.price + slope * (k - p1.idx);
            if (targetCandles[k].close > linePriceAtK) {
              termTime = targetCandles[k].time;
              termPrice = linePriceAtK;
              break;
            }
          }

          termPrice = Math.max(minPriceBound, Math.min(maxPriceBound, termPrice));

          result.push({
            id: `tl_bear_${tfLabel}_${tfSlot}_${p1.time}_${p2.time}`,
            type: 'bearish',
            x1: p1.time,
            y1: p1.price,
            x2: termTime,
            y2: termPrice,
            angle: Math.abs(angle),
            timeframeStr: tfLabel,
            tfSlot,
            parallelOffsetPercent: settings.percent_from_first_line || 0.1,
            hasParallelLine: true,
          });
          if (result.filter((t) => t.type === 'bearish').length >= maxBear) break;
        }
      }
    }
  }

  // Uptrendlines (Bullish)
  if (pls.length >= 2) {
    for (let i = pls.length - 1; i >= 1; i--) {
      const p1 = pls[i - 1];
      const p2 = pls[i];
      if (p2.price > p1.price && p2.idx > p1.idx) {
        const diffX = p2.idx - p1.idx;
        const diffY = p2.price - p1.price;
        const diffY_to_Yaxis = yAxis / Math.abs(diffY || 0.0001);
        const normSlope = height / diffY_to_Yaxis / Math.max(1, diffX);
        const angle = Math.round((Math.atan(normSlope) * 180) / Math.PI);

        if (
          !settings.useAngleFilterTL ||
          (Math.abs(angle) >= settings.anglATL && Math.abs(angle) <= settings.anglBTL)
        ) {
          const slope = diffY / diffX;
          let termTime = targetCandles[targetCandles.length - 1].time + 10 * gran;
          let termPrice = p1.price + slope * (targetCandles.length - 1 + 10 - p1.idx);

          for (let k = p2.idx + 1; k < targetCandles.length; k++) {
            const linePriceAtK = p1.price + slope * (k - p1.idx);
            if (targetCandles[k].close < linePriceAtK) {
              termTime = targetCandles[k].time;
              termPrice = linePriceAtK;
              break;
            }
          }

          termPrice = Math.max(minPriceBound, Math.min(maxPriceBound, termPrice));

          result.push({
            id: `tl_bull_${tfLabel}_${tfSlot}_${p1.time}_${p2.time}`,
            type: 'bullish',
            x1: p1.time,
            y1: p1.price,
            x2: termTime,
            y2: termPrice,
            angle: Math.abs(angle),
            timeframeStr: tfLabel,
            tfSlot,
            parallelOffsetPercent: settings.percent_from_first_line || 0.1,
            hasParallelLine: true,
          });
          if (result.filter((t) => t.type === 'bullish').length >= maxBull) break;
        }
      }
    }
  }

  return result;
}

function calculateTrendlines(
  candles: Candle[],
  settings: SmcMtfSettings,
  currentGranularity?: number,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcTrendlineItem[] {
  if (!settings.showTrendlines) return [];
  if (!candles || candles.length < 6) return [];

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'tl');
  if (timeframes.length === 0) return [];

  const allLines: SmcTrendlineItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {
    const tfLines = calculateTrendlinesForTf(
      candles,
      settings,
      tfStr,
      slot,
      currentGranularity,
      symbolId,
      cacheMap
    );
    allLines.push(...tfLines);
  });

  let processedResult = allLines;
  if (settings.combineTrendlines && allLines.length > 1) {
    const combinedTL: SmcTrendlineItem[] = [];
    const visited = new Set<number>();
    for (let i = 0; i < allLines.length; i++) {
      if (visited.has(i)) continue;
      let cur = { ...allLines[i] };
      for (let j = i + 1; j < allLines.length; j++) {
        if (visited.has(j)) continue;
        const other = allLines[j];
        if (cur.type !== other.type) continue;
        if (cur.timeframeStr !== other.timeframeStr) continue; // Keep distinct timeframes separate!
        const angleDiff = Math.abs(cur.angle - other.angle);
        const priceDiff = Math.abs(cur.y1 - other.y1) / Math.max(cur.y1, other.y1, 0.0001);
        if (angleDiff <= 3 && priceDiff < 0.008) {
          visited.add(j);
          cur.x1 = Math.min(cur.x1, other.x1);
          cur.x2 = Math.max(cur.x2, other.x2);
        }
      }
      combinedTL.push(cur);
    }
    processedResult = combinedTL;
  }

  const maxBull = Math.max(1, settings.maxBullishCountTL ?? 1);
  const maxBear = Math.max(1, settings.maxBearishCountTL ?? 1);
  const finalBulls = processedResult.filter((t) => t.type === 'bullish').slice(-maxBull * 2);
  const finalBears = processedResult.filter((t) => t.type === 'bearish').slice(-maxBear * 2);
  return [...finalBulls, ...finalBears];
}

/**
 * 5. MARKET STRUCTURE (BOS, CHOCH, SWINGS & CANDLE COLORING)
 * Institutional Smart Money Concepts (SMC) Architecture:
 * - Alternating fractal swings (Zero lookahead / Non-repainting)
 * - Causal sequence: BOS (Trend continuation) vs CHoCH (Trend reversal)
 * - Single-break anchoring: lines link the verified swing to its breakout candle
 */
export interface SmcSwingNode {
  index: number;
  time: number;
  price: number;
  broken: boolean;
}

export function detectFractalSwings(candles: Candle[], length: number) {
  const highs: SmcSwingNode[] = [];
  const lows: SmcSwingNode[] = [];

  for (let i = length; i < candles.length - length; i++) {
    let isH = true;
    let isL = true;
    const c = candles[i];

    for (let k = 1; k <= length; k++) {
      if (isH && (candles[i - k].high >= c.high || candles[i + k].high > c.high)) isH = false;
      if (isL && (candles[i - k].low <= c.low || candles[i + k].low < c.low)) isL = false;
      if (!isH && !isL) break;
    }

    if (isH) highs.push({ index: i, time: c.time, price: c.high, broken: false });
    if (isL) lows.push({ index: i, time: c.time, price: c.low, broken: false });
  }

  return { highs, lows };
}

function computeSwingZigZagAndTrend(
  candles: Candle[],
  length: number,
  lastBarIsForming: boolean = false
): {
  trends: Record<number, 'bullish' | 'bearish' | 'neutral'>;
  lastDirection: 'bullish' | 'bearish' | 'neutral';
  zigzag: Array<{ type: 'H' | 'L'; node: SmcSwingNode }>;
} {
  const trends: Record<number, 'bullish' | 'bearish' | 'neutral'> = {};

  if (!candles || candles.length < length * 2 + 4) {
    return { trends, lastDirection: 'neutral', zigzag: [] };
  }

  const { highs, lows } = detectFractalSwings(candles, length);

  // Combine chronologically
  const rawEvents: Array<{ type: 'H' | 'L'; node: SmcSwingNode }> = [];
  for (const h of highs) rawEvents.push({ type: 'H', node: h });
  for (const l of lows) rawEvents.push({ type: 'L', node: l });
  rawEvents.sort((a, b) => a.node.index - b.node.index);

  // Form strict alternating zigzag:
  // Consecutive Highs: preserve highest high
  // Consecutive Lows: preserve lowest low
  const zigzag: Array<{ type: 'H' | 'L'; node: SmcSwingNode }> = [];
  for (const ev of rawEvents) {
    if (zigzag.length === 0) {
      zigzag.push({ type: ev.type, node: { ...ev.node } });
    } else {
      const prev = zigzag[zigzag.length - 1];
      if (prev.type === ev.type) {
        if (ev.type === 'H') {
          if (ev.node.price > prev.node.price) {
            zigzag[zigzag.length - 1] = { type: ev.type, node: { ...ev.node } };
          }
        } else {
          if (ev.node.price < prev.node.price) {
            zigzag[zigzag.length - 1] = { type: ev.type, node: { ...ev.node } };
          }
        }
      } else {
        zigzag.push({ type: ev.type, node: { ...ev.node } });
      }
    }
  }

  // Causal swing breakout impulse tracking for Fibonacci OTE dealing range direction
  let trend: 1 | -1 | 0 = 0;
  let lastDirection: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  let activeHigh: SmcSwingNode | null = null;
  let activeLow: SmcSwingNode | null = null;
  let lastActivatedType: 'H' | 'L' | null = null;
  let lastHighBreakIdx = -1;
  let lastLowBreakIdx = -1;
  let evIdx = 0;

  let pendingHigh: { index: number; time: number; price: number } | null = null;
  let pendingLow: { index: number; time: number; price: number } | null = null;
  const minPendingAge = Math.max(2, Math.min(2, length));

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const isUnclosedFormingBar = lastBarIsForming && i === candles.length - 1;

    while (evIdx < rawEvents.length && rawEvents[evIdx].node.index + length <= i) {
      const ev = rawEvents[evIdx];
      if (ev.type === 'H') {
        const shouldActivate =
          !activeHigh ||
          activeHigh.broken ||
          lastActivatedType === 'L' ||
          ev.node.price > activeHigh.price;
        if (shouldActivate && ev.node.index >= lastHighBreakIdx) {
          activeHigh = { ...ev.node, broken: false };
          pendingHigh = null;
          lastActivatedType = 'H';
        }
      } else {
        const shouldActivate =
          !activeLow ||
          activeLow.broken ||
          lastActivatedType === 'H' ||
          ev.node.price < activeLow.price;
        if (shouldActivate && ev.node.index >= lastLowBreakIdx) {
          activeLow = { ...ev.node, broken: false };
          pendingLow = null;
          lastActivatedType = 'L';
        }
      }
      evIdx++;
    }

    const hasCleanActiveHigh = Boolean(activeHigh && !activeHigh.broken);
    const hasCleanActiveLow = Boolean(activeLow && !activeLow.broken);

    const activeHighBrokenNow = Boolean(
      !isUnclosedFormingBar &&
      activeHigh && !activeHigh.broken && c.close > activeHigh.price && i > activeHigh.index
    );
    const activeLowBrokenNow = Boolean(
      !isUnclosedFormingBar &&
      activeLow && !activeLow.broken && c.close < activeLow.price && i > activeLow.index
    );

    const pendingHighBrokenNow = Boolean(
      !isUnclosedFormingBar &&
      !hasCleanActiveHigh &&
      pendingHigh &&
      i - pendingHigh.index >= minPendingAge &&
      c.close > pendingHigh.price
    );
    const pendingLowBrokenNow = Boolean(
      !isUnclosedFormingBar &&
      !hasCleanActiveLow &&
      pendingLow &&
      i - pendingLow.index >= minPendingAge &&
      c.close < pendingLow.price
    );

    const processHighBreak = () => {
      if (activeHighBrokenNow && activeHigh) {
        activeHigh.broken = true;
        lastHighBreakIdx = i;
        pendingHigh = null;
        lastDirection = 'bullish';
        return true;
      }
      if (pendingHighBrokenNow && pendingHigh) {
        lastHighBreakIdx = i;
        pendingHigh = null;
        lastDirection = 'bullish';
        return true;
      }
      return false;
    };

    const processLowBreak = () => {
      if (activeLowBrokenNow && activeLow) {
        activeLow.broken = true;
        lastLowBreakIdx = i;
        pendingLow = null;
        lastDirection = 'bearish';
        return true;
      }
      if (pendingLowBrokenNow && pendingLow) {
        lastLowBreakIdx = i;
        pendingLow = null;
        lastDirection = 'bearish';
        return true;
      }
      return false;
    };

    if (trend >= 0) {
      if (processHighBreak()) trend = 1;
      if (processLowBreak()) trend = -1;
    } else {
      if (processLowBreak()) trend = -1;
      if (processHighBreak()) trend = 1;
    }

    if (!hasCleanActiveHigh && !isUnclosedFormingBar) {
      if (!pendingHigh) {
        pendingHigh = { index: i, time: c.time, price: c.high };
      } else if (i - pendingHigh.index < minPendingAge && c.high > pendingHigh.price) {
        pendingHigh = { index: i, time: c.time, price: c.high };
      }
    } else if (hasCleanActiveHigh) {
      pendingHigh = null;
    }

    if (!hasCleanActiveLow && !isUnclosedFormingBar) {
      if (!pendingLow) {
        pendingLow = { index: i, time: c.time, price: c.low };
      } else if (i - pendingLow.index < minPendingAge && c.low < pendingLow.price) {
        pendingLow = { index: i, time: c.time, price: c.low };
      }
    } else if (hasCleanActiveLow) {
      pendingLow = null;
    }

    trends[c.time] = trend === 1 ? 'bullish' : trend === -1 ? 'bearish' : 'neutral';
  }

  return { trends, lastDirection, zigzag };
}

/**
 * 6. FIBONACCI ICT OTE ENGINE (MTF)
 * Institutional Smart Money Concepts Architecture:
 * - In a BEARISH impulse: Dealing Range is from Dealing High to Dealing Low.
 *   Retracement measures the recovery UP into the PREMIUM zone (above 0.50):
 *   fib0 = Swing Low (origin of bounce), fib50 = Equilibrium,
 *   fib618/705/786 = Institutional Short OTE in Premium, fib100 = Swing High.
 * - In a BULLISH impulse: Dealing Range is from Dealing Low to Dealing High.
 *   Retracement measures the dip DOWN into the DISCOUNT zone (below 0.50):
 *   fib0 = Swing High (origin of pullback), fib50 = Equilibrium,
 *   fib618/705/786 = Institutional Long OTE in Discount, fib100 = Swing Low.
 */
function calculateFibonacciOte(
  baseCandles: Candle[],
  currentGranularity: number,
  tfInput: string,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcFibonacciState | null {
  if (!baseCandles || baseCandles.length < 15) return null;

  const { candles: tfCandles, label: tfLabel } = getCandlesForTimeframe(
    baseCandles,
    tfInput || '15',
    currentGranularity,
    symbolId,
    cacheMap
  );
  if (!tfCandles || tfCandles.length < 15) return null;

  const swingLen = Math.max(3, Math.min(settings.swingLenInput || 5, 10));
  const atrs = computeAtr(tfCandles, 14);
  const lastAtr = atrs[atrs.length - 1] || tfCandles[tfCandles.length - 1].close * 0.003;
  const atrMin = settings.atrFilterInput ? lastAtr * (settings.atrMultInput || 0.5) : 0;

  // 1. Calculate Swing Zigzag & impulse trend on this timeframe
  const swingData = computeSwingZigZagAndTrend(tfCandles, swingLen);

  // 2. Identify prevailing impulse direction
  let structuralTrend: 'bullish' | 'bearish' | 'neutral' = swingData.lastDirection;
  if (structuralTrend === 'neutral') {
    const lastCandle = tfCandles[tfCandles.length - 1];
    if (swingData.trends[lastCandle.time] && swingData.trends[lastCandle.time] !== 'neutral') {
      structuralTrend = swingData.trends[lastCandle.time];
    }
  }

  // 3. Extract Dealing High and Dealing Low from Zigzag and recent price action (no blind spots!)
  const zigzag = swingData.zigzag;
  let swH: number | null = null;
  let swHTime: number = 0;
  let swHIndex: number = 0;
  let swL: number | null = null;
  let swLTime: number = 0;
  let swLIndex: number = 0;

  const recentHighs = zigzag.filter((z) => z.type === 'H');
  const recentLows = zigzag.filter((z) => z.type === 'L');

  if (structuralTrend === 'bearish') {
    // BEARISH MARKET STRUCTURE:
    // Impulse leg dropped from Dealing High (LH) to Dealing Low (LL).
    // Dealing High: latest verified swing high
    if (recentHighs.length > 0) {
      const lastH = recentHighs[recentHighs.length - 1];
      swH = lastH.node.price;
      swHTime = lastH.node.time;
      swHIndex = lastH.node.index;

      // Also ensure we capture the highest peak of this bearish wave if close in time
      for (let i = recentHighs.length - 2; i >= Math.max(0, recentHighs.length - 3); i--) {
        const hNode = recentHighs[i];
        if (hNode.node.price > swH && swHIndex - hNode.node.index <= 25) {
          swH = hNode.node.price;
          swHTime = hNode.node.time;
          swHIndex = hNode.node.index;
        }
      }
    }

    // Dealing Low: the absolute lowest price achieved SINCE Dealing High up to the latest candle
    let minLow = Infinity;
    let minLowTime = tfCandles[tfCandles.length - 1].time;
    let minLowIdx = tfCandles.length - 1;

    const startScan = swHIndex > 0 ? swHIndex : Math.max(0, tfCandles.length - 40);
    for (let k = startScan; k < tfCandles.length; k++) {
      if (tfCandles[k].low < minLow) {
        minLow = tfCandles[k].low;
        minLowTime = tfCandles[k].time;
        minLowIdx = k;
      }
    }

    if (minLow !== Infinity) {
      swL = minLow;
      swLTime = minLowTime;
      swLIndex = minLowIdx;
    }
  } else if (structuralTrend === 'bullish') {
    // BULLISH MARKET STRUCTURE:
    // Impulse leg rallied from Dealing Low (HL) to Dealing High (HH).
    // Dealing Low: latest verified swing low
    if (recentLows.length > 0) {
      const lastL = recentLows[recentLows.length - 1];
      swL = lastL.node.price;
      swLTime = lastL.node.time;
      swLIndex = lastL.node.index;

      // Also ensure we capture the lowest base of this bullish wave if close in time
      for (let i = recentLows.length - 2; i >= Math.max(0, recentLows.length - 3); i--) {
        const lNode = recentLows[i];
        if (lNode.node.price < swL && swLIndex - lNode.node.index <= 25) {
          swL = lNode.node.price;
          swLTime = lNode.node.time;
          swLIndex = lNode.node.index;
        }
      }
    }

    // Dealing High: the absolute highest price achieved SINCE Dealing Low up to the latest candle
    let maxHigh = -Infinity;
    let maxHighTime = tfCandles[tfCandles.length - 1].time;
    let maxHighIdx = tfCandles.length - 1;

    const startScan = swLIndex > 0 ? swLIndex : Math.max(0, tfCandles.length - 40);
    for (let k = startScan; k < tfCandles.length; k++) {
      if (tfCandles[k].high > maxHigh) {
        maxHigh = tfCandles[k].high;
        maxHighTime = tfCandles[k].time;
        maxHighIdx = k;
      }
    }

    if (maxHigh !== -Infinity) {
      swH = maxHigh;
      swHTime = maxHighTime;
      swHIndex = maxHighIdx;
    }
  }

  // Fallback if swings not found or invalid
  if (swH === null || swL === null || swH <= swL || (atrMin > 0 && swH - swL < atrMin * 0.5)) {
    const windowBars = Math.min(60, tfCandles.length);
    const recent = tfCandles.slice(-windowBars);
    let bestH = -Infinity;
    let bestL = Infinity;
    let bestHT = recent[0].time;
    let bestLT = recent[0].time;
    for (const c of recent) {
      if (c.high > bestH) {
        bestH = c.high;
        bestHT = c.time;
      }
      if (c.low < bestL) {
        bestL = c.low;
        bestLT = c.time;
      }
    }
    swH = bestH;
    swL = bestL;
    swHTime = bestHT;
    swLTime = bestLT;
  }

  // Direction resolution:
  // If structuralTrend is explicitly defined ('bearish' or 'bullish'), use it!
  // Otherwise, use chronological order: if high came before low, price expanded downwards => bearish (-1)
  let direction: 1 | -1;
  if (structuralTrend === 'bearish') {
    direction = -1;
  } else if (structuralTrend === 'bullish') {
    direction = 1;
  } else {
    direction = swHTime < swLTime ? -1 : 1;
  }

  const range = swH - swL;
  let fib0 = 0;
  let fib50 = 0;
  let fib618 = 0;
  let fib705 = 0;
  let fib786 = 0;
  let fib100 = 0;

  if (direction === 1) {
    // Bullish impulse (Swing Low -> Swing High):
    // Retracement downwards from swing high into DISCOUNT (Buy zone below 0.5)
    fib0 = swH;
    fib50 = swH - range * 0.5;
    fib618 = swH - range * 0.618;
    fib705 = swH - range * 0.705;
    fib786 = swH - range * 0.786;
    fib100 = swL;
  } else {
    // Bearish impulse (Swing High -> Swing Low):
    // Retracement upwards from swing low into PREMIUM (Sell zone above 0.5)
    fib0 = swL;
    fib50 = swL + range * 0.5;
    fib618 = swL + range * 0.618;
    fib705 = swL + range * 0.705;
    fib786 = swL + range * 0.786;
    fib100 = swH;
  }

  return {
    enabled: true,
    timeframeStr: tfLabel,
    direction,
    swingHigh: swH,
    swingLow: swL,
    swingHighTime: swHTime,
    swingLowTime: swLTime,
    fib0,
    fib50,
    fib618,
    fib705,
    fib786,
    fib100,
  };
}

/**
 * 7. SUPPORT & RESISTANCE — MALAYSIAN SNR (MSNR) PROFESIONAL INSTITUSI (DUO MULTI-TIMEFRAME)
 * - Mode MSNR (Default):
 *   * Turning point berbasis Body Candle / Line Chart (A-Shape = Resistance, V-Shape = Support)
 *   * Deteksi OC Gap (ketika Close candle pertama != Open candle pembalikan)
 *   * Mode Zona: Body-to-Wick (Key Level Zone), Body Seam, atau Garis Presisi (LineOnly)
 *   * Siklus Hidup Kausal: FRESH (belum tersentuh) -> TESTED/UNFRESH (sudah diretest wick)
 *   * Break by Body Close + Role Flip RBS (Resistance Become Support) & SBR (Support Become Resistance)
 * - Mode Pivot (Fallback Klasik): Swing Wick Pivot + ATR Box
 */
export const SR_SWING_LENGTH = 5;
const SR_ATR_LENGTH = 14;
const SR_PIVOT_ATR_LENGTH = 50;
const SR_BOX_THICKNESS_FACTOR = 10.0;
const SR_EXTEND_BARS = 50;
const SR_VOL_SMA_LENGTH = 20;
export const SR_MAX_STRIKES = 3;
const SR_DECAY_BARS = 100;

interface InternalSrZone {
  id: string;
  isSupport: boolean;
  initialIsSupport: boolean;
  topLevel: number;
  botLevel: number;
  center: number;
  linePrice: number;
  createBar: number;
  createTime: number;
  confirmIdx: number;
  confirmedTime: number;
  strikeCount: number;
  timeframeStr: string;
  tfSlot: 1 | 2;
  msnrKind: MsnrLevelKind;
  initialMsnrKind: 'A' | 'V' | 'GAP';
  status: MsnrLevelStatus;
  touchCount: number;
  firstTouchTime?: number;
  flipTime?: number;
  breakTime?: number;
  hasGap?: boolean;
  mitigated?: boolean;
}

export function calculateSupportResistanceZones(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { causalSignalMode?: boolean }
): SmcSupportResistanceZoneItem[] {
  if (!settings.showSR) return [];

  const isMsnrMode = settings.srMode !== 'pivot';
  const srPivotLen = Math.max(
    2,
    Math.min(50, Math.round(settings.srPivotLength ?? (isMsnrMode ? SR_SWING_LENGTH : 10)))
  );
  const leftLen = srPivotLen;
  const rightLen = isMsnrMode ? Math.max(2, Math.min(srPivotLen, Math.ceil(srPivotLen * 0.6))) : srPivotLen;
  const minRequiredCandles = isMsnrMode ? leftLen + rightLen + 4 : srPivotLen * 2 + 5;

  if (!baseCandles || baseCandles.length < minRequiredCandles) {
    return [];
  }

  const causalMode = Boolean(options?.causalSignalMode);
  const baseMaxCloseTime =
    baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time + Math.max(1, currentGranularity)
      : Infinity;

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'sr');
  if (timeframes.length === 0) return [];

  const maxZones = Math.max(1, Math.min(5000, Math.round(settings.srMaxZones ?? 4)));
  const overlapAtrMul = Math.max(
    0.2,
    Math.min(5.0, Number(settings.srOverlapAtrMul ?? (isMsnrMode ? 1.2 : 4.0)))
  );
  const useVolFilter = settings.srUseVolFilter ?? !isMsnrMode;
  const useMitigation = settings.srUseMitigation !== false;
  const zoneMode = settings.srZoneMode || 'BodyToWick';
  const touchFilter = settings.srTouchFilter || 'FreshAndTested';
  const showFlipRbsSbr = settings.srShowFlipRbsSbr !== false;
  const maxFlips = Math.max(1, Math.min(3, Math.round(settings.srMaxFlips ?? 1)));
  const detectGap = settings.srDetectGap !== false;

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const baseFirstTime = baseCandles[0].time;
  const baseLastTime = baseCandles[baseCandles.length - 1].time;
  const targetFutureTime = baseLastTime + SR_EXTEND_BARS * baseGran;

  const srResultKey = `${symbolId || ''}|${baseGran}|${causalMode ? 1 : 0}|${isMsnrMode ? 1 : 0}|${srPivotLen}|${maxZones}|${overlapAtrMul}|${useVolFilter ? 1 : 0}|${useMitigation ? 1 : 0}|${zoneMode}|${touchFilter}|${showFlipRbsSbr ? 1 : 0}|${maxFlips}|${detectGap ? 1 : 0}|${settings.srCombineZones ? 1 : 0}|${timeframes.map((t) => `${t.slot}:${t.tfStr}`).join(',')}|${candleTailFingerprint(baseCandles)}`;
  const srCachedResult = srResultCache.get(srResultKey);
  if (srCachedResult) {
    return srCachedResult;
  }

  const allZones: SmcSupportResistanceZoneItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {
    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap,
      causalMode ? { excludeUnclosedHtf: true, maxAllowedCloseTime: baseMaxCloseTime } : undefined
    );

    if (!rawTfCandles || rawTfCandles.length < minRequiredCandles) return;

    const tfCandles = areCandlesAllValidOhlc(rawTfCandles)
      ? rawTfCandles
      : rawTfCandles.filter(
          (c) =>
            c &&
            Number.isFinite(c.time) &&
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close)
        );
    if (tfCandles.length < minRequiredCandles) return;

    const baseLen = baseCandles.length;
    const baseLastBar = baseCandles[baseLen - 1];
    const basePrevClosedBar = baseLen >= 2 ? baseCandles[baseLen - 2] : undefined;
    const rawLastIdx = rawTfCandles.length - 1;
    const rawPrevClosed = rawLastIdx >= 1 ? rawTfCandles[rawLastIdx - 1] : undefined;
    const srClosedCacheBucket = `${symbolId || ''}|${baseGran}|${slot}|${tfStr}|${srPivotLen}|${overlapAtrMul}|${useVolFilter ? 1 : 0}|${useMitigation ? 1 : 0}|${zoneMode}|${touchFilter}|${showFlipRbsSbr ? 1 : 0}|${maxFlips}|${detectGap ? 1 : 0}`;
    const srClosedKey =
      !causalMode && isMsnrMode && basePrevClosedBar && rawPrevClosed
        ? `${rawTfCandles.length}|${rawPrevClosed.time}|${rawPrevClosed.high}|${rawPrevClosed.low}|${rawPrevClosed.close}|${baseLen}|${baseFirstTime}|${basePrevClosedBar.time}|${basePrevClosedBar.close}`
        : '';

    if (srClosedKey) {
      const cachedSrClosed = srMsnrClosedCache.get(srClosedCacheBucket);
      if (cachedSrClosed && cachedSrClosed.closedKey === srClosedKey) {
        const evalZones: InternalSrZone[] = [];
        for (let si = 0; si < cachedSrClosed.snapshots.length; si++) {
          const snap = cachedSrClosed.snapshots[si];
          const z = snap.base;
          let status = z.status;
          let touchCount = z.touchCount;
          let firstTouchTime = z.firstTouchTime;
          if (snap.eligibleForLiveTick && status !== 'broken') {
            const touchedNow = baseLastBar.low <= z.topLevel && baseLastBar.high >= z.botLevel;
            if (touchedNow && !snap.inZone) {
              touchCount += 1;
              if (firstTouchTime === undefined) firstTouchTime = baseLastBar.time;
              status = 'tested';
            }
          }
          if (status === 'broken' && useMitigation && touchFilter !== 'All') continue;
          if (touchFilter === 'FreshOnly' && status !== 'fresh') continue;
          if (touchFilter === 'FreshAndTested' && status === 'broken') continue;
          if (
            status !== z.status ||
            touchCount !== z.touchCount ||
            firstTouchTime !== z.firstTouchTime
          ) {
            evalZones.push({ ...z, status, touchCount, firstTouchTime });
          } else {
            evalZones.push(z);
          }
        }
        const minSpacing = cachedSrClosed.latestAtr * overlapAtrMul;
        const selectSide = (sideList: InternalSrZone[]): InternalSrZone[] => {
          const rankActive = (s: MsnrLevelStatus) => (s === 'broken' ? 1 : 2);
          const prioritized = [...sideList].sort((a, b) => {
            const srDiff = rankActive(b.status) - rankActive(a.status);
            if (srDiff !== 0) return srDiff;
            return b.createTime - a.createTime;
          });
          const selected: InternalSrZone[] = [];
          for (const cand of prioritized) {
            if (selected.length >= maxZones) break;
            const tooClose = selected.some(
              (ex) => ex.status !== 'broken' && cand.status !== 'broken' && Math.abs(ex.linePrice - cand.linePrice) < minSpacing
            );
            if (tooClose) continue;
            selected.push(cand);
          }
          return selected.sort((a, b) => a.createTime - b.createTime);
        };
        const effectiveTfSecCached = tfSeconds > 0 ? tfSeconds : baseGran;
        const selSup = selectSide(evalZones.filter((z) => z.isSupport));
        const selRes = selectSide(evalZones.filter((z) => !z.isSupport));
        const lastIdxCached = rawTfCandles.length - 1;
        for (const z of [...selRes, ...selSup]) {
          let mappedStartTime = z.createTime;
          if (baseCandles.length > 0 && effectiveTfSecCached > baseGran) {
            const startK = findFirstCandleIndexAtOrAfter(baseCandles, z.createTime);
            const endWindow = z.createTime + effectiveTfSecCached;
            let bestDist = Infinity;
            for (let k = startK; k < baseCandles.length; k++) {
              const bc = baseCandles[k];
              if (bc.time >= endWindow) break;
              const refP = Math.max(bc.open, bc.close) * 0.5 + Math.min(bc.open, bc.close) * 0.5;
              const dist = Math.abs(refP - z.linePrice);
              if (dist < bestDist) {
                bestDist = dist;
                mappedStartTime = bc.time;
              }
            }
          }
          const ageBars = Math.max(0, lastIdxCached - z.createBar);
          allZones.push({
            id: z.id,
            isSupport: z.isSupport,
            initialIsSupport: z.initialIsSupport,
            topLevel: z.topLevel,
            botLevel: z.botLevel,
            center: z.center,
            linePrice: z.linePrice,
            startTime: mappedStartTime,
            endTime: z.status === 'broken' && z.breakTime ? z.breakTime : targetFutureTime,
            createBar: z.createBar,
            ageBars,
            decayRatio: Math.min(ageBars / SR_DECAY_BARS, 1.0),
            strikeCount: z.strikeCount,
            timeframeStr: z.timeframeStr,
            tfSlot: z.tfSlot,
            confirmedTime: z.confirmedTime,
            msnrKind: z.msnrKind,
            initialMsnrKind: z.initialMsnrKind,
            status: z.status,
            touchCount: z.touchCount,
            firstTouchTime: z.firstTouchTime,
            flipTime: z.flipTime,
            breakTime: z.breakTime,
            hasGap: z.hasGap,
          });
        }
        return;
      }
    }

    const targetAtrLen = isMsnrMode ? SR_ATR_LENGTH : SR_PIVOT_ATR_LENGTH;
    const atrLen = causalMode
      ? targetAtrLen
      : tfCandles.length >= targetAtrLen + 10
        ? targetAtrLen
        : Math.max(8, Math.floor(tfCandles.length * 0.5));
    const atrs = computeAtr(tfCandles, atrLen);

    // Causal True Range prefix sum for deterministic early-bar ATR fallback
    const cumTr = new Float64Array(tfCandles.length);
    for (let i = 0; i < tfCandles.length; i++) {
      const c = tfCandles[i];
      const tr =
        i === 0
          ? c.high - c.low
          : Math.max(
              c.high - c.low,
              Math.abs(c.high - tfCandles[i - 1].close),
              Math.abs(c.low - tfCandles[i - 1].close)
            );
      cumTr[i] = (i > 0 ? cumTr[i - 1] : 0) + Math.max(0, tr);
    }
    const getCausalSrAtr = (idx: number): number => {
      if (atrs[idx] > 0 && Number.isFinite(atrs[idx])) return atrs[idx];
      const avg = cumTr[idx] / (idx + 1);
      if (avg > 0 && Number.isFinite(avg)) return avg;
      const c = tfCandles[idx];
      return Math.max(1e-9, c ? c.close * 0.002 : 1);
    };

    // Detect meaningful multi-bar volume variance across COMPLETED bars only (so live tick +1 volume cannot flip filter mid-bar)
    let staticMinVol = Infinity;
    let staticMaxVol = -Infinity;
    let staticValidVolCount = 0;
    const closedVolLimit = Math.max(0, tfCandles.length - 1);
    const staticDistinctVols = new Set<number>();
    if (!causalMode) {
      for (let i = 0; i < closedVolLimit; i++) {
        const v = tfCandles[i].volume;
        if (typeof v === 'number' && isFinite(v) && v > 0) {
          if (v < staticMinVol) staticMinVol = v;
          if (v > staticMaxVol) staticMaxVol = v;
          staticValidVolCount++;
          if (staticDistinctVols.size < 8) {
            staticDistinctVols.add(Math.round(v * 1000) / 1000);
          }
        }
      }
    }
    const staticHasRealVolume =
      !causalMode &&
      staticValidVolCount >= SR_VOL_SMA_LENGTH &&
      staticDistinctVols.size >= 5 &&
      staticMaxVol > 1 &&
      staticMaxVol > staticMinVol;

    const causalHasRealVolAt = new Uint8Array(tfCandles.length);
    if (causalMode) {
      let runMinVol = Infinity;
      let runMaxVol = -Infinity;
      let runValidCount = 0;
      for (let i = 0; i < tfCandles.length; i++) {
        const v = tfCandles[i].volume;
        if (typeof v === 'number' && isFinite(v) && v > 0) {
          if (v < runMinVol) runMinVol = v;
          if (v > runMaxVol) runMaxVol = v;
          runValidCount++;
        }
        causalHasRealVolAt[i] =
          runValidCount >= SR_VOL_SMA_LENGTH && runMaxVol > 1 && runMaxVol > runMinVol ? 1 : 0;
      }
    }

    const cumVol = new Float64Array(tfCandles.length);
    for (let i = 0; i < tfCandles.length; i++) {
      const v = typeof tfCandles[i].volume === 'number' && isFinite(tfCandles[i].volume!) ? tfCandles[i].volume! : 0;
      cumVol[i] = (i > 0 ? cumVol[i - 1] : 0) + v;
    }

    const checkVolValid = (pivotIdx: number, pivotVol: number): boolean => {
      const hasVol = causalMode ? causalHasRealVolAt[pivotIdx] === 1 : staticHasRealVolume;
      if (!useVolFilter || !hasVol || pivotIdx < SR_VOL_SMA_LENGTH - 1) return true;
      const prevCum = pivotIdx >= SR_VOL_SMA_LENGTH ? cumVol[pivotIdx - SR_VOL_SMA_LENGTH] : 0;
      const avgVol = (cumVol[pivotIdx] - prevCum) / SR_VOL_SMA_LENGTH;
      return pivotVol > avgVol;
    };

    const lastIdx = tfCandles.length - 1;
    const effectiveTfSec = tfSeconds > 0 ? tfSeconds : baseGran;

    const mapOriginTimeToBase = (originTime: number, targetPrice: number, isSupportHint: boolean): number => {
      if (baseCandles && baseCandles.length > 0 && effectiveTfSec > baseGran) {
        const startK = findFirstCandleIndexAtOrAfter(baseCandles, originTime);
        const endWindow = originTime + effectiveTfSec;
        let bestDist = Infinity;
        let mapped = originTime;
        for (let k = startK; k < baseCandles.length; k++) {
          const bc = baseCandles[k];
          if (bc.time >= endWindow) break;
          const refP = isMsnrMode
            ? Math.max(bc.open, bc.close) * 0.5 + Math.min(bc.open, bc.close) * 0.5
            : isSupportHint
              ? bc.low
              : bc.high;
          const dist = Math.abs(refP - targetPrice);
          if (dist < bestDist) {
            bestDist = dist;
            mapped = bc.time;
          }
        }
        return mapped;
      }
      return originTime;
    };

    if (isMsnrMode) {
      // =====================================================================
      // MALAYSIAN SNR (MSNR) PROFESIONAL INSTITUSI
      // A-Shape (Resistance) & V-Shape (Support) Body Turning Points + OC Gap
      // + Fresh/Tested Lifecycle + Break by Body Close + RBS/SBR Role Flip
      // =====================================================================
      const candidates: InternalSrZone[] = [];
      const seenSeams = new Set<string>();
      const loopLimit = causalMode ? lastIdx : lastIdx - 1;

      const bodyTop = (c: Candle) => Math.max(c.open, c.close);
      const bodyBot = (c: Candle) => Math.min(c.open, c.close);

      for (let pivotIdx = leftLen; pivotIdx <= loopLimit - rightLen; pivotIdx++) {
        const pc = tfCandles[pivotIdx];
        const pivotAtr = getCausalSrAtr(pivotIdx);
        if (!Number.isFinite(pivotAtr) || pivotAtr <= 0) continue;

        const pcTop = bodyTop(pc);
        const pcBot = bodyBot(pc);

        // 1. Check Body Peak (A-Shape) & Body Valley (V-Shape) over [pivotIdx - leftLen .. pivotIdx + rightLen]
        let isBodyPeak = true;
        let hasStrictlyLowerLeft = false;
        let hasStrictlyLowerRight = false;
        let leftMinClose = Infinity;
        let rightMinClose = Infinity;

        let isBodyValley = true;
        let hasStrictlyHigherLeft = false;
        let hasStrictlyHigherRight = false;
        let leftMaxClose = -Infinity;
        let rightMaxClose = -Infinity;

        for (let k = 1; k <= leftLen; k++) {
          const lc = tfCandles[pivotIdx - k];
          const lt = bodyTop(lc);
          const lb = bodyBot(lc);
          if (lt > pcTop) isBodyPeak = false;
          if (lt < pcTop) hasStrictlyLowerLeft = true;
          if (lc.close < leftMinClose) leftMinClose = lc.close;

          if (lb < pcBot) isBodyValley = false;
          if (lb > pcBot) hasStrictlyHigherLeft = true;
          if (lc.close > leftMaxClose) leftMaxClose = lc.close;
        }

        for (let k = 1; k <= rightLen; k++) {
          const rc = tfCandles[pivotIdx + k];
          const rt = bodyTop(rc);
          const rb = bodyBot(rc);
          if (rt > pcTop) isBodyPeak = false;
          if (rt < pcTop) hasStrictlyLowerRight = true;
          if (rc.close < rightMinClose) rightMinClose = rc.close;

          if (rb < pcBot) isBodyValley = false;
          if (rb > pcBot) hasStrictlyHigherRight = true;
          if (rc.close > rightMaxClose) rightMaxClose = rc.close;
        }

        const minSwingDisp = pivotAtr * 0.15;

        // --- A-SHAPE (Resistance: Bullish close -> Bearish open/close peak) ---
        if (isBodyPeak && hasStrictlyLowerLeft && hasStrictlyLowerRight) {
          let c1Idx = -1;
          let c2Idx = -1;

          if (pc.close >= pc.open) {
            // Peak candle is bullish (or flat): look forward 1..2 bars for bearish reversal candle
            for (let step = 1; step <= 2 && pivotIdx + step <= loopLimit; step++) {
              const cand = tfCandles[pivotIdx + step];
              if (cand.close < cand.open) {
                c1Idx = pivotIdx + step - 1;
                c2Idx = pivotIdx + step;
                break;
              }
            }
          } else if (pivotIdx - 1 >= 0) {
            // Peak candle is bearish (higher open): look back 1..2 bars for bullish approach candle
            for (let step = 1; step <= 2 && pivotIdx - step >= 0; step++) {
              const cand = tfCandles[pivotIdx - step];
              if (cand.close >= cand.open) {
                c1Idx = pivotIdx - step;
                c2Idx = pivotIdx - step + 1;
                break;
              }
            }
          }

          if (c1Idx >= 0 && c2Idx > c1Idx) {
            const c1 = tfCandles[c1Idx];
            const c2 = tfCandles[c2Idx];
            const seamKey = `A_${c2.time}`;
            if (!seenSeams.has(seamKey) && checkVolValid(c2Idx, Math.max(c1.volume ?? 0, c2.volume ?? 0))) {
              const seamHigh = Math.max(c1.close, c2.open);
              const seamLow = Math.min(c1.close, c2.open);
              const linePrice = c1.close;

              if (leftMinClose <= linePrice - minSwingDisp && rightMinClose <= linePrice - minSwingDisp) {
                seenSeams.add(seamKey);
                const hasGap = detectGap && seamHigh - seamLow >= pivotAtr * 0.03;
                const rawPeakWick = Math.max(c1.high, c2.high, pc.high);
                const cappedPeakWick = Math.min(rawPeakWick, seamHigh + pivotAtr * 3.2);

                let topLevel: number;
                let botLevel: number;
                if (zoneMode === 'BodyToWick') {
                  botLevel = seamLow;
                  topLevel = Math.max(cappedPeakWick, seamHigh + pivotAtr * 0.08);
                } else if (zoneMode === 'BodySeam') {
                  const halfPad = pivotAtr * 0.12;
                  botLevel = Math.min(seamLow, linePrice - halfPad);
                  topLevel = Math.max(seamHigh, linePrice + halfPad);
                } else {
                  const halfPad = pivotAtr * 0.08;
                  botLevel = Math.min(seamLow, linePrice - halfPad);
                  topLevel = Math.max(seamHigh, linePrice + halfPad);
                }

                if (topLevel > botLevel) {
                  const confirmIdx = Math.min(
                    loopLimit,
                    Math.max(pivotIdx + rightLen, c2Idx + Math.max(1, rightLen - 1))
                  );
                  const confirmedTime = tfCandles[confirmIdx].time + effectiveTfSec;
                  const initialKind: 'A' | 'GAP' = hasGap ? 'GAP' : 'A';

                  candidates.push({
                    id: `sr_msnr_${slot}_res_${tfLabel}_${c2.time}`,
                    isSupport: false,
                    initialIsSupport: false,
                    topLevel,
                    botLevel,
                    center: linePrice,
                    linePrice,
                    createBar: c2Idx,
                    createTime: c2.time,
                    confirmIdx,
                    confirmedTime,
                    strikeCount: 0,
                    timeframeStr: tfLabel,
                    tfSlot: slot,
                    msnrKind: initialKind,
                    initialMsnrKind: initialKind,
                    status: 'fresh',
                    touchCount: 0,
                    hasGap,
                  });
                }
              }
            }
          }
        }

        // --- V-SHAPE (Support: Bearish close -> Bullish open/close valley) ---
        if (isBodyValley && hasStrictlyHigherLeft && hasStrictlyHigherRight) {
          let c1Idx = -1;
          let c2Idx = -1;

          if (pc.close <= pc.open) {
            for (let step = 1; step <= 2 && pivotIdx + step <= loopLimit; step++) {
              const cand = tfCandles[pivotIdx + step];
              if (cand.close > cand.open) {
                c1Idx = pivotIdx + step - 1;
                c2Idx = pivotIdx + step;
                break;
              }
            }
          } else if (pivotIdx - 1 >= 0) {
            for (let step = 1; step <= 2 && pivotIdx - step >= 0; step++) {
              const cand = tfCandles[pivotIdx - step];
              if (cand.close <= cand.open) {
                c1Idx = pivotIdx - step;
                c2Idx = pivotIdx - step + 1;
                break;
              }
            }
          }

          if (c1Idx >= 0 && c2Idx > c1Idx) {
            const c1 = tfCandles[c1Idx];
            const c2 = tfCandles[c2Idx];
            const seamKey = `V_${c2.time}`;
            if (!seenSeams.has(seamKey) && checkVolValid(c2Idx, Math.max(c1.volume ?? 0, c2.volume ?? 0))) {
              const seamHigh = Math.max(c1.close, c2.open);
              const seamLow = Math.min(c1.close, c2.open);
              const linePrice = c1.close;

              if (leftMaxClose >= linePrice + minSwingDisp && rightMaxClose >= linePrice + minSwingDisp) {
                seenSeams.add(seamKey);
                const hasGap = detectGap && seamHigh - seamLow >= pivotAtr * 0.03;
                const rawTroughWick = Math.min(c1.low, c2.low, pc.low);
                const cappedTroughWick = Math.max(rawTroughWick, seamLow - pivotAtr * 3.2);

                let topLevel: number;
                let botLevel: number;
                if (zoneMode === 'BodyToWick') {
                  topLevel = seamHigh;
                  botLevel = Math.min(cappedTroughWick, seamLow - pivotAtr * 0.08);
                } else if (zoneMode === 'BodySeam') {
                  const halfPad = pivotAtr * 0.12;
                  topLevel = Math.max(seamHigh, linePrice + halfPad);
                  botLevel = Math.min(seamLow, linePrice - halfPad);
                } else {
                  const halfPad = pivotAtr * 0.08;
                  topLevel = Math.max(seamHigh, linePrice + halfPad);
                  botLevel = Math.min(seamLow, linePrice - halfPad);
                }

                if (topLevel > botLevel) {
                  const confirmIdx = Math.min(
                    loopLimit,
                    Math.max(pivotIdx + rightLen, c2Idx + Math.max(1, rightLen - 1))
                  );
                  const confirmedTime = tfCandles[confirmIdx].time + effectiveTfSec;
                  const initialKind: 'V' | 'GAP' = hasGap ? 'GAP' : 'V';

                  candidates.push({
                    id: `sr_msnr_${slot}_sup_${tfLabel}_${c2.time}`,
                    isSupport: true,
                    initialIsSupport: true,
                    topLevel,
                    botLevel,
                    center: linePrice,
                    linePrice,
                    createBar: c2Idx,
                    createTime: c2.time,
                    confirmIdx,
                    confirmedTime,
                    strikeCount: 0,
                    timeframeStr: tfLabel,
                    tfSlot: slot,
                    msnrKind: initialKind,
                    initialMsnrKind: initialKind,
                    status: 'fresh',
                    touchCount: 0,
                    hasGap,
                  });
                }
              }
            }
          }
        }
      }

      if (causalMode) {
        for (const z of candidates) {
          const mappedStartTime = mapOriginTimeToBase(z.createTime, z.linePrice, z.initialIsSupport);
          const ageBars = Math.max(0, lastIdx - z.createBar);
          allZones.push({
            id: z.id,
            isSupport: z.initialIsSupport,
            initialIsSupport: z.initialIsSupport,
            topLevel: z.topLevel,
            botLevel: z.botLevel,
            center: z.center,
            linePrice: z.linePrice,
            startTime: mappedStartTime,
            endTime: targetFutureTime,
            createBar: z.createBar,
            ageBars,
            decayRatio: Math.min(ageBars / SR_DECAY_BARS, 1.0),
            strikeCount: 0,
            timeframeStr: z.timeframeStr,
            tfSlot: z.tfSlot,
            confirmedTime: z.confirmedTime,
            msnrKind: z.initialMsnrKind,
            initialMsnrKind: z.initialMsnrKind,
            status: 'fresh',
            touchCount: 0,
            hasGap: z.hasGap,
          });
        }
        return;
      }

      // Live Chart Lifecycle Scan per Candidate (Break by Close -> RBS/SBR Flip -> Fresh/Tested Touch)
      const evaluatedZones: InternalSrZone[] = [];
      const closedSnapshots: SrMsnrClosedZoneSnapshot[] = [];

      for (const z of candidates) {
        let isSupport = z.initialIsSupport;
        let msnrKind: MsnrLevelKind = z.initialMsnrKind;
        let strikeCount = 0;
        let status: MsnrLevelStatus = 'fresh';
        let touchCount = 0;
        let firstTouchTime: number | undefined;
        let flipTime: number | undefined;
        let breakTime: number | undefined;
        let activeAfterTime = z.confirmedTime;
        let inZoneBeforeLastBar = false;
        let eligibleForLiveTick = false;

        // 1. Evaluate confirmed HTF candle closes after confirmIdx for Break & Role Flip (RBS/SBR)
        for (let j = z.confirmIdx + 1; j < lastIdx; j++) {
          const bar = tfCandles[j];
          const breakUp = !isSupport && bar.close > z.topLevel;
          const breakDown = isSupport && bar.close < z.botLevel;

          if (breakUp || breakDown) {
            const flipCloseTime = bar.time + effectiveTfSec;
            if (showFlipRbsSbr && strikeCount < maxFlips) {
              strikeCount += 1;
              isSupport = breakUp;
              msnrKind = isSupport ? 'RBS' : 'SBR';
              // Rule of Re-fresh: newly flipped RBS/SBR is Fresh awaiting first retest on subsequent bars
              status = 'fresh';
              touchCount = 0;
              firstTouchTime = undefined;
              flipTime = flipCloseTime;
              activeAfterTime = flipCloseTime;
            } else {
              status = 'broken';
              breakTime = bar.time;
              break;
            }
          }
        }

        // Snapshot state before the single forming bar for incremental live-tick reuse
        let closedStatus: MsnrLevelStatus = status;
        let closedTouchCount = touchCount;
        let closedFirstTouchTime = firstTouchTime;

        // 2. Scan exact touches for Fresh vs Tested (Unfresh) status on current role
        if (status !== 'broken') {
          let inZone = false;
          const recordTouch = (t: number) => {
            if (!inZone) {
              touchCount += 1;
              if (firstTouchTime === undefined) firstTouchTime = t;
              status = 'tested';
              inZone = true;
            }
          };

          // First scan HTF candles that predate baseCandles[0]
          if (activeAfterTime < baseFirstTime) {
            for (let j = z.confirmIdx + 1; j < tfCandles.length; j++) {
              const bar = tfCandles[j];
              if (bar.time < activeAfterTime) continue;
              if (bar.time >= baseFirstTime) break;
              const touchedNow = bar.low <= z.topLevel && bar.high >= z.botLevel;
              if (touchedNow) recordTouch(bar.time);
              else inZone = false;
            }
          }

          // Then scan chart baseCandles for monotonic range retest detection (immune to live close-tick oscillation)
          const minBaseCheckTime = Math.max(activeAfterTime, baseFirstTime);
          const startBIdx = findFirstCandleIndexAtOrAfter(baseCandles, minBaseCheckTime);
          const lastBaseIdx = baseCandles.length - 1;
          for (let bIdx = startBIdx; bIdx < baseCandles.length; bIdx++) {
            if (bIdx === lastBaseIdx) {
              inZoneBeforeLastBar = inZone;
              closedStatus = status;
              closedTouchCount = touchCount;
              closedFirstTouchTime = firstTouchTime;
              eligibleForLiveTick = true;
            }
            const bc = baseCandles[bIdx];
            const touchedNow = bc.low <= z.topLevel && bc.high >= z.botLevel;
            if (touchedNow) recordTouch(bc.time);
            else inZone = false;
          }
          if (!eligibleForLiveTick) {
            closedStatus = status;
            closedTouchCount = touchCount;
            closedFirstTouchTime = firstTouchTime;
          }
        }

        if (srClosedKey) {
          closedSnapshots.push({
            base: {
              ...z,
              isSupport,
              msnrKind,
              strikeCount,
              status: closedStatus,
              touchCount: closedTouchCount,
              firstTouchTime: closedFirstTouchTime,
              flipTime,
              breakTime,
            },
            inZone: inZoneBeforeLastBar,
            eligibleForLiveTick,
          });
        }

        if (status === 'broken' && useMitigation && touchFilter !== 'All') continue;
        if (touchFilter === 'FreshOnly' && status !== 'fresh') continue;
        if (touchFilter === 'FreshAndTested' && status === 'broken') continue;

        evaluatedZones.push({
          ...z,
          isSupport,
          msnrKind,
          strikeCount,
          status,
          touchCount,
          firstTouchTime,
          flipTime,
          breakTime,
        });
      }

      // 3. Institutional Spacing & Top-N Selection per Current Side (Support/RBS vs Resistance/SBR)
      // Use last closed-bar ATR so spacing stays constant across live ticks, and rank active (fresh & tested)
      // equally by recency so touching a zone never evicts it in favor of distant historical fresh zones.
      const latestAtr = lastIdx > 0 ? getCausalSrAtr(lastIdx - 1) : getCausalSrAtr(0);
      const minSpacing = latestAtr * overlapAtrMul;

      if (srClosedKey) {
        touchLruMap(
          srMsnrClosedCache,
          srClosedCacheBucket,
          { closedKey: srClosedKey, latestAtr, snapshots: closedSnapshots },
          SMC_SWINGS_CACHE_MAX
        );
      }

      const selectSideZones = (sideList: InternalSrZone[]): InternalSrZone[] => {
        const rankActive = (s: MsnrLevelStatus) => (s === 'broken' ? 1 : 2);
        const prioritized = [...sideList].sort((a, b) => {
          const srDiff = rankActive(b.status) - rankActive(a.status);
          if (srDiff !== 0) return srDiff;
          return b.createTime - a.createTime;
        });

        const selected: InternalSrZone[] = [];
        for (const cand of prioritized) {
          if (selected.length >= maxZones) break;
          const tooClose = selected.some(
            (ex) => ex.status !== 'broken' && cand.status !== 'broken' && Math.abs(ex.linePrice - cand.linePrice) < minSpacing
          );
          if (tooClose) continue;
          selected.push(cand);
        }
        return selected.sort((a, b) => a.createTime - b.createTime);
      };

      const selectedSup = selectSideZones(evaluatedZones.filter((z) => z.isSupport));
      const selectedRes = selectSideZones(evaluatedZones.filter((z) => !z.isSupport));

      for (const z of [...selectedRes, ...selectedSup]) {
        const mappedStartTime = mapOriginTimeToBase(z.createTime, z.linePrice, z.initialIsSupport);
        const ageBars = Math.max(0, lastIdx - z.createBar);
        allZones.push({
          id: z.id,
          isSupport: z.isSupport,
          initialIsSupport: z.initialIsSupport,
          topLevel: z.topLevel,
          botLevel: z.botLevel,
          center: z.center,
          linePrice: z.linePrice,
          startTime: mappedStartTime,
          endTime: z.status === 'broken' && z.breakTime ? z.breakTime : targetFutureTime,
          createBar: z.createBar,
          ageBars,
          decayRatio: Math.min(ageBars / SR_DECAY_BARS, 1.0),
          strikeCount: z.strikeCount,
          timeframeStr: z.timeframeStr,
          tfSlot: z.tfSlot,
          confirmedTime: z.confirmedTime,
          msnrKind: z.msnrKind,
          initialMsnrKind: z.initialMsnrKind,
          status: z.status,
          touchCount: z.touchCount,
          firstTouchTime: z.firstTouchTime,
          flipTime: z.flipTime,
          breakTime: z.breakTime,
          hasGap: z.hasGap,
        });
      }
      return;
    }

    // =========================================================================
    // LEGACY PIVOT ATR FALLBACK MODE (srMode === 'pivot')
    // =========================================================================
    const resistanceZones: InternalSrZone[] = [];
    const supportZones: InternalSrZone[] = [];
    const causalCreatedZones: InternalSrZone[] = [];

    const isNonOverlapping = (newCenter: number, atrValue: number): boolean => {
      const threshold = atrValue * overlapAtrMul;
      for (let i = 0; i < resistanceZones.length; i++) {
        const z = resistanceZones[i];
        if (z.mitigated) continue;
        const mid = (z.topLevel + z.botLevel) * 0.5;
        if (Math.abs(mid - newCenter) <= threshold) return false;
      }
      for (let j = 0; j < supportZones.length; j++) {
        const z = supportZones[j];
        if (z.mitigated) continue;
        const mid = (z.topLevel + z.botLevel) * 0.5;
        if (Math.abs(mid - newCenter) <= threshold) return false;
      }
      return true;
    };

    const pushZoneLimited = (arr: InternalSrZone[], newZone: InternalSrZone) => {
      if (!causalMode && arr.length >= maxZones) {
        arr.shift();
      }
      arr.push(newZone);
      if (causalMode) {
        causalCreatedZones.push(newZone);
      }
    };

    const createZone = (
      isResistance: boolean,
      pivotPrice: number,
      pivotBar: number,
      pivotTime: number,
      pAtr: number
    ) => {
      const zoneThickness = pAtr * (SR_BOX_THICKNESS_FACTOR / 10.0);
      const topLevel = pivotPrice + zoneThickness * 0.5;
      const botLevel = pivotPrice - zoneThickness * 0.5;
      if (topLevel <= botLevel) return;
      if (!isNonOverlapping(pivotPrice, pAtr)) return;

      const confirmIdx = Math.min(lastIdx, pivotBar + srPivotLen);
      const targetArr = isResistance ? resistanceZones : supportZones;
      const newZone: InternalSrZone = {
        id: `sr_${slot}_${isResistance ? 'res' : 'sup'}_${tfLabel}_${pivotTime}`,
        isSupport: !isResistance,
        initialIsSupport: !isResistance,
        topLevel,
        botLevel,
        center: pivotPrice,
        linePrice: pivotPrice,
        createBar: pivotBar,
        createTime: pivotTime,
        confirmIdx,
        confirmedTime: tfCandles[confirmIdx].time + effectiveTfSec,
        strikeCount: 0,
        timeframeStr: tfLabel,
        tfSlot: slot,
        msnrKind: isResistance ? 'A' : 'V',
        initialMsnrKind: isResistance ? 'A' : 'V',
        status: 'fresh',
        touchCount: 0,
      };
      pushZoneLimited(targetArr, newZone);
    };

    const pivotLoopEnd = causalMode ? tfCandles.length : lastIdx;
    for (let i = 0; i < pivotLoopEnd; i++) {
      if (i >= srPivotLen * 2) {
        const pivotIdx = i - srPivotLen;
        const pc = tfCandles[pivotIdx];
        let isHigh = true;
        let isLow = true;

        for (let k = 1; k <= srPivotLen; k++) {
          if (tfCandles[pivotIdx - k].high >= pc.high || tfCandles[pivotIdx + k].high > pc.high) {
            isHigh = false;
          }
          if (tfCandles[pivotIdx - k].low <= pc.low || tfCandles[pivotIdx + k].low < pc.low) {
            isLow = false;
          }
          if (!isHigh && !isLow) break;
        }

        if (isHigh || isLow) {
          const volValid = checkVolValid(pivotIdx, pc.volume ?? 0);
          const pivotAtr = causalMode
            ? (atrs[pivotIdx] > 0 ? atrs[pivotIdx] : getCausalSrAtr(i))
            : getCausalSrAtr(pivotIdx);
          if (volValid && pivotAtr > 0 && isFinite(pivotAtr)) {
            if (isHigh) createZone(true, pc.high, pivotIdx, pc.time, pivotAtr);
            if (isLow) createZone(false, pc.low, pivotIdx, pc.time, pivotAtr);
          }
        }
      }

      const bar = tfCandles[i];
      const isConfirmed = causalMode ? true : i < lastIdx;

      const processArray = (arr: InternalSrZone[]) => {
        for (let idx = arr.length - 1; idx >= 0; idx--) {
          const z = arr[idx];
          if (z.mitigated) continue;

          if (isConfirmed) {
            const breakUp = bar.high > z.topLevel && bar.close > z.topLevel;
            const breakDown = bar.low < z.botLevel && bar.close < z.botLevel;

            const flippedToSup = !z.isSupport && breakUp;
            const flippedToRes = z.isSupport && breakDown;

            if (flippedToSup || flippedToRes) {
              z.strikeCount += 1;
              z.isSupport = flippedToSup;
              z.msnrKind = flippedToSup ? 'RBS' : 'SBR';
              z.flipTime = bar.time;
            }

            if (useMitigation && z.strikeCount >= SR_MAX_STRIKES) {
              if (causalMode) {
                z.mitigated = true;
              } else {
                arr.splice(idx, 1);
              }
            }
          }
        }
      };

      processArray(resistanceZones);
      processArray(supportZones);
    }

    const finalizePivotZones = (arr: InternalSrZone[]) => {
      for (const z of arr) {
        const mappedStartTime = mapOriginTimeToBase(z.createTime, z.center, z.initialIsSupport);
        const ageBars = Math.max(0, lastIdx - z.createBar);
        allZones.push({
          id: z.id,
          isSupport: causalMode ? z.initialIsSupport : z.isSupport,
          initialIsSupport: z.initialIsSupport,
          topLevel: z.topLevel,
          botLevel: z.botLevel,
          center: z.center,
          linePrice: z.linePrice,
          startTime: mappedStartTime,
          endTime: targetFutureTime,
          createBar: z.createBar,
          ageBars,
          decayRatio: Math.min(ageBars / SR_DECAY_BARS, 1.0),
          strikeCount: causalMode ? 0 : z.strikeCount,
          timeframeStr: z.timeframeStr,
          tfSlot: z.tfSlot,
          confirmedTime: z.confirmedTime,
          msnrKind: causalMode ? z.initialMsnrKind : z.msnrKind,
          initialMsnrKind: z.initialMsnrKind,
          status: z.status,
          flipTime: causalMode ? undefined : z.flipTime,
        });
      }
    };

    if (causalMode) {
      finalizePivotZones(causalCreatedZones);
    } else {
      finalizePivotZones(resistanceZones);
      finalizePivotZones(supportZones);
    }
  });

  if (causalMode) {
    return allZones;
  }

  // Combine overlapping zones across MTF if srCombineZones enabled
  let finalZones = allZones;
  if (settings.srCombineZones && allZones.length > 1) {
    const result: SmcSupportResistanceZoneItem[] = [];
    const visited = new Set<number>();

    for (let i = 0; i < allZones.length; i++) {
      if (visited.has(i)) continue;
      const merged = { ...allZones[i] };

      for (let j = i + 1; j < allZones.length; j++) {
        if (visited.has(j)) continue;
        const other = allZones[j];
        if (merged.isSupport !== other.isSupport) continue;

        const overlapTop = Math.min(merged.topLevel, other.topLevel);
        const overlapBot = Math.max(merged.botLevel, other.botLevel);
        if (overlapTop >= overlapBot) {
          visited.add(j);
          merged.topLevel = Math.max(merged.topLevel, other.topLevel);
          merged.botLevel = Math.min(merged.botLevel, other.botLevel);
          merged.center = (merged.topLevel + merged.botLevel) * 0.5;
          if (merged.linePrice !== undefined && other.linePrice !== undefined) {
            merged.linePrice = (merged.linePrice + other.linePrice) * 0.5;
          }
          merged.startTime = Math.min(merged.startTime, other.startTime);
          merged.endTime = Math.max(merged.endTime, other.endTime);
          merged.confirmedTime = Math.max(merged.confirmedTime ?? 0, other.confirmedTime ?? 0);
          merged.decayRatio = Math.min(merged.decayRatio, other.decayRatio);
          merged.strikeCount = Math.max(merged.strikeCount, other.strikeCount);
          merged.touchCount = Math.max(merged.touchCount ?? 0, other.touchCount ?? 0);
          if (merged.status === 'broken' && other.status && other.status !== 'broken') {
            merged.status = other.status;
          } else if (merged.status === 'fresh' && other.status === 'tested') {
            merged.status = 'tested';
          }
          merged.combined = true;
          if (!merged.timeframeStr.includes(other.timeframeStr)) {
            merged.timeframeStr = `${merged.timeframeStr} & ${other.timeframeStr}`;
          }
        }
      }
      result.push(merged);
    }
    finalZones = result;
  }

  touchLruMap(srResultCache, srResultKey, finalZones, SMC_RESULT_CACHE_MAX);
  return finalZones;
}

/**
 * 9. ARUS TREND (ATR SuperTrend Duo Multi-Timeframe Fill)
 * Exact PineScript logic:
 *   atr2 = sma(tr, Periods)
 *   atr  = changeATR ? atr(Periods) : atr2
 *   up   = src - Multiplier * atr; up := close[1] > up[1] ? max(up, up[1]) : up
 *   dn   = src + Multiplier * atr; dn := close[1] < dn[1] ? min(dn, dn[1]) : dn
 *   trend := trend == -1 and close > dn[1] ? 1 : trend == 1 and close < up[1] ? -1 : trend
 */
export function calculateArusTrend(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { causalSignalMode?: boolean; maxAllowedCloseTime?: number }
): SmcKramatSeriesItem[] {
  if (!settings.showKramat) return [];
  if (!baseCandles || baseCandles.length < 2) return [];

  const causalMode = Boolean(options?.causalSignalMode);
  const baseMaxCloseTime =
    options?.maxAllowedCloseTime ??
    (baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time + Math.max(1, currentGranularity)
      : Infinity);

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'kramat');
  if (timeframes.length === 0) return [];

  const periods = Math.max(1, Math.min(100, Math.round(settings.kramatAtrPeriod ?? 1)));
  const multiplier = Math.max(0.1, Math.min(20, Number(settings.kramatMultiplier ?? 1.0)));
  const changeAtr = settings.kramatChangeAtr !== false;
  const sourceType = settings.kramatSource || 'hl2';

  const getSourcePrice = (c: Candle): number => {
    if (sourceType === 'close') return c.close;
    if (sourceType === 'ohlc4') return (c.open + c.high + c.low + c.close) * 0.25;
    if (sourceType === 'hlc3') return (c.high + c.low + c.close) / 3;
    return (c.high + c.low) * 0.5;
  };

  const results: SmcKramatSeriesItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {

    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      currentGranularity,
      symbolId,
      cacheMap,
      causalMode ? { excludeUnclosedHtf: true, maxAllowedCloseTime: baseMaxCloseTime } : undefined
    );

    if (!rawTfCandles || rawTfCandles.length < 2) return;

    const tfCandles = rawTfCandles.filter(
      (c) =>
        c &&
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.close > 0
    );
    if (tfCandles.length < 2) return;

    const n = tfCandles.length;
    const tr = new Float64Array(n);
    const atr = new Float64Array(n);

    // 1. True Range
    tr[0] = Math.max(0, tfCandles[0].high - tfCandles[0].low);
    for (let i = 1; i < n; i++) {
      const c = tfCandles[i];
      const prevClose = tfCandles[i - 1].close;
      tr[i] = Math.max(
        c.high - c.low,
        Math.abs(c.high - prevClose),
        Math.abs(c.low - prevClose)
      );
    }

    // 2. ATR calculation: Wilder's RMA (changeATR=true) vs SMA(tr, Periods) (changeATR=false)
    if (!changeAtr || periods === 1) {
      let rollingSum = 0;
      for (let i = 0; i < n; i++) {
        rollingSum += tr[i];
        if (i >= periods) {
          rollingSum -= tr[i - periods];
        }
        const denom = Math.min(periods, i + 1);
        atr[i] = rollingSum / denom;
      }
    } else {
      let warmupSum = 0;
      for (let i = 0; i < n; i++) {
        if (i < periods) {
          warmupSum += tr[i];
          atr[i] = warmupSum / (i + 1);
        } else {
          atr[i] = (atr[i - 1] * (periods - 1) + tr[i]) / periods;
        }
      }
    }

    // 3. SuperTrend bands & trend state machine (fill only)
    const points: SmcKramatBarPoint[] = new Array(n);
    const c0 = tfCandles[0];
    const src0 = getSourcePrice(c0);
    let prevUp = src0 - multiplier * atr[0];
    let prevDn = src0 + multiplier * atr[0];
    let prevTrend: 1 | -1 = 1;

    points[0] = {
      time: c0.time,
      trend: 1,
      stopLevel: prevUp,
      ohlc4: (c0.open + c0.high + c0.low + c0.close) * 0.25,
    };

    for (let i = 1; i < n; i++) {
      const c = tfCandles[i];
      const prevClose = tfCandles[i - 1].close;
      const srcVal = getSourcePrice(c);

      const rawUp = srcVal - multiplier * atr[i];
      const rawDn = srcVal + multiplier * atr[i];

      const up1 = prevUp;
      const dn1 = prevDn;

      const up = prevClose > up1 ? Math.max(rawUp, up1) : rawUp;
      const dn = prevClose < dn1 ? Math.min(rawDn, dn1) : rawDn;

      const trend: 1 | -1 =
        prevTrend === -1 && c.close > dn1
          ? 1
          : prevTrend === 1 && c.close < up1
            ? -1
            : prevTrend;

      points[i] = {
        time: c.time,
        trend,
        stopLevel: trend === 1 ? up : dn,
        ohlc4: (c.open + c.high + c.low + c.close) * 0.25,
      };

      prevUp = up;
      prevDn = dn;
      prevTrend = trend;
    }

    results.push({
      id: `kramat_${slot}_${tfLabel}`,
      tfSlot: slot,
      timeframeStr: tfLabel,
      tfSeconds,
      points,
    });
  });

  return results;
}

/**
 * 10. VOLUME TRANSAKSI (Profil Volume Gelombang Zig-Zag & POC Duo Multi-Timeframe)
 * Menghitung distribusi volume beli/jual per baris harga dan Point of Control (POC)
 * pada setiap ayunan Zig-Zag Swing High ↔ Swing Low di dua timeframe.
 */
export function calculateVolumeProfileBoxes(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcVolumeProfileBoxItem[] {
  if (!settings.showVolumeProfile) return [];
  if (!baseCandles || baseCandles.length < 6) return [];

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'vp');
  if (timeframes.length === 0) return [];

  const rawPivotLen = Math.max(2, Math.min(50, Math.round(settings.vpPivotLength ?? 10)));
  const rowCount = Math.max(8, Math.min(60, Math.round(settings.vpRowCount ?? 24)));
  const maxBoxes = Math.max(1, Math.min(5000, Math.round(settings.vpMaxBoxes ?? 6)));
  const includeActiveWave = settings.vpIncludeActiveWave !== false;
  const baseGran = currentGranularity > 0 ? currentGranularity : 60;

  const findEnclosingBaseCandle = (t: number): Candle | null => {
    const idx = findFirstCandleIndexAtOrAfter(baseCandles, t + 1) - 1;
    if (idx >= 0 && t >= baseCandles[idx].time && t - baseCandles[idx].time < baseGran) {
      return baseCandles[idx];
    }
    return null;
  };

  const results: SmcVolumeProfileBoxItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {

    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap
    );

    if (!rawTfCandles || rawTfCandles.length < 6) return;

    const tfCandles = rawTfCandles;
    const pivotLen = Math.max(2, Math.min(rawPivotLen, Math.max(2, Math.floor(tfCandles.length / 4))));
    if (tfCandles.length < pivotLen * 2 + 4) return;

    // Detect authentic volume availability across dataset
    let minVol = Infinity;
    let maxVol = -Infinity;
    let validVolCount = 0;
    for (let i = 0; i < tfCandles.length; i++) {
      const v = tfCandles[i].volume;
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        if (v < minVol) minVol = v;
        if (v > maxVol) maxVol = v;
        validVolCount++;
      }
    }
    const hasRealVolume = validVolCount >= 10 && maxVol > 1 && maxVol > minVol;

    const lastTargetCandle = tfCandles[tfCandles.length - 1];
    const lastBaseCandle = baseCandles[baseCandles.length - 1];
    const isLastHtfForming = Boolean(
      tfSeconds > baseGran &&
      lastTargetCandle &&
      lastBaseCandle &&
      lastBaseCandle.time + baseGran < lastTargetCandle.time + tfSeconds
    );

    // Strict alternating Swing High <-> Swing Low ZigZag segmentation
    const { zigzag } = computeSwingZigZagAndTrend(tfCandles, pivotLen, isLastHtfForming);

    interface WaveLeg {
      startIdx: number;
      endIdx: number;
      direction: 'bullish' | 'bearish';
      anchorPrice: number;
      anchorKind: 'high' | 'low';
      endKind: 'high' | 'low' | 'active';
      endPrice: number;
      isActiveWave: boolean;
    }

    const waveLegs: WaveLeg[] = [];

    for (let j = 0; j + 1 < zigzag.length; j++) {
      const startPivot = zigzag[j];
      const endPivot = zigzag[j + 1];
      if (endPivot.node.index <= startPivot.node.index) continue;

      waveLegs.push({
        startIdx: startPivot.node.index,
        endIdx: endPivot.node.index,
        direction: endPivot.type === 'H' ? 'bullish' : 'bearish',
        anchorPrice: startPivot.node.price,
        anchorKind: startPivot.type === 'H' ? 'high' : 'low',
        endKind: endPivot.type === 'H' ? 'high' : 'low',
        endPrice: endPivot.node.price,
        isActiveWave: false,
      });
    }

    // Active developing wave runs cleanly from the latest ZigZag Swing High/Low to current candle
    if (includeActiveWave) {
      const lastBarIdx = tfCandles.length - 1;
      if (zigzag.length > 0) {
        const lastPivot = zigzag[zigzag.length - 1];
        if (lastBarIdx - lastPivot.node.index >= 2) {
          waveLegs.push({
            startIdx: lastPivot.node.index,
            endIdx: lastBarIdx,
            direction: lastPivot.type === 'L' ? 'bullish' : 'bearish',
            anchorPrice: lastPivot.node.price,
            anchorKind: lastPivot.type === 'H' ? 'high' : 'low',
            endKind: 'active',
            endPrice: tfCandles[lastBarIdx].close,
            isActiveWave: true,
          });
        }
      } else if (lastBarIdx >= 3) {
        const isBull = tfCandles[lastBarIdx].close >= tfCandles[0].open;
        waveLegs.push({
          startIdx: 0,
          endIdx: lastBarIdx,
          direction: isBull ? 'bullish' : 'bearish',
          anchorPrice: isBull ? tfCandles[0].low : tfCandles[0].high,
          anchorKind: isBull ? 'low' : 'high',
          endKind: 'active',
          endPrice: tfCandles[lastBarIdx].close,
          isActiveWave: true,
        });
      }
    }

    if (waveLegs.length === 0) return;

    const selectedWaves = waveLegs.slice(-maxBoxes);

    for (const wave of selectedWaves) {
      const sIdx = Math.max(0, wave.startIdx);
      const eIdx = Math.min(tfCandles.length - 1, wave.endIdx);
      if (eIdx <= sIdx) continue;

      let highLevel = -Infinity;
      let lowLevel = Infinity;
      for (let k = sIdx; k <= eIdx; k++) {
        const c = tfCandles[k];
        if (c.high > highLevel) highLevel = c.high;
        if (c.low < lowLevel) lowLevel = c.low;
      }
      const priceRange = highLevel - lowLevel;
      if (!Number.isFinite(priceRange) || priceRange <= 0) continue;

      const step = priceRange / rowCount;
      const rows: SmcVolumeProfileRow[] = new Array(rowCount);
      for (let r = 0; r < rowCount; r++) {
        const pLow = lowLevel + r * step;
        const pHigh = r === rowCount - 1 ? highLevel : lowLevel + (r + 1) * step;
        rows[r] = {
          priceLow: pLow,
          priceHigh: pHigh,
          priceMid: (pLow + pHigh) * 0.5,
          buyVol: 0,
          sellVol: 0,
          totalVol: 0,
        };
      }

      let totalBuyVol = 0;
      let totalSellVol = 0;

      for (let k = sIdx; k <= eIdx; k++) {
        const c = tfCandles[k];
        const barRange = Math.max(0, c.high - c.low);
        const effVol =
          hasRealVolume && typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 0
            ? c.volume
            : Math.max(priceRange * 0.015, barRange + Math.abs(c.close - c.open) * 0.6);

        const buyRatio =
          barRange > 1e-12
            ? Math.max(0.08, Math.min(0.92, (c.close - c.low) / barRange))
            : c.close >= c.open
              ? 0.82
              : 0.18;

        const cBuy = effVol * buyRatio;
        const cSell = effVol * (1 - buyRatio);
        totalBuyVol += cBuy;
        totalSellVol += cSell;

        if (barRange <= 1e-12) {
          const rIdx = Math.max(0, Math.min(rowCount - 1, Math.floor((c.close - lowLevel) / step)));
          rows[rIdx].buyVol += cBuy;
          rows[rIdx].sellVol += cSell;
          rows[rIdx].totalVol += effVol;
        } else {
          const firstRow = Math.max(0, Math.floor((c.low - lowLevel) / step));
          const lastRow = Math.min(rowCount - 1, Math.floor((c.high - lowLevel) / step));
          let assignedWeight = 0;
          for (let r = firstRow; r <= lastRow; r++) {
            const ovLow = Math.max(c.low, rows[r].priceLow);
            const ovHigh = Math.min(c.high, rows[r].priceHigh);
            const ov = Math.max(0, ovHigh - ovLow);
            if (ov > 0) {
              const frac = ov / barRange;
              rows[r].buyVol += cBuy * frac;
              rows[r].sellVol += cSell * frac;
              rows[r].totalVol += effVol * frac;
              assignedWeight += frac;
            }
          }
          if (assignedWeight <= 0) {
            const fallbackIdx = Math.max(0, Math.min(rowCount - 1, Math.floor((c.close - lowLevel) / step)));
            rows[fallbackIdx].buyVol += cBuy;
            rows[fallbackIdx].sellVol += cSell;
            rows[fallbackIdx].totalVol += effVol;
          }
        }
      }

      let maxRowVol = 0;
      let pocRowIdx = Math.floor(rowCount / 2);
      for (let r = 0; r < rowCount; r++) {
        if (rows[r].totalVol > maxRowVol) {
          maxRowVol = rows[r].totalVol;
          pocRowIdx = r;
        }
      }
      if (maxRowVol <= 0) continue;

      const pocPrice = rows[pocRowIdx].priceMid;

      // Map box horizontal timestamps onto baseCandles for sub-TF and HTF accuracy
      let mappedStartTime = tfCandles[sIdx].time;
      let mappedEndTime = tfCandles[eIdx].time;

      if (tfSeconds > baseGran) {
        const startWinEnd = mappedStartTime + tfSeconds;
        const startK = findFirstCandleIndexAtOrAfter(baseCandles, mappedStartTime);
        let bestDist = Infinity;
        let bestStartT = mappedStartTime;
        for (let k = startK; k < baseCandles.length; k++) {
          const bc = baseCandles[k];
          if (bc.time >= startWinEnd) break;
          const targetP = wave.anchorKind === 'high' ? bc.high : bc.low;
          const dist = Math.abs(targetP - wave.anchorPrice);
          if (dist < bestDist) {
            bestDist = dist;
            bestStartT = bc.time;
          }
        }
        mappedStartTime = bestStartT;

        if (wave.isActiveWave) {
          mappedEndTime = baseCandles[baseCandles.length - 1].time;
        } else {
          const endWinStart = mappedEndTime;
          const endWinEnd = endWinStart + tfSeconds;
          const endK = findFirstCandleIndexAtOrAfter(baseCandles, endWinStart);
          let bestEndT = mappedEndTime;
          let foundEndCandle = false;
          let bestEndDist = Infinity;
          for (let k = endK; k < baseCandles.length; k++) {
            const bc = baseCandles[k];
            if (bc.time >= endWinEnd) break;
            if (bc.time <= mappedStartTime) continue;
            const targetP = wave.endKind === 'high' ? bc.high : bc.low;
            const dist = Math.abs(targetP - wave.endPrice);
            if (dist < bestEndDist) {
              bestEndDist = dist;
              bestEndT = bc.time;
              foundEndCandle = true;
            }
          }
          if (!foundEndCandle) {
            for (let k = endK; k < baseCandles.length; k++) {
              const bc = baseCandles[k];
              if (bc.time >= endWinEnd) break;
              if (bc.time > mappedStartTime) bestEndT = bc.time;
            }
          }
          mappedEndTime = bestEndT;
        }
      } else if (tfSeconds < baseGran) {
        const bcStart = findEnclosingBaseCandle(mappedStartTime);
        if (bcStart) mappedStartTime = bcStart.time;
        const bcEnd = findEnclosingBaseCandle(mappedEndTime);
        if (bcEnd) mappedEndTime = bcEnd.time;
      }

      if (mappedEndTime <= mappedStartTime) continue;

      // Determine POC extension / break point: unbroken POC lines extend forward until touched/crossed
      const baseLastTime =
        baseCandles && baseCandles.length > 0
          ? baseCandles[baseCandles.length - 1].time
          : tfCandles[tfCandles.length - 1].time;
      const targetFuturePocTime = baseLastTime + 10 * baseGran;
      let pocBroken = false;
      let pocEndTime = targetFuturePocTime;

      if (!wave.isActiveWave && baseCandles && baseCandles.length > 0) {
        const afterStartIdx = findFirstCandleIndexAtOrAfter(baseCandles, mappedEndTime + 1);
        const endCandleIdx = Math.max(0, afterStartIdx - 1);
        const endSideClose = baseCandles[endCandleIdx] ? baseCandles[endCandleIdx].close : tfCandles[eIdx].close;
        let wasAbove = endSideClose >= pocPrice;

        for (let k = afterStartIdx; k < baseCandles.length; k++) {
          const bc = baseCandles[k];
          const touched = bc.low <= pocPrice && bc.high >= pocPrice;
          const gappedAcross = wasAbove ? bc.high < pocPrice : bc.low > pocPrice;
          if (touched || gappedAcross) {
            pocBroken = true;
            pocEndTime = bc.time;
            break;
          }
          wasAbove = bc.close >= pocPrice;
        }
      }

      results.push({
        id: `vp_${slot}_${tfLabel}_${mappedStartTime}_${mappedEndTime}`,
        tfSlot: slot,
        timeframeStr: tfLabel,
        startTime: mappedStartTime,
        endTime: mappedEndTime,
        highLevel,
        lowLevel,
        pocPrice,
        pocEndTime,
        pocBroken,
        maxRowVol,
        totalBuyVol,
        totalSellVol,
        direction: wave.direction,
        isActiveWave: wave.isActiveWave,
        rows,
      });
    }
  });

  return results;
}

/**
 * 11. OVERBOUGHT / OVERSOLD ENGINE (Gaussian Kernel Channel Duo Multi-Timeframe)
 * Menghitung kanal atas/tengah/bawah berbasis Gaussian smoothing (mode repaint penuh & no-repaint kausal),
 * beserta sinyal crossover/crossunder dan level label SELL / SIDEWAYS / BUY.
 */
export function calculateObOsEngine(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcObOsSeriesItem[] {
  if (!settings.showObOs) return [];
  if (!baseCandles || baseCandles.length < 4) return [];

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'obos');
  if (timeframes.length === 0) return [];

  const smoothingLength = Math.max(1, Math.min(50, Number(settings.obOsSmoothingLength ?? 10)));
  const errorMultiplier = Math.max(1, Math.min(10, Number(settings.obOsMultiplier ?? 3)));
  const sourceType = settings.obOsSource || 'close';
  const repaint = settings.obOsRepaint !== false;
  const baseGran = currentGranularity > 0 ? currentGranularity : 60;

  const getSourcePrice = (c: Candle): number => {
    if (sourceType === 'hl2') return (c.high + c.low) * 0.5;
    if (sourceType === 'ohlc4') return (c.open + c.high + c.low + c.close) * 0.25;
    if (sourceType === 'hlc3') return (c.high + c.low + c.close) / 3;
    return c.close;
  };

  const gauss = (x: number, h: number): number => Math.exp(-(x * x) / (2 * h * h));

  const results: SmcObOsSeriesItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {

    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap
    );
    if (!rawTfCandles || rawTfCandles.length < 4) return;

    const tfCandles = rawTfCandles.filter(
      (c) =>
        c &&
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.close > 0
    );
    const n = tfCandles.length;
    if (n < 4) return;

    const src = new Float64Array(n);
    const tr = new Float64Array(n);
    const atr14 = new Float64Array(n);
    let priceSum = 0;

    for (let i = 0; i < n; i++) {
      const c = tfCandles[i];
      src[i] = getSourcePrice(c);
      priceSum += c.close;
      if (i === 0) {
        tr[i] = Math.max(0, c.high - c.low);
      } else {
        const prevC = tfCandles[i - 1].close;
        tr[i] = Math.max(c.high - c.low, Math.abs(c.high - prevC), Math.abs(c.low - prevC));
      }
    }

    // ATR(14) Wilder RMA for signalOffset = max(mintick * 10, atr(14) * 0.1)
    let atrWarmup = 0;
    for (let i = 0; i < n; i++) {
      if (i < 14) {
        atrWarmup += tr[i];
        atr14[i] = atrWarmup / (i + 1);
      } else {
        atr14[i] = (atr14[i - 1] * 13 + tr[i]) / 14;
      }
    }

    const avgPrice = priceSum / n;
    const minTickFallback = Math.max(1e-8, avgPrice * 1e-5);

    const upperArr = new Float64Array(n);
    const midArr = new Float64Array(n);
    const lowerArr = new Float64Array(n);

    if (repaint) {
      // Repainting two-sided Nadaraya-Watson Gaussian smoothing
      const kernelRadius = Math.min(n - 1, Math.max(40, Math.ceil(smoothingLength * 6)));
      const kernel = new Float64Array(kernelRadius + 1);
      for (let k = 0; k <= kernelRadius; k++) {
        kernel[k] = gauss(k, smoothingLength);
      }

      let sumAbsError = 0;
      for (let i = 0; i < n; i++) {
        let weightedSum = 0;
        let weightSum = 0;
        const jStart = Math.max(0, i - kernelRadius);
        const jEnd = Math.min(n - 1, i + kernelRadius);
        for (let j = jStart; j <= jEnd; j++) {
          const w = kernel[Math.abs(i - j)];
          weightedSum += src[j] * w;
          weightSum += w;
        }
        const smoothed = weightSum > 0 ? weightedSum / weightSum : src[i];
        midArr[i] = smoothed;
        sumAbsError += Math.abs(src[i] - smoothed);
      }

      const avgError = (sumAbsError / n) * errorMultiplier;
      for (let i = 0; i < n; i++) {
        upperArr[i] = midArr[i] + avgError;
        lowerArr[i] = midArr[i] - avgError;
      }
    } else {
      // No-Repaint causal one-sided Gaussian smoothing (maxBars = 500, smaLen = 499)
      const maxBars = 500;
      const smaLen = maxBars - 1;
      const causalWeights = new Float64Array(maxBars);
      const prefixSums = new Float64Array(maxBars);
      let accW = 0;
      for (let k = 0; k < maxBars; k++) {
        const w = gauss(k, smoothingLength);
        causalWeights[k] = w;
        accW += w;
        prefixSums[k] = accW;
      }

      const absErrors = new Float64Array(n);
      let rollingErrSum = 0;

      for (let i = 0; i < n; i++) {
        const winLen = Math.min(maxBars, i + 1);
        const denomW = prefixSums[winLen - 1];
        let weightedSum = 0;
        for (let k = 0; k < winLen; k++) {
          const w = causalWeights[k];
          if (w === 0) break;
          weightedSum += src[i - k] * w;
        }
        const smoothed = denomW > 0 ? weightedSum / denomW : src[i];
        midArr[i] = smoothed;

        const err = Math.abs(src[i] - smoothed);
        absErrors[i] = err;
        rollingErrSum += err;
        if (i >= smaLen) {
          rollingErrSum -= absErrors[i - smaLen];
        }
        const errCount = Math.min(smaLen, i + 1);
        const meanAbsErr = (rollingErrSum / errCount) * errorMultiplier;
        upperArr[i] = smoothed + meanAbsErr;
        lowerArr[i] = smoothed - meanAbsErr;
      }
    }

    const obOsAnchorTime = baseCandles[0].time - tfSeconds * 2;
    const rawObOsTrimIdx = findFirstCandleIndexAtOrAfter(tfCandles, obOsAnchorTime);
    const obOsTrimStart = Math.min(n - 2, Math.max(0, rawObOsTrimIdx - 2));
    const points: SmcObOsBarPoint[] = new Array(n - obOsTrimStart);
    for (let i = obOsTrimStart; i < n; i++) {
      const c = tfCandles[i];
      let signal: 'crossunder' | 'crossover' | undefined;
      let signalTime: number | undefined;
      let signalPrice: number | undefined;

      if (i >= 1) {
        const prevClose = tfCandles[i - 1].close;
        const currClose = c.close;
        const isCrossUnder = prevClose >= lowerArr[i - 1] && currClose < lowerArr[i];
        const isCrossOver = prevClose <= upperArr[i - 1] && currClose > upperArr[i];

        if (isCrossUnder || isCrossOver) {
          const offset = Math.max(minTickFallback * 10, atr14[i] * 0.1);
          signal = isCrossUnder ? 'crossunder' : 'crossover';
          signalTime = c.time;
          signalPrice = isCrossUnder ? c.low - offset : c.high + offset;

          // If HTF > chart granularity, anchor dot onto exact base candle extreme inside the HTF bucket
          if (tfSeconds > baseGran) {
            const winStart = c.time;
            const winEnd = winStart + tfSeconds;
            const startK = findFirstCandleIndexAtOrAfter(baseCandles, winStart);
            let bestTime = c.time;
            let bestExtreme = isCrossUnder ? c.low : c.high;
            let foundAny = false;
            for (let k = startK; k < baseCandles.length; k++) {
              const bc = baseCandles[k];
              if (bc.time >= winEnd) break;
              if (!foundAny) {
                foundAny = true;
                bestTime = bc.time;
                bestExtreme = isCrossUnder ? bc.low : bc.high;
              } else if (isCrossUnder ? bc.low < bestExtreme : bc.high > bestExtreme) {
                bestExtreme = isCrossUnder ? bc.low : bc.high;
                bestTime = bc.time;
              }
            }
            if (foundAny) {
              signalTime = bestTime;
              signalPrice = isCrossUnder ? bestExtreme - offset : bestExtreme + offset;
            }
          }
        }
      }

      points[i - obOsTrimStart] = {
        time: c.time,
        upper: upperArr[i],
        middle: midArr[i],
        lower: lowerArr[i],
        ...(signal ? { signal, signalTime, signalPrice } : {}),
      };
    }

    results.push({
      id: `obos_${slot}_${tfLabel}`,
      tfSlot: slot,
      timeframeStr: tfLabel,
      tfSeconds,
      points,
    });
  });

  return results;
}

/**
 * 16. BBMA OMA ALLY (Bollinger Bands 20 Dev 2 + LWMA 5/10 High/Low + EMA 50 — Multi-Timeframe)
 * Mengikuti hukum asas & siklus BBMA Oma Ally:
 * Extreme -> TP Wajib / MHV -> CSA / CSAK -> Reentry -> Momentum -> MTF SOP (REM / REE / RRE / RME)
 */
interface BbmaEngineCheckpoint {
  barIdx: number;
  prevBar: Candle;
  recentCloses: number[];
  recentHighs: number[];
  recentLows: number[];
  priceSumBefore: number;
  prevAtr14: number;
  prevTopBb: number;
  prevMidBb: number;
  prevLowBb: number;
  prevMa5High: number;
  prevMa10High: number;
  prevMa5Low: number;
  prevMa10Low: number;
  prevEma50: number;
  extDir: 'bullish' | 'bearish' | null;
  extIdx: number;
  extExtremeLevel: number;
  mhvEmittedForExt: boolean;
  activeTrendDir: 'bullish' | 'bearish' | null;
  lastExtBar: number;
  lastMhvBar: number;
  lastCsmBar: number;
  lastCsakBar: number;
  lastCskBar: number;
  lastReBar: number;
  latestState: string;
  latestDirection: 'bullish' | 'bearish' | 'neutral';
  lastSignal?: BbmaSignalKind;
  lastSignalTime?: number;
}

interface BbmaTfCacheEntry {
  n: number;
  firstTime: number;
  firstBaseTime: number;
  trimStartIdx: number;
  penultBar: Candle;
  lastBar: Candle;
  baseLastTime: number;
  baseLastHigh: number;
  baseLastLow: number;
  baseLastClose: number;
  snapAtNMinus2: BbmaEngineCheckpoint | null;
  snapAtNMinus1: BbmaEngineCheckpoint | null;
  seriesItem: SmcBbmaSeriesItem;
}

const bbmaTfCache = new Map<string, BbmaTfCacheEntry>();
const BBMA_TF_CACHE_MAX = 32;

function touchBbmaCache(key: string, entry: BbmaTfCacheEntry) {
  if (bbmaTfCache.has(key)) {
    bbmaTfCache.delete(key);
  } else if (bbmaTfCache.size >= BBMA_TF_CACHE_MAX) {
    const oldest = bbmaTfCache.keys().next().value;
    if (oldest) bbmaTfCache.delete(oldest);
  }
  bbmaTfCache.set(key, entry);
}

function sameOhlcBar(a: Candle | undefined, b: Candle | undefined): boolean {
  return (
    Boolean(a && b) &&
    a!.time === b!.time &&
    a!.open === b!.open &&
    a!.high === b!.high &&
    a!.low === b!.low &&
    a!.close === b!.close
  );
}

export function calculateBbmaEngine(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { causalSignalMode?: boolean; maxAllowedCloseTime?: number }
): SmcBbmaSeriesItem[] {
  if (!settings.showBbma) return [];
  if (!baseCandles || baseCandles.length < 4) return [];

  const causalMode = Boolean(options?.causalSignalMode);
  const baseMaxCloseTime =
    options?.maxAllowedCloseTime ??
    (baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time + Math.max(1, currentGranularity)
      : Infinity);

  const tfCodes = resolveIndicatorTimeframes(settings, 'bbma');
  if (tfCodes.length === 0) return [];

  const bbPeriod = Math.max(5, Math.min(100, Math.round(Number(settings.bbmaBbPeriod ?? 20))));
  const bbDeviation = Math.max(0.5, Math.min(5, Number(settings.bbmaBbDeviation ?? 2)));
  const maFastPeriod = Math.max(2, Math.min(30, Math.round(Number(settings.bbmaMaFastPeriod ?? 5))));
  const maSlowPeriod = Math.max(3, Math.min(60, Math.round(Number(settings.bbmaMaSlowPeriod ?? 10))));
  const emaTrendPeriod = Math.max(10, Math.min(200, Math.round(Number(settings.bbmaEmaTrendPeriod ?? 50))));

  const showExtreme = settings.bbmaShowExtreme !== false;
  const showMhv = settings.bbmaShowMhv !== false;
  const showCsak = settings.bbmaShowCsak !== false;
  const showMomentum = settings.bbmaShowMomentum !== false;
  const showReentry = settings.bbmaShowReentry !== false;
  const zeroLossOnly = Boolean(settings.bbmaZeroLossOnly);

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const firstBaseTime = baseCandles[0].time;
  const lastBaseBar = baseCandles[baseCandles.length - 1];
  const baseLastTime = lastBaseBar.time;
  const baseLastHigh = lastBaseBar.high;
  const baseLastLow = lastBaseBar.low;
  const baseLastClose = lastBaseBar.close;

  const paramsFingerprint = `${bbPeriod}_${bbDeviation}_${maFastPeriod}_${maSlowPeriod}_${emaTrendPeriod}_${
    showExtreme ? 1 : 0
  }${showMhv ? 1 : 0}${showCsak ? 1 : 0}${showMomentum ? 1 : 0}${showReentry ? 1 : 0}${
    zeroLossOnly ? 1 : 0
  }`;

  const resolvedInputs = tfCodes
    .map((tfStr) => {
      const resolved = getCandlesForTimeframe(
        baseCandles,
        tfStr,
        baseGran,
        symbolId,
        cacheMap,
        causalMode ? { excludeUnclosedHtf: true, maxAllowedCloseTime: baseMaxCloseTime } : undefined
      );
      return { tfStr, ...resolved };
    })
    .filter((item) => item.candles && item.candles.length >= 4)
    .sort((a, b) => a.tfSeconds - b.tfSeconds);

  if (resolvedInputs.length === 0) return [];

  const computeLwmaAtTail = (
    recentArr: number[],
    currVal: number,
    period: number,
    barIdx: number
  ): number => {
    const win = Math.min(period, barIdx + 1);
    let weighted = currVal * win;
    let denom = win;
    const histNeed = win - 1;
    const histLen = recentArr.length;
    for (let k = 1; k <= histNeed; k++) {
      const w = win - k;
      weighted += recentArr[histLen - k] * w;
      denom += w;
    }
    return denom > 0 ? weighted / denom : currVal;
  };

  const computeBbAtTail = (
    recentCloses: number[],
    currClose: number,
    period: number,
    barIdx: number
  ): { mean: number; stdDev: number } => {
    const winLen = Math.min(period, barIdx + 1);
    const histNeed = winLen - 1;
    const histLen = recentCloses.length;
    let sum = currClose;
    for (let k = 1; k <= histNeed; k++) {
      sum += recentCloses[histLen - k];
    }
    const mean = sum / winLen;
    let sq = (currClose - mean) * (currClose - mean);
    for (let k = 1; k <= histNeed; k++) {
      const d = recentCloses[histLen - k] - mean;
      sq += d * d;
    }
    return { mean, stdDev: Math.sqrt(sq / winLen) };
  };

  const computeLwmaSeries = (arr: Float64Array, period: number, out: Float64Array) => {
    const denomFull = (period * (period + 1)) / 2;
    let plainSum = 0;
    let weightedSum = 0;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (i < period) {
        plainSum += v;
        weightedSum += v * (i + 1);
        const w = i + 1;
        out[i] = weightedSum / ((w * (w + 1)) / 2);
      } else {
        if ((i & 1023) === 0) {
          let ps = 0;
          let ws = 0;
          for (let k = 0; k < period; k++) {
            const val = arr[i - period + 1 + k];
            ps += val;
            ws += val * (k + 1);
          }
          plainSum = ps;
          weightedSum = ws;
        } else {
          weightedSum = weightedSum - plainSum + period * v;
          plainSum = plainSum - arr[i - period] + v;
        }
        out[i] = weightedSum / denomFull;
      }
    }
  };

  const resolveHtfSignalAnchor = (
    c: Candle,
    tfSeconds: number,
    candDir: 'bullish' | 'bearish',
    offset: number
  ): { signalTime: number; signalPrice: number } => {
    let signalTime = c.time;
    let signalPrice = candDir === 'bullish' ? c.low - offset : c.high + offset;
    if (tfSeconds > baseGran) {
      const winStart = c.time;
      const winEnd = winStart + tfSeconds;
      const startK = findFirstCandleIndexAtOrAfter(baseCandles, winStart);
      let bestTime = c.time;
      let bestExtreme = candDir === 'bullish' ? c.low : c.high;
      let foundAny = false;
      for (let k = startK; k < baseCandles.length; k++) {
        const bc = baseCandles[k];
        if (bc.time >= winEnd) break;
        if (!foundAny) {
          foundAny = true;
          bestTime = bc.time;
          bestExtreme = candDir === 'bullish' ? bc.low : bc.high;
        } else if (candDir === 'bullish' ? bc.low < bestExtreme : bc.high > bestExtreme) {
          bestExtreme = candDir === 'bullish' ? bc.low : bc.high;
          bestTime = bc.time;
        }
      }
      if (foundAny) {
        signalTime = bestTime;
        signalPrice = candDir === 'bullish' ? bestExtreme - offset : bestExtreme + offset;
      }
    }
    return { signalTime, signalPrice };
  };

  const evalSignalAndAdvanceState = (
    i: number,
    c: Candle,
    prev: Candle,
    warmup: number,
    minTickFallback: number,
    atrVal: number,
    topBbVal: number,
    prevTopBbVal: number,
    midBbVal: number,
    prevMidBbVal: number,
    lowBbVal: number,
    prevLowBbVal: number,
    ma5HiVal: number,
    prevMa5HiVal: number,
    ma10HiVal: number,
    prevMa10HiVal: number,
    ma5LoVal: number,
    prevMa5LoVal: number,
    ma10LoVal: number,
    prevMa10LoVal: number,
    ema50Val: number,
    tfSeconds: number,
    state: {
      extDir: 'bullish' | 'bearish' | null;
      extIdx: number;
      extExtremeLevel: number;
      mhvEmittedForExt: boolean;
      activeTrendDir: 'bullish' | 'bearish' | null;
      lastExtBar: number;
      lastMhvBar: number;
      lastCsmBar: number;
      lastCsakBar: number;
      lastCskBar: number;
      lastReBar: number;
      latestState: string;
      latestDirection: 'bullish' | 'bearish' | 'neutral';
      lastSignal?: BbmaSignalKind;
      lastSignalTime?: number;
    }
  ): SmcBbmaBarPoint => {
    let signal: BbmaSignalKind | undefined;
    let signalLabel: string | undefined;
    let signalDirection: 'bullish' | 'bearish' | undefined;
    let signalTime: number | undefined;
    let signalPrice: number | undefined;
    let isZeroLoss = false;

    if (i >= warmup && i >= 1) {
      const isBullBar = c.close > c.open;
      const isBearBar = c.close < c.open;
      const bbWidth = Math.max(minTickFallback * 5, topBbVal - lowBbVal);
      const prevBbWidth = Math.max(minTickFallback * 5, prevTopBbVal - prevLowBbVal);
      const maTol = bbWidth * 0.035;

      // 1. Check Extreme (MA5 High > Top BB or MA5 Low < Low BB)
      const ma5HiOutside = ma5HiVal > topBbVal;
      const ma5HiJustCrossed = ma5HiOutside && prevMa5HiVal <= prevTopBbVal;
      const isMagicSellCandle =
        ma5HiOutside && isBearBar && c.high > topBbVal && c.close < topBbVal;

      const ma5LoOutside = ma5LoVal < lowBbVal;
      const ma5LoJustCrossed = ma5LoOutside && prevMa5LoVal >= prevLowBbVal;
      const isMagicBuyCandle =
        ma5LoOutside && isBullBar && c.low < lowBbVal && c.close > lowBbVal;

      // 2. Check Momentum / CSM (Candle body closes cleanly outside Top/Low BB)
      const isCsmBuy =
        isBullBar &&
        c.close > topBbVal &&
        (c.open <= topBbVal || prev.close <= prevTopBbVal) &&
        bbWidth >= prevBbWidth * 0.95 &&
        i - state.lastCsmBar >= 2;
      const isCsmSell =
        isBearBar &&
        c.close < lowBbVal &&
        (c.open >= lowBbVal || prev.close >= prevLowBbVal) &&
        bbWidth >= prevBbWidth * 0.95 &&
        i - state.lastCsmBar >= 2;

      // 3. Check CSAK (Candle closes across Mid BB + MA5/10 High or Low without exiting Top/Low BB)
      const maxMaHi = Math.max(ma5HiVal, ma10HiVal);
      const minMaLo = Math.min(ma5LoVal, ma10LoVal);
      const prevMaxMaHi = Math.max(prevMa5HiVal, prevMa10HiVal);
      const prevMinMaLo = Math.min(prevMa5LoVal, prevMa10LoVal);

      const isCsakBuy =
        isBullBar &&
        c.close > midBbVal &&
        c.close > maxMaHi &&
        c.close <= topBbVal &&
        (prev.close <= prevMidBbVal || prev.close <= prevMaxMaHi || c.open <= midBbVal) &&
        i - state.lastCsakBar >= 3;
      const isCsakSell =
        isBearBar &&
        c.close < midBbVal &&
        c.close < minMaLo &&
        c.close >= lowBbVal &&
        (prev.close >= prevMidBbVal || prev.close >= prevMinMaLo || c.open >= midBbVal) &&
        i - state.lastCsakBar >= 3;

      // 4. Check CSK (Arah Awal cross Mid BB)
      const isCskBuy =
        !isCsakBuy &&
        !isCsmBuy &&
        isBullBar &&
        c.close > midBbVal &&
        prev.close <= prevMidBbVal &&
        state.activeTrendDir !== 'bullish' &&
        i - state.lastCskBar >= 4;
      const isCskSell =
        !isCsakSell &&
        !isCsmSell &&
        isBearBar &&
        c.close < midBbVal &&
        prev.close >= prevMidBbVal &&
        state.activeTrendDir !== 'bearish' &&
        i - state.lastCskBar >= 4;

      // 5. Check MHV (Market Hilang Volume after Extreme)
      const isMhvSell =
        state.extDir === 'bearish' &&
        !state.mhvEmittedForExt &&
        i - state.extIdx >= 2 &&
        i - state.extIdx <= 18 &&
        !isCsmBuy &&
        c.close < topBbVal &&
        c.high >= Math.min(topBbVal, ma5HiVal) - bbWidth * 0.08 &&
        c.high <= state.extExtremeLevel + bbWidth * 0.12 &&
        (isBearBar || (c.high - Math.max(c.open, c.close)) > Math.abs(c.close - c.open) * 1.1) &&
        i - state.lastMhvBar >= 3;

      const isMhvBuy =
        state.extDir === 'bullish' &&
        !state.mhvEmittedForExt &&
        i - state.extIdx >= 2 &&
        i - state.extIdx <= 18 &&
        !isCsmSell &&
        c.close > lowBbVal &&
        c.low <= Math.max(lowBbVal, ma5LoVal) + bbWidth * 0.08 &&
        c.low >= state.extExtremeLevel - bbWidth * 0.12 &&
        (isBullBar || (Math.min(c.open, c.close) - c.low) > Math.abs(c.close - c.open) * 1.1) &&
        i - state.lastMhvBar >= 3;

      // 6. Check Reentry (after CSAK or CSM when price pulls back to MA 5/10)
      const barRange = Math.max(minTickFallback, c.high - c.low);
      const reBullRejection = isBullBar || (c.close - c.low) / barRange >= 0.55;
      const reBearRejection = isBearBar || (c.high - c.close) / barRange >= 0.55;

      const hasPriorBullTrend =
        Math.max(state.lastCsakBar, state.lastCsmBar) > state.lastExtBar ||
        state.activeTrendDir === 'bullish';
      const hasPriorBearTrend =
        Math.max(state.lastCsakBar, state.lastCsmBar) > state.lastExtBar ||
        state.activeTrendDir === 'bearish';

      const isReentryBuy =
        state.activeTrendDir === 'bullish' &&
        hasPriorBullTrend &&
        !isCsmBuy &&
        !isCsakBuy &&
        c.low <= Math.max(ma5LoVal, ma10LoVal) + maTol &&
        c.close >= lowBbVal &&
        c.close > Math.min(midBbVal, ema50Val) - bbWidth * 0.12 &&
        reBullRejection &&
        i - state.lastReBar >= 3 &&
        i > Math.max(state.lastCsakBar, state.lastCsmBar);

      const isReentrySell =
        state.activeTrendDir === 'bearish' &&
        hasPriorBearTrend &&
        !isCsmSell &&
        !isCsakSell &&
        c.high >= Math.min(ma5HiVal, ma10HiVal) - maTol &&
        c.close <= topBbVal &&
        c.close < Math.max(midBbVal, ema50Val) + bbWidth * 0.12 &&
        reBearRejection &&
        i - state.lastReBar >= 3 &&
        i > Math.max(state.lastCsakBar, state.lastCsmBar);

      // Track state transitions (state updates even if a specific marker toggle is off)
      if (isCsmBuy) {
        state.activeTrendDir = 'bullish';
        state.extDir = null;
        state.lastCsmBar = i;
        state.latestState = 'MOMENTUM BUY';
        state.latestDirection = 'bullish';
      } else if (isCsmSell) {
        state.activeTrendDir = 'bearish';
        state.extDir = null;
        state.lastCsmBar = i;
        state.latestState = 'MOMENTUM SELL';
        state.latestDirection = 'bearish';
      }

      if (isCsakBuy) {
        state.activeTrendDir = 'bullish';
        state.lastCsakBar = i;
        if (!isCsmBuy) {
          state.latestState = 'CSAK BUY';
          state.latestDirection = 'bullish';
        }
      } else if (isCsakSell) {
        state.activeTrendDir = 'bearish';
        state.lastCsakBar = i;
        if (!isCsmSell) {
          state.latestState = 'CSAK SELL';
          state.latestDirection = 'bearish';
        }
      }

      if (ma5HiJustCrossed || (isMagicSellCandle && i - state.lastExtBar >= 3)) {
        state.extDir = 'bearish';
        state.extIdx = i;
        state.extExtremeLevel = c.high;
        state.mhvEmittedForExt = false;
        state.lastExtBar = i;
        if (!isCsmBuy && !isCsakBuy) {
          state.latestState = 'EXTREME SELL';
          state.latestDirection = 'bearish';
        }
      } else if (state.extDir === 'bearish' && c.high > state.extExtremeLevel) {
        state.extExtremeLevel = c.high;
      }

      if (ma5LoJustCrossed || (isMagicBuyCandle && i - state.lastExtBar >= 3)) {
        state.extDir = 'bullish';
        state.extIdx = i;
        state.extExtremeLevel = c.low;
        state.mhvEmittedForExt = false;
        state.lastExtBar = i;
        if (!isCsmSell && !isCsakSell) {
          state.latestState = 'EXTREME BUY';
          state.latestDirection = 'bullish';
        }
      } else if (state.extDir === 'bullish' && c.low < state.extExtremeLevel) {
        state.extExtremeLevel = c.low;
      }

      if (isMhvSell) {
        state.mhvEmittedForExt = true;
        state.lastMhvBar = i;
        state.latestState = 'MHV SELL';
        state.latestDirection = 'bearish';
      } else if (isMhvBuy) {
        state.mhvEmittedForExt = true;
        state.lastMhvBar = i;
        state.latestState = 'MHV BUY';
        state.latestDirection = 'bullish';
      }

      if (isReentryBuy) {
        state.lastReBar = i;
        state.latestState = 'REENTRY BUY';
        state.latestDirection = 'bullish';
      } else if (isReentrySell) {
        state.lastReBar = i;
        state.latestState = 'REENTRY SELL';
        state.latestDirection = 'bearish';
      }

      if (isCskBuy || isCskSell) {
        state.lastCskBar = i;
      }

      let candKind: BbmaSignalKind | undefined;
      let candLabel: string | undefined;
      let candDir: 'bullish' | 'bearish' | undefined;

      if (showMomentum && isCsmBuy) {
        candKind = 'CSM_BUY';
        candLabel = 'CSM';
        candDir = 'bullish';
      } else if (showMomentum && isCsmSell) {
        candKind = 'CSM_SELL';
        candLabel = 'CSM';
        candDir = 'bearish';
      } else if (showReentry && isReentryBuy) {
        candKind = 'RE_BUY';
        candLabel = 'RE';
        candDir = 'bullish';
      } else if (showReentry && isReentrySell) {
        candKind = 'RE_SELL';
        candLabel = 'RE';
        candDir = 'bearish';
      } else if (showCsak && isCsakBuy) {
        candKind = 'CSAK_BUY';
        candLabel = 'CSAK';
        candDir = 'bullish';
      } else if (showCsak && isCsakSell) {
        candKind = 'CSAK_SELL';
        candLabel = 'CSAK';
        candDir = 'bearish';
      } else if (showMhv && isMhvSell) {
        candKind = 'MHV_SELL';
        candLabel = 'MHV';
        candDir = 'bearish';
      } else if (showMhv && isMhvBuy) {
        candKind = 'MHV_BUY';
        candLabel = 'MHV';
        candDir = 'bullish';
      } else if (showExtreme && (ma5HiJustCrossed || (isMagicSellCandle && state.lastExtBar === i))) {
        candKind = isMagicSellCandle ? 'MAGIC_SELL' : 'EXT_SELL';
        candLabel = isMagicSellCandle ? 'EXT★' : 'EXT';
        candDir = 'bearish';
      } else if (showExtreme && (ma5LoJustCrossed || (isMagicBuyCandle && state.lastExtBar === i))) {
        candKind = isMagicBuyCandle ? 'MAGIC_BUY' : 'EXT_BUY';
        candLabel = isMagicBuyCandle ? 'EXT★' : 'EXT';
        candDir = 'bullish';
      } else if (showCsak && isCskBuy) {
        candKind = 'CSK_BUY';
        candLabel = 'CSK';
        candDir = 'bullish';
      } else if (showCsak && isCskSell) {
        candKind = 'CSK_SELL';
        candLabel = 'CSK';
        candDir = 'bearish';
      }

      if (candKind && candDir) {
        const zl =
          (candDir === 'bullish' && c.close >= ema50Val) ||
          (candDir === 'bearish' && c.close <= ema50Val);

        if (!zeroLossOnly || zl) {
          const offset = Math.max(minTickFallback * 10, atrVal * 0.22);
          signal = candKind;
          signalLabel = candLabel;
          signalDirection = candDir;
          isZeroLoss = zl;
          const anchored = resolveHtfSignalAnchor(c, tfSeconds, candDir, offset);
          signalTime = anchored.signalTime;
          signalPrice = anchored.signalPrice;
          state.lastSignal = signal;
          state.lastSignalTime = signalTime;
        }
      }
    }

    return {
      time: c.time,
      topBb: topBbVal,
      midBb: midBbVal,
      lowBb: lowBbVal,
      ma5High: ma5HiVal,
      ma10High: ma10HiVal,
      ma5Low: ma5LoVal,
      ma10Low: ma10LoVal,
      ema50: ema50Val,
      ...(signal
        ? {
            signal,
            signalLabel,
            signalDirection,
            signalTime,
            signalPrice,
            isZeroLoss,
          }
        : {}),
    };
  };

  const results: SmcBbmaSeriesItem[] = [];

  resolvedInputs.forEach(({ candles: rawTfCandles, label: tfLabel, tfSeconds }, seriesIdx) => {
    const slot: 1 | 2 = seriesIdx === 0 ? 1 : 2;
    let allValid = true;
    for (let i = 0; i < rawTfCandles.length; i++) {
      const c = rawTfCandles[i];
      if (
        !c ||
        !Number.isFinite(c.time) ||
        !Number.isFinite(c.open) ||
        !Number.isFinite(c.high) ||
        !Number.isFinite(c.low) ||
        !Number.isFinite(c.close) ||
        c.close <= 0
      ) {
        allValid = false;
        break;
      }
    }
    const tfCandles = allValid
      ? rawTfCandles
      : rawTfCandles.filter(
          (c) =>
            c &&
            Number.isFinite(c.time) &&
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close) &&
            c.close > 0
        );
    const n = tfCandles.length;
    if (n < 4) return;

    const cacheKey = `${symbolId || ''}|${tfLabel}|${slot}|${baseGran}|${paramsFingerprint}`;
    const cached = causalMode ? undefined : bbmaTfCache.get(cacheKey);
    const firstTime = tfCandles[0].time;
    const penultBar = tfCandles[n - 2];
    const lastBar = tfCandles[n - 1];
    const emaK = 2 / (emaTrendPeriod + 1);
    const warmup = Math.min(n - 1, Math.max(bbPeriod, maSlowPeriod, 12));
    const histWindowSize = Math.max(bbPeriod, maSlowPeriod);

    // Case 0: Exact cache hit (nothing changed for this TF)
    if (
      cached &&
      cached.n === n &&
      cached.firstTime === firstTime &&
      cached.firstBaseTime === firstBaseTime &&
      sameOhlcBar(cached.penultBar, penultBar) &&
      sameOhlcBar(cached.lastBar, lastBar) &&
      (tfSeconds <= baseGran ||
        (cached.baseLastTime === baseLastTime &&
          cached.baseLastHigh === baseLastHigh &&
          cached.baseLastLow === baseLastLow &&
          cached.baseLastClose === baseLastClose))
    ) {
      touchBbmaCache(cacheKey, cached);
      results.push({ ...cached.seriesItem, mtfCode: undefined, mtfDirection: undefined });
      return;
    }

    const advanceOneBarFromCheckpoint = (
      cp: BbmaEngineCheckpoint,
      barIdx: number,
      bar: Candle,
      totalCount: number,
      totalPriceSum: number
    ): { point: SmcBbmaBarPoint; nextCheckpoint: BbmaEngineCheckpoint } => {
      const prev = cp.prevBar;
      const trVal = Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - prev.close),
        Math.abs(bar.low - prev.close)
      );
      const atrVal = barIdx < 14 ? (cp.prevAtr14 * barIdx + trVal) / (barIdx + 1) : (cp.prevAtr14 * 13 + trVal) / 14;
      const avgPrice = totalPriceSum / totalCount;
      const minTickFallback = Math.max(1e-8, avgPrice * 1e-5);

      const { mean, stdDev } = computeBbAtTail(cp.recentCloses, bar.close, bbPeriod, barIdx);
      const topBbVal = mean + bbDeviation * stdDev;
      const midBbVal = mean;
      const lowBbVal = mean - bbDeviation * stdDev;

      const ma5HiVal = computeLwmaAtTail(cp.recentHighs, bar.high, maFastPeriod, barIdx);
      const ma10HiVal = computeLwmaAtTail(cp.recentHighs, bar.high, maSlowPeriod, barIdx);
      const ma5LoVal = computeLwmaAtTail(cp.recentLows, bar.low, maFastPeriod, barIdx);
      const ma10LoVal = computeLwmaAtTail(cp.recentLows, bar.low, maSlowPeriod, barIdx);

      const ema50Val =
        barIdx < emaTrendPeriod
          ? (cp.priceSumBefore + bar.close) / (barIdx + 1)
          : bar.close * emaK + cp.prevEma50 * (1 - emaK);

      const stateCopy = {
        extDir: cp.extDir,
        extIdx: cp.extIdx,
        extExtremeLevel: cp.extExtremeLevel,
        mhvEmittedForExt: cp.mhvEmittedForExt,
        activeTrendDir: cp.activeTrendDir,
        lastExtBar: cp.lastExtBar,
        lastMhvBar: cp.lastMhvBar,
        lastCsmBar: cp.lastCsmBar,
        lastCsakBar: cp.lastCsakBar,
        lastCskBar: cp.lastCskBar,
        lastReBar: cp.lastReBar,
        latestState: cp.latestState,
        latestDirection: cp.latestDirection,
        lastSignal: cp.lastSignal,
        lastSignalTime: cp.lastSignalTime,
      };

      const point = evalSignalAndAdvanceState(
        barIdx,
        bar,
        prev,
        warmup,
        minTickFallback,
        atrVal,
        topBbVal,
        cp.prevTopBb,
        midBbVal,
        cp.prevMidBb,
        lowBbVal,
        cp.prevLowBb,
        ma5HiVal,
        cp.prevMa5High,
        ma10HiVal,
        cp.prevMa10High,
        ma5LoVal,
        cp.prevMa5Low,
        ma10LoVal,
        cp.prevMa10Low,
        ema50Val,
        tfSeconds,
        stateCopy
      );

      const nextCloses = cp.recentCloses.slice(-(histWindowSize - 1));
      nextCloses.push(bar.close);
      const nextHighs = cp.recentHighs.slice(-(histWindowSize - 1));
      nextHighs.push(bar.high);
      const nextLows = cp.recentLows.slice(-(histWindowSize - 1));
      nextLows.push(bar.low);

      const nextCheckpoint: BbmaEngineCheckpoint = {
        barIdx,
        prevBar: bar,
        recentCloses: nextCloses,
        recentHighs: nextHighs,
        recentLows: nextLows,
        priceSumBefore: cp.priceSumBefore + bar.close,
        prevAtr14: atrVal,
        prevTopBb: topBbVal,
        prevMidBb: midBbVal,
        prevLowBb: lowBbVal,
        prevMa5High: ma5HiVal,
        prevMa10High: ma10HiVal,
        prevMa5Low: ma5LoVal,
        prevMa10Low: ma10LoVal,
        prevEma50: ema50Val,
        ...stateCopy,
      };

      return { point, nextCheckpoint };
    };

    // Case 1: Live tick incremental update (same n, only lastBar changed)
    if (
      cached &&
      n >= 25 &&
      cached.n === n &&
      cached.firstTime === firstTime &&
      cached.firstBaseTime === firstBaseTime &&
      cached.snapAtNMinus1 &&
      sameOhlcBar(cached.penultBar, penultBar)
    ) {
      const cp = cached.snapAtNMinus1;
      const totalPriceSum = cp.priceSumBefore + lastBar.close;
      const { point: updatedLastPoint, nextCheckpoint: afterLast } = advanceOneBarFromCheckpoint(
        cp,
        n - 1,
        lastBar,
        n,
        totalPriceSum
      );
      const nextPoints = cached.seriesItem.points.slice();
      nextPoints[nextPoints.length - 1] = updatedLastPoint;

      const ema50Bias: 'bullish' | 'bearish' | 'neutral' =
        lastBar.close > afterLast.prevEma50
          ? 'bullish'
          : lastBar.close < afterLast.prevEma50
            ? 'bearish'
            : 'neutral';

      const seriesItem: SmcBbmaSeriesItem = {
        id: `bbma_${slot}_${tfLabel}`,
        tfSlot: slot,
        timeframeStr: tfLabel,
        tfSeconds,
        points: nextPoints,
        latestState: afterLast.latestState,
        latestDirection: afterLast.latestDirection,
        ema50Bias,
        lastSignal: afterLast.lastSignal,
        lastSignalTime: afterLast.lastSignalTime,
      };

      touchBbmaCache(cacheKey, {
        ...cached,
        lastBar: { ...lastBar },
        baseLastTime,
        baseLastHigh,
        baseLastLow,
        baseLastClose,
        seriesItem,
      });
      results.push({ ...seriesItem, mtfCode: undefined, mtfDirection: undefined });
      return;
    }

    // Case 2: New bar opened (n === cached.n + 1, penultimate time matches previous lastBar)
    if (
      cached &&
      n >= 25 &&
      n === cached.n + 1 &&
      cached.firstTime === firstTime &&
      cached.firstBaseTime === firstBaseTime &&
      cached.snapAtNMinus1 &&
      penultBar.time === cached.lastBar.time &&
      sameOhlcBar(tfCandles[n - 3], cached.penultBar)
    ) {
      const cpPrev = cached.snapAtNMinus1;
      const totalPriceSum = cpPrev.priceSumBefore + penultBar.close + lastBar.close;
      const { point: updatedPenultPoint, nextCheckpoint: nextSnapNMinus1 } =
        advanceOneBarFromCheckpoint(cpPrev, n - 2, penultBar, n, totalPriceSum);
      const { point: newLastPoint, nextCheckpoint: afterLast } = advanceOneBarFromCheckpoint(
        nextSnapNMinus1,
        n - 1,
        lastBar,
        n,
        totalPriceSum
      );

      const nextPoints = cached.seriesItem.points.slice();
      nextPoints[nextPoints.length - 1] = updatedPenultPoint;
      nextPoints.push(newLastPoint);

      const ema50Bias: 'bullish' | 'bearish' | 'neutral' =
        lastBar.close > afterLast.prevEma50
          ? 'bullish'
          : lastBar.close < afterLast.prevEma50
            ? 'bearish'
            : 'neutral';

      const seriesItem: SmcBbmaSeriesItem = {
        id: `bbma_${slot}_${tfLabel}`,
        tfSlot: slot,
        timeframeStr: tfLabel,
        tfSeconds,
        points: nextPoints,
        latestState: afterLast.latestState,
        latestDirection: afterLast.latestDirection,
        ema50Bias,
        lastSignal: afterLast.lastSignal,
        lastSignalTime: afterLast.lastSignalTime,
      };

      touchBbmaCache(cacheKey, {
        n,
        firstTime,
        firstBaseTime,
        trimStartIdx: cached.trimStartIdx,
        penultBar: { ...penultBar },
        lastBar: { ...lastBar },
        baseLastTime,
        baseLastHigh,
        baseLastLow,
        baseLastClose,
        snapAtNMinus2: cpPrev,
        snapAtNMinus1: nextSnapNMinus1,
        seriesItem,
      });
      results.push({ ...seriesItem, mtfCode: undefined, mtfDirection: undefined });
      return;
    }

    // Case 3: Full O(N) calculation (cold start / history prepend / settings switch)
    const closes = new Float64Array(n);
    const highs = new Float64Array(n);
    const lows = new Float64Array(n);
    const tr = new Float64Array(n);
    const atr14 = new Float64Array(n);
    const topBb = new Float64Array(n);
    const midBb = new Float64Array(n);
    const lowBb = new Float64Array(n);
    const ma5High = new Float64Array(n);
    const ma10High = new Float64Array(n);
    const ma5Low = new Float64Array(n);
    const ma10Low = new Float64Array(n);
    const ema50 = new Float64Array(n);

    let priceSum = 0;
    for (let i = 0; i < n; i++) {
      const c = tfCandles[i];
      closes[i] = c.close;
      highs[i] = c.high;
      lows[i] = c.low;
      priceSum += c.close;
      if (i === 0) {
        tr[i] = Math.max(0, c.high - c.low);
      } else {
        const prevC = tfCandles[i - 1].close;
        tr[i] = Math.max(c.high - c.low, Math.abs(c.high - prevC), Math.abs(c.low - prevC));
      }
    }

    let atrWarmup = 0;
    for (let i = 0; i < n; i++) {
      if (i < 14) {
        atrWarmup += tr[i];
        atr14[i] = atrWarmup / (i + 1);
      } else {
        atr14[i] = (atr14[i - 1] * 13 + tr[i]) / 14;
      }
    }

    const avgPrice = priceSum / n;
    const minTickFallback = Math.max(1e-8, avgPrice * 1e-5);

    // Exact O(N) Bollinger Bands (Close, Period=20, Dev=2) with periodic anchor refresh
    let bbAnchor = closes[0];
    let bbSum = 0;
    let bbSumSq = 0;
    for (let i = 0; i < n; i++) {
      if (i >= bbPeriod && (i & 1023) === 0) {
        bbAnchor = closes[i];
        bbSum = 0;
        bbSumSq = 0;
        const start = i - bbPeriod + 1;
        for (let k = start; k <= i; k++) {
          const d = closes[k] - bbAnchor;
          bbSum += d;
          bbSumSq += d * d;
        }
      } else {
        const dAdd = closes[i] - bbAnchor;
        bbSum += dAdd;
        bbSumSq += dAdd * dAdd;
        if (i >= bbPeriod) {
          const dRem = closes[i - bbPeriod] - bbAnchor;
          bbSum -= dRem;
          bbSumSq -= dRem * dRem;
        }
      }
      const winLen = i < bbPeriod ? i + 1 : bbPeriod;
      const meanShift = bbSum / winLen;
      const mean = bbAnchor + meanShift;
      const variance = Math.max(0, bbSumSq / winLen - meanShift * meanShift);
      const stdDev = Math.sqrt(variance);
      midBb[i] = mean;
      topBb[i] = mean + bbDeviation * stdDev;
      lowBb[i] = mean - bbDeviation * stdDev;
    }

    // Exact O(N) LWMA 5 & 10 High/Low
    computeLwmaSeries(highs, maFastPeriod, ma5High);
    computeLwmaSeries(highs, maSlowPeriod, ma10High);
    computeLwmaSeries(lows, maFastPeriod, ma5Low);
    computeLwmaSeries(lows, maSlowPeriod, ma10Low);

    // EMA 50
    let emaSeedSum = 0;
    const emaSeedCount = Math.min(n, emaTrendPeriod);
    for (let i = 0; i < n; i++) {
      if (i < emaSeedCount) {
        emaSeedSum += closes[i];
        ema50[i] = emaSeedSum / (i + 1);
      } else {
        ema50[i] = closes[i] * emaK + ema50[i - 1] * (1 - emaK);
      }
    }

    const state = {
      extDir: null as 'bullish' | 'bearish' | null,
      extIdx: -99,
      extExtremeLevel: 0,
      mhvEmittedForExt: false,
      activeTrendDir: null as 'bullish' | 'bearish' | null,
      lastExtBar: -99,
      lastMhvBar: -99,
      lastCsmBar: -99,
      lastCsakBar: -99,
      lastCskBar: -99,
      lastReBar: -99,
      latestState: 'SIDEWAYS',
      latestDirection: 'neutral' as 'bullish' | 'bearish' | 'neutral',
      lastSignal: undefined as BbmaSignalKind | undefined,
      lastSignalTime: undefined as number | undefined,
    };

    // Run full warmup from bar 0, but only allocate emitted point objects from chart visible window start
    const anchorTime = firstBaseTime - tfSeconds * 2;
    const rawTrimIdx = findFirstCandleIndexAtOrAfter(tfCandles, anchorTime);
    const trimStartIdx = Math.min(n - 2, Math.max(0, rawTrimIdx - 2));
    const points: SmcBbmaBarPoint[] = new Array(n - trimStartIdx);

    let snapAtNMinus2: BbmaEngineCheckpoint | null = null;
    let snapAtNMinus1: BbmaEngineCheckpoint | null = null;
    let runningPriceSum = 0;

    const captureCheckpointAt = (idx: number, priceSumUpToIdx: number): BbmaEngineCheckpoint => {
      const startHist = Math.max(0, idx - histWindowSize + 1);
      const rc: number[] = [];
      const rh: number[] = [];
      const rl: number[] = [];
      for (let k = startHist; k <= idx; k++) {
        rc.push(closes[k]);
        rh.push(highs[k]);
        rl.push(lows[k]);
      }
      return {
        barIdx: idx,
        prevBar: { ...tfCandles[idx] },
        recentCloses: rc,
        recentHighs: rh,
        recentLows: rl,
        priceSumBefore: priceSumUpToIdx,
        prevAtr14: atr14[idx],
        prevTopBb: topBb[idx],
        prevMidBb: midBb[idx],
        prevLowBb: lowBb[idx],
        prevMa5High: ma5High[idx],
        prevMa10High: ma10High[idx],
        prevMa5Low: ma5Low[idx],
        prevMa10Low: ma10Low[idx],
        prevEma50: ema50[idx],
        extDir: state.extDir,
        extIdx: state.extIdx,
        extExtremeLevel: state.extExtremeLevel,
        mhvEmittedForExt: state.mhvEmittedForExt,
        activeTrendDir: state.activeTrendDir,
        lastExtBar: state.lastExtBar,
        lastMhvBar: state.lastMhvBar,
        lastCsmBar: state.lastCsmBar,
        lastCsakBar: state.lastCsakBar,
        lastCskBar: state.lastCskBar,
        lastReBar: state.lastReBar,
        latestState: state.latestState,
        latestDirection: state.latestDirection,
        lastSignal: state.lastSignal,
        lastSignalTime: state.lastSignalTime,
      };
    };

    for (let i = 0; i < n; i++) {
      const c = tfCandles[i];
      runningPriceSum += c.close;
      const prev = i > 0 ? tfCandles[i - 1] : c;
      const pt = evalSignalAndAdvanceState(
        i,
        c,
        prev,
        warmup,
        minTickFallback,
        atr14[i],
        topBb[i],
        i > 0 ? topBb[i - 1] : topBb[i],
        midBb[i],
        i > 0 ? midBb[i - 1] : midBb[i],
        lowBb[i],
        i > 0 ? lowBb[i - 1] : lowBb[i],
        ma5High[i],
        i > 0 ? ma5High[i - 1] : ma5High[i],
        ma10High[i],
        i > 0 ? ma10High[i - 1] : ma10High[i],
        ma5Low[i],
        i > 0 ? ma5Low[i - 1] : ma5Low[i],
        ma10Low[i],
        i > 0 ? ma10Low[i - 1] : ma10Low[i],
        ema50[i],
        tfSeconds,
        state
      );

      if (i >= trimStartIdx) {
        points[i - trimStartIdx] = pt;
      }
      if (i === n - 3) {
        snapAtNMinus2 = captureCheckpointAt(i, runningPriceSum);
      } else if (i === n - 2) {
        snapAtNMinus1 = captureCheckpointAt(i, runningPriceSum);
      }
    }

    const lastEma = ema50[n - 1];
    const ema50Bias: 'bullish' | 'bearish' | 'neutral' =
      lastBar.close > lastEma ? 'bullish' : lastBar.close < lastEma ? 'bearish' : 'neutral';

    const seriesItem: SmcBbmaSeriesItem = {
      id: `bbma_${slot}_${tfLabel}`,
      tfSlot: slot,
      timeframeStr: tfLabel,
      tfSeconds,
      points,
      latestState: state.latestState,
      latestDirection: state.latestDirection,
      ema50Bias,
      lastSignal: state.lastSignal,
      lastSignalTime: state.lastSignalTime,
    };

    if (!causalMode) {
      touchBbmaCache(cacheKey, {
        n,
        firstTime,
        firstBaseTime,
        trimStartIdx,
        penultBar: { ...penultBar },
        lastBar: { ...lastBar },
        baseLastTime,
        baseLastHigh,
        baseLastLow,
        baseLastClose,
        snapAtNMinus2,
        snapAtNMinus1,
        seriesItem,
      });
    }

    results.push({ ...seriesItem, mtfCode: undefined, mtfDirection: undefined });
  });

  // Synthesize Multi-Timeframe BBMA Code (REM, REE, RRE, RME or 2-TF alignment)
  if (results.length >= 2) {
    const htfToLtf = [...results].sort((a, b) => b.tfSeconds - a.tfSeconds);
    const toCodeChar = (state: string): string => {
      if (state.startsWith('REENTRY') || state.startsWith('CSAK')) return 'R';
      if (state.startsWith('EXTREME')) return 'E';
      if (state.startsWith('MHV') || state.startsWith('MOMENTUM')) return 'M';
      return '·';
    };
    let mtfCode: string | undefined;
    let mtfDirection: 'bullish' | 'bearish' | 'neutral' = 'neutral';

    if (htfToLtf.length >= 3) {
      const h = htfToLtf[0];
      const m = htfToLtf[1];
      const l = htfToLtf[2];
      const c1 = toCodeChar(h.latestState);
      const c2 = toCodeChar(m.latestState);
      const c3 = toCodeChar(l.latestState);
      const combo = `${c1}${c2}${c3}`;
      if (
        (combo === 'REM' && l.latestState.startsWith('MHV')) ||
        combo === 'REE' ||
        combo === 'RRE' ||
        (combo === 'RME' && m.latestState.startsWith('MOMENTUM'))
      ) {
        mtfCode = `${combo} (${h.timeframeStr}·${m.timeframeStr}·${l.timeframeStr})`;
        mtfDirection = h.latestDirection !== 'neutral' ? h.latestDirection : h.ema50Bias;
      } else if (
        h.latestDirection !== 'neutral' &&
        h.latestDirection === m.latestDirection &&
        m.latestDirection === l.latestDirection
      ) {
        mtfCode = `3TF ${h.latestDirection === 'bullish' ? 'BULL' : 'BEAR'} (${combo})`;
        mtfDirection = h.latestDirection;
      } else {
        mtfCode = `${h.timeframeStr}:${c1} · ${m.timeframeStr}:${c2} · ${l.timeframeStr}:${c3}`;
        mtfDirection = h.ema50Bias;
      }
    } else {
      const h = htfToLtf[0];
      const l = htfToLtf[1];
      const c1 = toCodeChar(h.latestState);
      const c2 = toCodeChar(l.latestState);
      if (h.latestDirection !== 'neutral' && h.latestDirection === l.latestDirection) {
        mtfCode = `${h.timeframeStr}+${l.timeframeStr} ${h.latestDirection === 'bullish' ? 'SEARAH BUY' : 'SEARAH SELL'}`;
        mtfDirection = h.latestDirection;
      } else if (c1 === 'R' && (c2 === 'E' || c2 === 'M')) {
        mtfCode = `${h.timeframeStr} RE + ${l.timeframeStr} ${l.latestState.split(' ')[0]}`;
        mtfDirection = h.latestDirection !== 'neutral' ? h.latestDirection : h.ema50Bias;
      } else {
        mtfCode = `${h.timeframeStr}:${c1} · ${l.timeframeStr}:${c2}`;
        mtfDirection = h.ema50Bias;
      }
    }

    for (const item of results) {
      item.mtfCode = mtfCode;
      item.mtfDirection = mtfDirection;
    }
  }

  return results;
}

/**
 * 12. PATTERNS (HARMONIC, REVERSAL & CONTINUATION — Duo Multi-Timeframe)
 * Mendeteksi 38 motif pola:
 * - Harmonic (22): Bat, ALT Bat, Butterfly, Crab, Gartley, Deep Crab, Shark, AB=CD, ALT AB=CD, 5-0, Three Drives (Bull & Bear)
 * - Reversal (10): Double Top/Bottom, Head & Shoulders / Inv. H&S, Triple Top/Bottom, Rising/Bull Wedge, Expanding Triangle
 * - Continuation (6): Pennant, Falling/Rising Wedge, Flag (Bull & Bear)
 * Semua pola terkonfirmasi tetap tersimpan permanen di chart (tidak hilang saat candle baru muncul).
 */
export function calculateButterflyPatterns(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcButterflyPatternItem[] {
  if (!settings.showButterfly) return [];
  if (!baseCandles || baseCandles.length < 14) return [];

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'butterfly');
  if (timeframes.length === 0) return [];

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;

  const mapVertexToBase = (
    node: { time: number; price: number },
    kind: 'H' | 'L',
    tfSeconds: number
  ): SmcButterflyVertex => {
    if (tfSeconds <= baseGran) {
      return { time: node.time, price: node.price };
    }
    const winStart = node.time;
    const winEnd = winStart + tfSeconds;
    const startK = findFirstCandleIndexAtOrAfter(baseCandles, winStart);
    let bestTime = node.time;
    let bestPrice = node.price;
    let found = false;
    for (let k = startK; k < baseCandles.length; k++) {
      const bc = baseCandles[k];
      if (bc.time >= winEnd) break;
      const candidatePrice = kind === 'H' ? bc.high : bc.low;
      if (!found) {
        found = true;
        bestTime = bc.time;
        bestPrice = candidatePrice;
      } else if (kind === 'H' ? candidatePrice > bestPrice : candidatePrice < bestPrice) {
        bestPrice = candidatePrice;
        bestTime = bc.time;
      }
    }
    return found ? { time: bestTime, price: bestPrice } : { time: node.time, price: node.price };
  };

  const results: SmcButterflyPatternItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {

    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap
    );
    if (!rawTfCandles || rawTfCandles.length < 10) return;

    const tfCandles = rawTfCandles.filter(
      (c) =>
        c &&
        Number.isFinite(c.time) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.high >= c.low
    );
    if (tfCandles.length < 10) return;

    const detected = detectPatternsForTimeframe({
      tfCandles,
      tfLabel,
      tfSeconds,
      slot,
      settings,
      mapVertexToBase,
    });

    results.push(...detected);
  });

  return results;
}

export const calculatePatterns = calculateButterflyPatterns;

/**
 * 13. OCL (OPEN CLOSE LEVEL — MSNR Duo Multi-Timeframe)
 * Mengikuti metodologi MSNR (Malaysian Support & Resistance):
 * - Fokus pada titik pertemuan/transisi body candle (Close candle pertama & Open candle kedua)
 *   dari rangkaian candlestick searah (minimal 2 candle Bullish berurutan untuk Support OCL,
 *   atau minimal 2 candle Bearish berurutan untuk Resistance OCL).
 * - Mengabaikan noise sumbu ekstrem untuk menentukan level garis OCL utama.
 * - Melacak status siklus hidup MSNR secara kausal:
 *   1. FRESH  : Belum pernah tersentuh/diretest sejak terbentuk (probabilitas tertinggi).
 *   2. USED   : Sudah pernah tersentuh/diretest tanpa tembus (kekuatan menurun).
 *   3. BROKEN : Sudah ditembus oleh Close (atau Wick) melewati zona OCL.
 */
export function calculateOclLevels(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  options?: { causalSignalMode?: boolean }
): SmcOclItem[] {
  if (!settings.showOcl) return [];
  if (!baseCandles || baseCandles.length < 4) return [];

  const causalMode = Boolean(options?.causalSignalMode);
  const baseMaxCloseTime =
    baseCandles.length > 0
      ? baseCandles[baseCandles.length - 1].time + Math.max(1, currentGranularity)
      : Infinity;

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'ocl');
  if (timeframes.length === 0) return [];

  const minConsecutive = Math.max(2, Math.min(6, Math.round(settings.oclMinConsecutive ?? 2)));
  const minBodyAtr = Math.max(0, Math.min(2.5, Number(settings.oclMinBodyAtr ?? 0.3)));
  const maxPerSide = Math.max(1, Math.min(5000, Math.round(settings.oclMaxZonesPerSide ?? 3)));
  const zoneAtrWidth = Math.max(0.03, Math.min(1.0, Number(settings.oclZoneAtrWidth ?? 0.15)));
  const breakMethod = settings.oclBreakMethod === 'Wick' ? 'Wick' : 'Close';
  const touchFilter = settings.oclTouchFilter || 'FreshAndUsed';

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const baseLastTime = baseCandles[baseCandles.length - 1].time;
  const targetFutureTime = baseLastTime + 10 * baseGran;
  const baseFirstTime = baseCandles[0].time;

  const oclResultKey = `${symbolId || ''}|${baseGran}|${causalMode ? 1 : 0}|${minConsecutive}|${minBodyAtr}|${maxPerSide}|${zoneAtrWidth}|${breakMethod}|${touchFilter}|${settings.oclCombineZones ? 1 : 0}|${timeframes.map((t) => `${t.slot}:${t.tfStr}`).join(',')}|${candleTailFingerprint(baseCandles)}`;
  const oclCachedResult = oclResultCache.get(oclResultKey);
  if (oclCachedResult) {
    return oclCachedResult;
  }

  const allOcls: SmcOclItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {

    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap,
      causalMode ? { excludeUnclosedHtf: true, maxAllowedCloseTime: baseMaxCloseTime } : undefined
    );
    if (!rawTfCandles || rawTfCandles.length < minConsecutive + 2) return;

    const tfCandles = areCandlesAllValidOhlc(rawTfCandles)
      ? rawTfCandles
      : rawTfCandles.filter(
          (c) =>
            c &&
            Number.isFinite(c.time) &&
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close)
        );
    if (tfCandles.length < minConsecutive + 2) return;

    const baseLen = baseCandles.length;
    const baseLastBar = baseCandles[baseLen - 1];
    const basePrevClosedBar = baseLen >= 2 ? baseCandles[baseLen - 2] : undefined;
    const rawLastIdx = rawTfCandles.length - 1;
    const rawPrevClosed = rawLastIdx >= 1 ? rawTfCandles[rawLastIdx - 1] : undefined;
    const oclClosedBucket = `${symbolId || ''}|${baseGran}|${slot}|${tfStr}|${minConsecutive}|${minBodyAtr}|${zoneAtrWidth}|${breakMethod}`;
    const oclClosedKey =
      !causalMode && basePrevClosedBar && rawPrevClosed
        ? `${rawTfCandles.length}|${rawPrevClosed.time}|${rawPrevClosed.high}|${rawPrevClosed.low}|${rawPrevClosed.close}|${baseLen}|${baseFirstTime}|${basePrevClosedBar.time}|${basePrevClosedBar.close}`
        : '';

    const selectTopSide = (list: SmcOclItem[]): SmcOclItem[] => {
      if (list.length <= maxPerSide) return list;
      if (touchFilter === 'All') {
        const activeOnes = list.filter((x) => x.status !== 'broken');
        const brokenOnes = list.filter((x) => x.status === 'broken');
        if (activeOnes.length >= maxPerSide) {
          return activeOnes.slice(-maxPerSide);
        }
        return [...brokenOnes.slice(-(maxPerSide - activeOnes.length)), ...activeOnes];
      }
      return list.slice(-maxPerSide);
    };

    if (oclClosedKey) {
      const cachedOcl = oclClosedCache.get(oclClosedBucket);
      if (cachedOcl && cachedOcl.closedKey === oclClosedKey) {
        const bullFast: SmcOclItem[] = [];
        const bearFast: SmcOclItem[] = [];
        const snaps = cachedOcl.snapshots;
        for (let si = 0; si < snaps.length; si++) {
          const sn = snaps[si];
          let status = sn.status;
          let touchCount = sn.touchCount;
          let firstTouchTime = sn.firstTouchTime;
          let breakTime = sn.breakTime;
          if (!sn.brokenEarly && status !== 'broken' && sn.minCheckTime <= baseLastBar.time) {
            if (sn.type === 'bullish') {
              const isBroken = breakMethod === 'Wick' ? baseLastBar.low < sn.bottom : baseLastBar.close < sn.bottom;
              if (isBroken) {
                status = 'broken';
                breakTime = baseLastBar.time;
              } else {
                const touchedNow = baseLastBar.low <= sn.top;
                if (touchedNow && !sn.inZone) {
                  touchCount += 1;
                  if (firstTouchTime === undefined) firstTouchTime = baseLastBar.time;
                  status = 'used';
                }
              }
            } else {
              const isBroken = breakMethod === 'Wick' ? baseLastBar.high > sn.top : baseLastBar.close > sn.top;
              if (isBroken) {
                status = 'broken';
                breakTime = baseLastBar.time;
              } else {
                const touchedNow = baseLastBar.high >= sn.bottom;
                if (touchedNow && !sn.inZone) {
                  touchCount += 1;
                  if (firstTouchTime === undefined) firstTouchTime = baseLastBar.time;
                  status = 'used';
                }
              }
            }
          }
          if (touchFilter === 'FreshOnly' && status !== 'fresh') continue;
          if (touchFilter === 'FreshAndUsed' && status === 'broken') continue;

          const targetList = sn.type === 'bullish' ? bullFast : bearFast;
          const minSpacing = sn.atr * 0.35;
          const existingIdx = targetList.findIndex(
            (existing) =>
              existing.status !== 'broken' &&
              Math.abs(existing.linePrice - sn.linePrice) < minSpacing
          );
          if (existingIdx !== -1) {
            if (targetList[existingIdx].status === 'used' && status === 'fresh') {
              targetList.splice(existingIdx, 1);
            } else if (status !== 'broken') {
              continue;
            }
          }
          targetList.push({
            id: `ocl_${sn.type}_${cachedOcl.tfLabel}_${sn.c2Time}`,
            type: sn.type,
            linePrice: sn.linePrice,
            top: sn.top,
            bottom: sn.bottom,
            c1Close: sn.c1Close,
            c2Open: sn.c2Open,
            startTime: sn.mappedStartTime,
            endTime: status === 'broken' && breakTime ? breakTime : targetFutureTime,
            timeframeStr: cachedOcl.tfLabel,
            tfSlot: slot,
            status,
            touchCount,
            firstTouchTime,
            breakTime,
            confirmedTime: sn.confirmedTime,
          });
        }
        allOcls.push(...selectTopSide(bullFast), ...selectTopSide(bearFast));
        return;
      }
    }

    const atrs = computeAtr(tfCandles, 14);
    const getCausalOclAtr = (idx: number): number => {
      for (let k = idx; k >= 0; k--) {
        if (atrs[k] > 0) return atrs[k];
      }
      const c = tfCandles[idx];
      return Math.max(1e-9, c ? Math.max(c.high - c.low, c.close * 0.002) : 1);
    };

    const bullCandidates: SmcOclItem[] = [];
    const bearCandidates: SmcOclItem[] = [];
    const oclClosedSnapshots: OclClosedCandidateSnapshot[] = [];

    // In causalMode all candles in tfCandles are already closed; chart mode skips the forming bar at length - 1
    const loopEnd = causalMode ? tfCandles.length : tfCandles.length - 1;
    for (let i = minConsecutive - 1; i < loopEnd; i++) {
      const c2 = tfCandles[i];
      const c1 = tfCandles[i - 1];

      let allBull = true;
      let allBear = true;
      for (let k = 0; k < minConsecutive; k++) {
        const ck = tfCandles[i - k];
        if (ck.close <= ck.open) allBull = false;
        if (ck.close >= ck.open) allBear = false;
      }

      if (!allBull && !allBear) continue;
      if (allBull && c2.close <= c1.close) continue;
      if (allBear && c2.close >= c1.close) continue;

      const atr = getCausalOclAtr(i);
      const body1 = Math.abs(c1.close - c1.open);
      const body2 = Math.abs(c2.close - c2.open);
      const range1 = Math.max(c1.high - c1.low, body1, 1e-12);
      const range2 = Math.max(c2.high - c2.low, body2, 1e-12);

      if (minBodyAtr > 0) {
        const avgBody = (body1 + body2) * 0.5;
        if (avgBody < atr * minBodyAtr) continue;
        if (Math.min(body1, body2) < atr * minBodyAtr * 0.35) continue;
        if (body1 / range1 < 0.08 || body2 / range2 < 0.08) continue;
      }

      const type: 'bullish' | 'bearish' = allBull ? 'bullish' : 'bearish';
      const linePrice = (c1.close + c2.open) * 0.5;
      const halfPad = atr * zoneAtrWidth * 0.5;
      const top = Math.max(c1.close, c2.open, linePrice + halfPad);
      const bottom = Math.min(c1.close, c2.open, linePrice - halfPad);

      const confirmedTime = c2.time + (tfSeconds > 0 ? tfSeconds : baseGran);

      // Map c2 open candle timestamp onto active chart baseCandles when HTF > chart TF
      let mappedStartTime = c2.time;
      if (tfSeconds > baseGran) {
        const startK = findFirstCandleIndexAtOrAfter(baseCandles, c2.time);
        if (startK < baseCandles.length && baseCandles[startK].time < c2.time + tfSeconds) {
          mappedStartTime = baseCandles[startK].time;
        }
      }

      if (causalMode) {
        const targetList = type === 'bullish' ? bullCandidates : bearCandidates;
        targetList.push({
          id: `ocl_${type}_${tfLabel}_${c2.time}`,
          type,
          linePrice,
          top,
          bottom,
          c1Close: c1.close,
          c2Open: c2.open,
          startTime: mappedStartTime,
          endTime: targetFutureTime,
          timeframeStr: tfLabel,
          tfSlot: slot,
          status: 'fresh',
          touchCount: 0,
          confirmedTime,
        });
        continue;
      }

      // Causal lifecycle scan for chart display: Fresh -> Used (retest) -> Broken (penetration)
      const oclState: {
        status: 'fresh' | 'used' | 'broken';
        touchCount: number;
        inZone: boolean;
        firstTouchTime?: number;
        breakTime?: number;
      } = {
        status: 'fresh',
        touchCount: 0,
        inZone: false,
      };

      const scanBar = (b: Candle): boolean => {
        if (type === 'bullish') {
          const isBroken = breakMethod === 'Wick' ? b.low < bottom : b.close < bottom;
          if (isBroken) {
            oclState.status = 'broken';
            oclState.breakTime = b.time;
            return true;
          }
          const touchedNow = b.low <= top;
          if (touchedNow && !oclState.inZone) {
            oclState.touchCount += 1;
            if (oclState.firstTouchTime === undefined) oclState.firstTouchTime = b.time;
            oclState.status = 'used';
            oclState.inZone = true;
          } else if (!touchedNow) {
            oclState.inZone = false;
          }
        } else {
          const isBroken = breakMethod === 'Wick' ? b.high > top : b.close > top;
          if (isBroken) {
            oclState.status = 'broken';
            oclState.breakTime = b.time;
            return true;
          }
          const touchedNow = b.high >= bottom;
          if (touchedNow && !oclState.inZone) {
            oclState.touchCount += 1;
            if (oclState.firstTouchTime === undefined) oclState.firstTouchTime = b.time;
            oclState.status = 'used';
            oclState.inZone = true;
          } else if (!touchedNow) {
            oclState.inZone = false;
          }
        }
        return false;
      };

      // 1. Check any HTF candles that predate baseCandles[0]
      let brokenEarly = false;
      if (confirmedTime < baseFirstTime) {
        for (let j = i + 1; j < tfCandles.length; j++) {
          if (tfCandles[j].time >= baseFirstTime) break;
          if (scanBar(tfCandles[j])) {
            brokenEarly = true;
            break;
          }
        }
      }

      // 2. Scan exact chart baseCandles for bar-accurate retest/mitigation
      const minCheckTime = Math.max(confirmedTime, baseFirstTime);
      let closedStatus: 'fresh' | 'used' | 'broken' = oclState.status;
      let closedTouchCount = oclState.touchCount;
      let closedInZone = oclState.inZone;
      let closedFirstTouchTime = oclState.firstTouchTime;
      let closedBreakTime = oclState.breakTime;
      let savedBeforeLast = false;

      if (!brokenEarly) {
        const startBIdx = findFirstCandleIndexAtOrAfter(baseCandles, minCheckTime);
        const lastBaseIdx = baseCandles.length - 1;
        for (let bIdx = startBIdx; bIdx < baseCandles.length; bIdx++) {
          if (bIdx === lastBaseIdx) {
            closedStatus = oclState.status;
            closedTouchCount = oclState.touchCount;
            closedInZone = oclState.inZone;
            closedFirstTouchTime = oclState.firstTouchTime;
            closedBreakTime = oclState.breakTime;
            savedBeforeLast = true;
          }
          if (scanBar(baseCandles[bIdx])) {
            break;
          }
        }
      }

      if (oclClosedKey) {
        if (!savedBeforeLast) {
          closedStatus = oclState.status;
          closedTouchCount = oclState.touchCount;
          closedInZone = oclState.inZone;
          closedFirstTouchTime = oclState.firstTouchTime;
          closedBreakTime = oclState.breakTime;
        }
        oclClosedSnapshots.push({
          type,
          linePrice,
          top,
          bottom,
          c1Close: c1.close,
          c2Open: c2.open,
          mappedStartTime,
          c2Time: c2.time,
          confirmedTime,
          atr,
          status: closedStatus,
          touchCount: closedTouchCount,
          inZone: closedInZone,
          firstTouchTime: closedFirstTouchTime,
          breakTime: closedBreakTime,
          brokenEarly,
          minCheckTime,
        });
      }

      const { status, touchCount, firstTouchTime, breakTime } = oclState;
      if (touchFilter === 'FreshOnly' && status !== 'fresh') continue;
      if (touchFilter === 'FreshAndUsed' && status === 'broken') continue;

      const targetList = type === 'bullish' ? bullCandidates : bearCandidates;
      const minSpacing = atr * 0.35;
      // Avoid stacking multiple nearly identical active OCL lines on top of each other
      const existingIdx = targetList.findIndex(
        (existing) =>
          existing.status !== 'broken' &&
          Math.abs(existing.linePrice - linePrice) < minSpacing
      );
      if (existingIdx !== -1) {
        // Replace with newer only if existing is used and new one is fresh
        if (targetList[existingIdx].status === 'used' && status === 'fresh') {
          targetList.splice(existingIdx, 1);
        } else if (status !== 'broken') {
          continue;
        }
      }

      targetList.push({
        id: `ocl_${type}_${tfLabel}_${c2.time}`,
        type,
        linePrice,
        top,
        bottom,
        c1Close: c1.close,
        c2Open: c2.open,
        startTime: mappedStartTime,
        endTime: status === 'broken' && breakTime ? breakTime : targetFutureTime,
        timeframeStr: tfLabel,
        tfSlot: slot,
        status,
        touchCount,
        firstTouchTime,
        breakTime,
        confirmedTime,
      });
    }

    if (oclClosedKey) {
      touchLruMap(
        oclClosedCache,
        oclClosedBucket,
        { closedKey: oclClosedKey, tfLabel, snapshots: oclClosedSnapshots },
        SMC_SWINGS_CACHE_MAX
      );
    }

    if (causalMode) {
      allOcls.push(...bullCandidates, ...bearCandidates);
      return;
    }

    allOcls.push(...selectTopSide(bullCandidates), ...selectTopSide(bearCandidates));
  });

  if (causalMode) {
    return allOcls;
  }

  if (settings.oclCombineZones && allOcls.length > 1) {
    const mergedList: SmcOclItem[] = [];
    const visited = new Set<number>();

    for (let i = 0; i < allOcls.length; i++) {
      if (visited.has(i)) continue;
      const merged = { ...allOcls[i] };

      for (let j = i + 1; j < allOcls.length; j++) {
        if (visited.has(j)) continue;
        const other = allOcls[j];
        if (merged.type !== other.type) continue;

        const overlapTop = Math.min(merged.top, other.top);
        const overlapBot = Math.max(merged.bottom, other.bottom);
        if (overlapTop >= overlapBot) {
          visited.add(j);
          merged.top = Math.max(merged.top, other.top);
          merged.bottom = Math.min(merged.bottom, other.bottom);
          merged.linePrice = (merged.linePrice + other.linePrice) * 0.5;
          merged.startTime = Math.min(merged.startTime, other.startTime);
          merged.endTime = Math.max(merged.endTime, other.endTime);
          merged.confirmedTime = Math.max(merged.confirmedTime ?? 0, other.confirmedTime ?? 0);
          merged.touchCount = Math.max(merged.touchCount, other.touchCount);
          if (merged.status === 'broken' && other.status !== 'broken') {
            merged.status = other.status;
          } else if (merged.status === 'fresh' && other.status === 'used') {
            merged.status = 'used';
          }
          merged.combined = true;
          if (!merged.timeframeStr.includes(other.timeframeStr)) {
            merged.timeframeStr = `${merged.timeframeStr} & ${other.timeframeStr}`;
          }
        }
      }
      mergedList.push(merged);
    }
    touchLruMap(oclResultCache, oclResultKey, mergedList, SMC_RESULT_CACHE_MAX);
    return mergedList;
  }

  touchLruMap(oclResultCache, oclResultKey, allOcls, SMC_RESULT_CACHE_MAX);
  return allOcls;
}

/**
 * Institutional ICT Power of Three (AMD) + Candle Range Theory (CRT) Cycle Detector
 * Reusable by both Daily Bias & standalone multi-timeframe AMD indicator.
 * Enforces authentic ICT/SMC rules:
 * - Accumulation = balanced consolidation prior to liquidity raid (extends up to the Judas departure bar).
 * - Manipulation (Judas Swing) = MUST sweep an external HTF liquidity level (Prev High/Low / CRT High/Low)
 *   AND show rejection / reclaim CISD (never placed arbitrarily in mid-range inside [prev.low, prev.high]).
 * - Distribution = true institutional expansion following external Manipulation sweep or clean HTF High/Low breakout.
 */
export function detectAmdCycleForBars(
  periodBars: Candle[],
  prev: Candle,
  curr: Candle,
  isCurrent: boolean,
  options?: {
    method?: 'HYBRID' | 'CRT_AMD';
    allowFallbackBreakdown?: boolean;
  }
): {
  amdPhase: DailyBiasAmdPhaseType;
  amdDirection: DailyBiasDirection;
  crtPattern: DailyBiasCrtPattern;
  amdBoxes: DailyBiasAmdBox[];
  crtReason?: string;
} | undefined {
  const nBars = periodBars.length;
  if (nBars < 2) return undefined;

  void options;

  const prevRange = Math.max(1e-8, prev.high - prev.low);
  const prevMid = (prev.high + prev.low) * 0.5;
  const crtHigh = prev.high;
  const crtLow = prev.low;
  const crtTol = Math.max(1e-8, prevRange * 0.015);

  let avgBarRange = 0;
  for (let k = 0; k < nBars; k++) {
    avgBarRange += Math.max(1e-8, periodBars[k].high - periodBars[k].low);
  }
  avgBarRange /= nBars;

  const spanStats = (fromIdx: number, toIdx: number) => {
    const s = Math.max(0, Math.min(nBars - 1, fromIdx));
    const e = Math.max(s, Math.min(nBars - 1, toIdx));
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = s; k <= e; k++) {
      if (periodBars[k].high > hi) hi = periodBars[k].high;
      if (periodBars[k].low < lo) lo = periodBars[k].low;
    }
    return { hi, lo, startTime: periodBars[s].time, endTime: periodBars[e].time };
  };

  /**
   * Walk backward from an external sweep apex bar to find where the Judas Swing departure leg starts.
   * Keeps Manipulation strictly anchored to the HTF High/Low sweep zone instead of absorbing mid-range bars.
   */
  const findJudasSwingStart = (
    apexIdx: number,
    dir: 'up_sweep' | 'down_sweep',
    sweepRefLevel: number,
    preSpanHi: number,
    preSpanLo: number,
    minStartIdx: number
  ): number => {
    const clampMin = Math.max(0, Math.min(apexIdx, minStartIdx));
    let startIdx = apexIdx;
    const preSpan = Math.max(1e-8, preSpanHi - preSpanLo);
    const sweepProximityPad = Math.max(avgBarRange * 1.4, prevRange * 0.28);

    for (let k = apexIdx - 1; k >= clampMin; k--) {
      const b = periodBars[k];
      const nextB = periodBars[k + 1];
      if (dir === 'up_sweep') {
        const alreadyAboveSweep = b.high > sweepRefLevel;
        const nearSweepImpulse =
          b.high >= sweepRefLevel - sweepProximityPad &&
          b.close > b.open &&
          b.close >= preSpanHi - preSpan * 0.35 &&
          b.high >= nextB.low;
        if (!alreadyAboveSweep && !nearSweepImpulse) break;
        startIdx = k;
      } else {
        const alreadyBelowSweep = b.low < sweepRefLevel;
        const nearSweepImpulse =
          b.low <= sweepRefLevel + sweepProximityPad &&
          b.close < b.open &&
          b.close <= preSpanLo + preSpan * 0.35 &&
          b.low <= nextB.high;
        if (!alreadyBelowSweep && !nearSweepImpulse) break;
        startIdx = k;
      }
    }
    return startIdx;
  };

  const findAccumulationEndBefore = (
    apexIdx: number,
    dir: 'up_sweep' | 'down_sweep',
    externalLimitPrice: number
  ): number => {
    if (apexIdx <= 1) return -1;
    const preAll = spanStats(0, apexIdx - 1);
    const judasStart = findJudasSwingStart(
      apexIdx,
      dir,
      externalLimitPrice,
      preAll.hi,
      preAll.lo,
      1
    );

    const maxSearch = Math.min(apexIdx - 1, Math.max(0, judasStart - 1));
    if (maxSearch < 1) return -1;

    const minAcc = Math.min(maxSearch + 1, nBars >= 8 ? 3 : 2);
    let endIdx = Math.max(0, minAcc - 1);
    let runHi = -Infinity;
    let runLo = Infinity;
    for (let k = 0; k <= endIdx; k++) {
      if (periodBars[k].high > runHi) runHi = periodBars[k].high;
      if (periodBars[k].low < runLo) runLo = periodBars[k].low;
    }

    const impulseThresh = Math.max(avgBarRange * 0.65, prevRange * 0.06);
    for (let k = endIdx + 1; k <= maxSearch; k++) {
      const b = periodBars[k];
      if (dir === 'up_sweep') {
        if (b.high > externalLimitPrice) break;
        if (b.close > runHi + impulseThresh) {
          let holdsAbove = true;
          for (let j = k + 1; j <= apexIdx; j++) {
            if (periodBars[j].close < runHi) {
              holdsAbove = false;
              break;
            }
          }
          if (holdsAbove) break;
        }
      } else {
        if (b.low < externalLimitPrice) break;
        if (b.close < runLo - impulseThresh) {
          let holdsBelow = true;
          for (let j = k + 1; j <= apexIdx; j++) {
            if (periodBars[j].close > runLo) {
              holdsBelow = false;
              break;
            }
          }
          if (holdsBelow) break;
        }
      }
      if (b.high > runHi) runHi = b.high;
      if (b.low < runLo) runLo = b.low;
      endIdx = k;
    }

    // Pull remaining pre-Judas consolidation bars into Accumulation so Manip never starts in mid-range
    if (endIdx < maxSearch) {
      let cleanGap = true;
      for (let k = endIdx + 1; k <= maxSearch; k++) {
        const b = periodBars[k];
        if (dir === 'up_sweep' && b.high > externalLimitPrice) {
          cleanGap = false;
          break;
        }
        if (dir === 'down_sweep' && b.low < externalLimitPrice) {
          cleanGap = false;
          break;
        }
      }
      if (cleanGap) endIdx = maxSearch;
    }

    return endIdx >= 1 ? endIdx : -1;
  };

  const pickDistEndIdx = (distStartIdx: number, dir: 'bullish' | 'bearish'): number => {
    if (isCurrent || distStartIdx >= nBars - 1) return nBars - 1;
    let extIdx = distStartIdx;
    if (dir === 'bearish') {
      let lowest = Infinity;
      for (let k = distStartIdx; k < nBars; k++) {
        if (periodBars[k].low <= lowest) {
          lowest = periodBars[k].low;
          extIdx = k;
        }
      }
    } else {
      let highest = -Infinity;
      for (let k = distStartIdx; k < nBars; k++) {
        if (periodBars[k].high >= highest) {
          highest = periodBars[k].high;
          extIdx = k;
        }
      }
    }
    const remBars = nBars - 1 - distStartIdx;
    if (remBars <= 3 || extIdx - distStartIdx >= remBars * 0.68) {
      return nBars - 1;
    }
    const startPrice = dir === 'bearish' ? periodBars[distStartIdx].high : periodBars[distStartIdx].low;
    const extPrice = dir === 'bearish' ? periodBars[extIdx].low : periodBars[extIdx].high;
    const dispSpan = Math.max(1e-8, Math.abs(startPrice - extPrice));
    const retrace = Math.abs(periodBars[nBars - 1].close - extPrice);
    return retrace > dispSpan * 0.42 ? Math.min(nBars - 1, extIdx + 1) : nBars - 1;
  };

  // 1. External HTF High / Low Sweep + CISD Rejection / Reclaim (ONLY valid source of Manipulation)
  let highSweepPeakIdx = -1;
  let maxAboveCrtHigh = -Infinity;
  let lowSweepTroughIdx = -1;
  let minBelowCrtLow = Infinity;

  for (let k = 0; k < nBars; k++) {
    const b = periodBars[k];
    if (b.high > crtHigh && b.high > maxAboveCrtHigh) {
      maxAboveCrtHigh = b.high;
      highSweepPeakIdx = k;
    }
    if (b.low < crtLow && b.low < minBelowCrtLow) {
      minBelowCrtLow = b.low;
      lowSweepTroughIdx = k;
    }
  }

  let highRejectIdx = -1;
  let bearDispOk = false;
  if (highSweepPeakIdx >= 0) {
    const peakBar = periodBars[highSweepPeakIdx];
    for (let k = highSweepPeakIdx; k < nBars; k++) {
      const b = periodBars[k];
      const closedBelowCrt = b.close <= crtHigh - crtTol * 0.25;
      const wickCloseInside =
        k === highSweepPeakIdx &&
        b.close <= crtHigh &&
        (b.high - crtHigh >= crtTol * 0.15 || b.close < b.open);
      const cisdReject =
        k > highSweepPeakIdx &&
        b.close < b.open &&
        b.close < peakBar.open &&
        (b.close < peakBar.low || b.close <= crtHigh);
      if (closedBelowCrt || wickCloseInside || cisdReject) {
        highRejectIdx = k;
        break;
      }
    }
    if (
      highRejectIdx === -1 &&
      peakBar.close <= crtHigh &&
      peakBar.high - Math.max(peakBar.open, peakBar.close) >= Math.max(avgBarRange * 0.45, prevRange * 0.06)
    ) {
      highRejectIdx = highSweepPeakIdx;
    }
    if (highRejectIdx >= 0) {
      let minPost = Infinity;
      for (let k = highRejectIdx; k < nBars; k++) {
        if (periodBars[k].low < minPost) minPost = periodBars[k].low;
      }
      const dropFromPeak = peakBar.high - minPost;
      bearDispOk =
        dropFromPeak >= Math.max(avgBarRange * 1.1, prevRange * 0.12) ||
        curr.close < prevMid ||
        curr.close < crtLow;
    }
  }

  let lowReclaimIdx = -1;
  let bullDispOk = false;
  if (lowSweepTroughIdx >= 0) {
    const troughBar = periodBars[lowSweepTroughIdx];
    for (let k = lowSweepTroughIdx; k < nBars; k++) {
      const b = periodBars[k];
      const closedAboveCrt = b.close >= crtLow + crtTol * 0.25;
      const wickCloseInside =
        k === lowSweepTroughIdx &&
        b.close >= crtLow &&
        (crtLow - b.low >= crtTol * 0.15 || b.close > b.open);
      const cisdReclaim =
        k > lowSweepTroughIdx &&
        b.close > b.open &&
        b.close > troughBar.open &&
        (b.close > troughBar.high || b.close >= crtLow);
      if (closedAboveCrt || wickCloseInside || cisdReclaim) {
        lowReclaimIdx = k;
        break;
      }
    }
    if (
      lowReclaimIdx === -1 &&
      troughBar.close >= crtLow &&
      Math.min(troughBar.open, troughBar.close) - troughBar.low >= Math.max(avgBarRange * 0.45, prevRange * 0.06)
    ) {
      lowReclaimIdx = lowSweepTroughIdx;
    }
    if (lowReclaimIdx >= 0) {
      let maxPost = -Infinity;
      for (let k = lowReclaimIdx; k < nBars; k++) {
        if (periodBars[k].high > maxPost) maxPost = periodBars[k].high;
      }
      const rallyFromTrough = maxPost - troughBar.low;
      bullDispOk =
        rallyFromTrough >= Math.max(avgBarRange * 1.1, prevRange * 0.12) ||
        curr.close > prevMid ||
        curr.close > crtHigh;
    }
  }

  const bearHeldBelowHigh = curr.close <= crtHigh + crtTol;
  const bullHeldAboveLow = curr.close >= crtLow - crtTol;

  let chosenExt: 'bear' | 'bull' | null = null;
  if (
    highRejectIdx >= 0 &&
    bearDispOk &&
    bearHeldBelowHigh &&
    lowReclaimIdx >= 0 &&
    bullDispOk &&
    bullHeldAboveLow
  ) {
    chosenExt = curr.close < prevMid || (highSweepPeakIdx > lowSweepTroughIdx && curr.close < curr.open)
      ? 'bear'
      : 'bull';
  } else if (highRejectIdx >= 0 && bearHeldBelowHigh && (bearDispOk || curr.close <= crtHigh)) {
    chosenExt = 'bear';
  } else if (lowReclaimIdx >= 0 && bullHeldAboveLow && (bullDispOk || curr.close >= crtLow)) {
    chosenExt = 'bull';
  }

  if (chosenExt === 'bear') {
    const accEndIdx = findAccumulationEndBefore(highSweepPeakIdx, 'up_sweep', crtHigh);
    const preStats = accEndIdx >= 1 ? spanStats(0, accEndIdx) : spanStats(0, Math.max(0, highSweepPeakIdx - 1));
    const manipStartIdx = accEndIdx >= 1
      ? accEndIdx + 1
      : findJudasSwingStart(highSweepPeakIdx, 'up_sweep', crtHigh, preStats.hi, preStats.lo, 0);
    const manipEndIdx = Math.max(manipStartIdx, highRejectIdx);
    const boxes: DailyBiasAmdBox[] = [];

    if (accEndIdx >= 1 && manipStartIdx > accEndIdx) {
      const acc = spanStats(0, accEndIdx);
      boxes.push({
        phase: 'accumulation',
        startTime: acc.startTime,
        endTime: acc.endTime,
        high: acc.hi,
        low: acc.lo,
        label: 'ACCUMULATION',
        shortLabel: 'ACCUM',
        direction: 'neutral',
        confirmed: true,
      });
    }

    const manip = spanStats(manipStartIdx, manipEndIdx);
    boxes.push({
      phase: 'manipulation',
      startTime: manip.startTime,
      endTime: manip.endTime,
      high: manip.hi,
      low: manip.lo,
      label: 'MANIPULATION',
      shortLabel: 'MANIP',
      direction: 'bearish',
      sweepPrice: crtHigh,
      confirmed: bearDispOk,
    });

    let activePhase: DailyBiasAmdPhaseType = 'manipulation';
    if (manipEndIdx < nBars - 1) {
      const distStartIdx = manipEndIdx + 1;
      const distEndIdx = pickDistEndIdx(distStartIdx, 'bearish');
      const dist = spanStats(distStartIdx, distEndIdx);
      boxes.push({
        phase: 'distribution',
        startTime: dist.startTime,
        endTime: dist.endTime,
        high: dist.hi,
        low: dist.lo,
        label: 'DISTRIBUTION',
        shortLabel: 'DIST',
        direction: 'bearish',
        confirmed: !isCurrent || curr.close < prevMid || curr.close < crtLow,
      });
      activePhase = 'distribution';
    }

    return {
      amdPhase: activePhase,
      amdDirection: 'bearish',
      crtPattern: 'CRT_BEAR',
      amdBoxes: boxes,
      crtReason: 'CRT High Sweep',
    };
  }

  if (chosenExt === 'bull') {
    const accEndIdx = findAccumulationEndBefore(lowSweepTroughIdx, 'down_sweep', crtLow);
    const preStats = accEndIdx >= 1 ? spanStats(0, accEndIdx) : spanStats(0, Math.max(0, lowSweepTroughIdx - 1));
    const manipStartIdx = accEndIdx >= 1
      ? accEndIdx + 1
      : findJudasSwingStart(lowSweepTroughIdx, 'down_sweep', crtLow, preStats.hi, preStats.lo, 0);
    const manipEndIdx = Math.max(manipStartIdx, lowReclaimIdx);
    const boxes: DailyBiasAmdBox[] = [];

    if (accEndIdx >= 1 && manipStartIdx > accEndIdx) {
      const acc = spanStats(0, accEndIdx);
      boxes.push({
        phase: 'accumulation',
        startTime: acc.startTime,
        endTime: acc.endTime,
        high: acc.hi,
        low: acc.lo,
        label: 'ACCUMULATION',
        shortLabel: 'ACCUM',
        direction: 'neutral',
        confirmed: true,
      });
    }

    const manip = spanStats(manipStartIdx, manipEndIdx);
    boxes.push({
      phase: 'manipulation',
      startTime: manip.startTime,
      endTime: manip.endTime,
      high: manip.hi,
      low: manip.lo,
      label: 'MANIPULATION',
      shortLabel: 'MANIP',
      direction: 'bullish',
      sweepPrice: crtLow,
      confirmed: bullDispOk,
    });

    let activePhase: DailyBiasAmdPhaseType = 'manipulation';
    if (manipEndIdx < nBars - 1) {
      const distStartIdx = manipEndIdx + 1;
      const distEndIdx = pickDistEndIdx(distStartIdx, 'bullish');
      const dist = spanStats(distStartIdx, distEndIdx);
      boxes.push({
        phase: 'distribution',
        startTime: dist.startTime,
        endTime: dist.endTime,
        high: dist.hi,
        low: dist.lo,
        label: 'DISTRIBUTION',
        shortLabel: 'DIST',
        direction: 'bullish',
        confirmed: !isCurrent || curr.close > prevMid || curr.close > crtHigh,
      });
      activePhase = 'distribution';
    }

    return {
      amdPhase: activePhase,
      amdDirection: 'bullish',
      crtPattern: 'CRT_BULL',
      amdBoxes: boxes,
      crtReason: 'CRT Low Sweep',
    };
  }

  // 2. Clean external HTF High/Low Breakout (Accumulation -> Distribution, never fabricate mid-range Manipulation)
  if (curr.close > crtHigh + crtTol) {
    let firstExtBreakUpIdx = -1;
    for (let k = 0; k < nBars; k++) {
      if (periodBars[k].close > crtHigh + crtTol) {
        firstExtBreakUpIdx = k;
        break;
      }
    }
    if (firstExtBreakUpIdx >= 0) {
      const boxes: DailyBiasAmdBox[] = [];
      if (firstExtBreakUpIdx >= 2) {
        const cleanAcc = spanStats(0, firstExtBreakUpIdx - 1);
        boxes.push({
          phase: 'accumulation',
          startTime: cleanAcc.startTime,
          endTime: cleanAcc.endTime,
          high: cleanAcc.hi,
          low: cleanAcc.lo,
          label: 'ACCUMULATION',
          shortLabel: 'ACCUM',
          direction: 'neutral',
          confirmed: true,
        });
      }
      const distEndIdx = pickDistEndIdx(firstExtBreakUpIdx, 'bullish');
      const dist = spanStats(firstExtBreakUpIdx, distEndIdx);
      boxes.push({
        phase: 'distribution',
        startTime: dist.startTime,
        endTime: dist.endTime,
        high: dist.hi,
        low: dist.lo,
        label: 'DISTRIBUTION',
        shortLabel: 'DIST',
        direction: 'bullish',
        confirmed: true,
      });
      return {
        amdPhase: 'distribution',
        amdDirection: 'bullish',
        crtPattern: 'PO3_BULL',
        amdBoxes: boxes,
        crtReason: 'HTF High Break',
      };
    }
  } else if (curr.close < crtLow - crtTol) {
    let firstExtBreakDnIdx = -1;
    for (let k = 0; k < nBars; k++) {
      if (periodBars[k].close < crtLow - crtTol) {
        firstExtBreakDnIdx = k;
        break;
      }
    }
    if (firstExtBreakDnIdx >= 0) {
      const boxes: DailyBiasAmdBox[] = [];
      if (firstExtBreakDnIdx >= 2) {
        const cleanAcc = spanStats(0, firstExtBreakDnIdx - 1);
        boxes.push({
          phase: 'accumulation',
          startTime: cleanAcc.startTime,
          endTime: cleanAcc.endTime,
          high: cleanAcc.hi,
          low: cleanAcc.lo,
          label: 'ACCUMULATION',
          shortLabel: 'ACCUM',
          direction: 'neutral',
          confirmed: true,
        });
      }
      const distEndIdx = pickDistEndIdx(firstExtBreakDnIdx, 'bearish');
      const dist = spanStats(firstExtBreakDnIdx, distEndIdx);
      boxes.push({
        phase: 'distribution',
        startTime: dist.startTime,
        endTime: dist.endTime,
        high: dist.hi,
        low: dist.lo,
        label: 'DISTRIBUTION',
        shortLabel: 'DIST',
        direction: 'bearish',
        confirmed: true,
      });
      return {
        amdPhase: 'distribution',
        amdDirection: 'bearish',
        crtPattern: 'PO3_BEAR',
        amdBoxes: boxes,
        crtReason: 'HTF Low Break',
      };
    }
  }

  // 3. Inside [prev.low, prev.high] without sweeping external High/Low -> Accumulation only (never mid-range Manipulation)
  const allStats = spanStats(0, nBars - 1);
  return {
    amdPhase: 'accumulation',
    amdDirection: 'neutral',
    crtPattern: 'RANGE',
    amdBoxes: [
      {
        phase: 'accumulation',
        startTime: allStats.startTime,
        endTime: allStats.endTime,
        high: allStats.hi,
        low: allStats.lo,
        label: 'ACCUMULATION',
        shortLabel: 'ACCUM',
        direction: 'neutral',
        confirmed: !isCurrent,
      },
    ],
  };
}

function collectAmdPeriodSubBars(
  baseCandles: Candle[],
  baseGran: number,
  periodStart: number,
  periodEndBound: number,
  targetTfSeconds: number,
  baseLastTime: number,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): Candle[] {
  const periodBars: Candle[] = [];
  if (targetTfSeconds > baseGran) {
    const startB = findFirstCandleIndexAtOrAfter(baseCandles, periodStart);
    for (let bIdx = startB; bIdx < baseCandles.length; bIdx++) {
      const b = baseCandles[bIdx];
      if (b.time >= periodEndBound) break;
      periodBars.push(b);
    }
  }
  const expectedMinSpanRatio = periodBars.length >= 2
    ? (periodBars[periodBars.length - 1].time - periodBars[0].time) / Math.max(1, targetTfSeconds)
    : 0;
  if ((periodBars.length < 4 || expectedMinSpanRatio < 0.25) && symbolId) {
    const finerCandidates = [300, 900, 60, 1800, 3600].filter((sec) => sec < targetTfSeconds);
    for (const sec of finerCandidates) {
      const cachedFiner = resolveCachedCandles(symbolId, sec, cacheMap);
      if (!cachedFiner || cachedFiner.length === 0) continue;
      const upperFinerBound = Math.min(periodEndBound - 1, baseLastTime);
      const fStart = findFirstCandleIndexAtOrAfter(cachedFiner, periodStart);
      const collected: Candle[] = [];
      for (let fIdx = fStart; fIdx < cachedFiner.length; fIdx++) {
        const fc = cachedFiner[fIdx];
        if (fc.time > upperFinerBound) break;
        collected.push(fc);
      }
      if (collected.length > periodBars.length) {
        periodBars.length = 0;
        periodBars.push(...collected);
        if (periodBars.length >= 12) break;
      }
    }
  }
  return periodBars;
}

/**
 * 14. DAILY BIAS (ICT PDH/PDL SWEEP & DISPLACEMENT + MSNR BODY/OCL — DUO MTF)
 * Menghitung bias arah harian/HTF secara kausal per periode:
 * - ICT PDH/PDL: Sweep High/Low hari sebelumnya tanpa close tembus (reversal) atau Break & Close (continuation).
 * - MSNR OCL: Body close vs body sebelumnya + titik seam Open-Close Level (OCL) HTF yang masih fresh/aktif.
 * - Open & 50% EQ: Posisi harga relatif terhadap Daily Open dan Equilibrium 50% hari sebelumnya.
 */
export function calculateDailyBias(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcDailyBiasItem[] {
  if (!settings.showDailyBias) return [];
  if (!baseCandles || baseCandles.length < 2) return [];

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const baseLastTime = baseCandles[baseCandles.length - 1].time;
  const targetFutureTime = baseLastTime + 10 * baseGran;
  const historyDays = Math.max(1, Math.min(10, Math.round(settings.dailyBiasHistoryDays ?? 1)));
  const method: DailyBiasMethod = settings.dailyBiasMethod || 'HYBRID';

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'daily_bias');
  if (timeframes.length === 0) return [];

  const sanitize = (arr: Candle[]): Candle[] =>
    arr.filter(
      (c) =>
        c &&
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.close > 0
    );

  const findLatestActiveOcl = (
    tfCandles: Candle[],
    upToIdx: number,
    currPrice: number
  ): { price: number; type: 'bullish' | 'bearish'; startTime: number } | undefined => {
    const startScan = Math.max(1, upToIdx - 14);
    let best: { price: number; type: 'bullish' | 'bearish'; dist: number; startTime: number } | null = null;
    for (let k = upToIdx; k >= startScan; k--) {
      const c2 = tfCandles[k];
      const c1 = tfCandles[k - 1];
      const isBullPair = c1.close > c1.open && c2.close > c2.open && c2.close > c1.close;
      const isBearPair = c1.close < c1.open && c2.close < c2.open && c2.close < c1.close;
      if (!isBullPair && !isBearPair) continue;

      const seamPrice = (c1.close + c2.open) * 0.5;
      const type: 'bullish' | 'bearish' = isBullPair ? 'bullish' : 'bearish';
      let broken = false;
      for (let m = k + 1; m <= upToIdx; m++) {
        if (type === 'bullish' && tfCandles[m].close < seamPrice) {
          broken = true;
          break;
        }
        if (type === 'bearish' && tfCandles[m].close > seamPrice) {
          broken = true;
          break;
        }
      }
      if (broken) continue;

      const dist = Math.abs(currPrice - seamPrice);
      if (!best || dist < best.dist) {
        best = { price: seamPrice, type, dist, startTime: c2.time };
      }
    }
    return best ? { price: best.price, type: best.type, startTime: best.startTime } : undefined;
  };

  const results: SmcDailyBiasItem[] = [];

  timeframes.forEach(({ tfStr, slot }) => {

    const targetTfSeconds = parseTimeframeToSeconds(tfStr, baseGran);
    const tfLabel = formatTfLabel(tfStr, baseGran);
    const fetched = getCandlesForTimeframe(baseCandles, tfStr, baseGran, symbolId, cacheMap);
    let tfCandles = fetched.tfSeconds === targetTfSeconds ? sanitize(fetched.candles) : [];

    // Ensure Daily/Weekly HTF bars are always properly aggregated & strictly Replay-safe even if baseCandles spans < 4 days
    if (tfCandles.length < 2 && targetTfSeconds > baseGran) {
      const aggDirect = sanitize(aggregateCandlesToTimeframe(baseCandles, targetTfSeconds));
      const activeBucket = getTimeframeBucket(baseLastTime, targetTfSeconds);
      let completedDirect: Candle[] = [];
      let activeDirectOpen: number | undefined;
      if (symbolId) {
        const rawCached = resolveCachedCandles(symbolId, targetTfSeconds, cacheMap);
        if (rawCached && rawCached.length > 0) {
          const split = sliceCompletedBeforeBucket(rawCached, activeBucket, targetTfSeconds);
          completedDirect = sanitize(split.completed);
          activeDirectOpen = split.activeOpen;
        } else if (targetTfSeconds >= 86400 && targetTfSeconds % 86400 === 0) {
          const raw1d = resolveCachedCandles(symbolId, 86400, cacheMap);
          if (raw1d && raw1d.length > 0) {
            const todayBucket = getTimeframeBucket(baseLastTime, 86400);
            const completed1d = sliceCompletedBeforeBucket(raw1d, todayBucket, 86400).completed;
            const agg1d = sanitize(aggregateCandlesToTimeframe(completed1d, targetTfSeconds));
            completedDirect = sliceCompletedBeforeBucket(agg1d, activeBucket, targetTfSeconds).completed;
          }
        }
      }
      const firstAggBucket = aggDirect.length > 0 ? getTimeframeBucket(aggDirect[0].time, targetTfSeconds) : Infinity;
      const preBasePrefix =
        aggDirect.length > 0 && baseCandles[0].time > firstAggBucket && firstAggBucket >= activeBucket
          ? buildPreBasePrefixInBucket(symbolId, targetTfSeconds, firstAggBucket, baseCandles[0].time, baseLastTime, cacheMap)
          : null;
      tfCandles = mergeHtfHistoryWithBaseAgg(
        completedDirect,
        baseCandles,
        aggDirect,
        targetTfSeconds,
        baseLastTime,
        activeDirectOpen,
        preBasePrefix
      );
    } else if (tfCandles.length < 2 && fetched.candles.length >= 2) {
      tfCandles = sanitize(fetched.candles);
    }

    if (tfCandles.length < 2) return;

    const startIdx = Math.max(1, tfCandles.length - historyDays);

    for (let i = startIdx; i < tfCandles.length; i++) {
      const curr = tfCandles[i];
      const prev = tfCandles[i - 1];
      const prev2 = i >= 2 ? tfCandles[i - 2] : null;
      const isCurrent = i === tfCandles.length - 1;

      const prevMid = (prev.high + prev.low) * 0.5;
      const prevBodyHigh = Math.max(prev.open, prev.close);
      const prevBodyLow = Math.min(prev.open, prev.close);
      const oclRef = findLatestActiveOcl(tfCandles, i - 1, curr.open);

      let ictBias: DailyBiasDirection = 'neutral';
      let ictReason = 'Inside Bar';

      // Base opening ICT bias from previous completed period vs period before it
      if (prev2) {
        const sweptPrev2High = prev.high > prev2.high && prev.close <= prev2.high;
        const sweptPrev2Low = prev.low < prev2.low && prev.close >= prev2.low;
        const brokePrev2High = prev.close > prev2.high;
        const brokePrev2Low = prev.close < prev2.low;

        if (sweptPrev2Low && !sweptPrev2High) {
          ictBias = 'bullish';
          ictReason = 'PDL Sweep';
        } else if (sweptPrev2High && !sweptPrev2Low) {
          ictBias = 'bearish';
          ictReason = 'PDH Sweep';
        } else if (brokePrev2High) {
          ictBias = 'bullish';
          ictReason = 'PDH Break';
        } else if (brokePrev2Low) {
          ictBias = 'bearish';
          ictReason = 'PDL Break';
        } else if (sweptPrev2Low && sweptPrev2High) {
          ictBias = prev.close >= prev.open ? 'bullish' : 'bearish';
          ictReason = prev.close >= prev.open ? 'Sweep Reclaim' : 'Sweep Reject';
        } else if (prev.close > prevMid && prev.close > prev.open) {
          ictBias = 'bullish';
          ictReason = 'Above 50% EQ';
        } else if (prev.close < prevMid && prev.close < prev.open) {
          ictBias = 'bearish';
          ictReason = 'Below 50% EQ';
        }
      } else {
        ictBias = prev.close > prev.open ? 'bullish' : prev.close < prev.open ? 'bearish' : 'neutral';
        ictReason = ictBias === 'bullish' ? 'Prev Bull' : ictBias === 'bearish' ? 'Prev Bear' : 'Neutral';
      }

      const periodEndBound = !isCurrent && i + 1 < tfCandles.length
        ? tfCandles[i + 1].time
        : curr.time + targetTfSeconds;

      const periodBars: Candle[] = [];
      if (targetTfSeconds > baseGran) {
        const startB = findFirstCandleIndexAtOrAfter(baseCandles, curr.time);
        for (let bIdx = startB; bIdx < baseCandles.length; bIdx++) {
          const b = baseCandles[bIdx];
          if (b.time >= periodEndBound) break;
          periodBars.push(b);
        }
      }
      const expectedMinSpanRatio = periodBars.length >= 2
        ? (periodBars[periodBars.length - 1].time - periodBars[0].time) / Math.max(1, targetTfSeconds)
        : 0;
      if ((periodBars.length < 4 || expectedMinSpanRatio < 0.25) && symbolId) {
        const finerCandidates = [300, 900, 60, 1800, 3600].filter((sec) => sec < targetTfSeconds);
        for (const sec of finerCandidates) {
          const cachedFiner = resolveCachedCandles(symbolId, sec, cacheMap);
          if (!cachedFiner || cachedFiner.length === 0) continue;
          const upperFinerBound = Math.min(periodEndBound - 1, baseLastTime);
          const fStart = findFirstCandleIndexAtOrAfter(cachedFiner, curr.time);
          const collected: Candle[] = [];
          for (let fIdx = fStart; fIdx < cachedFiner.length; fIdx++) {
            const fc = cachedFiner[fIdx];
            if (fc.time > upperFinerBound) break;
            collected.push(fc);
          }
          if (collected.length > periodBars.length) {
            periodBars.length = 0;
            periodBars.push(...collected);
            if (periodBars.length >= 12) break;
          }
        }
      }

      // Live/intraday evaluation: ICT PDH/PDL sweep vs break, Daily Open, 50% EQ & sweep chronology
      const prevRange = Math.max(1e-8, prev.high - prev.low);
      let livePdhSwept = false;
      let livePdlSwept = false;

      if (isCurrent) {
        let firstHighSweepIdx = -1;
        let lastHighSweepIdx = -1;
        let firstLowSweepIdx = -1;
        let lastLowSweepIdx = -1;
        for (let idxInToday = 0; idxInToday < periodBars.length; idxInToday++) {
          const b = periodBars[idxInToday];
          if (b.high > prev.high) {
            if (firstHighSweepIdx === -1) firstHighSweepIdx = idxInToday;
            lastHighSweepIdx = idxInToday;
          }
          if (b.low < prev.low) {
            if (firstLowSweepIdx === -1) firstLowSweepIdx = idxInToday;
            lastLowSweepIdx = idxInToday;
          }
        }

        const currBrokeHigh = curr.close > prev.high;
        const currBrokeLow = curr.close < prev.low;
        const currTouchedHigh = curr.high > prev.high && curr.close <= prev.high;
        const currTouchedLow = curr.low < prev.low && curr.close >= prev.low;

        const pdhRejectDist = prev.high - curr.close;
        const pdlReclaimDist = curr.close - prev.low;

        const pdhSweepConfirmed =
          currTouchedHigh &&
          (curr.close < curr.open ||
            curr.close < prevMid ||
            pdhRejectDist >= prevRange * 0.12 ||
            (lastHighSweepIdx >= 0 &&
              lastHighSweepIdx < periodBars.length - 1 &&
              curr.close < periodBars[lastHighSweepIdx].low));

        const pdlSweepConfirmed =
          currTouchedLow &&
          (curr.close > curr.open ||
            curr.close > prevMid ||
            pdlReclaimDist >= prevRange * 0.12 ||
            (lastLowSweepIdx >= 0 &&
              lastLowSweepIdx < periodBars.length - 1 &&
              curr.close > periodBars[lastLowSweepIdx].high));

        livePdhSwept = currTouchedHigh;
        livePdlSwept = currTouchedLow;

        if (currBrokeHigh && !currTouchedLow) {
          ictBias = 'bullish';
          ictReason = 'PDH Break';
        } else if (currBrokeLow && !currTouchedHigh) {
          ictBias = 'bearish';
          ictReason = 'PDL Break';
        } else if (currBrokeHigh && currTouchedLow) {
          ictBias = 'bullish';
          ictReason = curr.close > curr.open ? 'PDL Sweep' : 'PDH Break';
        } else if (currBrokeLow && currTouchedHigh) {
          ictBias = 'bearish';
          ictReason = pdhSweepConfirmed && firstHighSweepIdx >= 0 && (firstLowSweepIdx === -1 || firstHighSweepIdx < firstLowSweepIdx)
            ? 'PDH Sweep'
            : 'PDL Break';
        } else if (pdhSweepConfirmed && (pdlSweepConfirmed || currTouchedLow)) {
          // Both highs and lows swept today: resolve by Daily Open, 50% EQ control, and chronological sweep order
          if (curr.close < curr.open && curr.close <= prevMid) {
            ictBias = 'bearish';
            ictReason = 'PDH Sweep';
          } else if (curr.close > curr.open && curr.close >= prevMid) {
            ictBias = 'bullish';
            ictReason = 'PDL Sweep';
          } else if (lastLowSweepIdx > lastHighSweepIdx && pdlSweepConfirmed) {
            ictBias = 'bullish';
            ictReason = 'PDL Sweep';
          } else if (lastHighSweepIdx > lastLowSweepIdx) {
            ictBias = 'bearish';
            ictReason = 'PDH Sweep';
          } else {
            ictBias = curr.close >= curr.open ? 'bullish' : 'bearish';
            ictReason = curr.close >= curr.open ? 'Sweep Reclaim' : 'Sweep Reject';
          }
        } else if (pdhSweepConfirmed) {
          ictBias = 'bearish';
          ictReason = 'PDH Sweep';
        } else if (pdlSweepConfirmed) {
          ictBias = 'bullish';
          ictReason = 'PDL Sweep';
        } else if (currTouchedHigh && !currTouchedLow) {
          // Wicked PDH without rejection yet (still hugging PDH bullishly)
          if (curr.close > curr.open && curr.close >= prevMid) {
            ictBias = 'bullish';
            ictReason = 'Above 50% EQ';
          }
        } else if (currTouchedLow && !currTouchedHigh) {
          // Wicked PDL while still bearish without reclaim yet
          if (curr.close < curr.open && curr.close <= prevMid) {
            ictBias = 'bearish';
            ictReason = 'Below 50% EQ';
          }
        } else {
          // Inside PDH..PDL range: invalidate prior bullish/bearish continuation if today breaks decisively across Daily Open & 50% EQ
          const bearOverride =
            curr.close < curr.open &&
            curr.close < prevMid &&
            curr.open - curr.close >= prevRange * 0.15 &&
            prevMid - curr.close >= prevRange * 0.08;
          const bullOverride =
            curr.close > curr.open &&
            curr.close > prevMid &&
            curr.close - curr.open >= prevRange * 0.15 &&
            curr.close - prevMid >= prevRange * 0.08;

          if (ictBias === 'bullish' && bearOverride) {
            ictBias = 'bearish';
            ictReason = 'Below 50% EQ';
          } else if (ictBias === 'bearish' && bullOverride) {
            ictBias = 'bullish';
            ictReason = 'Above 50% EQ';
          } else if (ictBias === 'neutral') {
            if (curr.close > curr.open && curr.close > prevMid) {
              ictBias = 'bullish';
              ictReason = 'Above 50% EQ';
            } else if (curr.close < curr.open && curr.close < prevMid) {
              ictBias = 'bearish';
              ictReason = 'Below 50% EQ';
            }
          }
        }
      }

      const amdAnalysis = detectAmdCycleForBars(periodBars, prev, curr, isCurrent, {
        method: method === 'CRT_AMD' ? 'CRT_AMD' : 'HYBRID',
      });

      const oclIntact =
        oclRef !== undefined &&
        !(oclRef.type === 'bullish' && curr.close < oclRef.price) &&
        !(oclRef.type === 'bearish' && curr.close > oclRef.price);

      let msnrBias: DailyBiasDirection = 'neutral';
      let msnrReason = 'Neutral';
      if (isCurrent && curr.close > prevBodyHigh) {
        msnrBias = 'bullish';
        msnrReason = 'MSNR Body Break';
      } else if (isCurrent && curr.close < prevBodyLow) {
        msnrBias = 'bearish';
        msnrReason = 'MSNR Body Break';
      } else if (prev2) {
        const prev2BodyHigh = Math.max(prev2.open, prev2.close);
        const prev2BodyLow = Math.min(prev2.open, prev2.close);
        if (prev.close > prev2BodyHigh && (!isCurrent || curr.close >= prevMid)) {
          msnrBias = 'bullish';
          msnrReason = 'MSNR Body Break';
        } else if (prev.close < prev2BodyLow && (!isCurrent || curr.close <= prevMid)) {
          msnrBias = 'bearish';
          msnrReason = 'MSNR Body Break';
        } else if (oclRef && oclIntact) {
          msnrBias = oclRef.type === 'bullish' && curr.close >= oclRef.price
            ? 'bullish'
            : oclRef.type === 'bearish' && curr.close <= oclRef.price
              ? 'bearish'
              : curr.close >= curr.open
                ? 'bullish'
                : 'bearish';
          msnrReason = oclRef.type === 'bullish' ? 'OCL Support' : 'OCL Resist';
        } else if (isCurrent && curr.close < curr.open && curr.close < prevMid) {
          msnrBias = 'bearish';
          msnrReason = 'Below Open/EQ';
        } else if (isCurrent && curr.close > curr.open && curr.close > prevMid) {
          msnrBias = 'bullish';
          msnrReason = 'Above Open/EQ';
        } else if (prevBodyHigh > prev2BodyHigh && prev.close > prev.open) {
          msnrBias = 'bullish';
          msnrReason = 'Body High';
        } else if (prevBodyLow < prev2BodyLow && prev.close < prev.open) {
          msnrBias = 'bearish';
          msnrReason = 'Body Low';
        }
      } else {
        msnrBias = (isCurrent ? curr.close >= curr.open : prev.close >= prev.open) ? 'bullish' : 'bearish';
        msnrReason = msnrBias === 'bullish' ? 'Body Bull' : 'Body Bear';
      }

      const openEqBias: DailyBiasDirection =
        curr.close > curr.open && curr.close >= prevMid
          ? 'bullish'
          : curr.close < curr.open && curr.close <= prevMid
            ? 'bearish'
            : curr.open >= prevMid && prev.close >= prev.open
              ? 'bullish'
              : curr.open <= prevMid && prev.close <= prev.open
                ? 'bearish'
                : 'neutral';
      const openEqReason =
        openEqBias === 'bullish'
          ? 'Above Open/EQ'
          : openEqBias === 'bearish'
            ? 'Below Open/EQ'
            : 'Range EQ';

      let finalBias: DailyBiasDirection = ictBias;
      let finalReason = ictReason;

      if (method === 'ICT_PDHL') {
        finalBias = ictBias;
        finalReason = ictReason;
      } else if (method === 'CRT_AMD') {
        if (amdAnalysis && amdAnalysis.amdDirection !== 'neutral') {
          finalBias = amdAnalysis.amdDirection;
          finalReason = amdAnalysis.crtReason || (amdAnalysis.amdDirection === 'bullish' ? 'PO3 Bullish' : 'PO3 Bearish');
        } else if (ictBias !== 'neutral') {
          finalBias = ictBias;
          finalReason = ictReason;
        } else {
          finalBias = openEqBias;
          finalReason = openEqReason;
        }
      } else if (method === 'MSNR_OCL') {
        finalBias = msnrBias;
        finalReason = msnrReason;
      } else if (method === 'OPEN_EQ') {
        finalBias = openEqBias;
        finalReason = openEqReason;
      } else {
        // HYBRID: CRT/AMD Sweep & ICT structure first, resolved by unbroken MSNR body/OCL + Open/EQ
        if (
          amdAnalysis &&
          (amdAnalysis.crtPattern === 'CRT_BULL' || amdAnalysis.crtPattern === 'CRT_BEAR') &&
          amdAnalysis.amdDirection !== 'neutral'
        ) {
          finalBias = amdAnalysis.amdDirection;
          const baseCrtLbl = amdAnalysis.crtPattern === 'CRT_BEAR' ? 'PDH Sweep' : 'PDL Sweep';
          finalReason = oclRef && oclIntact && oclRef.type === finalBias ? `${baseCrtLbl} + OCL` : baseCrtLbl;
        } else if (ictBias !== 'neutral') {
          finalBias = ictBias;
          finalReason = oclRef && oclIntact && oclRef.type === ictBias ? `${ictReason} + OCL` : ictReason;
        } else if (amdAnalysis && amdAnalysis.amdDirection !== 'neutral') {
          finalBias = amdAnalysis.amdDirection;
          finalReason = amdAnalysis.crtReason || 'PO3 AMD';
        } else if (msnrBias !== 'neutral') {
          finalBias = msnrBias;
          finalReason = msnrReason;
        } else {
          finalBias = openEqBias;
          finalReason = openEqReason;
        }
      }

      const liveConfirmed =
        (finalBias === 'bullish' && curr.close > curr.open) ||
        (finalBias === 'bearish' && curr.close < curr.open);

      let periodStartTime = curr.time;
      let prevHighTime = prev.time;
      let prevLowTime = prev.time;
      let oclStartTime = oclRef?.startTime;

      if (targetTfSeconds > baseGran) {
        const idxAt = findFirstCandleIndexAtOrAfter(baseCandles, curr.time);
        if (idxAt < baseCandles.length && baseCandles[idxAt].time < curr.time + targetTfSeconds) {
          periodStartTime = baseCandles[idxAt].time;
        }

        // Locate exact chart candle where prev.high & prev.low occurred so PDH/PDL anchor directly to swing wicks
        const prevStartIdx = findFirstCandleIndexAtOrAfter(baseCandles, prev.time);
        let bestHigh = -Infinity;
        let bestLow = Infinity;
        let foundHighTime: number | null = null;
        let foundLowTime: number | null = null;
        for (let bIdx = prevStartIdx; bIdx < baseCandles.length; bIdx++) {
          const b = baseCandles[bIdx];
          if (b.time >= curr.time) break;
          if (b.high > bestHigh) {
            bestHigh = b.high;
            foundHighTime = b.time;
          }
          if (b.low < bestLow) {
            bestLow = b.low;
            foundLowTime = b.time;
          }
        }
        const tol = Math.max(1e-6, (prev.high - prev.low) * 0.015);
        if (foundHighTime !== null && Math.abs(bestHigh - prev.high) <= tol) {
          prevHighTime = foundHighTime;
        }
        if (foundLowTime !== null && Math.abs(bestLow - prev.low) <= tol) {
          prevLowTime = foundLowTime;
        }

        if (oclRef) {
          const oclIdx = findFirstCandleIndexAtOrAfter(baseCandles, oclRef.startTime);
          if (oclIdx < baseCandles.length && baseCandles[oclIdx].time < oclRef.startTime + targetTfSeconds) {
            oclStartTime = baseCandles[oclIdx].time;
          }
        }
      }

      const nextBar = !isCurrent && i + 1 < tfCandles.length ? tfCandles[i + 1] : null;
      const periodEndTime = nextBar
        ? nextBar.time
        : isCurrent
          ? targetFutureTime
          : curr.time + targetTfSeconds;

      const targetLevel =
        finalBias === 'bullish'
          ? prev.high
          : finalBias === 'bearish'
            ? prev.low
            : prevMid;
      const invalidationLevel =
        finalBias === 'bullish'
          ? (livePdlSwept ? Math.min(prev.low, curr.low) : prev.low)
          : finalBias === 'bearish'
            ? (livePdhSwept ? Math.max(prev.high, curr.high) : prev.high)
            : prevMid;

      results.push({
        id: `db_${tfLabel}_${curr.time}`,
        tfSlot: slot,
        timeframeStr: tfLabel,
        tfSeconds: targetTfSeconds,
        periodStartTime,
        periodEndTime,
        isCurrent,
        bias: finalBias,
        liveConfirmed,
        reason: finalReason,
        prevHigh: prev.high,
        prevLow: prev.low,
        prevHighTime,
        prevLowTime,
        prevOpen: prev.open,
        prevClose: prev.close,
        prevMid,
        currentOpen: curr.open,
        currentHigh: curr.high,
        currentLow: curr.low,
        currentClose: curr.close,
        oclLevel: oclRef?.price,
        oclType: oclRef?.type,
        oclStartTime,
        targetLevel,
        invalidationLevel,
        amdPhase: amdAnalysis?.amdPhase,
        amdDirection: amdAnalysis?.amdDirection,
        crtPattern: amdAnalysis?.crtPattern,
        amdBoxes: amdAnalysis?.amdBoxes,
      });
    }
  });

  return results;
}

export function getRelevantSmcCacheTimeframes(
  settings: SmcMtfSettings,
  currentGranularity: number
): number[] {
  const tfs = new Set<number>([60, 300, 86400]);
  const addTf = (tfStr?: string) => {
    if (!tfStr) return;
    tfs.add(parseTimeframeToSeconds(tfStr, currentGranularity));
  };
  const addList = (list: string[]) => {
    for (const tf of list) addTf(tf);
  };

  if (settings.showOBs || settings.showBBs) {
    addList(resolveIndicatorTimeframes(settings, 'ob'));
  }
  if (settings.showLiquidity) {
    addList(resolveIndicatorTimeframes(settings, 'liq'));
  }
  if (settings.show_fvg || settings.show_fvg2) {
    addList(resolveIndicatorTimeframes(settings, 'fvg'));
  }
  if (settings.showTrendlines) {
    addList(resolveIndicatorTimeframes(settings, 'tl'));
  }
  if (settings.showSR) {
    addList(resolveIndicatorTimeframes(settings, 'sr'));
  }
  if (settings.showKramat) {
    addList(resolveIndicatorTimeframes(settings, 'kramat'));
  }
  if (settings.showVolumeProfile) {
    addList(resolveIndicatorTimeframes(settings, 'vp'));
  }
  if (settings.showObOs) {
    addList(resolveIndicatorTimeframes(settings, 'obos'));
  }
  if (settings.showButterfly) {
    addList(resolveIndicatorTimeframes(settings, 'butterfly'));
  }
  if (settings.showOcl) {
    addList(resolveIndicatorTimeframes(settings, 'ocl'));
  }
  if (settings.showDailyBias) {
    addList(resolveIndicatorTimeframes(settings, 'daily_bias'));
  }
  if (settings.showCandlePatterns) {
    addList(resolveIndicatorTimeframes(settings, 'candle_patterns'));
  }
  if (settings.showFibInput || settings.showFib2Input) {
    addList(resolveIndicatorTimeframes(settings, 'fib'));
  }
  if (settings.showBbma) {
    addList(resolveIndicatorTimeframes(settings, 'bbma'));
  }
  if (settings.showMovingAverages) {
    addList(resolveIndicatorTimeframes(settings, 'ma'));
  }
  if (settings.showMarketStructure) {
    addList(resolveIndicatorTimeframes(settings, 'market_structure'));
  }
  if (settings.showRallySmc) {
    addList(resolveRallyModuleTfCodes(settings.rallyTargetTimeframes, currentGranularity, true));
    addList(resolveRallyModuleTfCodes(settings.rallyObTimeframes, currentGranularity, true));
    addList(resolveRallyModuleTfCodes(settings.rallyFiboTimeframes, currentGranularity, true));
    addList(resolveRallyModuleTfCodes(settings.rallyEmaTimeframes, currentGranularity, true));
    addList(resolveRallyModuleTfCodes(settings.rallyStochTimeframes, currentGranularity, true));
  }

  return Array.from(tfs);
}

function calculateCandlePatternsMtf(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId: string | undefined,
  cacheMap: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>,
  sharedContext: {
    orderBlocks: SmcOrderBlockItem[];
    fvgGaps: SmcFvgItem[];
    liquidityLevels: SmcLiquidityLevelItem[];
    ictKillzones: SmcCalculatedOutput['ictKillzones'];
  }
): SmcCandlePatternItem[] {
  if (!settings.showCandlePatterns || !baseCandles || baseCandles.length < 10) return [];

  const timeframes = resolveIndicatorTimeframeSlots(settings, 'candle_patterns');
  if (timeframes.length === 0) return [];

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;

  const mapAnchorToBase = (
    tfTime: number,
    fallbackPrice: number,
    kind: 'H' | 'L',
    tfSeconds: number
  ): { time: number; price: number } => {
    if (tfSeconds <= baseGran) {
      return { time: tfTime, price: fallbackPrice };
    }
    const winEnd = tfTime + tfSeconds;
    const startK = findFirstCandleIndexAtOrAfter(baseCandles, tfTime);
    let bestTime = tfTime;
    let bestPrice = fallbackPrice;
    let found = false;
    for (let k = startK; k < baseCandles.length; k++) {
      const bc = baseCandles[k];
      if (bc.time >= winEnd) break;
      const candPrice = kind === 'H' ? bc.high : bc.low;
      if (!found || (kind === 'H' ? candPrice > bestPrice : candPrice < bestPrice)) {
        found = true;
        bestPrice = candPrice;
        bestTime = bc.time;
      }
    }
    return found ? { time: bestTime, price: bestPrice } : { time: tfTime, price: fallbackPrice };
  };

  const results: SmcCandlePatternItem[] = [];

  for (const { tfStr, slot } of timeframes) {
    const { candles: rawTfCandles, label: tfLabel, tfSeconds } = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap
    );
    if (!rawTfCandles || rawTfCandles.length < 8) continue;

    const detected = detectInstitutionalCandlePatterns(rawTfCandles, settings, tfSeconds, {
      orderBlocks: sharedContext.orderBlocks,
      fvgGaps: sharedContext.fvgGaps,
      liquidityLevels: sharedContext.liquidityLevels,
      ictKillzones: sharedContext.ictKillzones,
      timeframeStr: tfLabel,
      tfSlot: slot,
    });

    for (const item of detected) {
      const anchor = mapAnchorToBase(
        item.time,
        item.anchorPrice,
        item.direction === 'bullish' ? 'L' : 'H',
        tfSeconds
      );
      results.push({
        ...item,
        time: anchor.time,
        anchorPrice: anchor.price,
        timeframeStr: tfLabel,
        tfSlot: slot,
        tfSeconds,
      });
    }
  }

  results.sort((a, b) => a.time - b.time);
  return results;
}

export function calculateSmcMtf(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  htfCaches?: Record<number, Candle[]>
): SmcCalculatedOutput {
  const isObActive = isChartMtfIndicatorActive(settings, 'ob', { ignoreMasterEnabled: true });
  const isLiqActive = isChartMtfIndicatorActive(settings, 'liq', { ignoreMasterEnabled: true });
  const isFvgActive = isChartMtfIndicatorActive(settings, 'fvg', { ignoreMasterEnabled: true });
  const isTlActive = isChartMtfIndicatorActive(settings, 'tl', { ignoreMasterEnabled: true });
  const isFibActive = isChartMtfIndicatorActive(settings, 'fib', { ignoreMasterEnabled: true });
  const isSrActive = isChartMtfIndicatorActive(settings, 'sr', { ignoreMasterEnabled: true });
  const isKramatActive = isChartMtfIndicatorActive(settings, 'kramat', { ignoreMasterEnabled: true });
  const isVpActive = isChartMtfIndicatorActive(settings, 'vp', { ignoreMasterEnabled: true });
  const isObOsActive = isChartMtfIndicatorActive(settings, 'obos', { ignoreMasterEnabled: true });
  const isButterflyActive = isChartMtfIndicatorActive(settings, 'butterfly', { ignoreMasterEnabled: true });
  const isOclActive = isChartMtfIndicatorActive(settings, 'ocl', { ignoreMasterEnabled: true });
  const isDailyBiasActive = isChartMtfIndicatorActive(settings, 'daily_bias', { ignoreMasterEnabled: true });
  const isCandlePatternsActive = isChartMtfIndicatorActive(settings, 'candle_patterns', { ignoreMasterEnabled: true });
  const isBbmaActive = isChartMtfIndicatorActive(settings, 'bbma', { ignoreMasterEnabled: true });
  const isMaActive = isChartMtfIndicatorActive(settings, 'ma', { ignoreMasterEnabled: true });

  const isRallySmcActive = Boolean(settings.showRallySmc);
  const isMarketStructureActive = isChartMtfIndicatorActive(settings, 'market_structure', {
    ignoreMasterEnabled: true,
  });

  const hasAnyIndicator =
    isObActive ||
    isLiqActive ||
    isFvgActive ||
    isTlActive ||
    isFibActive ||
    Boolean(settings.showSessions) ||
    isCandlePatternsActive ||
    isBbmaActive ||
    isMaActive ||
    isSrActive ||
    isKramatActive ||
    isVpActive ||
    isObOsActive ||
    isButterflyActive ||
    isOclActive ||
    isDailyBiasActive ||
    isRallySmcActive ||
    isMarketStructureActive;

  if (!settings.enabled || !hasAnyIndicator || !candles || candles.length === 0) {
    return {
      orderBlocks: [],
      liquidityLevels: [],
      fvgGaps: [],
      trendlines: [],
      fibonacci: null,
      fibonacci2: null,
      fibonaccis: [],
      ictKillzones: {
        boxes: [],
        lines: [],
        activeOnTimeframe: false,
      },
      supportResistanceZones: [],
      kramatSignals: [],
      volumeProfileBoxes: [],
      obOsSignals: [],
      butterflyPatterns: [],
      oclLevels: [],
      dailyBiases: [],
      candlePatterns: [],
      bbmaSignals: [],
      movingAverages: [],
      rallySmc: null,
      marketStructure: null,
    };
  }

  // Process all available historical candles across the full dataset so market structure, swing points,
  // order blocks, liquidity levels, FVGs, and ICT Killzones are accurately calculated across all history bars.
  const targetCandles = candles;

  // Single-cycle multi-timeframe resolution cache to eliminate 90% redundant array slicing & aggregation
  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }

  const orderBlocks = calculateOrderBlocks(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const liquidityLevels = calculateLiquidityLevels(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const fvgGaps = calculateFvgGaps(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const trendlines = calculateTrendlines(targetCandles, settings, currentGranularity, symbolId, tfCacheMap);
  const supportResistanceZones =
    calculateSupportResistanceZones(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const kramatSignals =
    calculateArusTrend(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const volumeProfileBoxes =
    calculateVolumeProfileBoxes(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const obOsSignals =
    calculateObOsEngine(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const butterflyPatterns =
    calculateButterflyPatterns(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const oclLevels =
    calculateOclLevels(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const dailyBiases =
    calculateDailyBias(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const bbmaSignals =
    calculateBbmaEngine(targetCandles, currentGranularity, settings, symbolId, tfCacheMap);
  const movingAverages = isMaActive
    ? calculateMovingAveragesEngine(targetCandles, currentGranularity, settings, symbolId, tfCacheMap)
    : [];
  const ictKillzones = settings.showSessions
    ? calculateIctKillzones(candles, settings, currentGranularity)
    : {
        boxes: [],
        lines: [],
        activeOnTimeframe: false,
      };
  const candlePatterns = isCandlePatternsActive
    ? calculateCandlePatternsMtf(targetCandles, currentGranularity, settings, symbolId, tfCacheMap, {
        orderBlocks,
        fvgGaps,
        liquidityLevels,
        ictKillzones,
      })
    : [];
  const rallySmc = isRallySmcActive
    ? calculateRallySmcEngine(targetCandles, currentGranularity, settings, (tfCode) =>
        getCandlesForTimeframe(targetCandles, tfCode, currentGranularity, symbolId, tfCacheMap)
      )
    : null;
  const marketStructure = isMarketStructureActive
    ? calculateMarketStructureMtf(targetCandles, currentGranularity, settings, symbolId, tfCacheMap)
    : null;

  const fibSlots = isFibActive ? resolveIndicatorTimeframeSlots(settings, 'fib') : [];
  const rawFibs: SmcFibonacciState[] = [];
  for (const { tfStr, slot } of fibSlots) {
    const res = calculateFibonacciOte(
      targetCandles,
      currentGranularity,
      tfStr,
      settings,
      symbolId,
      tfCacheMap
    );
    if (res) {
      rawFibs.push({
        ...res,
        tfSlot: slot as 1 | 2,
      });
    }
  }

  let fibonaccis = rawFibs;
  if (settings.combineFibonacci && rawFibs.length > 1) {
    const mergedFibs: SmcFibonacciState[] = [];
    const visited = new Set<number>();
    for (let i = 0; i < rawFibs.length; i++) {
      if (visited.has(i)) continue;
      let cur = { ...rawFibs[i] };
      for (let j = i + 1; j < rawFibs.length; j++) {
        if (visited.has(j)) continue;
        const other = rawFibs[j];
        const swHDiff = Math.abs(cur.swingHigh - other.swingHigh) / Math.max(cur.swingHigh, 1);
        const swLDiff = Math.abs(cur.swingLow - other.swingLow) / Math.max(cur.swingLow, 1);
        if (swHDiff < 0.003 && swLDiff < 0.003 && cur.direction === other.direction) {
          visited.add(j);
          if (!cur.timeframeStr.includes(other.timeframeStr)) {
            cur = {
              ...cur,
              timeframeStr: `${cur.timeframeStr} & ${other.timeframeStr}`,
            };
          }
        }
      }
      mergedFibs.push(cur);
    }
    fibonaccis = mergedFibs;
  }

  const fibonacci = fibonaccis[0] ?? null;
  const fibonacci2 = fibonaccis[1] ?? null;

  return {
    orderBlocks,
    liquidityLevels,
    fvgGaps,
    trendlines,
    fibonacci,
    fibonacci2,
    fibonaccis,
    ictKillzones,
    supportResistanceZones,
    kramatSignals,
    volumeProfileBoxes,
    obOsSignals,
    butterflyPatterns,
    oclLevels,
    dailyBiases,
    candlePatterns,
    bbmaSignals,
    movingAverages,
    rallySmc,
    marketStructure,
  };
}

export function calculateMovingAveragesEngine(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcMovingAverageSeriesItem[] {
  if (!settings.showMovingAverages) return [];
  if (!baseCandles || baseCandles.length < 2) return [];

  const tfSlots = resolveIndicatorTimeframeSlots(settings, 'ma');
  if (tfSlots.length === 0) return [];

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const results: SmcMovingAverageSeriesItem[] = [];

  for (const { tfStr, slot } of tfSlots) {
    const configs = resolveMaConfigsForTf(settings, tfStr);
    if (!configs || configs.length === 0) continue;

    const resolved = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap
    );
    const rawCandles = resolved.candles;
    if (!rawCandles || rawCandles.length < 2) continue;

    let allValid = true;
    for (let i = 0; i < rawCandles.length; i++) {
      const c = rawCandles[i];
      if (
        !c ||
        !Number.isFinite(c.time) ||
        !Number.isFinite(c.open) ||
        !Number.isFinite(c.high) ||
        !Number.isFinite(c.low) ||
        !Number.isFinite(c.close)
      ) {
        allValid = false;
        break;
      }
    }
    const tfCandles = allValid
      ? rawCandles
      : rawCandles.filter(
          (c) =>
            c &&
            Number.isFinite(c.time) &&
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close)
        );
    if (tfCandles.length < 2) continue;

    const seriesList = calculateMovingAverageSeriesForTimeframe(
      tfCandles,
      resolved.label,
      tfStr,
      resolved.tfSeconds,
      slot as 1 | 2,
      configs
    );
    for (let i = 0; i < seriesList.length; i++) {
      results.push(seriesList[i]);
    }
  }

  return results;
}

export function calculateMovingAveragesOnly(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  htfCaches?: Record<number, Candle[]>
): SmcMovingAverageSeriesItem[] {
  if (
    !candles ||
    candles.length < 2 ||
    !isChartMtfIndicatorActive(settings, 'ma', { ignoreMasterEnabled: true })
  ) {
    return [];
  }

  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }

  return calculateMovingAveragesEngine(candles, currentGranularity, settings, symbolId, tfCacheMap);
}

export function calculateCandlePatternsOnly(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  existingOutput?: Partial<SmcCalculatedOutput>,
  htfCaches?: Record<number, Candle[]>
): SmcCandlePatternItem[] {
  if (
    !candles ||
    candles.length < 10 ||
    !isChartMtfIndicatorActive(settings, 'candle_patterns', { ignoreMasterEnabled: true })
  ) {
    return [];
  }

  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }

  return calculateCandlePatternsMtf(candles, currentGranularity, settings, symbolId, tfCacheMap, {
    orderBlocks: existingOutput?.orderBlocks ?? [],
    fvgGaps: existingOutput?.fvgGaps ?? [],
    liquidityLevels: existingOutput?.liquidityLevels ?? [],
    ictKillzones: existingOutput?.ictKillzones ?? {
      boxes: [],
      lines: [],
      activeOnTimeframe: false,
    },
  });
}

export function calculateBbmaOnly(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  htfCaches?: Record<number, Candle[]>
): SmcBbmaSeriesItem[] {
  if (
    !candles ||
    candles.length < 4 ||
    !isChartMtfIndicatorActive(settings, 'bbma', { ignoreMasterEnabled: true })
  ) {
    return [];
  }

  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }

  return calculateBbmaEngine(candles, currentGranularity, settings, symbolId, tfCacheMap);
}

export function calculateRallySmcOnly(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  htfCaches?: Record<number, Candle[]>
): SmcRallyOutput | null {
  if (!candles || candles.length < 5 || !settings.showRallySmc) {
    return null;
  }

  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }

  return calculateRallySmcEngine(candles, currentGranularity, settings, (tfCode) =>
    getCandlesForTimeframe(candles, tfCode, currentGranularity, symbolId, tfCacheMap)
  );
}

function calculateMarketStructureMtf(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  cacheMap?: Map<string, { candles: Candle[]; tfSeconds: number; label: string }>
): SmcMarketStructureOutput | null {
  if (!settings.showMarketStructure || !baseCandles || baseCandles.length < 10) {
    return null;
  }

  const tfSlots = resolveIndicatorTimeframeSlots(settings, 'market_structure');
  if (tfSlots.length === 0) return null;

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const results = [];

  for (const { tfStr, slot } of tfSlots) {
    const resolved = getCandlesForTimeframe(
      baseCandles,
      tfStr,
      baseGran,
      symbolId,
      cacheMap
    );
    if (!resolved || resolved.candles.length < 10) continue;
    const isHigherTf = resolved.tfSeconds > baseGran;
    const out = calculateMarketStructureForTimeframe(
      resolved.candles,
      resolved.label,
      slot as 1 | 2,
      resolved.tfSeconds,
      settings,
      isHigherTf ? baseCandles : undefined
    );
    if (out) {
      results.push(out);
    }
  }

  return mergeMarketStructureTfOutputs(results);
}

export function calculateMarketStructureOnly(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  symbolId?: string,
  htfCaches?: Record<number, Candle[]>
): SmcMarketStructureOutput | null {
  if (!candles || candles.length < 10 || !settings.showMarketStructure) {
    return null;
  }
  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }
  return calculateMarketStructureMtf(candles, currentGranularity, settings, symbolId, tfCacheMap);
}

/**
 * Ensures every SmcDailyBiasItem received from remote/cached VPS carries populated amdPhase & amdBoxes.
 */
export function supplementDailyBiasAmd(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  dailyBiases: SmcDailyBiasItem[],
  symbolId?: string,
  htfCaches?: Record<number, Candle[]>
): SmcDailyBiasItem[] {
  if (!dailyBiases || dailyBiases.length === 0 || !baseCandles || baseCandles.length < 2) {
    return dailyBiases;
  }
  const needsFill = dailyBiases.some((item) => !item.amdBoxes || item.amdBoxes.length === 0 || !item.amdPhase);
  if (!needsFill) return dailyBiases;

  const baseGran = currentGranularity > 0 ? currentGranularity : 60;
  const baseLastTime = baseCandles[baseCandles.length - 1].time;
  const tfCacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();
  if (htfCaches) {
    htfCacheRegistry.set(tfCacheMap, htfCaches);
  }

  return dailyBiases.map((item) => {
    if (item.amdBoxes && item.amdBoxes.length > 0 && item.amdPhase) {
      return item;
    }
    const periodEndBound = item.isCurrent ? item.periodStartTime + item.tfSeconds : item.periodEndTime;
    const periodBars = collectAmdPeriodSubBars(
      baseCandles,
      baseGran,
      item.periodStartTime,
      periodEndBound,
      item.tfSeconds,
      baseLastTime,
      symbolId,
      tfCacheMap
    );
    if (periodBars.length < 2) return item;

    const prevCandle: Candle = {
      time: item.prevHighTime ?? item.periodStartTime - item.tfSeconds,
      open: item.prevOpen,
      high: item.prevHigh,
      low: item.prevLow,
      close: item.prevClose,
    };
    const currCandle: Candle = {
      time: item.periodStartTime,
      open: item.currentOpen,
      high: item.currentHigh,
      low: item.currentLow,
      close: item.currentClose,
    };
    const amdAnalysis = detectAmdCycleForBars(periodBars, prevCandle, currCandle, item.isCurrent, {
      method: settings.dailyBiasMethod === 'CRT_AMD' ? 'CRT_AMD' : 'HYBRID',
      allowFallbackBreakdown: true,
    });
    if (!amdAnalysis) return item;
    return {
      ...item,
      amdPhase: amdAnalysis.amdPhase,
      amdDirection: amdAnalysis.amdDirection,
      crtPattern: amdAnalysis.crtPattern,
      amdBoxes: amdAnalysis.amdBoxes,
    };
  });
}


