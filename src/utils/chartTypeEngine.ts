import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineSeries,
  LineStyle,
  LineType,
  UTCTimestamp,
} from 'lightweight-charts';
import {
  Candle,
  ChartSettings,
  ChartType,
  SmcCalculatedOutput,
  SmcMtfSettings,
} from '../types';
import {
  ColumnsCustomSeries,
  HighLowCustomSeries,
  HlcAreaCustomSeries,
  PointFigureCustomSeries,
  VolumeCandleCustomSeries,
} from './customChartSeries';
import { computeHeikinAshiBars } from './heikinAshi';

export interface TransformedCandle extends Candle {
  time: UTCTimestamp;
  boxSize?: number;
  direction?: 'up' | 'down';
}

interface SanitizedCacheEntry {
  granularity: number;
  len: number;
  firstTime: number;
  lastTime: number;
  lastClose: number;
  result: TransformedCandle[];
}

const sanitizedCandlesCache = new WeakMap<Candle[], SanitizedCacheEntry>();
interface SanitizedTailCacheEntry {
  granularity: number;
  len: number;
  firstTime: number;
  midTime: number;
  prevTime: number;
  prevClose: number;
  lastTime: number;
  result: TransformedCandle[];
}
const sanitizedTailCache = new Map<string, SanitizedTailCacheEntry>();
const SANITIZED_TAIL_CACHE_MAX = 6;

function normalizeSingleRawCandle(c: Candle): TransformedCandle | null {
  if (
    !c ||
    typeof c.time !== 'number' ||
    isNaN(c.time) ||
    c.time <= 0 ||
    typeof c.close !== 'number' ||
    isNaN(c.close) ||
    c.close <= 0
  ) {
    return null;
  }
  const close = c.close;
  const open = typeof c.open === 'number' && !isNaN(c.open) ? c.open : close;
  const high = typeof c.high === 'number' && !isNaN(c.high) ? c.high : Math.max(open, close);
  const low = typeof c.low === 'number' && !isNaN(c.low) ? c.low : Math.min(open, close);
  return {
    time: c.time as UTCTimestamp,
    open,
    high,
    low,
    close,
    volume: c.volume,
  };
}

