import {
  Candle,
  CandlePatternConfluenceTag,
  CandlePatternFilterMode,
  CandlePatternGrade,
  CandlePatternId,
  IctKillzonesOutput,
  SmcCandlePatternItem,
  SmcFvgItem,
  SmcLiquidityLevelItem,
  SmcMtfSettings,
  SmcOrderBlockItem,
} from '../types';

export interface CandlePatternMeta {
  id: CandlePatternId;
  name: string;
  shortCode: string;
  category: 'reversal' | 'continuation' | 'indecision';
  bias: 'bullish' | 'bearish' | 'both' | 'neutral';
  bars: number;
  description: string;
  ictContext: string;
}

export const CANDLE_PATTERN_REGISTRY: readonly CandlePatternMeta[] = [
  {
    id: 'bullish_engulfing',
    name: 'Bullish Engulfing',
    shortCode: 'BE+',
    category: 'reversal',
    bias: 'bullish',
    bars: 2,
    description: 'Body bullish menelan penuh body bearish sebelumnya dengan ekspansi momentum.',
    ictContext: 'Validasi kuat saat sweep SSL / tap Bullish OB & Discount FVG.',
  },
  {
    id: 'bearish_engulfing',
    name: 'Bearish Engulfing',
    shortCode: 'BE-',
    category: 'reversal',
    bias: 'bearish',
    bars: 2,
    description: 'Body bearish menelan penuh body bullish sebelumnya dengan tekanan jual institusi.',
    ictContext: 'Validasi kuat saat sweep BSL / tap Bearish OB & Premium FVG.',
  },
  {
    id: 'hammer',
    name: 'Hammer',
    shortCode: 'HMR',
    category: 'reversal',
    bias: 'bullish',
    bars: 1,
    description: 'Ekor bawah panjang (>=2x body) dengan penutupan di sepertiga atas setelah fase turun.',
    ictContext: 'Penolakan likuiditas bawah (turtle soup / SSL raid) di zona Discount.',
  },
  {
    id: 'shooting_star',
    name: 'Shooting Star',
    shortCode: 'SST',
    category: 'reversal',
    bias: 'bearish',
    bars: 1,
    description: 'Ekor atas panjang (>=2x body) dengan penutupan di sepertiga bawah setelah fase naik.',
    ictContext: 'Indikasi manipulasi BSL raid / rejection di Bearish OB zona Premium.',
  },
  {
    id: 'pin_bar',
    name: 'Pin Bar',
    shortCode: 'PIN',
    category: 'reversal',
    bias: 'both',
    bars: 1,
    description: 'Candle penolakan tajam institusi (wick dominan >=62% total range, body kompak).',
    ictContext: 'Sumbu rejection ideal menggunakan 50% Consequent Encroachment (CE) sebagai entry.',
  },
  {
    id: 'morning_star',
    name: 'Morning Star',
    shortCode: 'MST',
    category: 'reversal',
    bias: 'bullish',
    bars: 3,
    description: 'Formasi 3 candle: impuls bearish, transisi kecil, lalu displacement bullish kuat.',
    ictContext: 'Representasi akumulasi AMD (Accumulation-Manipulation-Distribution) bullish.',
  },
  {
    id: 'evening_star',
    name: 'Evening Star',
    shortCode: 'EST',
    category: 'reversal',
    bias: 'bearish',
    bars: 3,
    description: 'Formasi 3 candle: impuls bullish, transisi kecil, lalu displacement bearish kuat.',
    ictContext: 'Representasi distribusi AMD bearish di area Premium / supply institusi.',
  },
  {
    id: 'inside_bar',
    name: 'Inside Bar',
    shortCode: 'IB',
    category: 'continuation',
    bias: 'neutral',
    bars: 2,
    description: 'High & low candle berada penuh di dalam range Mother Bar (kompresi orderflow).',
    ictContext: 'Zona konsolidasi energi sebelum breakout searah struktur BOS / Killzone.',
  },
  {
    id: 'doji',
    name: 'Doji',
    shortCode: 'DOJI',
    category: 'indecision',
    bias: 'neutral',
    bars: 1,
    description: 'Open dan close hampir sejajar (Dragonfly, Gravestone, Long-Legged, Standard).',
    ictContext: 'Keseimbangan sementara; tunggu displacement candle berikutnya di level POI.',
  },
  {
    id: 'marubozu',
    name: 'Marubozu',
    shortCode: 'MRB',
    category: 'continuation',
    bias: 'both',
    bars: 1,
    description: 'Body penuh dominan (>=82% range) dengan sumbu minimal dan ekspansi ATR.',
    ictContext: 'Candle ICT Displacement — pemicu FVG dan konfirmasi kuat arah Smart Money.',
  },
] as const;

