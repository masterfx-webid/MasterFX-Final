import {
  Candle,
  MovingAverageSource,
  MovingAverageType,
  RallySmcDashboardInfo,
  RallySmcEmaPoint,
  RallySmcEmaSeries,
  RallySmcFiboLevelItem,
  RallySmcFiboState,
  RallySmcMaConfig,
  RallySmcMaLineSeries,
  RallySmcOrderBlockItem,
  RallySmcSignalItem,
  RallySmcTargetItem,
  SmcMtfSettings,
  SmcRallyOutput,
} from '../types';
import {
  ALL_CHART_TIMEFRAME_CODES,
  formatChartTfShortLabel,
  normalizeChartTfCode,
} from '../utils/chartTimeframeUtils';
import {
  computeMovingAverageValues,
  MOVING_AVERAGE_TYPES,
  normalizeMaPeriod,
} from './movingAverageEngine';

const VALID_MA_TYPES = new Set<string>(MOVING_AVERAGE_TYPES.map((d) => d.type));
const VALID_MA_SOURCES = new Set<string>(['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4']);

export function resolveRallyMaList(settings: SmcMtfSettings): RallySmcMaConfig[] {
  if (Array.isArray(settings.rallyMaList)) {
    return settings.rallyMaList
      .filter((item): item is RallySmcMaConfig => Boolean(item && typeof item === 'object'))
      .map((item, idx) => {
        const rawType = String(item.type || 'EMA').toUpperCase();
        const type: MovingAverageType = VALID_MA_TYPES.has(rawType)
          ? (rawType as MovingAverageType)
          : 'EMA';
        const rawSrc = String(item.source || 'close').toLowerCase();
        const source: MovingAverageSource = VALID_MA_SOURCES.has(rawSrc)
          ? (rawSrc as MovingAverageSource)
          : 'close';
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id : `rally_ma_${idx + 1}`,
          enabled: item.enabled !== false,
          type,
          period: Math.max(1, Math.min(500, normalizeMaPeriod(item.period, idx === 0 ? 50 : 200))),
          source,
          color:
            typeof item.color === 'string' && item.color.trim()
              ? item.color.trim()
              : idx === 0
                ? '#2196F3'
                : '#FF9800',
        };
      });
  }
  return [
    {
      id: 'rally_ma_1',
      enabled: true,
      type: 'EMA',
      period: Math.max(1, Math.min(500, Math.round(settings.rallyEma1Len ?? 50))),
      source: 'close',
      color: settings.rallyEma1Color || '#2196F3',
    },
    {
      id: 'rally_ma_2',
      enabled: true,
      type: 'EMA',
      period: Math.max(1, Math.min(500, Math.round(settings.rallyEma2Len ?? 200))),
      source: 'close',
      color: settings.rallyEma2Color || '#FF9800',
    },
  ];
}

export interface RallyTfCandleDataset {
  candles: Candle[];
  tfSeconds: number;
  label: string;
}

export type RallyTfCandleResolver = (tfCode: string) => RallyTfCandleDataset;

function formatGranularityLabel(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'M15';
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `M${Math.round(sec / 60)}`;
  if (sec < 86400) return `H${Math.round(sec / 3600)}`;
  if (sec < 604800) return `D${Math.round(sec / 86400)}`;
  return `W${Math.round(sec / 604800)}`;
}

export function granularitySecondsToTfCode(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '15';
  const rounded = Math.round(sec);
  if (rounded === 60) return '1';
  if (rounded === 180) return '3';
  if (rounded === 300) return '5';
  if (rounded === 900) return '15';
  if (rounded === 1800) return '30';
  if (rounded === 3600) return '60';
  if (rounded === 14400) return '240';
  if (rounded === 86400) return 'D';
  if (rounded === 604800) return 'W';
  return 'CHART';
}

function tfCodeOrderSeconds(code: string, currentGranularity: number): number {
  const c = code.trim().toUpperCase();
  if (c === 'CHART') return currentGranularity;
  if (c === '1') return 60;
  if (c === '3') return 180;
  if (c === '5') return 300;
  if (c === '15') return 900;
  if (c === '30') return 1800;
  if (c === '60') return 3600;
  if (c === '240') return 14400;
  if (c === 'D') return 86400;
  if (c === 'W') return 604800;
  return currentGranularity;
}

export function resolveRallyModuleTfCodes(
  rawList: string[] | undefined,
  currentGranularity: number,
  forCachePreload = false
): string[] {
  const chartCode = granularitySecondsToTfCode(currentGranularity);
  const input = Array.isArray(rawList) ? rawList : ['CHART'];
  if (input.length === 0) return [];

  const seen = new Set<string>();
  const resolved: string[] = [];

  for (const item of input) {
    const upper = String(item || '').trim().toUpperCase();
    if (!upper) continue;
    if (upper === 'CHART') {
      if (forCachePreload) {
        if (chartCode !== 'CHART' && !seen.has(chartCode)) {
          seen.add(chartCode);
          resolved.push(chartCode);
        }
      } else {
        const key = chartCode !== 'CHART' ? chartCode : 'CHART';
        if (!seen.has(key)) {
          seen.add(key);
          resolved.push(key);
        }
      }
      continue;
    }
    const norm = normalizeChartTfCode(upper);
    if (norm && ALL_CHART_TIMEFRAME_CODES.includes(norm) && !seen.has(norm)) {
      seen.add(norm);
      resolved.push(norm);
    }
  }

  resolved.sort(
    (a, b) => tfCodeOrderSeconds(a, currentGranularity) - tfCodeOrderSeconds(b, currentGranularity)
  );
  return resolved;
}

