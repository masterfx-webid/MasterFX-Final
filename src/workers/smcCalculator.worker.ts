import {
  Candle,
  SmcBbmaBarPoint,
  SmcBbmaSeriesItem,
  SmcCalculatedOutput,
  SmcCandlePatternItem,
  SmcDailyBiasItem,
  SmcMovingAverageSeriesItem,
  SmcMtfSettings,
  SmcRallyOutput,
  SmcMarketStructureOutput,
} from '../types';
import {
  calculateBbmaOnly,
  calculateCandlePatternsOnly,
  calculateMovingAveragesOnly,
  calculateRallySmcOnly,
  calculateMarketStructureOnly,
  calculateSmcMtf,
  supplementDailyBiasAmd,
} from '../services/smcMtfEngine';

export interface SmcTailDelta {
  prevLen: number;
  tailStartIdx: number;
  tailBars: Candle[];
}

export type SmcBbmaSeriesDelta =
  | {
      mode: 'full';
      series: SmcBbmaSeriesItem;
    }
  | {
      mode: 'same';
      meta: Omit<SmcBbmaSeriesItem, 'points'>;
    }
  | {
      mode: 'tail';
      meta: Omit<SmcBbmaSeriesItem, 'points'>;
      prevLen: number;
      tailStart: number;
      tailPoints: SmcBbmaBarPoint[];
    };

export type SmcPointSeriesDelta<TMeta, TPoint> =
  | {
      mode: 'full';
      meta: TMeta;
      points: TPoint[];
    }
  | {
      mode: 'same';
      meta: TMeta;
    }
  | {
      mode: 'tail';
      meta: TMeta;
      prevLen: number;
      tailStart: number;
      tailPoints: TPoint[];
    };

export type SmcMaSeriesDelta = SmcPointSeriesDelta<
  Omit<SmcMovingAverageSeriesItem, 'points'>,
  { time: number; value: number }
>;

export interface SmcRallyMaSeriesDelta {
  seriesId: string;
  lines: SmcPointSeriesDelta<
    Omit<
      NonNullable<SmcRallyOutput['emaSeries']>[number]['maLines'] extends Array<infer L> | undefined
        ? L
        : never,
      'points'
    >,
    { time: number; value: number }
  >[];
}

export interface SmcSupplementFlags {
  wantCandlePatterns?: boolean;
  wantBbma?: boolean;
  wantMa?: boolean;
  wantRallySmc?: boolean;
  wantMarketStructure?: boolean;
  wantDailyBiasAmd?: boolean;
}

export interface SmcSupplementOutput {
  candlePatterns?: SmcCandlePatternItem[];
  bbmaSignals?: SmcBbmaSeriesItem[];
  movingAverages?: SmcMovingAverageSeriesItem[];
  rallySmc?: SmcRallyOutput | null;
  marketStructure?: SmcMarketStructureOutput | null;
  dailyBiases?: SmcDailyBiasItem[];
}

export type SmcWorkerRequest =
  | {
      type: 'CALCULATE_SMC';
      jobId: number;
      syncEpoch?: number;
      symbolId: string;
      granularity: number;
      settings: SmcMtfSettings;
      candles?: Candle[];
      candleTailDelta?: SmcTailDelta;
      htfCachesDelta?: Record<number, Candle[]>;
    }
  | {
      type: 'CALCULATE_SUPPLEMENT';
      jobId: number;
      syncEpoch?: number;
      symbolId: string;
      granularity: number;
      settings: SmcMtfSettings;
      flags: SmcSupplementFlags;
      existingContext?: Partial<SmcCalculatedOutput>;
      candles?: Candle[];
      candleTailDelta?: SmcTailDelta;
      htfCachesDelta?: Record<number, Candle[]>;
    };

export type SmcWorkerResponse =
  | {
      type: 'SMC_RESULT';
      jobId: number;
      symbolId: string;
      granularity: number;
      output: SmcCalculatedOutput;
      bbmaDeltas?: SmcBbmaSeriesDelta[];
      maDeltas?: SmcMaSeriesDelta[];
      rallyMaDeltas?: SmcRallyMaSeriesDelta[];
    }
  | {
      type: 'SUPPLEMENT_RESULT';
      jobId: number;
      symbolId: string;
      granularity: number;
      output: SmcSupplementOutput;
      bbmaDeltas?: SmcBbmaSeriesDelta[];
      maDeltas?: SmcMaSeriesDelta[];
      rallyMaDeltas?: SmcRallyMaSeriesDelta[];
    }
  | {
      type: 'NEED_FULL_SYNC';
      jobId: number;
      requestType: 'CALCULATE_SMC' | 'CALCULATE_SUPPLEMENT';
    }
  | {
      type: 'SMC_ERROR';
      jobId: number;
      requestType: 'CALCULATE_SMC' | 'CALCULATE_SUPPLEMENT';
      error: string;
    };