export function sanitizeRawCandles(
  rawCandles: Candle[],
  granularity: number = 60
): TransformedCandle[] {
  if (!rawCandles || rawCandles.length === 0) return [];

  const len = rawCandles.length;
  const first = rawCandles[0];
  const last = rawCandles[len - 1];
  const cached = sanitizedCandlesCache.get(rawCandles);
  if (
    cached &&
    cached.granularity === granularity &&
    cached.len === len &&
    cached.firstTime === first?.time &&
    cached.lastTime === last?.time &&
    cached.lastClose === last?.close
  ) {
    return cached.result;
  }

  const minInterval = granularity > 60 ? granularity * 0.7 : 1;

  // O(1) incremental tail update when only the last bar updated or 1 new bar appended
  if (len >= 3) {
    const mid = rawCandles[len >> 1];
    const prev = rawCandles[len - 2];
    const tailKey = `${granularity}|${first?.time}|${mid?.time}:${mid?.close}`;
    const tailCached = sanitizedTailCache.get(tailKey);
    if (
      tailCached &&
      tailCached.granularity === granularity &&
      tailCached.firstTime === first?.time &&
      tailCached.len === len &&
      tailCached.prevTime === prev?.time &&
      tailCached.prevClose === prev?.close &&
      tailCached.lastTime === last?.time &&
      last.time - prev.time >= minInterval
    ) {
      const normalizedLast = normalizeSingleRawCandle(last);
      if (normalizedLast) {
        const nextArr = tailCached.result.slice();
        nextArr[len - 1] = normalizedLast;
        tailCached.result = nextArr;
        sanitizedCandlesCache.set(rawCandles, {
          granularity,
          len,
          firstTime: first.time,
          lastTime: last.time,
          lastClose: last.close,
          result: nextArr,
        });
        return nextArr;
      }
    }
    if (
      tailCached &&
      tailCached.granularity === granularity &&
      tailCached.firstTime === first?.time &&
      len === tailCached.len + 1 &&
      tailCached.lastTime === prev?.time &&
      last.time - prev.time >= minInterval
    ) {
      const normalizedPrev = normalizeSingleRawCandle(prev);
      const normalizedLast = normalizeSingleRawCandle(last);
      if (normalizedPrev && normalizedLast) {
        const nextArr = tailCached.result.slice();
        nextArr[len - 2] = normalizedPrev;
        nextArr.push(normalizedLast);
        tailCached.len = len;
        tailCached.prevTime = prev.time;
        tailCached.prevClose = prev.close;
        tailCached.lastTime = last.time;
        tailCached.result = nextArr;
        sanitizedCandlesCache.set(rawCandles, {
          granularity,
          len,
          firstTime: first.time,
          lastTime: last.time,
          lastClose: last.close,
          result: nextArr,
        });
        return nextArr;
      }
    }
  }

  // Fast single-pass path when input is already valid, strictly sorted, and collision-free
  let isAlreadyClean = true;
  let prevTime = 0;
  const fastOut: TransformedCandle[] = new Array(len);
  for (let i = 0; i < len; i++) {
    const c = rawCandles[i];
    if (
      !c ||
      typeof c.time !== 'number' ||
      isNaN(c.time) ||
      c.time <= 0 ||
      typeof c.close !== 'number' ||
      isNaN(c.close) ||
      c.close <= 0
    ) {
      isAlreadyClean = false;
      break;
    }
    if (i > 0 && c.time - prevTime < minInterval) {
      isAlreadyClean = false;
      break;
    }
    prevTime = c.time;
    const close = c.close;
    const open = typeof c.open === 'number' && !isNaN(c.open) ? c.open : close;
    const high = typeof c.high === 'number' && !isNaN(c.high) ? c.high : Math.max(open, close);
    const low = typeof c.low === 'number' && !isNaN(c.low) ? c.low : Math.min(open, close);
    fastOut[i] = {
      time: c.time as UTCTimestamp,
      open,
      high,
      low,
      close,
      volume: c.volume,
    };
  }

  if (isAlreadyClean) {
    sanitizedCandlesCache.set(rawCandles, {
      granularity,
      len,
      firstTime: first.time,
      lastTime: last.time,
      lastClose: last.close,
      result: fastOut,
    });
    if (len >= 3) {
      const mid = rawCandles[len >> 1];
      const prev = rawCandles[len - 2];
      const tailKey = `${granularity}|${first.time}|${mid.time}:${mid.close}`;
      if (sanitizedTailCache.has(tailKey)) {
        sanitizedTailCache.delete(tailKey);
      } else if (sanitizedTailCache.size >= SANITIZED_TAIL_CACHE_MAX) {
        const oldest = sanitizedTailCache.keys().next().value;
        if (oldest !== undefined) sanitizedTailCache.delete(oldest);
      }
      sanitizedTailCache.set(tailKey, {
        granularity,
        len,
        firstTime: first.time,
        midTime: mid.time,
        prevTime: prev.time,
        prevClose: prev.close,
        lastTime: last.time,
        result: fastOut,
      });
    }
    return fastOut;
  }

  // Fallback path for unsorted / colliding / malformed candle arrays
  const valid = rawCandles
    .filter(
      (c) =>
        c &&
        typeof c.time === 'number' &&
        !isNaN(c.time) &&
        c.time > 0 &&
        typeof c.close === 'number' &&
        !isNaN(c.close) &&
        c.close > 0
    )
    .sort((a, b) => a.time - b.time);

  if (valid.length === 0) return [];

  const deduped: TransformedCandle[] = [];
  for (let i = 0; i < valid.length; i++) {
    const c = valid[i];
    const close = Number(c.close);
    const open = typeof c.open === 'number' && !isNaN(c.open) ? c.open : close;
    const high = typeof c.high === 'number' && !isNaN(c.high) ? c.high : Math.max(open, close);
    const low = typeof c.low === 'number' && !isNaN(c.low) ? c.low : Math.min(open, close);

    if (deduped.length === 0) {
      deduped.push({ time: c.time as UTCTimestamp, open, high, low, close, volume: c.volume });
      continue;
    }
    const prev = deduped[deduped.length - 1];
    const diff = c.time - prev.time;
    if (diff < minInterval) {
      prev.open = typeof prev.open === 'number' && !isNaN(prev.open) ? prev.open : open;
      prev.high = Math.max(prev.high, high);
      prev.low = Math.min(prev.low, low);
      prev.close = close;
      prev.volume = (prev.volume || 1) + (c.volume || 1);
      prev.time = c.time as UTCTimestamp;
    } else {
      deduped.push({ time: c.time as UTCTimestamp, open, high, low, close, volume: c.volume });
    }
  }

  sanitizedCandlesCache.set(rawCandles, {
    granularity,
    len,
    firstTime: first?.time || 0,
    lastTime: last?.time || 0,
    lastClose: last?.close || 0,
    result: deduped,
  });
  return deduped;
}