export const ALL_CANDLE_PATTERN_IDS: CandlePatternId[] = CANDLE_PATTERN_REGISTRY.map((p) => p.id);

export interface CandlePatternContext {
  orderBlocks?: SmcOrderBlockItem[];
  fvgGaps?: SmcFvgItem[];
  liquidityLevels?: SmcLiquidityLevelItem[];
  ictKillzones?: IctKillzonesOutput;
  timeframeStr?: string;
  tfSlot?: 1 | 2;
  /** When true (used by causal signal scanner / backtest), scans the full series without truncating at candlePatternMaxVisible. */
  unbounded?: boolean;
}

function computeAtrSeries(candles: Candle[], period = 14): number[] {
  const n = candles.length;
  const atr = new Array<number>(n).fill(0);
  if (n === 0) return atr;

  let prevAtr = Math.max(candles[0].high - candles[0].low, 1e-9);
  atr[0] = prevAtr;

  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose),
      1e-9
    );
    if (i < period) {
      prevAtr = (prevAtr * i + tr) / (i + 1);
    } else {
      prevAtr = (prevAtr * (period - 1) + tr) / period;
    }
    atr[i] = prevAtr;
  }
  return atr;
}

function isPatternEnabled(settings: SmcMtfSettings, id: CandlePatternId): boolean {
  const disabled = settings.candlePatternDisabledIds;
  if (Array.isArray(disabled) && disabled.includes(id)) return false;
  return true;
}

/**
 * Checks whether UTC hour falls inside an ICT Killzone window (London, NY AM, NY PM, Asia).
 */
function detectUtcKillzone(unixSec: number): string | undefined {
  const daySec = ((unixSec % 86400) + 86400) % 86400;
  const mins = Math.floor(daySec / 60);
  // Asia Range: 00:00 - 04:00 UTC
  if (mins >= 0 && mins < 240) return 'ASIA';
  // London Open KZ: 06:00 - 10:00 UTC
  if (mins >= 360 && mins < 600) return 'LDN';
  // New York AM KZ (includes Silver Bullet 14:00-15:00 UTC): 11:30 - 15:30 UTC
  if (mins >= 690 && mins < 930) return 'NY-AM';
  // New York PM / London Close KZ: 15:30 - 19:00 UTC
  if (mins >= 930 && mins < 1140) return 'NY-PM';
  return undefined;
}

function scoreToGrade(score: number): CandlePatternGrade {
  if (score >= 82) return 'A+';
  if (score >= 66) return 'A';
  if (score >= 48) return 'B';
  return 'C';
}

/**
 * Detects institutional-grade SMC/ICT Candlestick Patterns on chart candles,
 * enriched with Liquidity Sweep, OB/FVG tap, Premium/Discount dealing range,
 * ICT Killzone window, and ATR displacement scoring.
 */