function computeSma(values: Float64Array, length: number): Float64Array {
  const n = values.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const len = Math.max(1, Math.round(length));

  for (let i = len - 1; i < n; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - len + 1; j <= i; j++) {
      const v = values[j];
      if (!Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (valid) {
      out[i] = sum / len;
    }
  }
  return out;
}

export function computeStochastic(
  candles: Candle[],
  kLen: number,
  dLen: number,
  smooth: number
): { k: Float64Array; d: Float64Array } {
  const n = candles.length;
  const rawK = new Float64Array(n);
  rawK.fill(NaN);
  const len = Math.max(1, Math.round(kLen));

  for (let i = len - 1; i < n; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - len + 1; j <= i; j++) {
      if (candles[j].high > hh) hh = candles[j].high;
      if (candles[j].low < ll) ll = candles[j].low;
    }
    const range = hh - ll;
    rawK[i] = range <= 1e-12 ? NaN : ((candles[i].close - ll) / range) * 100;
  }

  const k = computeSma(rawK, smooth);
  const d = computeSma(k, dLen);
  return { k, d };
}

function isPivotHigh(candles: Candle[], pivotIdx: number, len: number): boolean {
  const left = pivotIdx - len;
  const right = pivotIdx + len;
  if (left < 0 || right >= candles.length) return false;
  const pHigh = candles[pivotIdx].high;
  for (let j = left; j < pivotIdx; j++) {
    if (candles[j].high >= pHigh) return false;
  }
  for (let j = pivotIdx + 1; j <= right; j++) {
    if (candles[j].high > pHigh) return false;
  }
  return true;
}

function isPivotLow(candles: Candle[], pivotIdx: number, len: number): boolean {
  const left = pivotIdx - len;
  const right = pivotIdx + len;
  if (left < 0 || right >= candles.length) return false;
  const pLow = candles[pivotIdx].low;
  for (let j = left; j < pivotIdx; j++) {
    if (candles[j].low <= pLow) return false;
  }
  for (let j = pivotIdx + 1; j <= right; j++) {
    if (candles[j].low < pLow) return false;
  }
  return true;
}

interface ComputedFiboEvaluation {
  isBullishFibo: boolean;
  startTime: number;
  endTime: number;
  hhSnr: number;
  llSnr: number;
  price618: number;
  price786: number;
  price0: number;
  price236: number;
  hasTouched: boolean;
  isInvalid: boolean;
  isActiveNow: boolean;
  statusText: string;
  statusColorKind: RallySmcFiboState['statusColorKind'];
  levels: RallySmcFiboLevelItem[];
}

function evaluateFiboOnCandles(candles: Candle[], fiboLen: number): ComputedFiboEvaluation {
  const n = candles.length;
  const lastCandle = candles[n - 1];
  const lastTime = lastCandle.time;

  const lookbackStart = Math.max(0, n - fiboLen);
  let hhSnr = -Infinity;
  let hhBarIdx = n - 1;
  let llSnr = Infinity;
  let llBarIdx = n - 1;

  for (let idx = lookbackStart; idx < n; idx++) {
    if (candles[idx].high >= hhSnr) {
      hhSnr = candles[idx].high;
      hhBarIdx = idx;
    }
    if (candles[idx].low <= llSnr) {
      llSnr = candles[idx].low;
      llBarIdx = idx;
    }
  }

  const hhBars = n - 1 - hhBarIdx;
  const llBars = n - 1 - llBarIdx;
  const isBullishFibo = hhBars < llBars;
  const diff = Math.max(1e-12, hhSnr - llSnr);
  const calcFibo = (lvl: number) => (isBullishFibo ? hhSnr - diff * lvl : llSnr + diff * lvl);

  const price618 = calcFibo(0.618);
  const price786 = calcFibo(0.786);
  const price0 = calcFibo(0.0);
  const price236 = calcFibo(0.236);

  const checkLen = isBullishFibo ? hhBars : llBars;
  let hasTouched = false;
  let isInvalid = false;

  if (checkLen > 0) {
    for (let offset = 0; offset <= checkLen; offset++) {
      const bIdx = n - 1 - offset;
      if (bIdx < 0) break;
      const bar = candles[bIdx];
      if (isBullishFibo) {
        if (bar.low <= price618) hasTouched = true;
        if (bar.close < llSnr) isInvalid = true;
      } else {
        if (bar.high >= price618) hasTouched = true;
        if (bar.close > hhSnr) isInvalid = true;
      }
    }
  }

  // Match Pine Script: is_active_now is evaluated independently of is_invalid
  // (box status still prioritizes isInvalid before isActiveNow)
  const isActiveNow = isBullishFibo
    ? lastCandle.close <= price618 && lastCandle.close >= price786
    : lastCandle.close >= price618 && lastCandle.close <= price786;

  let statusText = 'OTE · MENUNGGU';
  let statusColorKind: RallySmcFiboState['statusColorKind'] = 'waiting';
  if (isInvalid) {
    statusText = 'OTE · INVALID';
    statusColorKind = 'invalid';
  } else if (isActiveNow) {
    statusText = 'OTE · AKTIF';
    statusColorKind = 'active';
  } else if (hasTouched) {
    statusText = 'OTE · MITIGATED';
    statusColorKind = 'touched';
  }

  const fiboLevelsRaw = [-0.618, -0.272, 0.0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1.0, 1.272];
  const levels: RallySmcFiboLevelItem[] = fiboLevelsRaw.map((lvl) => {
    let prefix = '';
    let colorKind: RallySmcFiboLevelItem['colorKind'] = 'base';
    if (lvl < 0) {
      prefix = 'TP';
      colorKind = 'ext';
    } else if (lvl === 0.5) {
      prefix = 'EQ';
      colorKind = 'eq';
    } else if (lvl === 0.705) {
      prefix = 'SWEET';
      colorKind = 'ote';
    } else if (lvl === 0.618 || lvl === 0.786) {
      prefix = 'OTE';
      colorKind = 'ote';
    } else if (lvl === 0.0) {
      prefix = isBullishFibo ? 'HIGH' : 'LOW';
      colorKind = 'base';
    } else if (lvl === 1.0) {
      prefix = 'SL';
      colorKind = 'ext';
    } else if (lvl > 1.0) {
      prefix = 'EXT';
      colorKind = 'ext';
    }
    return {
      level: lvl,
      price: calcFibo(lvl),
      prefix,
      colorKind,
    };
  });

  const startBarFibo = Math.max(0, n - 1 - Math.max(hhBars, llBars));
  return {
    isBullishFibo,
    startTime: candles[startBarFibo].time,
    endTime: lastTime,
    hhSnr,
    llSnr,
    price618,
    price786,
    price0,
    price236,
    hasTouched,
    isInvalid,
    isActiveNow,
    statusText,
    statusColorKind,
    levels,
  };
}