// TradingView Heikin Ashi calculation
export function computeHeikinAshiCandles(sanitizedRaw: TransformedCandle[]): TransformedCandle[] {
  return computeHeikinAshiBars(sanitizedRaw);
}

// TradingView Renko Bricks (ATR / range-derived boxSize, 1-box step, 2-box reversal, monotonic non-collapsing timestamps)
export function computeRenkoCandles(
  sanitizedRaw: TransformedCandle[],
  decimals: number = 2
): TransformedCandle[] {
  if (!sanitizedRaw || sanitizedRaw.length === 0) return [];

  const sample = sanitizedRaw.slice(-80);
  const avgRange =
    sample.reduce((acc, c) => acc + Math.max(0, c.high - c.low), 0) / Math.max(1, sample.length);
  const minMove = 1 / Math.pow(10, Math.max(0, Math.min(6, decimals)));

  let overallHigh = -Infinity;
  let overallLow = Infinity;
  for (let i = 0; i < sanitizedRaw.length; i++) {
    if (sanitizedRaw[i].high > overallHigh) overallHigh = sanitizedRaw[i].high;
    if (sanitizedRaw[i].low < overallLow) overallLow = sanitizedRaw[i].low;
  }
  const totalSpan = Math.max(minMove * 4, overallHigh - overallLow);

  let boxSize = Math.max(minMove, avgRange * 0.75);
  // Keep total bricks well-proportioned (at least ~12 potential steps across range, at most ~350)
  if (totalSpan / boxSize > 350) {
    boxSize = totalSpan / 220;
  } else if (totalSpan / boxSize < 8) {
    boxSize = Math.max(minMove, totalSpan / 18);
  }

  const runRenko = (bSize: number): TransformedCandle[] => {
    const bricks: TransformedCandle[] = [];
    const anchor = Math.round(sanitizedRaw[0].close / bSize) * bSize;
    let brickTop = anchor;
    let brickBottom = anchor;
    let dir: 'up' | 'down' | null = null;
    let prevTime = 0;

    const pushBrick = (open: number, close: number, candleTime: number) => {
      const t = Math.max(prevTime + 1, candleTime) as UTCTimestamp;
      prevTime = t;
      bricks.push({
        time: t,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        boxSize: bSize,
      });
    };

    for (let i = 0; i < sanitizedRaw.length; i++) {
      const c = sanitizedRaw[i];
      const price = c.close;

      if (dir === null) {
        if (price >= anchor + bSize) {
          dir = 'up';
          let cur = anchor;
          while (price >= cur + bSize && bricks.length < 1500) {
            pushBrick(cur, cur + bSize, c.time);
            cur += bSize;
          }
          brickTop = cur;
          brickBottom = cur - bSize;
        } else if (price <= anchor - bSize) {
          dir = 'down';
          let cur = anchor;
          while (price <= cur - bSize && bricks.length < 1500) {
            pushBrick(cur, cur - bSize, c.time);
            cur -= bSize;
          }
          brickBottom = cur;
          brickTop = cur + bSize;
        }
        continue;
      }

      if (dir === 'up') {
        if (price >= brickTop + bSize) {
          while (price >= brickTop + bSize && bricks.length < 1500) {
            const nextTop = brickTop + bSize;
            pushBrick(brickTop, nextTop, c.time);
            brickBottom = brickTop;
            brickTop = nextTop;
          }
        } else if (price <= brickBottom - bSize) {
          // 2-box reversal down from brickTop starts at brickBottom
          dir = 'down';
          while (price <= brickBottom - bSize && bricks.length < 1500) {
            const nextBottom = brickBottom - bSize;
            pushBrick(brickBottom, nextBottom, c.time);
            brickTop = brickBottom;
            brickBottom = nextBottom;
          }
        }
      } else {
        if (price <= brickBottom - bSize) {
          while (price <= brickBottom - bSize && bricks.length < 1500) {
            const nextBottom = brickBottom - bSize;
            pushBrick(brickBottom, nextBottom, c.time);
            brickTop = brickBottom;
            brickBottom = nextBottom;
          }
        } else if (price >= brickTop + bSize) {
          // 2-box reversal up from brickBottom starts at brickTop
          dir = 'up';
          while (price >= brickTop + bSize && bricks.length < 1500) {
            const nextTop = brickTop + bSize;
            pushBrick(brickTop, nextTop, c.time);
            brickBottom = brickTop;
            brickTop = nextTop;
          }
        }
      }
    }

    return bricks;
  };

  let bricks = runRenko(boxSize);
  if (bricks.length < 4 && boxSize > minMove * 2) {
    bricks = runRenko(Math.max(minMove, totalSpan / 28));
  }
  if (bricks.length === 0) {
    // Fallback: represent raw candles cleanly as wickless bricks so chart never goes blank
    return sanitizedRaw.map((c) => ({
      ...c,
      high: Math.max(c.open, c.close),
      low: Math.min(c.open, c.close),
      boxSize,
    }));
  }
  return bricks;
}

