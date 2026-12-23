import {
  Candle,
  RsiDivergenceKind,
  SmcButterflyPatternItem,
  SmcButterflyVertex,
  SmcMtfSettings,
  SmcPatternCategory,
  SmcPatternLegRatio,
  SmcPatternPoint,
  SmcRsiDivergenceItem,
  SmcRsiDivergenceSummary,
} from '../types';

export const RSI_DIV_COLORS = {
  BULL_COLOR: '#089981',
  BEAR_COLOR: '#f23645',
  HIDDEN_BULL_COLOR: '#5b9cf6',
  HIDDEN_BEAR_COLOR: '#e6a23c',
  TABLE_BG: '#161616',
  TABLE_BORDER: '#2e2e2e',
} as const;

/**
 * Exact TradingView ta.rsi(source, length) using Wilder's RMA smoothing.
 */
export function computeRsiWilder(closes: number[], length: number): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  const len = Math.max(1, Math.round(length));
  if (n <= len) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= len; i++) {
    const chg = closes[i] - closes[i - 1];
    if (chg >= 0) gainSum += chg;
    else lossSum -= chg;
  }

  let avgGain = gainSum / len;
  let avgLoss = lossSum / len;
  out[len] = avgLoss === 0 ? 100 : avgGain === 0 ? 0 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = len + 1; i < n; i++) {
    const chg = closes[i] - closes[i - 1];
    const gain = chg > 0 ? chg : 0;
    const loss = chg < 0 ? -chg : 0;
    avgGain = (avgGain * (len - 1) + gain) / len;
    avgLoss = (avgLoss * (len - 1) + loss) / len;
    out[i] = avgLoss === 0 ? 100 : avgGain === 0 ? 0 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export interface RsiDivergenceDetectResult {
  divergences: SmcRsiDivergenceItem[];
  summary: SmcRsiDivergenceSummary;
}

/**
 * Exact port of the user's Pine Script RSI Divergence indicator.
 * Runs per timeframe (MTF follows Patterns' exact TF slots).
 */
export function detectRsiDivergencesForTimeframe(params: {
  tfCandles: Candle[];
  tfLabel: string;
  tfSeconds: number;
  slot: 1 | 2;
  settings: SmcMtfSettings;
  mapVertexToBase?: (
    node: { time: number; price: number },
    kind: 'H' | 'L',
    tfSeconds: number
  ) => SmcButterflyVertex;
}): RsiDivergenceDetectResult {
  const { tfCandles, tfLabel, tfSeconds, slot, settings, mapVertexToBase } = params;
  const rsiLength = Math.max(1, Math.min(100, Math.round(Number(settings.patternRsiLength ?? 14))));
  const leftBars = Math.max(1, Math.min(50, Math.round(Number(settings.patternRsiPivotLeft ?? 3))));
  const rightBars = Math.max(1, Math.min(50, Math.round(Number(settings.patternRsiPivotRight ?? 2))));
  const minGap = Math.max(1, Math.min(100, Math.round(Number(settings.patternRsiMinGap ?? 3))));
  const maxGap = Math.max(minGap + 1, Math.min(300, Math.round(Number(settings.patternRsiMaxGap ?? 60))));

  const divergences: SmcRsiDivergenceItem[] = [];
  let regularBullCount = 0;
  let hiddenBullCount = 0;
  let regularBearCount = 0;
  let hiddenBearCount = 0;
  let lastSignal: SmcRsiDivergenceSummary['lastSignal'] = 'None';

  if (!tfCandles || tfCandles.length < leftBars + rightBars + 2) {
    return {
      divergences,
      summary: {
        tfSlot: slot,
        timeframeStr: tfLabel,
        tfSeconds,
        rsiLength,
        currentRsi: null,
        regularBullCount: 0,
        hiddenBullCount: 0,
        regularBearCount: 0,
        hiddenBearCount: 0,
        lastSignal: 'None',
      },
    };
  }

  const closes = tfCandles.map((c) => c.close);
  const rsiValues = computeRsiWilder(closes, rsiLength);

  let previousLowPrice: number | null = null;
  let previousLowRsi: number | null = null;
  let previousLowBar: number | null = null;
  let previousLowTime: number | null = null;

  let previousHighPrice: number | null = null;
  let previousHighRsi: number | null = null;
  let previousHighBar: number | null = null;
  let previousHighTime: number | null = null;

  const isPivotLow = (pivotIdx: number): boolean => {
    const val = tfCandles[pivotIdx].low;
    for (let k = pivotIdx - leftBars; k < pivotIdx; k++) {
      if (tfCandles[k].low <= val) return false;
    }
    for (let k = pivotIdx + 1; k <= pivotIdx + rightBars; k++) {
      if (tfCandles[k].low <= val) return false;
    }
    return true;
  };

  const isPivotHigh = (pivotIdx: number): boolean => {
    const val = tfCandles[pivotIdx].high;
    for (let k = pivotIdx - leftBars; k < pivotIdx; k++) {
      if (tfCandles[k].high >= val) return false;
    }
    for (let k = pivotIdx + 1; k <= pivotIdx + rightBars; k++) {
      if (tfCandles[k].high >= val) return false;
    }
    return true;
  };

  const mapTime = (time: number, price: number, kind: 'H' | 'L'): SmcButterflyVertex =>
    mapVertexToBase ? mapVertexToBase({ time, price }, kind, tfSeconds) : { time, price };

  for (let i = leftBars + rightBars; i < tfCandles.length; i++) {
    const pivotIdx = i - rightBars;
    const pivotBar = tfCandles[pivotIdx];
    const confirmBar = tfCandles[i];
    const pivotRsi = rsiValues[pivotIdx];

    // Pivot Low -> Regular Bullish / Hidden Bullish
    if (isPivotLow(pivotIdx)) {
      const pivotLowPrice = pivotBar.low;
      const currentLowRsi = pivotRsi;
      const currentLowBar = pivotIdx;

      const validLowPair =
        previousLowBar !== null &&
        previousLowPrice !== null &&
        previousLowRsi !== null &&
        previousLowTime !== null &&
        currentLowBar - previousLowBar >= minGap &&
        currentLowBar - previousLowBar <= maxGap;

      let regularBull = false;
      let hiddenBull = false;
      if (validLowPair && currentLowRsi !== null && previousLowRsi !== null) {
        regularBull = pivotLowPrice < previousLowPrice! && currentLowRsi > previousLowRsi;
        hiddenBull = pivotLowPrice > previousLowPrice! && currentLowRsi < previousLowRsi;
      }

      if (regularBull || hiddenBull) {
        const kind: RsiDivergenceKind = regularBull ? 'regular_bull' : 'hidden_bull';
        if (regularBull) {
          regularBullCount += 1;
          lastSignal = 'Bullish';
        } else {
          hiddenBullCount += 1;
          lastSignal = 'Hidden bull';
        }
        const prevMapped = mapTime(previousLowTime!, previousLowPrice!, 'L');
        const currMapped = mapTime(pivotBar.time, pivotLowPrice, 'L');
        divergences.push({
          id: `rsidiv_${kind}_${slot}_${tfLabel}_${previousLowTime}_${pivotBar.time}`,
          tfSlot: slot,
          timeframeStr: tfLabel,
          tfSeconds,
          kind,
          direction: 'bullish',
          label: regularBull ? 'Bull' : 'H Bull',
          prevBar: previousLowBar!,
          prevTime: prevMapped.time,
          prevPrice: prevMapped.price,
          prevRsi: previousLowRsi!,
          currBar: currentLowBar,
          currTime: currMapped.time,
          currPrice: currMapped.price,
          currRsi: currentLowRsi!,
          confirmBar: i,
          confirmTime: confirmBar.time,
        });
      }

      previousLowPrice = pivotLowPrice;
      previousLowRsi = currentLowRsi;
      previousLowBar = currentLowBar;
      previousLowTime = pivotBar.time;
    }

    // Pivot High -> Regular Bearish / Hidden Bearish
    if (isPivotHigh(pivotIdx)) {
      const pivotHighPrice = pivotBar.high;
      const currentHighRsi = pivotRsi;
      const currentHighBar = pivotIdx;

      const validHighPair =
        previousHighBar !== null &&
        previousHighPrice !== null &&
        previousHighRsi !== null &&
        previousHighTime !== null &&
        currentHighBar - previousHighBar >= minGap &&
        currentHighBar - previousHighBar <= maxGap;

      let regularBear = false;
      let hiddenBear = false;
      if (validHighPair && currentHighRsi !== null && previousHighRsi !== null) {
        regularBear = pivotHighPrice > previousHighPrice! && currentHighRsi < previousHighRsi;
        hiddenBear = pivotHighPrice < previousHighPrice! && currentHighRsi > previousHighRsi;
      }

      if (regularBear || hiddenBear) {
        const kind: RsiDivergenceKind = regularBear ? 'regular_bear' : 'hidden_bear';
        if (regularBear) {
          regularBearCount += 1;
          lastSignal = 'Bearish';
        } else {
          hiddenBearCount += 1;
          lastSignal = 'Hidden bear';
        }
        const prevMapped = mapTime(previousHighTime!, previousHighPrice!, 'H');
        const currMapped = mapTime(pivotBar.time, pivotHighPrice, 'H');
        divergences.push({
          id: `rsidiv_${kind}_${slot}_${tfLabel}_${previousHighTime}_${pivotBar.time}`,
          tfSlot: slot,
          timeframeStr: tfLabel,
          tfSeconds,
          kind,
          direction: 'bearish',
          label: regularBear ? 'Bear' : 'H Bear',
          prevBar: previousHighBar!,
          prevTime: prevMapped.time,
          prevPrice: prevMapped.price,
          prevRsi: previousHighRsi!,
          currBar: currentHighBar,
          currTime: currMapped.time,
          currPrice: currMapped.price,
          currRsi: currentHighRsi!,
          confirmBar: i,
          confirmTime: confirmBar.time,
        });
      }

      previousHighPrice = pivotHighPrice;
      previousHighRsi = currentHighRsi;
      previousHighBar = currentHighBar;
      previousHighTime = pivotBar.time;
    }
  }

  // Fast live/forming divergence check on the newest unconfirmed bars (1..rightBars-1 bars right confirmation)
  // Does not alter confirmed counts so summary totals stay exact, while showing fresh reversals immediately.
  const lastIdx = tfCandles.length - 1;
  const liveStart = Math.max(leftBars, lastIdx - Math.max(1, rightBars) + 1);
  let foundLiveLow = false;
  let foundLiveHigh = false;
  for (let candIdx = lastIdx - 1; candIdx >= liveStart; candIdx--) {
    if (candIdx < leftBars) break;
    const candBar = tfCandles[candIdx];
    const candRsi = rsiValues[candIdx];
    if (candRsi === null) continue;

    if (
      !foundLiveLow &&
      previousLowBar !== null &&
      previousLowPrice !== null &&
      previousLowRsi !== null &&
      previousLowTime !== null &&
      candIdx > previousLowBar &&
      candIdx - previousLowBar >= minGap &&
      candIdx - previousLowBar <= maxGap
    ) {
      let isStrictLow = true;
      for (let k = candIdx - leftBars; k < candIdx; k++) {
        if (tfCandles[k].low <= candBar.low) {
          isStrictLow = false;
          break;
        }
      }
      if (isStrictLow) {
        for (let k = candIdx + 1; k <= lastIdx; k++) {
          if (tfCandles[k].low <= candBar.low) {
            isStrictLow = false;
            break;
          }
        }
      }
      if (isStrictLow) {
        const regularBull = candBar.low < previousLowPrice && candRsi > previousLowRsi;
        const hiddenBull = candBar.low > previousLowPrice && candRsi < previousLowRsi;
        if (regularBull || hiddenBull) {
          const kind: RsiDivergenceKind = regularBull ? 'regular_bull' : 'hidden_bull';
          const prevMapped = mapTime(previousLowTime, previousLowPrice, 'L');
          const currMapped = mapTime(candBar.time, candBar.low, 'L');
          divergences.push({
            id: `rsidiv_live_${kind}_${slot}_${tfLabel}_${previousLowTime}_${candBar.time}`,
            tfSlot: slot,
            timeframeStr: tfLabel,
            tfSeconds,
            kind,
            direction: 'bullish',
            label: regularBull ? 'Bull' : 'H Bull',
            prevBar: previousLowBar,
            prevTime: prevMapped.time,
            prevPrice: prevMapped.price,
            prevRsi: previousLowRsi,
            currBar: candIdx,
            currTime: currMapped.time,
            currPrice: currMapped.price,
            currRsi: candRsi,
            confirmBar: lastIdx,
            confirmTime: tfCandles[lastIdx].time,
            isForming: true,
          });
          lastSignal = regularBull ? 'Bullish' : 'Hidden bull';
          foundLiveLow = true;
        }
      }
    }

    if (
      !foundLiveHigh &&
      previousHighBar !== null &&
      previousHighPrice !== null &&
      previousHighRsi !== null &&
      previousHighTime !== null &&
      candIdx > previousHighBar &&
      candIdx - previousHighBar >= minGap &&
      candIdx - previousHighBar <= maxGap
    ) {
      let isStrictHigh = true;
      for (let k = candIdx - leftBars; k < candIdx; k++) {
        if (tfCandles[k].high >= candBar.high) {
          isStrictHigh = false;
          break;
        }
      }
      if (isStrictHigh) {
        for (let k = candIdx + 1; k <= lastIdx; k++) {
          if (tfCandles[k].high >= candBar.high) {
            isStrictHigh = false;
            break;
          }
        }
      }
      if (isStrictHigh) {
        const regularBear = candBar.high > previousHighPrice && candRsi < previousHighRsi;
        const hiddenBear = candBar.high < previousHighPrice && candRsi > previousHighRsi;
        if (regularBear || hiddenBear) {
          const kind: RsiDivergenceKind = regularBear ? 'regular_bear' : 'hidden_bear';
          const prevMapped = mapTime(previousHighTime, previousHighPrice, 'H');
          const currMapped = mapTime(candBar.time, candBar.high, 'H');
          divergences.push({
            id: `rsidiv_live_${kind}_${slot}_${tfLabel}_${previousHighTime}_${candBar.time}`,
            tfSlot: slot,
            timeframeStr: tfLabel,
            tfSeconds,
            kind,
            direction: 'bearish',
            label: regularBear ? 'Bear' : 'H Bear',
            prevBar: previousHighBar,
            prevTime: prevMapped.time,
            prevPrice: prevMapped.price,
            prevRsi: previousHighRsi,
            currBar: candIdx,
            currTime: currMapped.time,
            currPrice: currMapped.price,
            currRsi: candRsi,
            confirmBar: lastIdx,
            confirmTime: tfCandles[lastIdx].time,
            isForming: true,
          });
          lastSignal = regularBear ? 'Bearish' : 'Hidden bear';
          foundLiveHigh = true;
        }
      }
    }

    if (foundLiveLow && foundLiveHigh) break;
  }

  const currentRsi = rsiValues[rsiValues.length - 1];
  return {
    divergences,
    summary: {
      tfSlot: slot,
      timeframeStr: tfLabel,
      tfSeconds,
      rsiLength,
      currentRsi: typeof currentRsi === 'number' && Number.isFinite(currentRsi) ? currentRsi : null,
      regularBullCount,
      hiddenBullCount,
      regularBearCount,
      hiddenBearCount,
      lastSignal,
    },
  };
}

export interface PatternRegistryEntry {
  id: number;
  name: string;
  shortName: string;
  direction: 'bullish' | 'bearish';
  category: SmcPatternCategory;
  pointsCount: number;
}

export const PATTERN_REGISTRY: PatternRegistryEntry[] = [
  // Harmonic Bearish (0..10)
  { id: 0, name: 'Bearish Bat', shortName: 'Bat', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 1, name: 'Bearish Alt Bat', shortName: 'Alt Bat', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 2, name: 'Bearish Butterfly', shortName: 'Butterfly', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 3, name: 'Bearish Crab', shortName: 'Crab', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 4, name: 'Bearish Gartley', shortName: 'Gartley', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 5, name: 'Bearish Deep Crab', shortName: 'Deep Crab', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 6, name: 'Bearish Shark', shortName: 'Shark', direction: 'bearish', category: 'harmonic', pointsCount: 5 },
  { id: 7, name: 'Bearish AB=CD', shortName: 'AB=CD', direction: 'bearish', category: 'harmonic', pointsCount: 4 },
  { id: 8, name: 'Bearish Alt AB=CD', shortName: 'Alt AB=CD', direction: 'bearish', category: 'harmonic', pointsCount: 4 },
  { id: 9, name: 'Bearish 5-0', shortName: '5-0', direction: 'bearish', category: 'harmonic', pointsCount: 6 },
  { id: 10, name: 'Bearish 3 Drives', shortName: '3 Drives', direction: 'bearish', category: 'harmonic', pointsCount: 5 },

  // Harmonic Bullish (11..21)
  { id: 11, name: 'Bullish Bat', shortName: 'Bat', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 12, name: 'Bullish Alt Bat', shortName: 'Alt Bat', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 13, name: 'Bullish Butterfly', shortName: 'Butterfly', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 14, name: 'Bullish Crab', shortName: 'Crab', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 15, name: 'Bullish Gartley', shortName: 'Gartley', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 16, name: 'Bullish Deep Crab', shortName: 'Deep Crab', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 17, name: 'Bullish Shark', shortName: 'Shark', direction: 'bullish', category: 'harmonic', pointsCount: 5 },
  { id: 18, name: 'Bullish AB=CD', shortName: 'AB=CD', direction: 'bullish', category: 'harmonic', pointsCount: 4 },
  { id: 19, name: 'Bullish Alt AB=CD', shortName: 'Alt AB=CD', direction: 'bullish', category: 'harmonic', pointsCount: 4 },
  { id: 20, name: 'Bullish 5-0', shortName: '5-0', direction: 'bullish', category: 'harmonic', pointsCount: 6 },
  { id: 21, name: 'Bullish 3 Drives', shortName: '3 Drives', direction: 'bullish', category: 'harmonic', pointsCount: 5 },

  // Reversal Structure Patterns (22..31)
  { id: 22, name: 'Bearish Double Top (EQH)', shortName: 'Double Top (EQH)', direction: 'bearish', category: 'reversal', pointsCount: 5 },
  { id: 23, name: 'Bullish Double Bottom (EQL)', shortName: 'Double Bottom (EQL)', direction: 'bullish', category: 'reversal', pointsCount: 5 },
  { id: 24, name: 'Bearish Head & Shoulders', shortName: 'Head & Shoulders', direction: 'bearish', category: 'reversal', pointsCount: 7 },
  { id: 25, name: 'Bullish Inv. H&S', shortName: 'Inv. H&S', direction: 'bullish', category: 'reversal', pointsCount: 7 },
  { id: 26, name: 'Bearish Triple Top (EQH)', shortName: 'Triple Top (EQH)', direction: 'bearish', category: 'reversal', pointsCount: 7 },
  { id: 27, name: 'Bullish Triple Bottom (EQL)', shortName: 'Triple Bottom (EQL)', direction: 'bullish', category: 'reversal', pointsCount: 7 },
  { id: 28, name: 'Bearish Rising Wedge', shortName: 'Rising Wedge', direction: 'bearish', category: 'reversal', pointsCount: 9 },
  { id: 29, name: 'Bullish Falling Wedge', shortName: 'Falling Wedge', direction: 'bullish', category: 'reversal', pointsCount: 9 },
  { id: 30, name: 'Bearish Broadening Top', shortName: 'Broadening Top', direction: 'bearish', category: 'reversal', pointsCount: 9 },
  { id: 31, name: 'Bullish Broadening Bottom', shortName: 'Broadening Bottom', direction: 'bullish', category: 'reversal', pointsCount: 9 },

  // Continuation Structure Patterns (32..37)
  { id: 32, name: 'Bullish Pennant', shortName: 'Bullish Pennant', direction: 'bullish', category: 'continuation', pointsCount: 8 },
  { id: 33, name: 'Bearish Pennant', shortName: 'Bearish Pennant', direction: 'bearish', category: 'continuation', pointsCount: 8 },
  { id: 34, name: 'Bullish Falling Wedge (Cont.)', shortName: 'Falling Wedge', direction: 'bullish', category: 'continuation', pointsCount: 8 },
  { id: 35, name: 'Bearish Rising Wedge (Cont.)', shortName: 'Rising Wedge', direction: 'bearish', category: 'continuation', pointsCount: 8 },
  { id: 36, name: 'Bullish Flag', shortName: 'Bullish Flag', direction: 'bullish', category: 'continuation', pointsCount: 8 },
  { id: 37, name: 'Bearish Flag', shortName: 'Bearish Flag', direction: 'bearish', category: 'continuation', pointsCount: 8 },
];

// MT5 EA / PineScript exact ratio constants
const R = {
  Bearish_Bat_XB_min: 0.382, Bearish_Bat_XB_max: 0.70,
  Bearish_Bat_AC_min: 0.382, Bearish_Bat_AC_max: 1.886,
  Bearish_Bat_BD_min: 0.618, Bearish_Bat_BD_max: 2.618,
  Bearish_Bat_XD_min: 0.3,   Bearish_Bat_XD_max: 1.8,

  Bullish_Bat_XB_min: 0.282, Bullish_Bat_XB_max: 0.70,
  Bullish_Bat_AC_min: 0.282, Bullish_Bat_AC_max: 1.886,
  Bullish_Bat_BD_min: 0.618, Bullish_Bat_BD_max: 2.618,
  Bullish_Bat_XD_min: 0.5,   Bullish_Bat_XD_max: 2.5,

  Bearish_ALT_Bat_XB_min: 0.182, Bearish_ALT_Bat_XB_max: 0.50,
  Bearish_ALT_Bat_AC_min: 0.282, Bearish_ALT_Bat_AC_max: 0.986,
  Bearish_ALT_Bat_BD_min: 1.0,   Bearish_ALT_Bat_BD_max: 3.168,
  Bearish_ALT_Bat_XD_min: 1.0,   Bearish_ALT_Bat_XD_max: 3.0,

  Bullish_ALT_Bat_XB_min: 0.182, Bullish_ALT_Bat_XB_max: 0.50,
  Bullish_ALT_Bat_AC_min: 0.282, Bullish_ALT_Bat_AC_max: 1.386,
  Bullish_ALT_Bat_BD_min: 0.618, Bullish_ALT_Bat_BD_max: 2.018,
  Bullish_ALT_Bat_XD_min: 0.2,   Bullish_ALT_Bat_XD_max: 2.5,

  Bearish_Butterfly_XB_min: 0.3,   Bearish_Butterfly_XB_max: 0.786,
  Bearish_Butterfly_AC_min: 0.182, Bearish_Butterfly_AC_max: 0.986,
  Bearish_Butterfly_BD_min: 1.0,   Bearish_Butterfly_BD_max: 2.24,
  Bearish_Butterfly_XD_min: 1.0,   Bearish_Butterfly_XD_max: 2.41,

  Bullish_Butterfly_XB_min: 0.382, Bullish_Butterfly_XB_max: 0.70,
  Bullish_Butterfly_AC_min: 0.282, Bullish_Butterfly_AC_max: 1.886,
  Bullish_Butterfly_BD_min: 1.0,   Bullish_Butterfly_BD_max: 2.018,
  Bullish_Butterfly_XD_min: 0.2,   Bullish_Butterfly_XD_max: 3.5,

  Bearish_Crab_XB_min: 0.282, Bearish_Crab_XB_max: 0.818,
  Bearish_Crab_AC_min: 0.482, Bearish_Crab_AC_max: 0.986,
  Bearish_Crab_BD_min: 1.618, Bearish_Crab_BD_max: 3.618,
  Bearish_Crab_XD_min: 1.118, Bearish_Crab_XD_max: 3.618,

  Bullish_Crab_XB_min: 0.482, Bullish_Crab_XB_max: 0.80,
  Bullish_Crab_AC_min: 0.282, Bullish_Crab_AC_max: 2.886,
  Bullish_Crab_BD_min: 1.5,   Bullish_Crab_BD_max: 2.5,
  Bullish_Crab_XD_min: 0.2,   Bullish_Crab_XD_max: 2.5,

  Bearish_Gartley_XB_min: 0.382, Bearish_Gartley_XB_max: 0.618,
  Bearish_Gartley_AC_min: 0.382, Bearish_Gartley_AC_max: 0.886,
  Bearish_Gartley_BD_min: 2.618, Bearish_Gartley_BD_max: 3.618,
  Bearish_Gartley_XD_min: 1.618, Bearish_Gartley_XD_max: 2.618,

  Bullish_Gartley_XB_min: 0.182, Bullish_Gartley_XB_max: 0.50,
  Bullish_Gartley_AC_min: 0.282, Bullish_Gartley_AC_max: 2.286,
  Bullish_Gartley_BD_min: 1.2,   Bullish_Gartley_BD_max: 2.7,
  Bullish_Gartley_XD_min: 0.2,   Bullish_Gartley_XD_max: 2.5,

  Bearish_Deep_Crab_XB_min: 0.282, Bearish_Deep_Crab_XB_max: 0.818,
  Bearish_Deep_Crab_AC_min: 0.282, Bearish_Deep_Crab_AC_max: 0.886,
  Bearish_Deep_Crab_BD_min: 1.618, Bearish_Deep_Crab_BD_max: 3.618,
  Bearish_Deep_Crab_XD_min: 0.618, Bearish_Deep_Crab_XD_max: 2.618,

  Bullish_Deep_Crab_XB_min: 0.382, Bullish_Deep_Crab_XB_max: 0.70,
  Bullish_Deep_Crab_AC_min: 0.282, Bullish_Deep_Crab_AC_max: 1.286,
  Bullish_Deep_Crab_BD_min: 1.5,   Bullish_Deep_Crab_BD_max: 3.7,
  Bullish_Deep_Crab_XD_min: 0.6,   Bullish_Deep_Crab_XD_max: 2.5,

  Bearish_Shark_AC_min: 1.0,   Bearish_Shark_AC_max: 3.618,
  Bearish_Shark_BD_min: 1.0,   Bearish_Shark_BD_max: 3.24,
  Bearish_Shark_XD_min: 0.886, Bearish_Shark_XD_max: 2.13,

  Bullish_Shark_AC_min: 1.0,   Bullish_Shark_AC_max: 3.618,
  Bullish_Shark_BD_min: 1.0,   Bullish_Shark_BD_max: 3.24,
  Bullish_Shark_XD_min: 0.886, Bullish_Shark_XD_max: 2.13,

  Bearish_Trend_AC_min: 0.382, Bearish_Trend_AC_max: 0.886,
  Bearish_Trend_BD_min: 1.13,  Bearish_Trend_BD_max: 2.618,
  Bullish_Trend_AC_min: 0.382, Bullish_Trend_AC_max: 0.886,
  Bullish_Trend_BD_min: 1.13,  Bullish_Trend_BD_max: 2.618,

  Bearish_ALT_Trend_AC_min: 0.382, Bearish_ALT_Trend_AC_max: 0.886,
  Bearish_ALT_Trend_BD_min: 1.27,  Bearish_ALT_Trend_BD_max: 1.618,
  Bullish_ALT_Trend_AC_min: 0.382, Bullish_ALT_Trend_AC_max: 0.886,
  Bullish_ALT_Trend_BD_min: 1.13,  Bullish_ALT_Trend_BD_max: 2.618,

  BullishPattern_AC_min: 1.0,   BullishPattern_AC_max: 3.618,
  BullishPattern_BD_min: 1.0,   BullishPattern_BD_max: 3.24,
  BullishPattern_CE_min: 0.886, BullishPattern_CE_max: 2.13,
  BearishPattern_AC_min: 1.0,   BearishPattern_AC_max: 3.618,
  BearishPattern_BD_min: 1.0,   BearishPattern_BD_max: 3.24,
  BearishPattern_CE_min: 0.886, BearishPattern_CE_max: 2.13,

  Bearish_Tree_Drives_AC_min: 1.0, Bearish_Tree_Drives_AC_max: 2.5,
  Bearish_Tree_Drives_BD_min: 1.5, Bearish_Tree_Drives_BD_max: 3.5,
  Bullish_Tree_Drives_AC_min: 1.0, Bullish_Tree_Drives_AC_max: 1.5,
  Bullish_Tree_Drives_BD_min: 1.5, Bullish_Tree_Drives_BD_max: 2.5,
};

function adjRange(mn: number, mx: number, tolDelta: number): [number, number] {
  if (tolDelta === 0) return [mn, mx];
  if (tolDelta > 0) {
    return [Math.max(0.05, mn - tolDelta * 0.65), mx + tolDelta * 0.65];
  }
  const mid = (mn + mx) * 0.5;
  const half = (mx - mn) * 0.5;
  const scale = Math.max(0.28, 1 + tolDelta * 4.5);
  return [mid - half * scale, mid + half * scale];
}

function inR(bear: boolean, A: number, B: number, mn: number, mx: number, d: number, tolDelta: number): boolean {
  const [effMn, effMx] = adjRange(mn, mx, tolDelta);
  return bear
    ? d < (A - B) * effMx + B && d > (A - B) * effMn + B
    : d < B - (B - A) * effMn && d > B - (B - A) * effMx;
}

function pcBat(
  P: number[],
  bear: boolean,
  xb0: number,
  xb1: number,
  ac0: number,
  ac1: number,
  bd0: number,
  bd1: number,
  xd0: number,
  xd1: number,
  tolDelta: number
): boolean {
  return (
    inR(bear, P[4], P[3], xb0, xb1, P[2], tolDelta) &&
    inR(bear, P[2], P[3], ac0, ac1, P[1], tolDelta) &&
    inR(bear, P[2], P[1], bd0, bd1, P[0], tolDelta) &&
    inR(bear, P[4], P[3], xd0, xd1, P[0], tolDelta)
  );
}

function pcShark(
  P: number[],
  bear: boolean,
  ac0: number,
  ac1: number,
  bd0: number,
  bd1: number,
  xd0: number,
  xd1: number,
  tolDelta: number
): boolean {
  const [p0, p1, p2, p3, p4] = P;
  return bear
    ? inR(false, p3, p2, ac0, ac1, p1, tolDelta) &&
        inR(true, p2, p1, bd0, bd1, p0, tolDelta) &&
        inR(true, p4, p3, xd0, xd1, p0, tolDelta) &&
        p4 > p3 &&
        p4 > p2
    : inR(true, p3, p2, ac0, ac1, p1, tolDelta) &&
        inR(false, p2, p1, bd0, bd1, p0, tolDelta) &&
        inR(false, p4, p3, xd0, xd1, p0, tolDelta) &&
        p4 < p3 &&
        p4 < p2;
}

function pcABCD(
  P: number[],
  bear: boolean,
  ac0: number,
  ac1: number,
  bd0: number,
  bd1: number,
  tolDelta: number
): boolean {
  return (
    inR(bear, P[2], P[3], ac0, ac1, P[1], tolDelta) &&
    inR(bear, P[2], P[1], bd0, bd1, P[0], tolDelta)
  );
}

function pc50(
  P: number[],
  bear: boolean,
  ac0: number,
  ac1: number,
  bd0: number,
  bd1: number,
  ce0: number,
  ce1: number,
  tolDelta: number
): boolean {
  const [p0, p1, p2, p3, p4, p5] = P;
  return bear
    ? inR(true, p4, p3, ac0, ac1, p2, tolDelta) &&
        inR(false, p3, p2, bd0, bd1, p1, tolDelta) &&
        inR(true, p2, p1, ce0, ce1, p0, tolDelta) &&
        p5 < p4 &&
        p5 < p3
    : inR(false, p4, p3, ac0, ac1, p2, tolDelta) &&
        inR(true, p3, p2, bd0, bd1, p1, tolDelta) &&
        inR(false, p2, p1, ce0, ce1, p0, tolDelta) &&
        p5 > p4 &&
        p5 > p3;
}

function pc3Drives(
  P: number[],
  bear: boolean,
  ac0: number,
  ac1: number,
  ce0: number,
  ce1: number,
  tolDelta: number
): boolean {
  return (
    inR(bear, P[4], P[3], ac0, ac1, P[2], tolDelta) &&
    inR(bear, P[2], P[1], ce0, ce1, P[0], tolDelta)
  );
}

function pcDoubleTop(P: number[], c0: number, tolDelta: number): boolean {
  const [, p1, p2, p3, p4] = P;
  return (
    (p3 - p4) / 2 > p3 - p2 &&
    inR(true, p3, p2, 0.8, 1.2, p1, tolDelta) &&
    p4 < p2 &&
    p2 < p1 &&
    c0 < p2
  );
}

function pcDoubleBottom(P: number[], c0: number, tolDelta: number): boolean {
  const [, p1, p2, p3, p4] = P;
  return (
    (p4 - p3) / 2 > p2 - p3 &&
    inR(false, p3, p2, 0.8, 1.2, p1, tolDelta) &&
    p4 > p2 &&
    p2 > p1 &&
    c0 > p2
  );
}

function pcHeadShoulders(P: number[], c0: number, tolDelta: number): boolean {
  const [, p1, p2, p3, p4, p5, p6] = P;
  return (
    (p5 - p6) / 2 > p5 - p4 &&
    p1 < p3 &&
    inR(true, p5, p4, 1.2, 2.5, p3, tolDelta) &&
    inR(false, p4, p3, 0.8, 1.2, p2, tolDelta) &&
    c0 < p2
  );
}

function pcInvHeadShoulders(P: number[], c0: number, tolDelta: number): boolean {
  const [, p1, p2, p3, p4, p5, p6] = P;
  return (
    (p6 - p5) / 2 > p4 - p5 &&
    p1 > p3 &&
    inR(false, p5, p4, 1.2, 2.5, p3, tolDelta) &&
    inR(true, p4, p3, 0.8, 1.2, p2, tolDelta) &&
    c0 > p2
  );
}

function pcTripleTop(P: number[], c0: number, tolDelta: number): boolean {
  const [, p1, p2, p3, p4, p5, p6] = P;
  return (
    (p5 - p6) / 1.5 > p5 - p4 &&
    p1 < p3 &&
    inR(true, p5, p4, 0.8, 1.2, p3, tolDelta) &&
    inR(false, p4, p3, 0.8, 1.2, p2, tolDelta) &&
    c0 < p2
  );
}

function pcTripleBottom(P: number[], c0: number, tolDelta: number): boolean {
  const [, p1, p2, p3, p4, p5, p6] = P;
  return (
    (p6 - p5) / 1.5 > p4 - p5 &&
    p1 > p3 &&
    inR(false, p5, p4, 0.8, 1.2, p3, tolDelta) &&
    inR(true, p4, p3, 0.8, 1.2, p2, tolDelta) &&
    c0 > p2
  );
}

function pcBearRisingWedge(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7, p8] = P;
  return (
    p8 < p6 &&
    p6 < p4 &&
    p4 < p2 &&
    p7 < p5 &&
    p5 < p3 &&
    p3 < p1 &&
    p7 - p6 > p5 - p4 &&
    p5 - p4 > p3 - p2 &&
    c0 < p2
  );
}