interface CachedMaEntry {
  values: Float64Array;
  points: RallySmcEmaPoint[];
}

interface RawTargetEntry {
  price: number;
  isHigh: boolean;
  isIntra: boolean;
  startTime: number;
  endTime: number;
}

interface RawObEntry {
  direction: 'bullish' | 'bearish';
  startTime: number;
  endTime: number;
  top: number;
  bottom: number;
  splitPrice: number;
}

const MAX_RALLY_CACHE_ENTRIES = 24;
const rallyMaLineCache = new Map<string, CachedMaEntry>();
const rallyStochCache = new Map<string, { k: Float64Array; d: Float64Array }>();
const rallyFiboCache = new Map<string, ComputedFiboEvaluation>();
const rallyTargetCache = new Map<string, RawTargetEntry[]>();
const rallyObCache = new Map<string, RawObEntry[]>();

function lruGet<T>(map: Map<string, T>, key: string): T | undefined {
  const hit = map.get(key);
  if (hit !== undefined) {
    map.delete(key);
    map.set(key, hit);
  }
  return hit;
}

function lruSet<T>(map: Map<string, T>, key: string, value: T, max = MAX_RALLY_CACHE_ENTRIES): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function buildCandleFingerprint(candles: Candle[]): string {
  const n = candles.length;
  const first = candles[0];
  const last = candles[n - 1];
  const prev = n >= 2 ? candles[n - 2] : last;
  const mid = candles[n >> 1];
  return `${n}:${first.time}:${first.close}:${mid.time}:${mid.close}:${prev.time}:${prev.close}:${last.time}:${last.open}:${last.high}:${last.low}:${last.close}`;
}

interface CachedTfIndicators {
  tfCode: string;
  timeframeStr: string;
  tfSeconds: number;
  candles: Candle[];
  fp: string;
  maArrays?: Array<{ config: RallySmcMaConfig; values: Float64Array; points: RallySmcEmaPoint[] }>;
  ema1Arr?: Float64Array;
  ema2Arr?: Float64Array;
  trendTimeline?: Array<{ time: number; dir: 1 | -1 | 0 }>;
  stoch?: { k: Float64Array; d: Float64Array };
  fiboEval?: ComputedFiboEvaluation;
}