// TradingView Point & Figure Columns (High/Low, 1-box extension, 3-box reversal)
export function computePointFigureCandles(
  sanitizedRaw: TransformedCandle[],
  decimals: number = 2
): TransformedCandle[] {
  if (!sanitizedRaw || sanitizedRaw.length === 0) return [];

  const sample = sanitizedRaw.slice(-80);
  const avgRange =
    sample.reduce((acc, c) => acc + Math.max(0, c.high - c.low), 0) / Math.max(1, sample.length);
  const minMove = 1 / Math.pow(10, Math.max(0, Math.min(6, decimals)));

  let overallHigh = -Infinity;
  let overallLow = Infinity;
  for (let i = 0; i < sanitizedRaw.length; i++) {
    if (sanitizedRaw[i].high > overallHigh) overallHigh = sanitizedRaw[i].high;
    if (sanitizedRaw[i].low < overallLow) overallLow = sanitizedRaw[i].low;
  }
  const totalSpan = Math.max(minMove * 6, overallHigh - overallLow);

  let boxSize = Math.max(minMove, avgRange * 0.55);
  if (totalSpan / boxSize > 220) {
    boxSize = totalSpan / 120;
  } else if (totalSpan / boxSize < 10) {
    boxSize = Math.max(minMove, totalSpan / 24);
  }

  const columns: TransformedCandle[] = [];
  let prevColTime = 0;

  let dir: 'up' | 'down' =
    sanitizedRaw[1] && sanitizedRaw[1].close >= sanitizedRaw[0].close ? 'up' : 'down';
  let colBottom = Math.floor(sanitizedRaw[0].low / boxSize) * boxSize;
  let colTop = Math.max(colBottom + boxSize, Math.ceil(sanitizedRaw[0].high / boxSize) * boxSize);
  let colStartTime = sanitizedRaw[0].time;

  const commitColumn = (
    direction: 'up' | 'down',
    bottom: number,
    top: number,
    startTime: number
  ) => {
    const t = Math.max(prevColTime + 1, startTime) as UTCTimestamp;
    prevColTime = t;
    const safeTop = Math.max(bottom + boxSize, top);
    columns.push({
      time: t,
      open: direction === 'up' ? bottom : safeTop,
      close: direction === 'up' ? safeTop : bottom,
      high: safeTop,
      low: bottom,
      boxSize,
      direction,
    });
  };

  for (let i = 1; i < sanitizedRaw.length; i++) {
    const c = sanitizedRaw[i];
    if (dir === 'up') {
      if (c.high >= colTop + boxSize) {
        const steps = Math.floor((c.high - colTop) / boxSize);
        colTop += steps * boxSize;
      } else if (c.low <= colTop - 3 * boxSize) {
        commitColumn('up', colBottom, colTop, colStartTime);
        dir = 'down';
        const nextTop = colTop - boxSize;
        const stepsDown = Math.max(3, Math.floor((colTop - c.low) / boxSize));
        colTop = nextTop;
        colBottom = colTop - stepsDown * boxSize;
        colStartTime = c.time;
      }
    } else {
      if (c.low <= colBottom - boxSize) {
        const steps = Math.floor((colBottom - c.low) / boxSize);
        colBottom -= steps * boxSize;
      } else if (c.high >= colBottom + 3 * boxSize) {
        commitColumn('down', colBottom, colTop, colStartTime);
        dir = 'up';
        const nextBottom = colBottom + boxSize;
        const stepsUp = Math.max(3, Math.floor((c.high - colBottom) / boxSize));
        colBottom = nextBottom;
        colTop = colBottom + stepsUp * boxSize;
        colStartTime = c.time;
      }
    }
  }

  commitColumn(dir, colBottom, colTop, colStartTime);
  return columns;
}