function pcBullRisingWedge(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7, p8] = P;
  return (
    p8 > p6 &&
    p6 > p4 &&
    p4 > p2 &&
    p7 > p5 &&
    p5 > p3 &&
    p3 > p1 &&
    p6 - p7 > p4 - p5 &&
    p4 - p5 > p2 - p3 &&
    c0 > p2
  );
}

function pcBearExpTriangle(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7, p8] = P;
  return (
    p8 < p6 &&
    p6 < p4 &&
    p4 < p2 &&
    p7 < p5 &&
    p5 < p3 &&
    p3 < p1 &&
    p7 - p6 < p5 - p4 &&
    p5 - p4 < p3 - p2 &&
    c0 < p2
  );
}

function pcBullExpTriangle(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7, p8] = P;
  return (
    p8 > p6 &&
    p6 > p4 &&
    p4 > p2 &&
    p7 > p5 &&
    p5 > p3 &&
    p3 > p1 &&
    p6 - p7 < p4 - p5 &&
    p4 - p5 < p2 - p3 &&
    c0 > p2
  );
}

function pcBullPennant(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7] = P;
  return (p6 - p7) / 1.2 > p6 - p5 && p6 > p4 && p4 > p2 && p5 < p3 && p3 < p1 && c0 > p2;
}