function findTrendAtOrBefore(
  timeline: Array<{ time: number; dir: 1 | -1 | 0 }>,
  targetTime: number
): 1 | -1 | 0 | null {
  if (!timeline || timeline.length === 0) return null;
  let low = 0;
  let high = timeline.length - 1;
  let idx = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (timeline[mid].time <= targetTime) {
      idx = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return idx >= 0 ? timeline[idx].dir : null;
}

export function calculateRallySmcEngine(
  baseCandles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings,
  resolveTfCandles?: RallyTfCandleResolver
): SmcRallyOutput | null {
  if (!baseCandles || baseCandles.length < 5) return null;

  const lastTime = baseCandles[baseCandles.length - 1].time;

  const showTargets = settings.rallyShowTargets !== false;
  const tgtScalpLen = Math.max(2, Math.min(50, Math.round(settings.rallyTgtScalpLen ?? 8)));
  const tgtIntraLen = Math.max(3, Math.min(120, Math.round(settings.rallyTgtIntraLen ?? 30)));

  const showFibo = settings.rallyShowFibo !== false;
  const fiboLen = Math.max(10, Math.min(500, Math.round(settings.rallyFiboLen ?? 50)));

  const showHighProbOb = settings.rallyShowHighProbOb !== false;

  const maConfigs = resolveRallyMaList(settings).filter((item) => item.enabled !== false);

  const showBuySig = settings.rallyShowBuySig !== false;
  const showSellSig = settings.rallyShowSellSig !== false;
  const filterSigTrend = Boolean(settings.rallyFilterSigTrend);
  const maxSigCount = Math.max(1, Math.min(15, Math.round(settings.rallyMaxSigCount ?? 5)));

  const stochKLen = Math.max(2, Math.min(100, Math.round(settings.rallyStochKLen ?? 5)));
  const stochDLen = Math.max(1, Math.min(50, Math.round(settings.rallyStochDLen ?? 3)));
  const stochSmooth = Math.max(1, Math.min(50, Math.round(settings.rallyStochSmooth ?? 3)));
  const stochOb = Number.isFinite(settings.rallyStochOb) ? Number(settings.rallyStochOb) : 80.0;
  const stochOs = Number.isFinite(settings.rallyStochOs) ? Number(settings.rallyStochOs) : 20.0;

  // Per-module MTF lists
  const targetTfCodes = showTargets
    ? resolveRallyModuleTfCodes(settings.rallyTargetTimeframes, currentGranularity)
    : [];
  const obTfCodes = showHighProbOb
    ? resolveRallyModuleTfCodes(settings.rallyObTimeframes, currentGranularity)
    : [];
  const fiboTfCodes = showFibo
    ? resolveRallyModuleTfCodes(settings.rallyFiboTimeframes, currentGranularity)
    : [];
  const emaTfCodes = resolveRallyModuleTfCodes(settings.rallyEmaTimeframes, currentGranularity);
  const stochTfCodes =
    showBuySig || showSellSig || settings.rallyShowDash !== false
      ? resolveRallyModuleTfCodes(settings.rallyStochTimeframes, currentGranularity)
      : [];

  // Shared per-TF cache so candles, EMAs, Stoch & Fibo are calculated at most once per TF
  const tfCache = new Map<string, CachedTfIndicators>();
  const getTfContext = (tfCode: string): CachedTfIndicators | null => {
    if (tfCache.has(tfCode)) return tfCache.get(tfCode)!;

    let candles = baseCandles;
    let tfSeconds = currentGranularity;
    let timeframeStr = formatGranularityLabel(currentGranularity);

    if (tfCode !== 'CHART' && resolveTfCandles) {
      const resolved = resolveTfCandles(tfCode);
      if (resolved && resolved.candles && resolved.candles.length >= 2) {
        candles = resolved.candles;
        tfSeconds = resolved.tfSeconds;
        timeframeStr = formatChartTfShortLabel(tfCode);
      } else if (tfCodeOrderSeconds(tfCode, currentGranularity) !== currentGranularity) {
        return null;
      }
    } else if (tfCode !== 'CHART') {
      timeframeStr = formatChartTfShortLabel(tfCode);
      tfSeconds = tfCodeOrderSeconds(tfCode, currentGranularity);
    }

    if (!candles || candles.length < 2) return null;

    const entry: CachedTfIndicators = {
      tfCode,
      timeframeStr,
      tfSeconds,
      candles,
      fp: buildCandleFingerprint(candles),
    };
    tfCache.set(tfCode, entry);
    return entry;
  };

  const ensureEma = (ctx: CachedTfIndicators) => {
    if (!ctx.maArrays) {
      ctx.maArrays = maConfigs.map((config) => {
        const src = config.source || 'close';
        const cacheKey = `${ctx.tfCode}|${ctx.tfSeconds}|${config.type}|${config.period}|${src}|${ctx.fp}`;
        let cached = lruGet(rallyMaLineCache, cacheKey);
        if (!cached) {
          const values = computeMovingAverageValues(
            ctx.candles,
            config.type,
            config.period,
            src
          );
          const points: RallySmcEmaPoint[] = [];
          for (let i = 0; i < ctx.candles.length; i++) {
            const v = values[i];
            if (Number.isFinite(v)) {
              points.push({ time: ctx.candles[i].time, value: v });
            }
          }
          cached = { values, points };
          lruSet(rallyMaLineCache, cacheKey, cached, 48);
        }
        return {
          config,
          values: cached.values,
          points: cached.points,
        };
      });
    }
    if (!ctx.ema1Arr) {
      ctx.ema1Arr = ctx.maArrays[0]?.values ?? new Float64Array(ctx.candles.length).fill(NaN);
    }
    if (!ctx.ema2Arr) {
      ctx.ema2Arr = ctx.maArrays[1]?.values ?? new Float64Array(ctx.candles.length).fill(NaN);
    }
    return {
      maArrays: ctx.maArrays,
      ema1Arr: ctx.ema1Arr,
      ema2Arr: ctx.ema2Arr,
    };
  };

  const ensureTrendTimeline = (ctx: CachedTfIndicators): Array<{ time: number; dir: 1 | -1 | 0 }> => {
    if (ctx.trendTimeline) return ctx.trendTimeline;
    const { maArrays, ema1Arr, ema2Arr } = ensureEma(ctx);
    const timeline: Array<{ time: number; dir: 1 | -1 | 0 }> = new Array(ctx.candles.length);
    for (let i = 0; i < ctx.candles.length; i++) {
      let dir: 1 | -1 | 0 = 0;
      if (maArrays.length >= 2) {
        const e1 = ema1Arr[i];
        const e2 = ema2Arr[i];
        if (Number.isFinite(e1) && Number.isFinite(e2)) {
          dir = e1 > e2 ? 1 : e1 < e2 ? -1 : 0;
        }
      } else if (maArrays.length === 1) {
        const e1 = ema1Arr[i];
        if (Number.isFinite(e1)) {
          const c = ctx.candles[i].close;
          dir = c > e1 ? 1 : c < e1 ? -1 : 0;
        }
      }
      timeline[i] = { time: ctx.candles[i].time, dir };
    }
    ctx.trendTimeline = timeline;
    return timeline;
  };

  const ensureStoch = (ctx: CachedTfIndicators) => {
    if (!ctx.stoch) {
      const cacheKey = `${ctx.tfCode}|${ctx.tfSeconds}|${stochKLen}|${stochDLen}|${stochSmooth}|${ctx.fp}`;
      let cached = lruGet(rallyStochCache, cacheKey);
      if (!cached) {
        cached = computeStochastic(ctx.candles, stochKLen, stochDLen, stochSmooth);
        lruSet(rallyStochCache, cacheKey, cached);
      }
      ctx.stoch = cached;
    }
    return ctx.stoch;
  };

  const ensureFibo = (ctx: CachedTfIndicators) => {
    if (!ctx.fiboEval) {
      const cacheKey = `${ctx.tfCode}|${ctx.tfSeconds}|${fiboLen}|${ctx.fp}`;
      let cached = lruGet(rallyFiboCache, cacheKey);
      if (!cached) {
        cached = evaluateFiboOnCandles(ctx.candles, fiboLen);
        lruSet(rallyFiboCache, cacheKey, cached);
      }
      ctx.fiboEval = cached;
    }
    return ctx.fiboEval;
  };

  const assignSlot = (idx: number, total: number, tfSeconds: number): 1 | 2 => {
    if (total === 1) return tfSeconds > currentGranularity ? 2 : 1;
    return idx < Math.ceil(total / 2) ? 1 : 2;
  };

  // ==========================================
  // 1. MTF MOVING AVERAGE SERIES
  // ==========================================
  const emaSeries: RallySmcEmaSeries[] = [];
  emaTfCodes.forEach((tfCode, idx) => {
    const ctx = getTfContext(tfCode);
    if (!ctx) return;
    const { maArrays, ema1Arr, ema2Arr } = ensureEma(ctx);
    const maLines: RallySmcMaLineSeries[] = maArrays.map(({ config, points }) => ({
      id: `${config.id}_${tfCode}`,
      type: config.type,
      period: config.period,
      source: config.source || 'close',
      color: config.color,
      points,
    }));
    const ema1Points = maLines[0]?.points ?? [];
    const ema2Points = maLines[1]?.points ?? [];
    const n = ctx.candles.length;
    const lastE1 = ema1Arr[n - 1];
    const lastE2 = ema2Arr[n - 1];
    const isBullTrend =
      maArrays.length >= 2 && Number.isFinite(lastE1) && Number.isFinite(lastE2)
        ? lastE1 > lastE2
        : maArrays.length === 1 && Number.isFinite(lastE1)
          ? ctx.candles[n - 1].close >= lastE1
          : ctx.candles[n - 1].close >= ctx.candles[Math.max(0, n - 2)].close;

    emaSeries.push({
      id: `rally_ema_${tfCode}`,
      timeframeStr: ctx.timeframeStr,
      tfSeconds: ctx.tfSeconds,
      tfSlot: assignSlot(idx, emaTfCodes.length, ctx.tfSeconds),
      ema1Points,
      ema2Points,
      maLines,
      isBullTrend,
    });
  });

  // ==========================================
  // 2. MTF TARGET & LIQUIDITY (Max 4 per TF)
  // ==========================================
  const targetsOut: RallySmcTargetItem[] = [];
  const multiTgtTag =
    targetTfCodes.length > 1 ||
    (targetTfCodes.length === 1 && tfCodeOrderSeconds(targetTfCodes[0], currentGranularity) !== currentGranularity);

  targetTfCodes.forEach((tfCode, idx) => {
    const ctx = getTfContext(tfCode);
    if (!ctx) return;
    const tfSlot = assignSlot(idx, targetTfCodes.length, ctx.tfSeconds);
    const tfSuffix = multiTgtTag ? ` · ${ctx.timeframeStr}` : '';
    const cacheKey = `${tfCode}|${ctx.tfSeconds}|${tgtScalpLen}|${tgtIntraLen}|${ctx.fp}`;
    let rawTargets = lruGet(rallyTargetCache, cacheKey);

    if (!rawTargets) {
      const candles = ctx.candles;
      const n = candles.length;
      const activeTargets: RawTargetEntry[] = [];

      const pushTarget = (price: number, isHigh: boolean, isIntra: boolean, pivotBar: number) => {
        activeTargets.push({
          price,
          isHigh,
          isIntra,
          startTime: candles[pivotBar].time,
          endTime: candles[n - 1].time,
        });
        while (activeTargets.length > 4) {
          activeTargets.shift();
        }
      };

      for (let i = 0; i < n; i++) {
        const c = candles[i];
        if (i >= tgtScalpLen * 2) {
          const pScalp = i - tgtScalpLen;
          if (isPivotHigh(candles, pScalp, tgtScalpLen)) {
            pushTarget(candles[pScalp].high, true, false, pScalp);
          }
          if (isPivotLow(candles, pScalp, tgtScalpLen)) {
            pushTarget(candles[pScalp].low, false, false, pScalp);
          }
        }
        if (i >= tgtIntraLen * 2) {
          const pIntra = i - tgtIntraLen;
          if (isPivotHigh(candles, pIntra, tgtIntraLen)) {
            pushTarget(candles[pIntra].high, true, true, pIntra);
          }
          if (isPivotLow(candles, pIntra, tgtIntraLen)) {
            pushTarget(candles[pIntra].low, false, true, pIntra);
          }
        }

        const prevClose = i > 0 ? candles[i - 1].close : c.close;
        for (let t = activeTargets.length - 1; t >= 0; t--) {
          const tgt = activeTargets[t];
          const tp = tgt.price;
          const isBroken =
            (c.high >= tp && c.low <= tp) ||
            (i > 0 && ((c.close > tp && prevClose < tp) || (c.close < tp && prevClose > tp)));
          if (isBroken) {
            activeTargets.splice(t, 1);
          } else {
            tgt.endTime = c.time;
          }
        }
      }

      rawTargets = activeTargets;
      lruSet(rallyTargetCache, cacheKey, rawTargets);
    }

    for (const rt of rawTargets) {
      const scope = rt.isIntra ? 'Intraday' : 'Scalp';
      const side = rt.isHigh ? 'BSL' : 'SSL';
      targetsOut.push({
        id: `rally_tgt_${tfCode}_${rt.isIntra ? 'i' : 's'}_${rt.isHigh ? 'h' : 'l'}_${rt.startTime}`,
        price: rt.price,
        isHigh: rt.isHigh,
        isIntra: rt.isIntra,
        startTime: rt.startTime,
        endTime: rt.endTime,
        label: `${side} · ${scope}${tfSuffix}`,
        timeframeStr: ctx.timeframeStr,
        tfSeconds: ctx.tfSeconds,
        tfSlot,
      });
    }
  });

  // ==========================================
  // 3. MTF CLEAN ORDER BLOCKS (Max 2 Bull + 2 Bear per TF)
  // ==========================================
  const obsOut: RallySmcOrderBlockItem[] = [];
  const multiObTag =
    obTfCodes.length > 1 ||
    (obTfCodes.length === 1 && tfCodeOrderSeconds(obTfCodes[0], currentGranularity) !== currentGranularity);

  obTfCodes.forEach((tfCode, idx) => {
    const ctx = getTfContext(tfCode);
    if (!ctx) return;
    const tfSlot = assignSlot(idx, obTfCodes.length, ctx.tfSeconds);
    const tfSuffix = multiObTag ? ` · ${ctx.timeframeStr}` : '';
    const cacheKey = `${tfCode}|${ctx.tfSeconds}|${ctx.fp}`;
    let rawObs = lruGet(rallyObCache, cacheKey);

    if (!rawObs) {
      const candles = ctx.candles;
      const n = candles.length;
      interface InternalOb extends RawObEntry {
        startBar: number;
      }
      const bullObs: InternalOb[] = [];
      const bearObs: InternalOb[] = [];

      for (let i = 2; i < n; i++) {
        const c = candles[i];
        const c2 = candles[i - 2];
        const c1 = candles[i - 1];
        const bullFvg = c.low > c2.high && c1.close > c1.open;
        const bearFvg = c.high < c2.low && c1.close < c1.open;

        if (bullFvg) {
          const obTop = Math.max(c2.open, c2.close);
          const obBot = c2.low;
          const splitPrice = obBot + (obTop - obBot) * 0.5;
          bullObs.push({
            direction: 'bullish',
            startTime: c2.time,
            endTime: candles[n - 1].time,
            top: obTop,
            bottom: obBot,
            splitPrice,
            startBar: i - 2,
          });
          while (bullObs.length > 2) {
            bullObs.shift();
          }
        }

        if (bearFvg) {
          const obTop = c2.high;
          const obBot = Math.min(c2.open, c2.close);
          const splitPrice = obBot + (obTop - obBot) * 0.5;
          bearObs.push({
            direction: 'bearish',
            startTime: c2.time,
            endTime: candles[n - 1].time,
            top: obTop,
            bottom: obBot,
            splitPrice,
            startBar: i - 2,
          });
          while (bearObs.length > 2) {
            bearObs.shift();
          }
        }

        for (let b = bullObs.length - 1; b >= 0; b--) {
          const ob = bullObs[b];
          if (i > ob.startBar + 1 && c.low <= ob.top) {
            bullObs.splice(b, 1);
          } else {
            ob.endTime = c.time;
          }
        }
        for (let b = bearObs.length - 1; b >= 0; b--) {
          const ob = bearObs[b];
          if (i > ob.startBar + 1 && c.high >= ob.bottom) {
            bearObs.splice(b, 1);
          } else {
            ob.endTime = c.time;
          }
        }
      }

      rawObs = [...bullObs, ...bearObs].map(({ startBar: _sb, ...rest }) => rest);
      lruSet(rallyObCache, cacheKey, rawObs);
    }

    for (const ro of rawObs) {
      obsOut.push({
        id: `rally_ob_${ro.direction === 'bullish' ? 'bull' : 'bear'}_${tfCode}_${ro.startTime}`,
        direction: ro.direction,
        startTime: ro.startTime,
        endTime: ro.endTime,
        top: ro.top,
        bottom: ro.bottom,
        splitPrice: ro.splitPrice,
        label: `${ro.direction === 'bullish' ? 'BUY POI' : 'SELL POI'}${tfSuffix}`,
        timeframeStr: ctx.timeframeStr,
        tfSeconds: ctx.tfSeconds,
        tfSlot,
      });
    }
  });

  // ==========================================
  // 4. MTF AUTO FIBONACCI & OTE
  // ==========================================
  const fibosOut: RallySmcFiboState[] = [];
  const multiFiboTag =
    fiboTfCodes.length > 1 ||
    (fiboTfCodes.length === 1 && tfCodeOrderSeconds(fiboTfCodes[0], currentGranularity) !== currentGranularity);

  fiboTfCodes.forEach((tfCode, idx) => {
    const ctx = getTfContext(tfCode);
    if (!ctx) return;
    const ev = ensureFibo(ctx);
    const tfSlot = assignSlot(idx, fiboTfCodes.length, ctx.tfSeconds);
    fibosOut.push({
      id: `rally_fibo_${tfCode}`,
      timeframeStr: ctx.timeframeStr,
      tfSeconds: ctx.tfSeconds,
      tfSlot,
      isBullish: ev.isBullishFibo,
      startTime: ev.startTime,
      endTime: ev.endTime,
      hh: ev.hhSnr,
      ll: ev.llSnr,
      price618: ev.price618,
      price786: ev.price786,
      price0: ev.price0,
      price236: ev.price236,
      hasTouched: ev.hasTouched,
      isInvalid: ev.isInvalid,
      isActiveNow: ev.isActiveNow,
      statusText: multiFiboTag ? `${ev.statusText} · ${ctx.timeframeStr}` : ev.statusText,
      statusColorKind: ev.statusColorKind,
      levels: ev.levels,
    });
  });

  // ==========================================
  // 5. MTF STOCHASTIC ENTRY SIGNALS (with MTF EMA Trend Confluence)
  // ==========================================
  const signalsOut: RallySmcSignalItem[] = [];
  const multiSigTag =
    stochTfCodes.length > 1 ||
    (stochTfCodes.length === 1 && tfCodeOrderSeconds(stochTfCodes[0], currentGranularity) !== currentGranularity);

  // Pick anchor HTF MA timeline lazily only if a Stoch TF needs cross-TF trend filtering
  let fallbackTrendTimeline: Array<{ time: number; dir: 1 | -1 | 0 }> | null = null;
  const needsCrossTfTrend =
    filterSigTrend &&
    emaTfCodes.length > 0 &&
    stochTfCodes.some((tfCode) => !emaTfCodes.includes(tfCode));
  if (needsCrossTfTrend) {
    const anchorEmaCode = emaTfCodes[emaTfCodes.length - 1];
    const anchorCtx = getTfContext(anchorEmaCode);
    if (anchorCtx) {
      fallbackTrendTimeline = ensureTrendTimeline(anchorCtx);
    }
  }

  if (showBuySig || showSellSig) {
    stochTfCodes.forEach((tfCode, idx) => {
      const ctx = getTfContext(tfCode);
      if (!ctx) return;
      const candles = ctx.candles;
      const n = candles.length;
      const tfSlot = assignSlot(idx, stochTfCodes.length, ctx.tfSeconds);
      const tfSuffix = multiSigTag ? ` · ${ctx.timeframeStr}` : '';
      const { k: stochKArr, d: stochDArr } = ensureStoch(ctx);
      const useOwnEma = emaTfCodes.length === 0 || emaTfCodes.includes(tfCode);
      const ownEma = useOwnEma ? ensureEma(ctx) : null;

      const buySignals: RallySmcSignalItem[] = [];
      const sellSignals: RallySmcSignalItem[] = [];

      for (let i = 1; i < n; i++) {
        const c = candles[i];
        const kNow = stochKArr[i];
        const dNow = stochDArr[i];
        const kPrev = stochKArr[i - 1];
        const dPrev = stochDArr[i - 1];

        if (
          !Number.isFinite(kNow) ||
          !Number.isFinite(dNow) ||
          !Number.isFinite(kPrev) ||
          !Number.isFinite(dPrev)
        ) {
          continue;
        }

        let isBullTrendNow = true;
        let isBearTrendNow = true;
        if (filterSigTrend) {
          isBullTrendNow = false;
          isBearTrendNow = false;
          if (ownEma) {
            const e1 = ownEma.ema1Arr[i];
            const e2 = ownEma.ema2Arr[i];
            if (ownEma.maArrays.length >= 2 && Number.isFinite(e1) && Number.isFinite(e2)) {
              isBullTrendNow = e1 > e2;
              isBearTrendNow = e1 < e2;
            } else if (ownEma.maArrays.length === 1 && Number.isFinite(e1)) {
              isBullTrendNow = c.close > e1;
              isBearTrendNow = c.close < e1;
            }
          } else if (fallbackTrendTimeline) {
            const htfDir = findTrendAtOrBefore(fallbackTrendTimeline, c.time);
            if (htfDir !== null) {
              isBullTrendNow = htfDir === 1;
              isBearTrendNow = htfDir === -1;
            }
          }
        }

        const stochBuyTrigger = kPrev <= dPrev && kNow > dNow && kNow <= stochOs;
        const stochSellTrigger = kPrev >= dPrev && kNow < dNow && kNow >= stochOb;

        if (showBuySig && stochBuyTrigger && isBullTrendNow) {
          buySignals.push({
            id: `rally_sig_buy_${tfCode}_${c.time}`,
            time: c.time,
            price: c.low,
            direction: 'buy',
            stochK: kNow,
            label: `BUY ${kNow.toFixed(0)}%${tfSuffix}`,
            timeframeStr: ctx.timeframeStr,
            tfSeconds: ctx.tfSeconds,
            tfSlot,
          });
          while (buySignals.length > maxSigCount) {
            buySignals.shift();
          }
        }

        if (showSellSig && stochSellTrigger && isBearTrendNow) {
          sellSignals.push({
            id: `rally_sig_sell_${tfCode}_${c.time}`,
            time: c.time,
            price: c.high,
            direction: 'sell',
            stochK: kNow,
            label: `SELL ${kNow.toFixed(0)}%${tfSuffix}`,
            timeframeStr: ctx.timeframeStr,
            tfSeconds: ctx.tfSeconds,
            tfSlot,
          });
          while (sellSignals.length > maxSigCount) {
            sellSignals.shift();
          }
        }
      }

      signalsOut.push(...buySignals, ...sellSignals);
    });
    signalsOut.sort((a, b) => a.time - b.time);
  }

  // ==========================================
  // 6. MTF DASHBOARD ROWS & AUTO TRADING PLAN
  // ==========================================
  const dashTfCandidateSet = new Set<string>([
    ...stochTfCodes,
    ...emaTfCodes,
    ...fiboTfCodes,
    ...obTfCodes,
    ...targetTfCodes,
  ]);
  if (dashTfCandidateSet.size === 0) {
    dashTfCandidateSet.add(granularitySecondsToTfCode(currentGranularity));
  }
  const dashTfCodes = Array.from(dashTfCandidateSet)
    .sort((a, b) => tfCodeOrderSeconds(a, currentGranularity) - tfCodeOrderSeconds(b, currentGranularity))
    .slice(0, 6);

  const dashboardRows: RallySmcDashboardInfo[] = [];
  for (const tfCode of dashTfCodes) {
    const ctx = getTfContext(tfCode);
    if (!ctx) continue;
    const candles = ctx.candles;
    const n = candles.length;
    const lastCandle = candles[n - 1];

    const { maArrays, ema1Arr, ema2Arr } = ensureEma(ctx);
    const { k: stochKArr } = ensureStoch(ctx);
    const ev = ensureFibo(ctx);

    const lastEma1 = ema1Arr[n - 1];
    const lastEma2 = ema2Arr[n - 1];
    let isBullTrend = false;
    let isBearTrend = false;
    if (maArrays.length >= 2 && Number.isFinite(lastEma1) && Number.isFinite(lastEma2)) {
      isBullTrend = lastEma1 > lastEma2;
      isBearTrend = lastEma1 < lastEma2;
    } else if (maArrays.length === 1 && Number.isFinite(lastEma1)) {
      isBullTrend = lastCandle.close > lastEma1;
      isBearTrend = lastCandle.close < lastEma1;
    }
    const lastStochK = Number.isFinite(stochKArr[n - 1]) ? stochKArr[n - 1] : 50;

    let planText = 'WAIT & SEE';
    let planTone: RallySmcDashboardInfo['planTone'] = 'wait';

    if (isBullTrend) {
      if (ev.isActiveNow) {
        planText = 'EKSEKUSI BUY (OTE)';
        planTone = 'exec_buy';
      } else if (lastStochK <= stochOs) {
        planText = 'CARI SETUP BUY';
        planTone = 'setup_buy';
      } else {
        planText = 'TUNGGU DISKON';
        planTone = 'wait_discount';
      }
    } else if (isBearTrend) {
      if (ev.isActiveNow) {
        planText = 'EKSEKUSI SELL (OTE)';
        planTone = 'exec_sell';
      } else if (lastStochK >= stochOb) {
        planText = 'CARI SETUP SELL';
        planTone = 'setup_sell';
      } else {
        planText = 'TUNGGU PREMIUM';
        planTone = 'wait_premium';
      }
    }

    dashboardRows.push({
      timeframeLabel: ctx.timeframeStr,
      tfSeconds: ctx.tfSeconds,
      isBullTrend,
      stochK: lastStochK,
      stochKLen,
      stochDLen,
      stochSmooth,
      planText,
      planTone,
    });
  }

  return {
    ema1Points: emaSeries[0]?.ema1Points ?? [],
    ema2Points: emaSeries[0]?.ema2Points ?? [],
    emaSeries,
    targets: targetsOut,
    orderBlocks: obsOut,
    fibo: fibosOut[0] ?? null,
    fibos: fibosOut,
    signals: signalsOut,
    dashboard: dashboardRows[0] ?? null,
    dashboardRows,
    lastTime,
  };
}