export function detectInstitutionalCandlePatterns(
  candles: Candle[],
  settings: SmcMtfSettings,
  granularity: number,
  context: CandlePatternContext = {}
): SmcCandlePatternItem[] {
  if (!settings.showCandlePatterns || !candles || candles.length < 5) return [];

  const n = candles.length;
  const maxVisible = context.unbounded
    ? n
    : Math.max(4, Math.min(120, Number(settings.candlePatternMaxVisible ?? 4) || 4));
  const lookbackBars = context.unbounded
    ? n - 1
    : Math.min(n - 1, Math.max(80, maxVisible * 12, Number(settings.candlePatternLookback ?? 260) || 260));
  const startIdx = Math.max(3, n - lookbackBars);
  const filterMode: CandlePatternFilterMode = settings.candlePatternFilterMode || 'ALL';
  const strictWickMin = settings.candlePatternStrictMode ? 0.66 : 0.60;
  const minAtrFactor = settings.candlePatternStrictMode ? 0.55 : 0.40;
  const swingLookback = 10;
  const rangeLookback = 24;

  const atr = computeAtrSeries(candles, 14);
  const obs = context.orderBlocks || [];
  const fvgs = context.fvgGaps || [];
  const liqs = context.liquidityLevels || [];
  const kzBoxes = context.ictKillzones?.boxes || [];

  // Detect local short-term momentum trend over prior 5 bars (helps distinguish Hammer vs Shooting Star)
  const getLocalTrend = (i: number): 'up' | 'down' | 'flat' => {
    const win = Math.min(5, i);
    if (win < 2) return 'flat';
    const ref = candles[i - win];
    const prev = candles[i - 1];
    const delta = prev.close - ref.open;
    const localAtr = Math.max(atr[i], 1e-9);
    if (delta > localAtr * 0.45) return 'up';
    if (delta < -localAtr * 0.45) return 'down';
    return 'flat';
  };

  const evaluateConfluence = (
    i: number,
    direction: 'bullish' | 'bearish' | 'neutral',
    c: Candle,
    baseQuality: number,
    atrVal: number
  ): {
    score: number;
    grade: CandlePatternGrade;
    confluences: CandlePatternConfluenceTag[];
    isSmcAligned: boolean;
    killzoneName?: string;
  } => {
    const tags: CandlePatternConfluenceTag[] = [];
    let score = baseQuality;

    // 1. Dealing Range Premium / Discount (50% equilibrium)
    let rHigh = -Infinity;
    let rLow = Infinity;
    const rStart = Math.max(0, i - rangeLookback);
    for (let k = rStart; k < i; k++) {
      if (candles[k].high > rHigh) rHigh = candles[k].high;
      if (candles[k].low < rLow) rLow = candles[k].low;
    }
    const rSpan = rHigh - rLow;
    if (rSpan > atrVal * 0.8) {
      const mid = (rHigh + rLow) * 0.5;
      const eqPos = (c.close - rLow) / rSpan;
      if (direction === 'bullish' && (c.low <= mid || eqPos <= 0.45)) {
        tags.push('DISC');
        score += eqPos <= 0.3 ? 13 : 9;
      } else if (direction === 'bearish' && (c.high >= mid || eqPos >= 0.55)) {
        tags.push('PREM');
        score += eqPos >= 0.7 ? 13 : 9;
      }
    }

    // 2. Liquidity Sweep / Wick Raid (recent swing low/high or active BSL/SSL level)
    let prevSwingLow = Infinity;
    let prevSwingHigh = -Infinity;
    const swStart = Math.max(0, i - swingLookback);
    for (let k = swStart; k < i; k++) {
      if (candles[k].low < prevSwingLow) prevSwingLow = candles[k].low;
      if (candles[k].high > prevSwingHigh) prevSwingHigh = candles[k].high;
    }

    let swept = false;
    if (direction === 'bullish') {
      if (c.low < prevSwingLow && c.close > prevSwingLow) {
        swept = true;
      } else if (liqs.some((l) => l.type === 'sell' && l.startTime < c.time && c.low <= l.price && c.close > l.price)) {
        swept = true;
      }
    } else if (direction === 'bearish') {
      if (c.high > prevSwingHigh && c.close < prevSwingHigh) {
        swept = true;
      } else if (liqs.some((l) => l.type === 'buy' && l.startTime < c.time && c.high >= l.price && c.close < l.price)) {
        swept = true;
      }
    } else {
      if ((c.low < prevSwingLow && c.close > prevSwingLow) || (c.high > prevSwingHigh && c.close < prevSwingHigh)) {
        swept = true;
      }
    }
    if (swept) {
      tags.push('SWEEP');
      score += 18;
    }

    // 3. Order Block / Breaker Block Tap (existing SMC Order Blocks)
    const obTap = obs.some((ob) => {
      if ((ob.confirmedTime ?? ob.startTime) >= c.time && ob.confirmedTime !== undefined ? ob.confirmedTime > c.time : ob.startTime >= c.time) {
        return false;
      }
      if (ob.endTime && ob.endTime < c.time) return false;
      const effIsBull = ob.breaker ? ob.type === 'Bear' : ob.type === 'Bull';
      const dirMatch =
        direction === 'neutral' ||
        (direction === 'bullish' && effIsBull) ||
        (direction === 'bearish' && !effIsBull);
      if (!dirMatch) return false;
      return c.low <= ob.top && c.high >= ob.bottom;
    });
    if (obTap) {
      tags.push('OB');
      score += 16;
    }

    // 4. Fair Value Gap Tap (existing SMC FVGs OR recent 3-bar local FVG)
    let fvgTap = fvgs.some((g) => {
      if (g.confirmedTime !== undefined ? g.confirmedTime > c.time : g.startTime >= c.time) {
        return false;
      }
      if (g.mitigated && g.endTime && g.endTime < c.time) return false;
      const dirMatch =
        direction === 'neutral' ||
        (direction === 'bullish' && g.type === 'bullish') ||
        (direction === 'bearish' && g.type === 'bearish');
      if (!dirMatch) return false;
      return c.low <= g.top && c.high >= g.bottom;
    });
    if (!fvgTap && i >= 6) {
      // Lightweight fallback check for an unmitigated local chart FVG so SMC scoring stays useful even if FVG overlay is off
      const scanFrom = Math.max(2, i - 25);
      for (let k = i - 1; k >= scanFrom; k--) {
        const a = candles[k - 2];
        const b = candles[k];
        if ((direction === 'bullish' || direction === 'neutral') && b.low > a.high) {
          if (c.low <= b.low && c.high >= a.high) {
            fvgTap = true;
            break;
          }
        }
        if ((direction === 'bearish' || direction === 'neutral') && b.high < a.low) {
          if (c.high >= b.high && c.low <= a.low) {
            fvgTap = true;
            break;
          }
        }
      }
    }
    if (fvgTap) {
      tags.push('FVG');
      score += 14;
    }

    // 5. ICT Killzone Window (only meaningful on intraday < 1D)
    let killzoneName: string | undefined;
    if (granularity < 86400) {
      const boxMatch = kzBoxes.find((box) => c.time >= box.startTime && c.time <= box.endTime);
      if (boxMatch) {
        killzoneName = boxMatch.title || 'KZ';
      } else {
        killzoneName = detectUtcKillzone(c.time);
      }
      if (killzoneName) {
        tags.push('KZ');
        score += 7;
      }
    }

    // 6. Displacement expansion
    const range = Math.max(c.high - c.low, 1e-9);
    const body = Math.abs(c.close - c.open);
    if (range >= atrVal * 1.35 && body / range >= 0.62) {
      tags.push('DISP');
      score += 10;
    }

    const clampedScore = Math.max(10, Math.min(99, Math.round(score)));
    const isSmcAligned =
      tags.includes('SWEEP') ||
      tags.includes('OB') ||
      tags.includes('FVG');

    return {
      score: clampedScore,
      grade: scoreToGrade(clampedScore),
      confluences: tags,
      isSmcAligned,
      killzoneName,
    };
  };

  const results: SmcCandlePatternItem[] = [];

  for (let i = startIdx; i < n; i++) {
    const c = candles[i];
    const p1 = candles[i - 1];
    const p2 = candles[i - 2];
    const atrVal = Math.max(atr[i], 1e-9);

    const range = c.high - c.low;
    if (range <= 1e-9) continue;

    const body = Math.abs(c.close - c.open);
    const bodyTop = Math.max(c.open, c.close);
    const bodyBot = Math.min(c.open, c.close);
    const upperWick = c.high - bodyTop;
    const lowerWick = bodyBot - c.low;
    const isBull = c.close > c.open;
    const isBear = c.close < c.open;
    const bodyRatio = body / range;
    const atrMult = range / atrVal;

    const p1Range = Math.max(p1.high - p1.low, 1e-9);
    const p1Body = Math.abs(p1.close - p1.open);
    const p1Top = Math.max(p1.open, p1.close);
    const p1Bot = Math.min(p1.open, p1.close);
    const p1Bull = p1.close > p1.open;
    const p1Bear = p1.close < p1.open;

    const p2Range = Math.max(p2.high - p2.low, 1e-9);
    const p2Body = Math.abs(p2.close - p2.open);
    const p2Bull = p2.close > p2.open;
    const p2Bear = p2.close < p2.open;

    const localTrend = getLocalTrend(i);

    // Candidate matches for bar i — pick highest priority/quality institutional pattern per bar to prevent clutter
    type Candidate = Omit<SmcCandlePatternItem, 'id' | 'score' | 'grade' | 'confluences' | 'isSmcAligned' | 'killzoneName'> & {
      baseQuality: number;
      priority: number;
    };
    const candidates: Candidate[] = [];

    // 1. Morning Star (3-bar bullish reversal)
    if (
      isPatternEnabled(settings, 'morning_star') &&
      p2Bear &&
      p2Body >= p2Range * 0.48 &&
      p2Body >= atrVal * 0.45 &&
      p1Body <= p2Body * 0.42 &&
      p1Body <= atrVal * 0.55 &&
      isBull &&
      body >= range * 0.48 &&
      c.close >= p2.close + p2Body * 0.5 &&
      Math.min(p1.low, c.low) <= p2.low + atrVal * 0.25
    ) {
      const boxTop = Math.max(p2.high, p1.high, c.high);
      const boxBot = Math.min(p2.low, p1.low, c.low);
      candidates.push({
        pattern: 'morning_star',
        name: 'Morning Star',
        shortCode: 'MST',
        direction: 'bullish',
        time: c.time,
        startTime: p2.time,
        barIndex: i,
        barsCount: 3,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: Math.min(p1.low, c.low),
        boxTop,
        boxBottom: boxBot,
        cePrice: (c.open + c.close) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 54 + (c.close > p2.open ? 8 : 0),
        priority: 10,
      });
    }

    // 2. Evening Star (3-bar bearish reversal)
    if (
      isPatternEnabled(settings, 'evening_star') &&
      p2Bull &&
      p2Body >= p2Range * 0.48 &&
      p2Body >= atrVal * 0.45 &&
      p1Body <= p2Body * 0.42 &&
      p1Body <= atrVal * 0.55 &&
      isBear &&
      body >= range * 0.48 &&
      c.close <= p2.close - p2Body * 0.5 &&
      Math.max(p1.high, c.high) >= p2.high - atrVal * 0.25
    ) {
      const boxTop = Math.max(p2.high, p1.high, c.high);
      const boxBot = Math.min(p2.low, p1.low, c.low);
      candidates.push({
        pattern: 'evening_star',
        name: 'Evening Star',
        shortCode: 'EST',
        direction: 'bearish',
        time: c.time,
        startTime: p2.time,
        barIndex: i,
        barsCount: 3,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: Math.max(p1.high, c.high),
        boxTop,
        boxBottom: boxBot,
        cePrice: (c.open + c.close) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 54 + (c.close < p2.open ? 8 : 0),
        priority: 10,
      });
    }

    // 3. Bullish Engulfing (2-bar)
    if (
      isPatternEnabled(settings, 'bullish_engulfing') &&
      p1Bear &&
      isBull &&
      p1Body >= atrVal * 0.14 &&
      body >= p1Body * 1.05 &&
      body >= atrVal * Math.max(0.35, minAtrFactor) &&
      bodyRatio >= 0.46 &&
      c.open <= p1.close + atrVal * 0.08 &&
      c.close > p1.open
    ) {
      const fullRangeEngulf = c.close > p1.high;
      candidates.push({
        pattern: 'bullish_engulfing',
        name: 'Bullish Engulfing',
        shortCode: 'BE+',
        direction: 'bullish',
        time: c.time,
        startTime: p1.time,
        barIndex: i,
        barsCount: 2,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: Math.min(c.low, p1.low),
        boxTop: Math.max(c.high, p1.high),
        boxBottom: Math.min(c.low, p1.low),
        cePrice: (c.open + c.close) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 50 + (fullRangeEngulf ? 10 : 0) + (body >= p1Body * 1.5 ? 5 : 0),
        priority: 9,
      });
    }

    // 4. Bearish Engulfing (2-bar)
    if (
      isPatternEnabled(settings, 'bearish_engulfing') &&
      p1Bull &&
      isBear &&
      p1Body >= atrVal * 0.14 &&
      body >= p1Body * 1.05 &&
      body >= atrVal * Math.max(0.35, minAtrFactor) &&
      bodyRatio >= 0.46 &&
      c.open >= p1.close - atrVal * 0.08 &&
      c.close < p1.open
    ) {
      const fullRangeEngulf = c.close < p1.low;
      candidates.push({
        pattern: 'bearish_engulfing',
        name: 'Bearish Engulfing',
        shortCode: 'BE-',
        direction: 'bearish',
        time: c.time,
        startTime: p1.time,
        barIndex: i,
        barsCount: 2,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: Math.max(c.high, p1.high),
        boxTop: Math.max(c.high, p1.high),
        boxBottom: Math.min(c.low, p1.low),
        cePrice: (c.open + c.close) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 50 + (fullRangeEngulf ? 10 : 0) + (body >= p1Body * 1.5 ? 5 : 0),
        priority: 9,
      });
    }

    // 5. Marubozu (ICT Institutional Displacement Candle)
    if (
      isPatternEnabled(settings, 'marubozu') &&
      bodyRatio >= (settings.candlePatternStrictMode ? 0.86 : 0.80) &&
      range >= atrVal * (settings.candlePatternStrictMode ? 1.15 : 0.90) &&
      upperWick <= range * 0.12 &&
      lowerWick <= range * 0.12 &&
      (isBull || isBear)
    ) {
      const dir = isBull ? 'bullish' : 'bearish';
      candidates.push({
        pattern: 'marubozu',
        name: isBull ? 'Bullish Marubozu' : 'Bearish Marubozu',
        shortCode: 'MRB',
        subType: isBull ? 'Bull' : 'Bear',
        direction: dir,
        time: c.time,
        startTime: c.time,
        barIndex: i,
        barsCount: 1,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: isBull ? c.low : c.high,
        cePrice: (c.open + c.close) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 48 + (atrMult >= 1.5 ? 10 : 4),
        priority: 8,
      });
    }

    // 6. Hammer (bullish lower-wick rejection after downward pressure)
    const isHammerGeom =
      range >= atrVal * minAtrFactor &&
      body > 0 &&
      bodyRatio <= 0.34 &&
      bodyRatio >= 0.08 &&
      lowerWick >= body * 2.0 &&
      lowerWick / range >= 0.56 &&
      upperWick <= range * 0.16 &&
      bodyBot >= c.low + range * 0.58;

    if (
      isPatternEnabled(settings, 'hammer') &&
      isHammerGeom &&
      (localTrend === 'down' || c.low < p1.low)
    ) {
      candidates.push({
        pattern: 'hammer',
        name: 'Hammer',
        shortCode: 'HMR',
        direction: 'bullish',
        time: c.time,
        startTime: c.time,
        barIndex: i,
        barsCount: 1,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: c.low,
        cePrice: (c.low + bodyBot) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 46 + (isBull ? 5 : 0) + (lowerWick / range >= 0.68 ? 6 : 0),
        priority: 7,
      });
    }

    // 7. Shooting Star (bearish upper-wick rejection after upward pressure)
    const isShootingStarGeom =
      range >= atrVal * minAtrFactor &&
      body > 0 &&
      bodyRatio <= 0.34 &&
      bodyRatio >= 0.08 &&
      upperWick >= body * 2.0 &&
      upperWick / range >= 0.56 &&
      lowerWick <= range * 0.16 &&
      bodyTop <= c.high - range * 0.58;

    if (
      isPatternEnabled(settings, 'shooting_star') &&
      isShootingStarGeom &&
      (localTrend === 'up' || c.high > p1.high)
    ) {
      candidates.push({
        pattern: 'shooting_star',
        name: 'Shooting Star',
        shortCode: 'SST',
        direction: 'bearish',
        time: c.time,
        startTime: c.time,
        barIndex: i,
        barsCount: 1,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: c.high,
        cePrice: (c.high + bodyTop) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 46 + (isBear ? 5 : 0) + (upperWick / range >= 0.68 ? 6 : 0),
        priority: 7,
      });
    }

    // 8. Pin Bar (institutional sharp rejection wick — bullish or bearish, distinct from narrow-context Hammer/Shooting Star)
    if (
      isPatternEnabled(settings, 'pin_bar') &&
      range >= atrVal * Math.max(0.55, minAtrFactor) &&
      bodyRatio <= 0.30 &&
      bodyRatio >= 0.04
    ) {
      const bullPin =
        lowerWick / range >= strictWickMin &&
        upperWick / range <= 0.22 &&
        c.low < p1.low;
      const bearPin =
        upperWick / range >= strictWickMin &&
        lowerWick / range <= 0.22 &&
        c.high > p1.high;

      const bullHammerActive = isHammerGeom && isPatternEnabled(settings, 'hammer') && localTrend === 'down';
      const bearShootingActive = isShootingStarGeom && isPatternEnabled(settings, 'shooting_star') && localTrend === 'up';

      // Classify as Pin Bar when protruding beyond prior bar without duplicating textbook trend-reversal Hammer/Shooting Star
      if (bullPin && !bullHammerActive) {
        candidates.push({
          pattern: 'pin_bar',
          name: 'Bullish Pin Bar',
          shortCode: 'PIN',
          subType: 'Bull',
          direction: 'bullish',
          time: c.time,
          startTime: c.time,
          barIndex: i,
          barsCount: 1,
          high: c.high,
          low: c.low,
          open: c.open,
          close: c.close,
          anchorPrice: c.low,
          cePrice: (c.low + bodyBot) * 0.5,
          bodyToRangeRatio: bodyRatio,
          atrMultiple: atrMult,
          baseQuality: 49 + (lowerWick / range >= 0.72 ? 8 : 0),
          priority: 6,
        });
      } else if (bearPin && !bearShootingActive) {
        candidates.push({
          pattern: 'pin_bar',
          name: 'Bearish Pin Bar',
          shortCode: 'PIN',
          subType: 'Bear',
          direction: 'bearish',
          time: c.time,
          startTime: c.time,
          barIndex: i,
          barsCount: 1,
          high: c.high,
          low: c.low,
          open: c.open,
          close: c.close,
          anchorPrice: c.high,
          cePrice: (c.high + bodyTop) * 0.5,
          bodyToRangeRatio: bodyRatio,
          atrMultiple: atrMult,
          baseQuality: 49 + (upperWick / range >= 0.72 ? 8 : 0),
          priority: 6,
        });
      }
    }

    // 9. Inside Bar (Mother Bar compression box)
    if (
      isPatternEnabled(settings, 'inside_bar') &&
      p1Range >= atrVal * 0.55 &&
      c.high < p1.high &&
      c.low > p1.low &&
      range <= p1Range * 0.85
    ) {
      candidates.push({
        pattern: 'inside_bar',
        name: 'Inside Bar',
        shortCode: 'IB',
        direction: 'neutral',
        time: c.time,
        startTime: p1.time,
        barIndex: i,
        barsCount: 2,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: p1.high,
        boxTop: p1.high,
        boxBottom: p1.low,
        cePrice: (p1.high + p1.low) * 0.5,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 40 + (range <= p1Range * 0.55 ? 6 : 0),
        priority: 4,
      });
    }

    // 10. Doji (Dragonfly, Gravestone, Long-Legged, Standard)
    if (
      isPatternEnabled(settings, 'doji') &&
      range >= atrVal * Math.max(0.35, minAtrFactor * 0.85) &&
      bodyRatio <= (settings.candlePatternStrictMode ? 0.06 : 0.09)
    ) {
      let subType = 'Standard';
      let dojiDir: 'bullish' | 'bearish' | 'neutral' = 'neutral';
      let cePrice = (c.high + c.low) * 0.5;
      if (lowerWick >= range * 0.65 && upperWick <= range * 0.18) {
        subType = 'Dragonfly';
        dojiDir = 'bullish';
        cePrice = (c.low + bodyBot) * 0.5;
      } else if (upperWick >= range * 0.65 && lowerWick <= range * 0.18) {
        subType = 'Gravestone';
        dojiDir = 'bearish';
        cePrice = (c.high + bodyTop) * 0.5;
      } else if (atrMult >= 1.15 && upperWick >= range * 0.35 && lowerWick >= range * 0.35) {
        subType = 'Long-Leg';
      }

      candidates.push({
        pattern: 'doji',
        name: subType === 'Standard' ? 'Doji' : `${subType} Doji`,
        shortCode: 'DOJI',
        subType,
        direction: dojiDir,
        time: c.time,
        startTime: c.time,
        barIndex: i,
        barsCount: 1,
        high: c.high,
        low: c.low,
        open: c.open,
        close: c.close,
        anchorPrice: dojiDir === 'bearish' ? c.high : dojiDir === 'bullish' ? c.low : c.high,
        cePrice,
        bodyToRangeRatio: bodyRatio,
        atrMultiple: atrMult,
        baseQuality: 38 + (subType === 'Dragonfly' || subType === 'Gravestone' ? 8 : 0),
        priority: 3,
      });
    }

    if (candidates.length === 0) continue;

    // Sort by priority desc, then baseQuality desc
    candidates.sort((a, b) => b.priority - a.priority || b.baseQuality - a.baseQuality);
    const best = candidates[0];

    const evalRes = evaluateConfluence(i, best.direction, c, best.baseQuality, atrVal);

    if (filterMode === 'SMC_ONLY' && !evalRes.isSmcAligned) continue;
    if (filterMode === 'HIGH_GRADE' && evalRes.grade !== 'A+' && evalRes.grade !== 'A') continue;

    // Clean spacing: prevent consecutive labels piling on adjacent bars (unless a much higher-grade reversal)
    if (results.length > 0) {
      const prev = results[results.length - 1];
      const gap = i - prev.barIndex;
      if (prev.pattern === 'inside_bar' && best.pattern === 'inside_bar' && gap <= 2) {
        continue;
      }
      if (gap < 2 && evalRes.score <= prev.score + 8) {
        continue;
      }
    }

    const tfTag = context.timeframeStr || '';
    results.push({
      id: `cp-${tfTag}-${best.pattern}-${c.time}`,
      pattern: best.pattern,
      name: best.name,
      shortCode: best.shortCode,
      subType: best.subType,
      direction: best.direction,
      time: best.time,
      startTime: best.startTime,
      barIndex: best.barIndex,
      barsCount: best.barsCount,
      high: best.high,
      low: best.low,
      open: best.open,
      close: best.close,
      anchorPrice: best.anchorPrice,
      boxTop: best.boxTop,
      boxBottom: best.boxBottom,
      cePrice: best.cePrice,
      bodyToRangeRatio: best.bodyToRangeRatio,
      atrMultiple: best.atrMultiple,
      score: evalRes.score,
      grade: evalRes.grade,
      confluences: evalRes.confluences,
      isSmcAligned: evalRes.isSmcAligned,
      killzoneName: evalRes.killzoneName,
      timeframeStr: context.timeframeStr,
      tfSlot: context.tfSlot,
      tfSeconds: granularity,
    });
  }

  if (!context.unbounded && results.length > maxVisible) {
    return results.slice(results.length - maxVisible);
  }

  return results;
}