interface WorkerScope {
  onmessage: ((event: MessageEvent<SmcWorkerRequest>) => void) | null;
  postMessage: (message: SmcWorkerResponse) => void;
}

const ctx = self as unknown as WorkerScope;

// In-worker LRU caches so live ticks & replay ticks never re-clone 35k-candle arrays
const baseCandlesCache = new Map<string, Candle[]>();
const htfCachesBySymbol = new Map<string, Record<number, Candle[]>>();
let lastSeriesEpoch = -1;
const lastSentBbmaByKey = new Map<string, SmcBbmaSeriesItem>();

interface CachedPointSeries {
  configSig: string;
  points: Array<{ time: number; value: number }>;
}
const lastSentMaByKey = new Map<string, CachedPointSeries>();
const lastSentRallyMaByKey = new Map<string, CachedPointSeries>();

function touchBaseCache(key: string, arr: Candle[]) {
  if (baseCandlesCache.has(key)) {
    baseCandlesCache.delete(key);
  } else if (baseCandlesCache.size >= 6) {
    const oldestKey = baseCandlesCache.keys().next().value;
    if (oldestKey) baseCandlesCache.delete(oldestKey);
  }
  baseCandlesCache.set(key, arr);
}

function getOrUpdateHtfCaches(
  symbolId: string,
  delta?: Record<number, Candle[]>
): Record<number, Candle[]> {
  let map = htfCachesBySymbol.get(symbolId);
  if (!map) {
    if (htfCachesBySymbol.size >= 6) {
      const oldestSym = htfCachesBySymbol.keys().next().value;
      if (oldestSym) htfCachesBySymbol.delete(oldestSym);
    }
    map = {};
    htfCachesBySymbol.set(symbolId, map);
  } else {
    htfCachesBySymbol.delete(symbolId);
    htfCachesBySymbol.set(symbolId, map);
  }

  if (delta) {
    for (const [tfStr, arr] of Object.entries(delta)) {
      const tfSec = Number(tfStr);
      if (Number.isFinite(tfSec) && Array.isArray(arr)) {
        map[tfSec] = arr;
      }
    }
  }
  return map;
}

function buildPointSeriesDeltaItem<TMeta>(
  key: string,
  configSig: string,
  meta: TMeta,
  points: Array<{ time: number; value: number }>,
  cacheMap: Map<string, CachedPointSeries>
): SmcPointSeriesDelta<TMeta, { time: number; value: number }> {
  const prev = cacheMap.get(key);
  const len = points.length;
  let result: SmcPointSeriesDelta<TMeta, { time: number; value: number }>;

  if (
    prev &&
    prev.configSig === configSig &&
    prev.points.length >= 40 &&
    len >= prev.points.length &&
    len - prev.points.length <= 3
  ) {
    const prevPts = prev.points;
    const prevLen = prevPts.length;
    const midIdx = prevLen >> 1;
    const anchorIdx = prevLen - 4;
    const interiorMatch =
      points[0].time === prevPts[0].time &&
      points[0].value === prevPts[0].value &&
      points[midIdx].time === prevPts[midIdx].time &&
      points[midIdx].value === prevPts[midIdx].value &&
      points[anchorIdx].time === prevPts[anchorIdx].time &&
      points[anchorIdx].value === prevPts[anchorIdx].value;

    if (interiorMatch) {
      const tailStart = prevLen - 3;
      const isExactSame =
        prevPts === points ||
        (len === prevLen &&
          points[prevLen - 3].time === prevPts[prevLen - 3].time &&
          points[prevLen - 3].value === prevPts[prevLen - 3].value &&
          points[prevLen - 2].time === prevPts[prevLen - 2].time &&
          points[prevLen - 2].value === prevPts[prevLen - 2].value &&
          points[prevLen - 1].time === prevPts[prevLen - 1].time &&
          points[prevLen - 1].value === prevPts[prevLen - 1].value);

      if (isExactSame) {
        result = { mode: 'same', meta };
      } else {
        result = {
          mode: 'tail',
          meta,
          prevLen,
          tailStart,
          tailPoints: points.slice(tailStart),
        };
      }
    } else {
      result = { mode: 'full', meta, points };
    }
  } else {
    result = { mode: 'full', meta, points };
  }

  cacheMap.set(key, { configSig, points });
  return result;
}