function pcBearPennant(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7] = P;
  return (p7 - p6) / 1.2 > p5 - p6 && p6 < p4 && p4 < p2 && p5 > p3 && p3 > p1 && c0 < p2;
}

function pcBullFallingWedgeT(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7] = P;
  return (
    (p6 - p7) / 1.2 > p6 - p5 &&
    p6 > p5 &&
    p2 > p5 &&
    p6 > p4 &&
    p4 > p2 &&
    p5 > p3 &&
    p3 > p1 &&
    (p6 - p5) / 1.7 > p2 - p1 &&
    c0 > p2
  );
}

function pcBearRisingWedgeT(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7] = P;
  return (
    (p7 - p6) / 1.2 > p5 - p6 &&
    p6 < p5 &&
    p2 < p5 &&
    p6 < p4 &&
    p4 < p2 &&
    p5 < p3 &&
    p3 < p1 &&
    (p5 - p6) / 1.7 > p1 - p2 &&
    c0 < p2
  );
}

function pcBullFlag(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7] = P;
  const maxP = (p6 - p5) * 1.2;
  const minP = (p6 - p5) * 0.8;
  const pp = p2 - p1;
  return (
    (p6 - p7) / 1.2 > p6 - p5 &&
    p6 > p5 &&
    p2 > p5 &&
    p6 > p4 &&
    p4 > p2 &&
    p5 > p3 &&
    p3 > p1 &&
    pp < maxP &&
    pp > minP &&
    c0 > p2
  );
}