export function getTransformedSeriesCandles(
  rawCandles: Candle[],
  chartType: ChartType,
  granularity: number,
  decimals: number
): TransformedCandle[] {
  const sanitizedRaw = sanitizeRawCandles(rawCandles, granularity);
  if (sanitizedRaw.length === 0) return [];

  if (chartType === 'heikin_ashi') {
    return computeHeikinAshiCandles(sanitizedRaw);
  }
  if (chartType === 'renko') {
    return computeRenkoCandles(sanitizedRaw, decimals);
  }
  if (chartType === 'point_figure') {
    return computePointFigureCandles(sanitizedRaw, decimals);
  }
  return sanitizedRaw;
}

export function computeVolumeRatios(candles: TransformedCandle[]): number[] {
  if (!candles.length) return [];
  const rawMetrics = candles.map((c) => {
    if (typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 1) {
      return c.volume;
    }
    const range = Math.max(0, c.high - c.low);
    const body = Math.abs(c.close - c.open);
    return Math.max(1e-9, range + body * 0.5);
  });

  const sorted = [...rawMetrics].sort((a, b) => a - b);
  const pLow = sorted[Math.floor(sorted.length * 0.08)] ?? sorted[0];
  const pHigh = sorted[Math.floor(sorted.length * 0.94)] ?? sorted[sorted.length - 1];
  const span = Math.max(1e-9, pHigh - pLow);

  return rawMetrics.map((m) => {
    const norm = Math.max(0, Math.min(1, (m - pLow) / span));
    return Number((0.22 + norm * 0.78).toFixed(3));
  });
}

export function computeBaselinePrice(candles: TransformedCandle[]): number {
  if (!candles.length) return 0;
  const recent = candles.slice(-120);
  let minClose = Infinity;
  let maxClose = -Infinity;
  for (let i = 0; i < recent.length; i++) {
    const v = recent[i].close;
    if (v < minClose) minClose = v;
    if (v > maxClose) maxClose = v;
  }
  if (!Number.isFinite(minClose) || !Number.isFinite(maxClose)) return candles[candles.length - 1].close;
  return (minClose + maxClose) / 2;
}