function prunePrefixedCache<T>(map: Map<string, T>, prefix: string, activeKeys: Set<string>, maxSize: number) {
  for (const k of Array.from(map.keys())) {
    if (k.startsWith(prefix) && !activeKeys.has(k)) {
      map.delete(k);
    }
  }
  if (map.size > maxSize) {
    for (const k of Array.from(map.keys())) {
      if (!k.startsWith(prefix)) {
        map.delete(k);
        if (map.size <= maxSize) break;
      }
    }
  }
}

function clearPrefixedCache<T>(map: Map<string, T>, prefix: string) {
  for (const k of Array.from(map.keys())) {
    if (k.startsWith(prefix)) map.delete(k);
  }
}

function buildMaDeltas(
  symbolId: string,
  granularity: number,
  seriesList: SmcMovingAverageSeriesItem[]
): SmcMaSeriesDelta[] {
  const prefix = `${symbolId}|${granularity}|ma|`;
  const activeKeys = new Set<string>();
  const deltas: SmcMaSeriesDelta[] = new Array(seriesList.length);

  for (let i = 0; i < seriesList.length; i++) {
    const s = seriesList[i];
    const key = `${prefix}${s.id}`;
    activeKeys.add(key);
    const { points, ...meta } = s;
    const configSig = `${s.type}|${s.period}|${s.source}|${s.tfSeconds}`;
    deltas[i] = buildPointSeriesDeltaItem(key, configSig, meta, points, lastSentMaByKey);
  }

  prunePrefixedCache(lastSentMaByKey, prefix, activeKeys, 48);
  return deltas;
}

function buildRallyMaDeltas(
  symbolId: string,
  granularity: number,
  rally: SmcRallyOutput
): SmcRallyMaSeriesDelta[] | undefined {
  const emaSeries = rally.emaSeries;
  if (!Array.isArray(emaSeries) || emaSeries.length === 0) {
    clearPrefixedCache(lastSentRallyMaByKey, `${symbolId}|${granularity}|rally|`);
    return undefined;
  }

  const prefix = `${symbolId}|${granularity}|rally|`;
  const activeKeys = new Set<string>();
  const deltas: SmcRallyMaSeriesDelta[] = [];

  for (let sIdx = 0; sIdx < emaSeries.length; sIdx++) {
    const es = emaSeries[sIdx];
    const maLines = es.maLines;
    if (!Array.isArray(maLines) || maLines.length === 0) continue;

    const lines = maLines.map((line) => {
      const key = `${prefix}${es.id}|${line.id}`;
      activeKeys.add(key);
      const { points, ...meta } = line;
      const configSig = `${line.type}|${line.period}|${line.source}|${es.tfSeconds}`;
      return buildPointSeriesDeltaItem(key, configSig, meta, points, lastSentRallyMaByKey);
    });

    deltas.push({ seriesId: es.id, lines });
  }

  prunePrefixedCache(lastSentRallyMaByKey, prefix, activeKeys, 48);
  return deltas.length > 0 ? deltas : undefined;
}

function stripRallyPointsForDelta(rally: SmcRallyOutput): SmcRallyOutput {
  if (!Array.isArray(rally.emaSeries) || rally.emaSeries.length === 0) return rally;
  return {
    ...rally,
    ema1Points: [],
    ema2Points: [],
    emaSeries: rally.emaSeries.map((es) => ({
      ...es,
      ema1Points: [],
      ema2Points: [],
      maLines: Array.isArray(es.maLines) ? es.maLines.map(({ points: _p, ...meta }) => ({ ...meta, points: [] })) : es.maLines,
    })),
  };
}