function pcBearFlag(P: number[], c0: number): boolean {
  const [, p1, p2, p3, p4, p5, p6, p7] = P;
  const maxP = (p5 - p6) * 1.2;
  const minP = (p5 - p6) * 0.8;
  const pp = p1 - p2;
  return (
    (p7 - p6) / 1.2 > p5 - p6 &&
    p6 < p5 &&
    p2 < p5 &&
    p6 < p4 &&
    p4 < p2 &&
    p5 < p3 &&
    p3 < p1 &&
    pp < maxP &&
    pp > minP &&
    c0 < p2
  );
}

function checkPatternId(id: number, P: number[], c0: number, tolDelta: number): boolean {
  switch (id) {
    case 0:
      return pcBat(P, true, R.Bearish_Bat_XB_min, R.Bearish_Bat_XB_max, R.Bearish_Bat_AC_min, R.Bearish_Bat_AC_max, R.Bearish_Bat_BD_min, R.Bearish_Bat_BD_max, R.Bearish_Bat_XD_min, R.Bearish_Bat_XD_max, tolDelta);
    case 1:
      return pcBat(P, true, R.Bearish_ALT_Bat_XB_min, R.Bearish_ALT_Bat_XB_max, R.Bearish_ALT_Bat_AC_min, R.Bearish_ALT_Bat_AC_max, R.Bearish_ALT_Bat_BD_min, R.Bearish_ALT_Bat_BD_max, R.Bearish_ALT_Bat_XD_min, R.Bearish_ALT_Bat_XD_max, tolDelta);
    case 2:
      return pcBat(P, true, R.Bearish_Butterfly_XB_min, R.Bearish_Butterfly_XB_max, R.Bearish_Butterfly_AC_min, R.Bearish_Butterfly_AC_max, R.Bearish_Butterfly_BD_min, R.Bearish_Butterfly_BD_max, R.Bearish_Butterfly_XD_min, R.Bearish_Butterfly_XD_max, tolDelta);
    case 3:
      return pcBat(P, true, R.Bearish_Crab_XB_min, R.Bearish_Crab_XB_max, R.Bearish_Crab_AC_min, R.Bearish_Crab_AC_max, R.Bearish_Crab_BD_min, R.Bearish_Crab_BD_max, R.Bearish_Crab_XD_min, R.Bearish_Crab_XD_max, tolDelta);
    case 4:
      return pcBat(P, true, R.Bearish_Gartley_XB_min, R.Bearish_Gartley_XB_max, R.Bearish_Gartley_AC_min, R.Bearish_Gartley_AC_max, R.Bearish_Gartley_BD_min, R.Bearish_Gartley_BD_max, R.Bearish_Gartley_XD_min, R.Bearish_Gartley_XD_max, tolDelta);
    case 5:
      return pcBat(P, true, R.Bearish_Deep_Crab_XB_min, R.Bearish_Deep_Crab_XB_max, R.Bearish_Deep_Crab_AC_min, R.Bearish_Deep_Crab_AC_max, R.Bearish_Deep_Crab_BD_min, R.Bearish_Deep_Crab_BD_max, R.Bearish_Deep_Crab_XD_min, R.Bearish_Deep_Crab_XD_max, tolDelta);
    case 6:
      return pcShark(P, true, R.Bearish_Shark_AC_min, R.Bearish_Shark_AC_max, R.Bearish_Shark_BD_min, R.Bearish_Shark_BD_max, R.Bearish_Shark_XD_min, R.Bearish_Shark_XD_max, tolDelta);
    case 7:
      return pcABCD(P, true, R.Bearish_Trend_AC_min, R.Bearish_Trend_AC_max, R.Bearish_Trend_BD_min, R.Bearish_Trend_BD_max, tolDelta);
    case 8:
      return pcABCD(P, true, R.Bearish_ALT_Trend_AC_min, R.Bearish_ALT_Trend_AC_max, R.Bearish_ALT_Trend_BD_min, R.Bearish_ALT_Trend_BD_max, tolDelta);
    case 9:
      return pc50(P, true, R.BearishPattern_AC_min, R.BearishPattern_AC_max, R.BearishPattern_BD_min, R.BearishPattern_BD_max, R.BearishPattern_CE_min, R.BearishPattern_CE_max, tolDelta);
    case 10:
      return pc3Drives(P, true, R.Bearish_Tree_Drives_AC_min, R.Bearish_Tree_Drives_AC_max, R.Bearish_Tree_Drives_BD_min, R.Bearish_Tree_Drives_BD_max, tolDelta);
    case 11:
      return pcBat(P, false, R.Bullish_Bat_XB_min, R.Bullish_Bat_XB_max, R.Bullish_Bat_AC_min, R.Bullish_Bat_AC_max, R.Bullish_Bat_BD_min, R.Bullish_Bat_BD_max, R.Bullish_Bat_XD_min, R.Bullish_Bat_XD_max, tolDelta);
    case 12:
      return pcBat(P, false, R.Bullish_ALT_Bat_XB_min, R.Bullish_ALT_Bat_XB_max, R.Bullish_ALT_Bat_AC_min, R.Bullish_ALT_Bat_AC_max, R.Bullish_ALT_Bat_BD_min, R.Bullish_ALT_Bat_BD_max, R.Bullish_ALT_Bat_XD_min, R.Bullish_ALT_Bat_XD_max, tolDelta);
    case 13:
      return pcBat(P, false, R.Bullish_Butterfly_XB_min, R.Bullish_Butterfly_XB_max, R.Bullish_Butterfly_AC_min, R.Bullish_Butterfly_AC_max, R.Bullish_Butterfly_BD_min, R.Bullish_Butterfly_BD_max, R.Bullish_Butterfly_XD_min, R.Bullish_Butterfly_XD_max, tolDelta);
    case 14:
      return pcBat(P, false, R.Bullish_Crab_XB_min, R.Bullish_Crab_XB_max, R.Bullish_Crab_AC_min, R.Bullish_Crab_AC_max, R.Bullish_Crab_BD_min, R.Bullish_Crab_BD_max, R.Bullish_Crab_XD_min, R.Bullish_Crab_XD_max, tolDelta);
    case 15:
      return pcBat(P, false, R.Bullish_Gartley_XB_min, R.Bullish_Gartley_XB_max, R.Bullish_Gartley_AC_min, R.Bullish_Gartley_AC_max, R.Bullish_Gartley_BD_min, R.Bullish_Gartley_BD_max, R.Bullish_Gartley_XD_min, R.Bullish_Gartley_XD_max, tolDelta);
    case 16:
      return pcBat(P, false, R.Bullish_Deep_Crab_XB_min, R.Bullish_Deep_Crab_XB_max, R.Bullish_Deep_Crab_AC_min, R.Bullish_Deep_Crab_AC_max, R.Bullish_Deep_Crab_BD_min, R.Bullish_Deep_Crab_BD_max, R.Bullish_Deep_Crab_XD_min, R.Bullish_Deep_Crab_XD_max, tolDelta);
    case 17:
      return pcShark(P, false, R.Bullish_Shark_AC_min, R.Bullish_Shark_AC_max, R.Bullish_Shark_BD_min, R.Bullish_Shark_BD_max, R.Bullish_Shark_XD_min, R.Bullish_Shark_XD_max, tolDelta);
    case 18:
      return pcABCD(P, false, R.Bullish_Trend_AC_min, R.Bullish_Trend_AC_max, R.Bullish_Trend_BD_min, R.Bullish_Trend_BD_max, tolDelta);
    case 19:
      return pcABCD(P, false, R.Bullish_ALT_Trend_AC_min, R.Bullish_ALT_Trend_AC_max, R.Bullish_ALT_Trend_BD_min, R.Bullish_ALT_Trend_BD_max, tolDelta);
    case 20:
      return pc50(P, false, R.BullishPattern_AC_min, R.BullishPattern_AC_max, R.BullishPattern_BD_min, R.BullishPattern_BD_max, R.BullishPattern_CE_min, R.BullishPattern_CE_max, tolDelta);
    case 21:
      return pc3Drives(P, false, R.Bullish_Tree_Drives_AC_min, R.Bullish_Tree_Drives_AC_max, R.Bullish_Tree_Drives_BD_min, R.Bullish_Tree_Drives_BD_max, tolDelta);
    case 22:
      return pcDoubleTop(P, c0, tolDelta);
    case 23:
      return pcDoubleBottom(P, c0, tolDelta);
    case 24:
      return pcHeadShoulders(P, c0, tolDelta);
    case 25:
      return pcInvHeadShoulders(P, c0, tolDelta);
    case 26:
      return pcTripleTop(P, c0, tolDelta);
    case 27:
      return pcTripleBottom(P, c0, tolDelta);
    case 28:
      return pcBearRisingWedge(P, c0);
    case 29:
      return pcBullRisingWedge(P, c0);
    case 30:
      return pcBearExpTriangle(P, c0);
    case 31:
      return pcBullExpTriangle(P, c0);
    case 32:
      return pcBullPennant(P, c0);
    case 33:
      return pcBearPennant(P, c0);
    case 34:
      return pcBullFallingWedgeT(P, c0);
    case 35:
      return pcBearRisingWedgeT(P, c0);
    case 36:
      return pcBullFlag(P, c0);
    case 37:
      return pcBearFlag(P, c0);
    default:
      return false;
  }
}