export function formatStyledCandlesForType(
  candles: TransformedCandle[],
  settings: ChartSettings,
  _smcSettings?: SmcMtfSettings,
  _smcData?: SmcCalculatedOutput
) {
  const bullColor = settings.bullishBodyColor || '#089981';
  const bearColor = settings.bearishBodyColor || '#f23645';
  const bullBorder = settings.bullishBorderColor || bullColor;
  const bearBorder = settings.bearishBorderColor || bearColor;
  const bullWick = settings.bullishWickColor || bullColor;
  const bearWick = settings.bearishWickColor || bearColor;

  const isHollowType = settings.chartType === 'hollow';
  const isRenkoType = settings.chartType === 'renko';

  return candles.map((c, i) => {
    const prevClose = i > 0 ? candles[i - 1].close : c.open;
    const isUpBar = c.close >= c.open;
    // TradingView Hollow Candles rule: color = close vs prevClose; fill = close > open (hollow) vs close <= open (filled)
    const isBullColor = isHollowType || settings.colorBarByPrevClose
      ? i > 0
        ? c.close >= prevClose
        : isUpBar
      : isUpBar;
    const shouldBeHollow = isHollowType && c.close > c.open;

    let bodyCol = settings.showBody
      ? shouldBeHollow
        ? 'transparent'
        : isBullColor
          ? bullColor
          : bearColor
      : 'transparent';

    let borderCol =
      settings.showBorders || isHollowType
        ? isBullColor
          ? bullBorder
          : bearBorder
        : isBullColor
          ? bullColor
          : bearColor;

    let wickCol =
      isRenkoType
        ? 'transparent'
        : settings.showWicks
          ? isBullColor
            ? bullWick
            : bearWick
          : isBullColor
            ? bullColor
            : bearColor;

    return {
      time: c.time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      color: bodyCol,
      borderColor: borderCol,
      wickColor: wickCol,
    };
  });
}