function buildBbmaDeltas(
  symbolId: string,
  granularity: number,
  seriesList: SmcBbmaSeriesItem[]
): SmcBbmaSeriesDelta[] {
  const prefix = `${symbolId}|${granularity}|`;
  const activeKeys = new Set<string>();
  const deltas: SmcBbmaSeriesDelta[] = new Array(seriesList.length);

  for (let i = 0; i < seriesList.length; i++) {
    const s = seriesList[i];
    const key = `${prefix}${s.id}`;
    activeKeys.add(key);
    const prev = lastSentBbmaByKey.get(key);
    const { points, ...meta } = s;

    if (prev && prev.points === points) {
      deltas[i] = { mode: 'same', meta };
    } else if (
      prev &&
      prev.points.length >= 40 &&
      points.length >= prev.points.length &&
      points.length - prev.points.length <= 3 &&
      points[0] === prev.points[0] &&
      points[prev.points.length - 4] === prev.points[prev.points.length - 4]
    ) {
      const tailStart = prev.points.length - 3;
      deltas[i] = {
        mode: 'tail',
        meta,
        prevLen: prev.points.length,
        tailStart,
        tailPoints: points.slice(tailStart),
      };
    } else {
      deltas[i] = { mode: 'full', series: s };
    }

    lastSentBbmaByKey.set(key, s);
  }

  prunePrefixedCache(lastSentBbmaByKey, prefix, activeKeys, 24);
  return deltas;
}

function clearBbmaCacheForKey(symbolId: string, granularity: number) {
  clearPrefixedCache(lastSentBbmaByKey, `${symbolId}|${granularity}|`);
}

function resolveWorkerCandles(msg: SmcWorkerRequest): Candle[] | null {
  const baseKey = `${msg.symbolId}_${msg.granularity}`;
  let resolvedCandles: Candle[] | undefined;

  if (msg.candles && msg.candles.length > 0) {
    resolvedCandles = msg.candles;
    touchBaseCache(baseKey, resolvedCandles);
    // Reset point-series delta caches on full base sync so client always receives full baselines
    clearPrefixedCache(lastSentMaByKey, `${msg.symbolId}|${msg.granularity}|ma|`);
    clearPrefixedCache(lastSentRallyMaByKey, `${msg.symbolId}|${msg.granularity}|rally|`);
  } else if (msg.candleTailDelta) {
    const cached = baseCandlesCache.get(baseKey);
    const { prevLen, tailStartIdx, tailBars } = msg.candleTailDelta;
    if (
      cached &&
      cached.length === prevLen &&
      tailStartIdx >= 0 &&
      tailStartIdx <= cached.length
    ) {
      // Mutate tail in-place safely on worker's private copy (fastest possible update)
      cached.length = tailStartIdx;
      for (let i = 0; i < tailBars.length; i++) {
        cached.push(tailBars[i]);
      }
      resolvedCandles = cached;
      touchBaseCache(baseKey, cached);
    } else {
      return null;
    }
  } else {
    resolvedCandles = baseCandlesCache.get(baseKey);
  }

  return resolvedCandles && resolvedCandles.length > 0 ? resolvedCandles : null;
}