export interface PatternTimeframeRunParams {
  tfCandles: Candle[];
  tfLabel: string;
  tfSeconds: number;
  slot: 1 | 2;
  settings: SmcMtfSettings;
  mapVertexToBase: (
    node: { time: number; price: number },
    kind: 'H' | 'L',
    tfSeconds: number
  ) => SmcButterflyVertex;
  /** Precomputed RSI divergences on the same timeframe (avoids double computation in MTF loop) */
  rsiDivergences?: SmcRsiDivergenceItem[];
}

export function detectPatternsForTimeframe(
  params: PatternTimeframeRunParams
): SmcButterflyPatternItem[] {
  const { tfCandles, tfLabel, tfSeconds, slot, settings, mapVertexToBase } = params;
  if (!tfCandles || tfCandles.length < 10) return [];

  const depth = Math.max(2, Math.min(50, Math.round(Number(settings.butterflyPivotLength ?? 10))));
  const devPct = Math.max(0, Math.min(20, Number(settings.patternMinSwingPct ?? 0)));
  const tolPct = Math.max(3, Math.min(30, Number(settings.butterflyTolerancePct ?? 12)));
  const tolDelta = (tolPct - 12) / 100;
  const showForming = settings.butterflyShowForming !== false;

  const enableHarmonic = settings.patternEnableHarmonic !== false;
  const enableReversal = settings.patternEnableReversal !== false;
  const enableContinuation = settings.patternEnableContinuation !== false;
  const disabledSet = new Set<number>(settings.patternDisabledIds || []);

  const enabledIds: number[] = [];
  for (let id = 0; id < PATTERN_REGISTRY.length; id++) {
    const meta = PATTERN_REGISTRY[id];
    if (meta.category === 'harmonic' && !enableHarmonic) continue;
    if (meta.category === 'reversal' && !enableReversal) continue;
    if (meta.category === 'continuation' && !enableContinuation) continue;
    if (disabledSet.has(id)) continue;
    enabledIds.push(id);
  }
  if (enabledIds.length === 0) return [];

  // ZigZag (newest swing at index 0) matching PineScript ta.highestbars / ta.lowestbars
  const pivP: number[] = [];
  const pivB: number[] = [];
  const pivT: number[] = [];
  const pivC: number[] = [];
  const pivType: Array<'H' | 'L'> = [];
  let zdir = 0; // 1 = high, -1 = low

  interface InternalPat {
    id: number;
    extra: number;
    confirmed: boolean;
    startBar: number;
    endBar: number;
    item: SmcButterflyPatternItem;
  }

  const confirmedPats: InternalPat[] = [];

  const makeQ = (s: number): number[] => {
    const q: number[] = [];
    const n = pivP.length;
    for (let k = 0; k <= 10; k++) {
      q.push(pivP[Math.min(s + k, n - 1)]);
    }
    return q;
  };

  const detectAt = (s: number, c0: number): number[] => {
    const availablePts = pivP.length - s;
    if (availablePts < 4) return [];
    const Q = makeQ(s);
    const hits: number[] = [];
    for (let idx = 0; idx < enabledIds.length; idx++) {
      const id = enabledIds[idx];
      if (availablePts < PATTERN_REGISTRY[id].pointsCount) continue;
      if (checkPatternId(id, Q, c0, tolDelta)) {
        hits.push(id);
      }
    }
    return hits;
  };

  const overlapsConfirmed = (aBar: number, bBar: number): boolean => {
    for (let m = 0; m < confirmedPats.length; m++) {
      const p = confirmedPats[m];
      const pa = p.startBar;
      const pb = p.endBar;
      const lo = Math.max(aBar, pa);
      const hi = Math.min(bBar, pb);
      const len = Math.min(bBar - aBar, pb - pa);
      if (hi > lo && len > 0 && (hi - lo) / len > 0.5) {
        return true;
      }
    }
    return false;
  };

  const buildPatternItem = (
    s: number,
    id: number,
    extra: number,
    confirmed: boolean
  ): InternalPat => {
    const meta = PATTERN_REGISTRY[id];
    const n = meta.pointsCount;
    const isBull = meta.direction === 'bullish';
    const dir = isBull ? 1 : -1;
    const isHarm = meta.category === 'harmonic';
    const Q = makeQ(s);

    const pointLetters =
      n === 4 ? 'ABCD' : n === 6 ? 'XABCDE' : isHarm ? 'XABCD' : '';

    const points: SmcPatternPoint[] = [];
    const barIndices: number[] = [];
    for (let j = 0; j < n; j++) {
      const k = s + n - 1 - j;
      const rawNode = { time: pivT[k], price: pivP[k] };
      const mapped = mapVertexToBase(rawNode, pivType[k], tfSeconds);
      points.push({
        time: mapped.time,
        price: mapped.price,
        label: pointLetters ? pointLetters[j] : j === n - 1 ? 'D' : undefined,
      });
      barIndices.push(pivB[k]);
    }

    // Legacy 5-vertex mapping for compatibility
    const pLast = points[n - 1];
    const pC = points[Math.max(0, n - 2)];
    const pB = points[Math.max(0, n - 3)];
    const pA = points[Math.max(0, n - 4)];
    const pX = n >= 5 ? points[Math.max(0, n - 5)] : points[0];

    const xa = Math.abs(pA.price - pX.price);
    const ab = Math.abs(pB.price - pA.price);
    const bc = Math.abs(pC.price - pB.price);
    const cd = Math.abs(pLast.price - pC.price);
    const ad = Math.abs(pLast.price - pA.price);

    const xbRatio = xa > 0 && n >= 5 ? ab / xa : 0;
    const acRatio = ab > 0 ? bc / ab : 0;
    const bdRatio = bc > 0 ? cd / bc : 0;
    const xdRatio = xa > 0 && n >= 5 ? ad / xa : 0;

    // Leg ratios matching PineScript lines 629-640
    const legRatios: SmcPatternLegRatio[] = [];
    if (isHarm) {
      for (let j = 2; j < n; j++) {
        const prev = Math.abs(points[j - 1].price - points[j - 2].price);
        if (prev > 0) {
          const r = Math.abs(points[j].price - points[j - 1].price) / prev;
          legRatios.push({
            x1Time: points[j - 2].time,
            x1Price: points[j - 2].price,
            x2Time: points[j].time,
            x2Price: points[j].price,
            ratio: r,
          });
        }
      }
      if (n === 5 && Math.abs(points[0].price - points[1].price) > 0) {
        const rx =
          Math.abs(points[4].price - points[1].price) /
          Math.abs(points[0].price - points[1].price);
        legRatios.push({
          x1Time: points[0].time,
          x1Price: points[0].price,
          x2Time: points[4].time,
          x2Price: points[4].price,
          ratio: rx,
          label: `XD ${rx.toFixed(3)}`,
        });
      }
    }

    // Trade plan levels (PRZ, Entry, Invalid/SL, TP1, TP2)
    let entryPrice = pLast.price;
    let necklinePrice: number | undefined = undefined;
    let invalidPrice = pLast.price;
    let tp1Price = pLast.price;
    let tp2Price = pLast.price;
    let prz127 = pLast.price;
    let prz1414 = pLast.price;
    let prz1618 = pLast.price;
    let przLow = pLast.price;
    let przHigh = pLast.price;

    if (isHarm) {
      const dP = Q[0];
      const adSpan = Math.max(1e-9, Math.abs(Q[3] - dP));
      entryPrice = dP;
      tp1Price = dP + dir * 0.382 * adSpan;
      tp2Price = dP + dir * 0.618 * adSpan;

      const isButterfly = id === 2 || id === 13;
      if (isButterfly && n === 5 && xa > 0) {
        prz127 = isBull ? pA.price - 1.272 * xa : pA.price + 1.272 * xa;
        prz1414 = isBull ? pA.price - 1.414 * xa : pA.price + 1.414 * xa;
        prz1618 = isBull ? pA.price - 1.618 * xa : pA.price + 1.618 * xa;
        przLow = Math.min(prz127, prz1618);
        przHigh = Math.max(prz127, prz1618);
        invalidPrice = isBull
          ? Math.min(przLow, dP) - 0.13 * adSpan
          : Math.max(przHigh, dP) + 0.13 * adSpan;
      } else {
        przLow = dP - 0.06 * adSpan;
        przHigh = dP + 0.06 * adSpan;
        prz127 = isBull ? przHigh : przLow;
        prz1414 = dP;
        prz1618 = isBull ? przLow : przHigh;
        invalidPrice = dP - dir * 0.13 * adSpan;
      }
    } else {
      const e = Q[2];
      const h = Math.max(1e-9, Math.abs(Q[1] - Q[2]));
      entryPrice = e;
      necklinePrice = e;
      invalidPrice = e - dir * 0.5 * h;
      tp1Price = e + dir * 1.0 * h;
      tp2Price = e + dir * 1.618 * h;
      przLow = e - 0.05 * h;
      przHigh = e + 0.05 * h;
      prz127 = isBull ? przHigh : przLow;
      prz1414 = e;
      prz1618 = isBull ? przLow : przHigh;
    }

    const startBar = barIndices[0];
    const endBar = barIndices[barIndices.length - 1];

    const item: SmcButterflyPatternItem = {
      id: `pat_${id}_${slot}_${tfLabel}_${confirmed ? 'conf' : 'form'}_${points[0].time}_${pLast.time}`,
      tfSlot: slot,
      timeframeStr: tfLabel,
      tfSeconds,
      direction: meta.direction,
      patternId: id,
      patternName: meta.name,
      category: meta.category,
      extraMatches: extra,
      points,
      legRatios,
      entryPrice,
      necklinePrice,
      isForming: !confirmed,
      isProjected: false,
      X: { time: pX.time, price: pX.price },
      A: { time: pA.time, price: pA.price },
      B: { time: pB.time, price: pB.price },
      C: { time: pC.time, price: pC.price },
      D: { time: pLast.time, price: pLast.price },
      xbRatio,
      acRatio,
      bdRatio,
      xdRatio,
      prz127,
      prz1414,
      prz1618,
      przLow,
      przHigh,
      invalidPrice,
      tp1Price,
      tp2Price,
    };

    return {
      id,
      extra,
      confirmed,
      startBar,
      endBar,
      item,
    };
  };

  for (let i = 0; i < tfCandles.length; i++) {
    const bar = tfCandles[i];
    let isHi = true;
    let isLo = true;
    const winStart = Math.max(0, i - depth + 1);
    for (let k = winStart; k < i; k++) {
      if (tfCandles[k].high > bar.high) isHi = false;
      if (tfCandles[k].low < bar.low) isLo = false;
    }

    let added = false;

    if (isHi) {
      if (zdir === 1) {
        if (bar.high > pivP[0]) {
          pivP[0] = bar.high;
          pivB[0] = i;
          pivT[0] = bar.time;
          pivC[0] = bar.close;
        }
      } else if (
        pivP.length === 0 ||
        Math.abs(bar.high - pivP[0]) >= (pivP[0] * devPct) / 100
      ) {
        pivP.unshift(bar.high);
        pivB.unshift(i);
        pivT.unshift(bar.time);
        pivC.unshift(bar.close);
        pivType.unshift('H');
        zdir = 1;
        added = true;
      }
    }

    if (isLo) {
      if (zdir === -1) {
        if (bar.low < pivP[0]) {
          pivP[0] = bar.low;
          pivB[0] = i;
          pivT[0] = bar.time;
          pivC[0] = bar.close;
        }
      } else if (pivB.length === 0 || pivB[0] !== i) {
        if (
          pivP.length === 0 ||
          Math.abs(pivP[0] - bar.low) >= (pivP[0] * devPct) / 100
        ) {
          pivP.unshift(bar.low);
          pivB.unshift(i);
          pivT.unshift(bar.time);
          pivC.unshift(bar.close);
          pivType.unshift('L');
          zdir = -1;
          added = true;
        }
      }
    }

    if (pivP.length > 60) {
      pivP.pop();
      pivB.pop();
      pivT.pop();
      pivC.pop();
      pivType.pop();
    }

    // Previous swing (index 1, point D) is now fixed — check confirmed patterns and keep ALL of them permanently
    if (added && pivP.length >= 5) {
      const hits = detectAt(1, pivC[1]);
      if (hits.length > 0) {
        const id = hits[0];
        const n = PATTERN_REGISTRY[id].pointsCount;
        const startBar = pivB[1 + n - 1];
        const endBar = pivB[1];
        if (!overlapsConfirmed(startBar, endBar)) {
          const built = buildPatternItem(1, id, hits.length - 1, true);
          confirmedPats.push(built);
        }
      }
    }
  }

  const internalList: InternalPat[] = [...confirmedPats];

  // Forming pattern on latest bar (can repaint until next swing confirms)
  if (showForming && pivP.length >= 4 && tfCandles.length > 0) {
    const lastClose = tfCandles[tfCandles.length - 1].close;
    const fh = detectAt(0, lastClose);
    if (fh.length > 0) {
      const id = fh[0];
      const n = PATTERN_REGISTRY[id].pointsCount;
      const startBar = pivB[n - 1];
      const endBar = pivB[0];
      const lastConf = confirmedPats[confirmedPats.length - 1];
      const sameAsLatestConfirmed =
        lastConf && lastConf.id === id && lastConf.endBar === endBar && lastConf.startBar === startBar;
      if (!sameAsLatestConfirmed) {
        const formingBuilt = buildPatternItem(0, id, fh.length - 1, false);
        internalList.push(formingBuilt);
      }
    }
  }

  // Konfirmasi RSI Divergence bersifat opsional (default false agar Patterns muncul seperti sebelumnya)
  const requireRsiDiv = Boolean(settings.patternRequireRsiDiv);
  const tfDivergences =
    params.rsiDivergences ??
    detectRsiDivergencesForTimeframe({
      tfCandles,
      tfLabel,
      tfSeconds,
      slot,
      settings,
      mapVertexToBase,
    }).divergences;

  const rightBars = Math.max(1, Math.min(50, Math.round(Number(settings.patternRsiPivotRight ?? 2))));
  const maxGap = Math.max(5, Math.min(300, Math.round(Number(settings.patternRsiMaxGap ?? 60))));

  const findConfirmingDivergence = (pat: InternalPat): SmcRsiDivergenceItem | undefined => {
    if (tfDivergences.length === 0) return undefined;
    const dir = pat.item.direction;
    const minCurrBar = Math.max(pat.startBar, pat.endBar - maxGap);
    const maxCurrBar = pat.endBar + Math.max(rightBars, 3);
    let best: SmcRsiDivergenceItem | undefined;
    let bestDist = Infinity;
    for (let dIdx = 0; dIdx < tfDivergences.length; dIdx++) {
      const d = tfDivergences[dIdx];
      if (d.direction !== dir) continue;
      if (d.currBar < minCurrBar || d.currBar > maxCurrBar) continue;
      const dist = Math.abs(d.currBar - pat.endBar);
      if (dist < bestDist || (dist === bestDist && (!best || d.currBar > best.currBar))) {
        best = d;
        bestDist = dist;
      }
    }
    return best;
  };

  if (requireRsiDiv) {
    const confirmedOnly: SmcButterflyPatternItem[] = [];
    for (let idx = 0; idx < internalList.length; idx++) {
      const p = internalList[idx];
      const matchDiv = findConfirmingDivergence(p);
      if (matchDiv) {
        confirmedOnly.push({
          ...p.item,
          rsiDivergence: matchDiv,
        });
      }
    }
    return confirmedOnly;
  }

  return internalList.map((p) => {
    const matchDiv = findConfirmingDivergence(p);
    return matchDiv ? { ...p.item, rsiDivergence: matchDiv } : p.item;
  });
}