export function createSeriesForChartType(
  chart: IChartApi,
  chartType: ChartType,
  settings: ChartSettings,
  symbolDecimals: number,
  options?: {
    lineWidthScale?: number;
    lastValueVisible?: boolean;
    baselinePrice?: number;
  }
): {
  series: ISeriesApi<any>;
  volumeSeries: ISeriesApi<any> | null;
  baselinePriceLine: IPriceLine | null;
} {
  const bullColor = settings.bullishBodyColor || '#089981';
  const bearColor = settings.bearishBodyColor || '#f23645';
  const bullBorder = settings.bullishBorderColor || bullColor;
  const bearBorder = settings.bearishBorderColor || bearColor;
  const bullWick = settings.bullishWickColor || bullColor;
  const bearWick = settings.bearishWickColor || bearColor;
  const isDark = settings.theme === 'dark' || settings.theme === 'black';

  const effectiveDecimals = settings.precision >= 0 ? settings.precision : symbolDecimals;
  const priceFormat = {
    type: 'price' as const,
    precision: effectiveDecimals,
    minMove: 1 / Math.pow(10, effectiveDecimals),
  };

  const showLastPriceLine = settings.showLastPriceLine ?? true;
  const lastPriceColor = settings.lastPriceLineColor || bullColor;
  const lastValueVisible = options?.lastValueVisible ?? false;
  const scale = options?.lineWidthScale ?? 1;
  const thinLineW = Math.min(4, Math.max(1, Math.round(1 * scale))) as 1 | 2 | 3 | 4;
  const mainLineW = Math.min(4, Math.max(1, Math.round(2 * scale))) as 1 | 2 | 3 | 4;

  let series: ISeriesApi<any>;
  let volumeSeries: ISeriesApi<any> | null = null;
  let baselinePriceLine: IPriceLine | null = null;

  switch (chartType) {
    case 'bar':
      series = chart.addSeries(BarSeries, {
        upColor: bullColor,
        downColor: bearColor,
        openVisible: true,
        thinBars: false,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'line':
      series = chart.addSeries(LineSeries, {
        color: bullColor,
        lineWidth: mainLineW,
        lineType: LineType.Simple,
        pointMarkersVisible: false,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'line_markers':
      series = chart.addSeries(LineSeries, {
        color: bullColor,
        lineWidth: mainLineW,
        lineType: LineType.Simple,
        pointMarkersVisible: true,
        pointMarkersRadius: Math.max(3, Math.round(3.5 * scale)),
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'step_line':
      series = chart.addSeries(LineSeries, {
        color: bullColor,
        lineWidth: mainLineW,
        lineType: LineType.WithSteps,
        pointMarkersVisible: false,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'area':
      series = chart.addSeries(AreaSeries, {
        topColor: `${bullColor}44`,
        bottomColor: `${bullColor}05`,
        lineColor: bullColor,
        lineWidth: mainLineW,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'area_hlc':
      series = chart.addCustomSeries(new HlcAreaCustomSeries(), {
        highLineColor: bullColor,
        lowLineColor: bearColor,
        closeLineColor: isDark ? '#f3f4f6' : '#121110',
        upperFillColor: `${bullColor}30`,
        lowerFillColor: `${bearColor}28`,
        lineWidth: mainLineW,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'baseline': {
      const basePrice = options?.baselinePrice ?? 0;
      series = chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: basePrice },
        topLineColor: bullColor,
        topFillColor1: `${bullColor}45`,
        topFillColor2: `${bullColor}08`,
        bottomLineColor: bearColor,
        bottomFillColor1: `${bearColor}08`,
        bottomFillColor2: `${bearColor}45`,
        lineWidth: mainLineW,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineWidth: thinLineW,
      });
      if (basePrice > 0) {
        try {
          baselinePriceLine = series.createPriceLine({
            price: basePrice,
            color: isDark ? 'rgba(226, 224, 216, 0.35)' : 'rgba(18, 17, 16, 0.28)',
            lineWidth: thinLineW,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
          });
        } catch {
          baselinePriceLine = null;
        }
      }
      break;
    }

    case 'columns':
      series = chart.addCustomSeries(new ColumnsCustomSeries(), {
        upColor: bullColor,
        downColor: bearColor,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'high_low':
      series = chart.addCustomSeries(new HighLowCustomSeries(), {
        upColor: bullColor,
        downColor: bearColor,
        borderVisible: settings.showBorders ?? true,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'candle_volume':
      series = chart.addCustomSeries(new VolumeCandleCustomSeries(), {
        showBorders: settings.showBorders ?? true,
        showWicks: settings.showWicks ?? true,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume_scale',
      });
      chart.priceScale('volume_scale').applyOptions({
        scaleMargins: { top: 0.84, bottom: 0 },
      });
      break;

    case 'point_figure':
      series = chart.addCustomSeries(new PointFigureCustomSeries(), {
        upColor: bullColor,
        downColor: bearColor,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'hollow':
      series = chart.addSeries(CandlestickSeries, {
        upColor: 'transparent',
        downColor: bearColor,
        borderVisible: true,
        borderUpColor: bullBorder,
        borderDownColor: bearBorder,
        wickVisible: settings.showWicks,
        wickUpColor: bullWick,
        wickDownColor: bearWick,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'renko':
      series = chart.addSeries(CandlestickSeries, {
        upColor: settings.showBody ? bullColor : 'transparent',
        downColor: settings.showBody ? bearColor : 'transparent',
        borderVisible: true,
        borderUpColor: bullBorder,
        borderDownColor: bearBorder,
        wickVisible: false,
        wickUpColor: 'transparent',
        wickDownColor: 'transparent',
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;

    case 'heikin_ashi':
    case 'candle':
    default:
      series = chart.addSeries(CandlestickSeries, {
        upColor: settings.showBody ? bullColor : 'transparent',
        downColor: settings.showBody ? bearColor : 'transparent',
        borderVisible: settings.showBorders,
        borderUpColor: bullBorder,
        borderDownColor: bearBorder,
        wickVisible: settings.showWicks,
        wickUpColor: bullWick,
        wickDownColor: bearWick,
        priceFormat,
        lastValueVisible,
        priceLineVisible: showLastPriceLine,
        priceLineColor: lastPriceColor,
        priceLineWidth: thinLineW,
      });
      break;
  }

  return { series, volumeSeries, baselinePriceLine };
}

export function setSeriesDataForChartType(
  series: ISeriesApi<any>,
  volumeSeries: ISeriesApi<any> | null,
  chartType: ChartType,
  candles: TransformedCandle[],
  settings: ChartSettings,
  smcSettings?: SmcMtfSettings,
  smcData?: SmcCalculatedOutput
): void {
  if (!candles || candles.length === 0) {
    series.setData([]);
    if (volumeSeries) volumeSeries.setData([]);
    return;
  }

  const bullColor = settings.bullishBodyColor || '#089981';
  const bearColor = settings.bearishBodyColor || '#f23645';

  if (
    chartType === 'line' ||
    chartType === 'line_markers' ||
    chartType === 'step_line' ||
    chartType === 'area' ||
    chartType === 'baseline'
  ) {
    series.setData(
      candles.map((c) => ({
        time: c.time,
        value: c.close,
      }))
    );
    return;
  }

  if (chartType === 'area_hlc') {
    series.setData(
      candles.map((c) => ({
        time: c.time,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );
    return;
  }

  if (chartType === 'columns') {
    series.setData(
      candles.map((c, i) => {
        const prevClose = i > 0 ? candles[i - 1].close : c.open;
        const isBull = i > 0 ? c.close >= prevClose : c.close >= c.open;
        return {
          time: c.time,
          value: c.close,
          columnColor: isBull ? bullColor : bearColor,
        };
      })
    );
    return;
  }

  if (chartType === 'high_low') {
    series.setData(
      candles.map((c, i) => {
        const prevClose = i > 0 ? candles[i - 1].close : c.open;
        const isBull = settings.colorBarByPrevClose && i > 0 ? c.close >= prevClose : c.close >= c.open;
        return {
          time: c.time,
          high: c.high,
          low: c.low,
          close: c.close,
          fillColor: isBull ? `${bullColor}d8` : `${bearColor}d8`,
          borderColor: isBull ? bullColor : bearColor,
        };
      })
    );
    return;
  }

  if (chartType === 'candle_volume') {
    const ratios = computeVolumeRatios(candles);
    const styled = formatStyledCandlesForType(candles, settings, smcSettings, smcData);
    series.setData(
      styled.map((sc, idx) => ({
        time: sc.time,
        open: sc.open,
        high: sc.high,
        low: sc.low,
        close: sc.close,
        volumeRatio: ratios[idx] ?? 0.5,
        bodyColor: sc.color,
        borderColor: sc.borderColor,
        wickColor: sc.wickColor,
      }))
    );

    if (volumeSeries) {
      volumeSeries.setData(
        candles.map((c, idx) => ({
          time: c.time,
          value: Math.max(1, Math.round((ratios[idx] ?? 0.5) * 1000)),
          color: c.close >= c.open ? `${bullColor}55` : `${bearColor}55`,
        }))
      );
    }
    return;
  }

  if (chartType === 'point_figure') {
    series.setData(
      candles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        boxSize: c.boxSize && c.boxSize > 0 ? c.boxSize : Math.max(1e-6, (c.high - c.low) / 3),
        direction: c.direction || (c.close >= c.open ? 'up' : 'down'),
      }))
    );
    return;
  }

  if (chartType === 'bar') {
    const bullBorder = settings.bullishBorderColor || bullColor;
    const bearBorder = settings.bearishBorderColor || bearColor;
    series.setData(
      candles.map((c, i) => {
        const prevClose = i > 0 ? candles[i - 1].close : c.open;
        const isBull = settings.colorBarByPrevClose && i > 0 ? c.close >= prevClose : c.close >= c.open;
        const col = isBull ? bullBorder : bearBorder;
        return {
          time: c.time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          color: col,
        };
      })
    );
    return;
  }

  // Standard candlestick variants: candle, hollow, heikin_ashi, renko
  const styled = formatStyledCandlesForType(candles, settings, smcSettings, smcData);
  series.setData(styled);
}