ctx.onmessage = (event: MessageEvent<SmcWorkerRequest>) => {
  const msg = event.data;
  if (!msg || (msg.type !== 'CALCULATE_SMC' && msg.type !== 'CALCULATE_SUPPLEMENT')) return;

  try {
    if (typeof msg.syncEpoch === 'number' && msg.syncEpoch !== lastSeriesEpoch) {
      lastSeriesEpoch = msg.syncEpoch;
      lastSentBbmaByKey.clear();
      lastSentMaByKey.clear();
      lastSentRallyMaByKey.clear();
    }

    const resolvedCandles = resolveWorkerCandles(msg);
    if (!resolvedCandles) {
      ctx.postMessage({
        type: 'NEED_FULL_SYNC',
        jobId: msg.jobId,
        requestType: msg.type,
      });
      return;
    }

    const htfMap = getOrUpdateHtfCaches(msg.symbolId, msg.htfCachesDelta);

    if (msg.type === 'CALCULATE_SUPPLEMENT') {
      const output: SmcSupplementOutput = {};
      if (msg.flags.wantCandlePatterns) {
        output.candlePatterns = calculateCandlePatternsOnly(
          resolvedCandles,
          msg.granularity,
          msg.settings,
          msg.symbolId,
          msg.existingContext,
          htfMap
        );
      }
      let bbmaDeltas: SmcBbmaSeriesDelta[] | undefined;
      if (msg.flags.wantBbma) {
        const bbma = calculateBbmaOnly(
          resolvedCandles,
          msg.granularity,
          msg.settings,
          msg.symbolId,
          htfMap
        );
        if (typeof msg.syncEpoch === 'number' && bbma.length > 0) {
          bbmaDeltas = buildBbmaDeltas(msg.symbolId, msg.granularity, bbma);
          output.bbmaSignals = [];
        } else {
          clearBbmaCacheForKey(msg.symbolId, msg.granularity);
          output.bbmaSignals = bbma;
        }
      }
      let maDeltas: SmcMaSeriesDelta[] | undefined;
      if (msg.flags.wantMa) {
        const ma = calculateMovingAveragesOnly(
          resolvedCandles,
          msg.granularity,
          msg.settings,
          msg.symbolId,
          htfMap
        );
        if (typeof msg.syncEpoch === 'number' && ma.length > 0) {
          maDeltas = buildMaDeltas(msg.symbolId, msg.granularity, ma);
          output.movingAverages = [];
        } else {
          clearPrefixedCache(lastSentMaByKey, `${msg.symbolId}|${msg.granularity}|ma|`);
          output.movingAverages = ma;
        }
      }
      let rallyMaDeltas: SmcRallyMaSeriesDelta[] | undefined;
      if (msg.flags.wantRallySmc) {
        const rally = calculateRallySmcOnly(
          resolvedCandles,
          msg.granularity,
          msg.settings,
          msg.symbolId,
          htfMap
        );
        if (typeof msg.syncEpoch === 'number' && rally) {
          rallyMaDeltas = buildRallyMaDeltas(msg.symbolId, msg.granularity, rally);
          output.rallySmc = rallyMaDeltas ? stripRallyPointsForDelta(rally) : rally;
        } else {
          clearPrefixedCache(lastSentRallyMaByKey, `${msg.symbolId}|${msg.granularity}|rally|`);
          output.rallySmc = rally;
        }
      }
      if (msg.flags.wantMarketStructure) {
        output.marketStructure = calculateMarketStructureOnly(
          resolvedCandles,
          msg.granularity,
          msg.settings,
          msg.symbolId,
          htfMap
        );
      }
      if (msg.flags.wantDailyBiasAmd && msg.existingContext?.dailyBiases) {
        output.dailyBiases = supplementDailyBiasAmd(
          resolvedCandles,
          msg.granularity,
          msg.settings,
          msg.existingContext.dailyBiases,
          msg.symbolId,
          htfMap
        );
      }

      ctx.postMessage({
        type: 'SUPPLEMENT_RESULT',
        jobId: msg.jobId,
        symbolId: msg.symbolId,
        granularity: msg.granularity,
        output,
        bbmaDeltas,
        maDeltas,
        rallyMaDeltas,
      });
      return;
    }

    const output = calculateSmcMtf(
      resolvedCandles,
      msg.granularity,
      msg.settings,
      msg.symbolId,
      htfMap
    );

    let bbmaDeltas: SmcBbmaSeriesDelta[] | undefined;
    if (typeof msg.syncEpoch === 'number' && output.bbmaSignals && output.bbmaSignals.length > 0) {
      bbmaDeltas = buildBbmaDeltas(msg.symbolId, msg.granularity, output.bbmaSignals);
      output.bbmaSignals = [];
    } else {
      clearBbmaCacheForKey(msg.symbolId, msg.granularity);
    }

    let maDeltas: SmcMaSeriesDelta[] | undefined;
    if (typeof msg.syncEpoch === 'number' && output.movingAverages && output.movingAverages.length > 0) {
      maDeltas = buildMaDeltas(msg.symbolId, msg.granularity, output.movingAverages);
      output.movingAverages = [];
    } else {
      clearPrefixedCache(lastSentMaByKey, `${msg.symbolId}|${msg.granularity}|ma|`);
    }

    let rallyMaDeltas: SmcRallyMaSeriesDelta[] | undefined;
    if (typeof msg.syncEpoch === 'number' && output.rallySmc) {
      rallyMaDeltas = buildRallyMaDeltas(msg.symbolId, msg.granularity, output.rallySmc);
      if (rallyMaDeltas) {
        output.rallySmc = stripRallyPointsForDelta(output.rallySmc);
      }
    } else {
      clearPrefixedCache(lastSentRallyMaByKey, `${msg.symbolId}|${msg.granularity}|rally|`);
    }

    ctx.postMessage({
      type: 'SMC_RESULT',
      jobId: msg.jobId,
      symbolId: msg.symbolId,
      granularity: msg.granularity,
      output,
      bbmaDeltas,
      maDeltas,
      rallyMaDeltas,
    });
  } catch (err: any) {
    ctx.postMessage({
      type: 'SMC_ERROR',
      jobId: msg.jobId,
      requestType: msg.type,
      error: err?.message || 'SMC worker error',
    });
  }
};


