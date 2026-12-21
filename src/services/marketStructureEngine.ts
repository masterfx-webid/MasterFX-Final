import {
  Candle,
  MarketStructureBoundaryLevel,
  MarketStructureBreakItem,
  MarketStructureEqLevelItem,
  MarketStructureInducementItem,
  MarketStructureSwingLabelItem,
  MarketStructureTrendDirection,
  SmcMarketStructureOutput,
  SmcMarketStructureTfOutput,
  SmcMtfSettings,
} from '../types';

interface PivotPoint {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
  broken: boolean;
}

/**
 * Strictly causal ATR calculation (Wilder-style EMA of True Range)
 */
function computeAtr(candles: Candle[], period = 14): number[] {
  const n = candles.length;
  const atr = new Array<number>(n).fill(0);
  if (n === 0) return atr;

  let prevClose = candles[0].close;
  let runningTr = 0;

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    );
    if (i < period) {
      runningTr += tr;
      atr[i] = runningTr / (i + 1);
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
    }
    prevClose = c.close;
  }
  return atr;
}

function isPivotHighAt(candles: Candle[], pivotIdx: number, length: number): boolean {
  if (pivotIdx < length || pivotIdx + length >= candles.length) return false;
  const center = candles[pivotIdx].high;
  for (let k = 1; k <= length; k++) {
    if (candles[pivotIdx - k].high >= center) return false;
    if (candles[pivotIdx + k].high > center) return false;
  }
  return true;
}

function isPivotLowAt(candles: Candle[], pivotIdx: number, length: number): boolean {
  if (pivotIdx < length || pivotIdx + length >= candles.length) return false;
  const center = candles[pivotIdx].low;
  for (let k = 1; k <= length; k++) {
    if (candles[pivotIdx - k].low <= center) return false;
    if (candles[pivotIdx + k].low < center) return false;
  }
  return true;
}

/**
 * Snaps an HTF candle timestamp to the exact chart-TF candle inside [htfTime, htfTime + tfSeconds)
 * that formed the extreme high or low wick (so horizontal lines touch the exact wick tip).
 */
function snapToBaseExtremeTime(
  baseCandles: Candle[] | undefined,
  htfTime: number,
  tfSeconds: number,
  kind: 'high' | 'low',
  targetPrice: number
): number {
  if (!baseCandles || baseCandles.length === 0 || tfSeconds <= 0) return htfTime;
  const endBucket = htfTime + tfSeconds;
  let lo = 0;
  let hi = baseCandles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (baseCandles[mid].time < htfTime) lo = mid + 1;
    else hi = mid - 1;
  }
  let bestTime = htfTime;
  let bestDiff = Infinity;
  let foundAny = false;
  for (let i = lo; i < baseCandles.length; i++) {
    const c = baseCandles[i];
    if (c.time >= endBucket) break;
    foundAny = true;
    const candidatePrice = kind === 'high' ? c.high : c.low;
    const diff = Math.abs(candidatePrice - targetPrice);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestTime = c.time;
    }
  }
  return foundAny ? bestTime : htfTime;
}

/**
 * Snaps an HTF breakout bar timestamp to the first chart-TF candle inside [htfTime, htfTime + tfSeconds)
 * that actually crossed the broken structural level.
 */
function snapToBaseBreakTime(
  baseCandles: Candle[] | undefined,
  htfTime: number,
  tfSeconds: number,
  direction: 'bullish' | 'bearish',
  levelPrice: number,
  breakMode: 'close' | 'wick'
): number {
  if (!baseCandles || baseCandles.length === 0 || tfSeconds <= 0) return htfTime;
  const endBucket = htfTime + tfSeconds;
  let lo = 0;
  let hi = baseCandles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (baseCandles[mid].time < htfTime) lo = mid + 1;
    else hi = mid - 1;
  }
  let lastInsideTime = htfTime;
  for (let i = lo; i < baseCandles.length; i++) {
    const c = baseCandles[i];
    if (c.time >= endBucket) break;
    lastInsideTime = c.time;
    if (direction === 'bullish') {
      const px = breakMode === 'wick' ? c.high : c.close;
      if (px > levelPrice) return c.time;
    } else {
      const px = breakMode === 'wick' ? c.low : c.close;
      if (px < levelPrice) return c.time;
    }
  }
  return lastInsideTime;
}

function inferBaseGranularity(baseCandles: Candle[] | undefined, fallbackSec: number): number {
  if (!baseCandles || baseCandles.length < 2) return fallbackSec;
  let minDiff = Infinity;
  const sampleStart = Math.max(1, baseCandles.length - 40);
  for (let i = sampleStart; i < baseCandles.length; i++) {
    const diff = baseCandles[i].time - baseCandles[i - 1].time;
    if (diff > 0 && diff < minDiff) minDiff = diff;
  }
  return Number.isFinite(minDiff) && minDiff > 0 ? minDiff : fallbackSec;
}

/**
 * Snaps a lower-TF timestamp (e.g. M3 inside M15 chart) to the containing chart-TF candle
 * so lines attach cleanly to the candle wick center instead of floating between candles.
 */
function snapToContainingBaseCandleTime(
  baseCandles: Candle[] | undefined,
  targetTime: number
): number {
  if (!baseCandles || baseCandles.length === 0) return targetTime;
  if (targetTime <= baseCandles[0].time) return baseCandles[0].time;
  let lo = 0;
  let hi = baseCandles.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (baseCandles[mid].time <= targetTime) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return baseCandles[best].time;
}

function runCausalStructure(
  candles: Candle[],
  length: number,
  breakMode: 'close' | 'wick',
  breakLabelStyle: 'CHOCH' | 'MSS',
  atr: number[],
  detectEq: boolean,
  eqThresholdAtr: number,
  tfLabel: string,
  tfSlot: 1 | 2,
  tfSeconds: number,
  baseCandles: Candle[] | undefined
): {
  labels: MarketStructureSwingLabelItem[];
  breaks: MarketStructureBreakItem[];
  eqLevels: MarketStructureEqLevelItem[];
  trend: MarketStructureTrendDirection;
  trailingHigh: { time: number; price: number } | null;
  trailingLow: { time: number; price: number } | null;
  lastBreak: MarketStructureBreakItem | null;
} {
  const safeLen = Math.max(2, Math.min(50, Math.round(length)));
  const labels: MarketStructureSwingLabelItem[] = [];
  const breaks: MarketStructureBreakItem[] = [];
  const eqLevels: MarketStructureEqLevelItem[] = [];

  if (candles.length < safeLen * 2 + 2) {
    return {
      labels,
      breaks,
      eqLevels,
      trend: 'neutral',
      trailingHigh: null,
      trailingLow: null,
      lastBreak: null,
    };
  }

  const revLabel: 'CHoCH' | 'MSS' = breakLabelStyle === 'MSS' ? 'MSS' : 'CHoCH';
  const hasBase = Boolean(baseCandles && baseCandles.length > 0 && tfSeconds > 0);
  const baseGran = hasBase ? inferBaseGranularity(baseCandles, tfSeconds) : tfSeconds;
  const isHigherThanBase = hasBase && tfSeconds > baseGran;
  const isLowerThanBase = hasBase && tfSeconds < baseGran;

  let trend: MarketStructureTrendDirection = 'neutral';
  let activeHigh: PivotPoint | null = null;
  let activeLow: PivotPoint | null = null;

  // Strictly alternating zigzag state to prevent noisy consecutive LH/LH/LH or HL/HL/HL
  let lastAltKind: 'high' | 'low' | null = null;
  let lastAltHigh: PivotPoint | null = null;
  let lastAltLow: PivotPoint | null = null;
  let prevAltHighPrice: number | null = null;
  let prevAltLowPrice: number | null = null;

  // Raw pivots kept only for EQH/EQL pool detection
  let prevHighForEq: PivotPoint | null = null;
  let prevLowForEq: PivotPoint | null = null;
  const seenEqKeys = new Set<string>();

  let trailingHigh: { time: number; price: number } | null = null;
  let trailingLow: { time: number; price: number } | null = null;

  const mapExtremeTime = (rawTime: number, kind: 'high' | 'low', price: number): number => {
    if (isHigherThanBase) return snapToBaseExtremeTime(baseCandles, rawTime, tfSeconds, kind, price);
    if (isLowerThanBase) return snapToContainingBaseCandleTime(baseCandles, rawTime);
    return rawTime;
  };

  const mapBreakTime = (
    rawTime: number,
    direction: 'bullish' | 'bearish',
    price: number
  ): number => {
    if (isHigherThanBase) {
      return snapToBaseBreakTime(baseCandles, rawTime, tfSeconds, direction, price, breakMode);
    }
    if (isLowerThanBase) return snapToContainingBaseCandleTime(baseCandles, rawTime);
    return rawTime;
  };

  const pushOrReplaceAltLabel = (
    kind: 'high' | 'low',
    pivot: PivotPoint,
    confirmedAtTime: number
  ) => {
    const snappedTime = mapExtremeTime(pivot.time, kind, pivot.price);
    if (lastAltKind === kind) {
      // Consecutive same-side pivot: replace only if strictly more extreme
      if (kind === 'high') {
        if (lastAltHigh && pivot.price > lastAltHigh.price) {
          lastAltHigh = pivot;
          const prevLabel = labels[labels.length - 1];
          if (prevLabel && prevLabel.kind === 'high') {
            prevLabel.id = `ms_lbl_${tfLabel}_H_${snappedTime}`;
            prevLabel.time = snappedTime;
            prevLabel.price = pivot.price;
            prevLabel.confirmedAtTime = confirmedAtTime;
            if (prevAltHighPrice !== null) {
              prevLabel.label = pivot.price > prevAltHighPrice ? 'HH' : 'LH';
            }
          }
        }
      } else {
        if (lastAltLow && pivot.price < lastAltLow.price) {
          lastAltLow = pivot;
          const prevLabel = labels[labels.length - 1];
          if (prevLabel && prevLabel.kind === 'low') {
            prevLabel.id = `ms_lbl_${tfLabel}_L_${snappedTime}`;
            prevLabel.time = snappedTime;
            prevLabel.price = pivot.price;
            prevLabel.confirmedAtTime = confirmedAtTime;
            if (prevAltLowPrice !== null) {
              prevLabel.label = pivot.price > prevAltLowPrice ? 'HL' : 'LL';
            }
          }
        }
      }
      return;
    }

    // Alternating side transition: lock prior side's reference price
    if (kind === 'high') {
      if (lastAltLow) prevAltLowPrice = lastAltLow.price;
      const isHH = prevAltHighPrice === null ? true : pivot.price > prevAltHighPrice;
      if (prevAltHighPrice !== null) {
        labels.push({
          id: `ms_lbl_${tfLabel}_H_${snappedTime}`,
          time: snappedTime,
          price: pivot.price,
          kind: 'high',
          label: isHH ? 'HH' : 'LH',
          confirmedAtTime,
          timeframeStr: tfLabel,
          tfSlot,
        });
      }
      lastAltHigh = pivot;
      lastAltKind = 'high';
    } else {
      if (lastAltHigh) prevAltHighPrice = lastAltHigh.price;
      const isHL = prevAltLowPrice === null ? false : pivot.price > prevAltLowPrice;
      if (prevAltLowPrice !== null) {
        labels.push({
          id: `ms_lbl_${tfLabel}_L_${snappedTime}`,
          time: snappedTime,
          price: pivot.price,
          kind: 'low',
          label: isHL ? 'HL' : 'LL',
          confirmedAtTime,
          timeframeStr: tfLabel,
          tfSlot,
        });
      }
      lastAltLow = pivot;
      lastAltKind = 'low';
    }
  };

  for (let i = safeLen * 2; i < candles.length; i++) {
    const bar = candles[i];

    // Maintain trailing extremes since last structural shift
    if (!trailingHigh || bar.high >= trailingHigh.price) {
      trailingHigh = { time: bar.time, price: bar.high };
    }
    if (!trailingLow || bar.low <= trailingLow.price) {
      trailingLow = { time: bar.time, price: bar.low };
    }

    // 1. Check newly confirmed causal pivot at pivotIdx = i - safeLen
    const pivotIdx = i - safeLen;
    const pivotBar = candles[pivotIdx];
    const barAtr = Math.max(atr[pivotIdx] || atr[i] || 0, pivotBar.high - pivotBar.low);

    if (isPivotHighAt(candles, pivotIdx, safeLen)) {
      const pHigh: PivotPoint = {
        index: pivotIdx,
        time: pivotBar.time,
        price: pivotBar.high,
        kind: 'high',
        broken: false,
      };

      // Equal Highs (EQH) pool detection
      if (detectEq && prevHighForEq && barAtr > 0) {
        const diff = Math.abs(pHigh.price - prevHighForEq.price);
        if (diff <= barAtr * eqThresholdAtr && pHigh.index - prevHighForEq.index >= safeLen) {
          const eqPrice = Math.max(prevHighForEq.price, pHigh.price);
          const sTime = mapExtremeTime(prevHighForEq.time, 'high', prevHighForEq.price);
          const eTime = mapExtremeTime(pHigh.time, 'high', pHigh.price);
          const eqKey = `${tfLabel}_EQH_${sTime}_${eTime}`;
          if (!seenEqKeys.has(eqKey)) {
            seenEqKeys.add(eqKey);
            eqLevels.push({
              id: eqKey,
              startTime: sTime,
              endTime: eTime,
              price: eqPrice,
              kind: 'EQH',
              timeframeStr: tfLabel,
              tfSlot,
            });
          }
        }
      }
      prevHighForEq = pHigh;

      pushOrReplaceAltLabel('high', pHigh, bar.time);
      if (!activeHigh || activeHigh.broken || pHigh.price >= activeHigh.price || lastAltKind === 'high') {
        activeHigh = pHigh;
      }
    }

    if (isPivotLowAt(candles, pivotIdx, safeLen)) {
      const pLow: PivotPoint = {
        index: pivotIdx,
        time: pivotBar.time,
        price: pivotBar.low,
        kind: 'low',
        broken: false,
      };

      // Equal Lows (EQL) pool detection
      if (detectEq && prevLowForEq && barAtr > 0) {
        const diff = Math.abs(pLow.price - prevLowForEq.price);
        if (diff <= barAtr * eqThresholdAtr && pLow.index - prevLowForEq.index >= safeLen) {
          const eqPrice = Math.min(prevLowForEq.price, pLow.price);
          const sTime = mapExtremeTime(prevLowForEq.time, 'low', prevLowForEq.price);
          const eTime = mapExtremeTime(pLow.time, 'low', pLow.price);
          const eqKey = `${tfLabel}_EQL_${sTime}_${eTime}`;
          if (!seenEqKeys.has(eqKey)) {
            seenEqKeys.add(eqKey);
            eqLevels.push({
              id: eqKey,
              startTime: sTime,
              endTime: eTime,
              price: eqPrice,
              kind: 'EQL',
              timeframeStr: tfLabel,
              tfSlot,
            });
          }
        }
      }
      prevLowForEq = pLow;

      pushOrReplaceAltLabel('low', pLow, bar.time);
      if (!activeLow || activeLow.broken || pLow.price <= activeLow.price || lastAltKind === 'low') {
        activeLow = pLow;
      }
    }

    // 2. Check causal structural break on current bar
    const bullBreakPrice = breakMode === 'wick' ? bar.high : bar.close;
    const bearBreakPrice = breakMode === 'wick' ? bar.low : bar.close;

    const brokeUp =
      activeHigh !== null && !activeHigh.broken && i > activeHigh.index && bullBreakPrice > activeHigh.price;
    const brokeDown =
      activeLow !== null && !activeLow.broken && i > activeLow.index && bearBreakPrice < activeLow.price;

    if (brokeUp && activeHigh) {
      activeHigh.broken = true;
      const isReversal = trend === 'bearish';
      const brkType: 'BOS' | 'CHOCH' = isReversal ? 'CHOCH' : 'BOS';
      const brkLabel: 'BOS' | 'CHoCH' | 'MSS' = brkType === 'CHOCH' ? revLabel : 'BOS';
      const startTime = mapExtremeTime(activeHigh.time, 'high', activeHigh.price);
      const endTime = mapBreakTime(bar.time, 'bullish', activeHigh.price);
      breaks.push({
        id: `ms_brk_${tfLabel}_up_${startTime}_${endTime}`,
        startTime,
        endTime,
        price: activeHigh.price,
        direction: 'bullish',
        type: brkType,
        label: brkLabel,
        timeframeStr: tfLabel,
        tfSlot,
      });
      trend = 'bullish';

      // Protected Strong Low = lowest low between broken high and breakout candle
      let minBar = candles[activeHigh.index];
      for (let k = activeHigh.index; k <= i; k++) {
        if (candles[k].low <= minBar.low) minBar = candles[k];
      }
      trailingLow = {
        time: minBar.time,
        price: minBar.low,
      };
      trailingHigh = {
        time: bar.time,
        price: bar.high,
      };
    } else if (brokeDown && activeLow) {
      activeLow.broken = true;
      const isReversal = trend === 'bullish';
      const brkType: 'BOS' | 'CHOCH' = isReversal ? 'CHOCH' : 'BOS';
      const brkLabel: 'BOS' | 'CHoCH' | 'MSS' = brkType === 'CHOCH' ? revLabel : 'BOS';
      const startTime = mapExtremeTime(activeLow.time, 'low', activeLow.price);
      const endTime = mapBreakTime(bar.time, 'bearish', activeLow.price);
      breaks.push({
        id: `ms_brk_${tfLabel}_dn_${startTime}_${endTime}`,
        startTime,
        endTime,
        price: activeLow.price,
        direction: 'bearish',
        type: brkType,
        label: brkLabel,
        timeframeStr: tfLabel,
        tfSlot,
      });
      trend = 'bearish';

      // Protected Strong High = highest high between broken low and breakout candle
      let maxBar = candles[activeLow.index];
      for (let k = activeLow.index; k <= i; k++) {
        if (candles[k].high >= maxBar.high) maxBar = candles[k];
      }
      trailingHigh = {
        time: maxBar.time,
        price: maxBar.high,
      };
      trailingLow = {
        time: bar.time,
        price: bar.low,
      };
    }
  }

  const finalHigh = trailingHigh
    ? {
        time: mapExtremeTime(trailingHigh.time, 'high', trailingHigh.price),
        price: trailingHigh.price,
      }
    : null;
  const finalLow = trailingLow
    ? {
        time: mapExtremeTime(trailingLow.time, 'low', trailingLow.price),
        price: trailingLow.price,
      }
    : null;

  return {
    labels,
    breaks,
    eqLevels,
    trend,
    trailingHigh: finalHigh,
    trailingLow: finalLow,
    lastBreak: breaks.length > 0 ? breaks[breaks.length - 1] : null,
  };
}

/**
 * Strictly causal institutional ICT/SMC Inducement (IDM) detector.
 * - In a bullish leg, IDM is the most recent valid pullback low prior to the running leg high.
 * - In a bearish leg, IDM is the most recent valid pullback high prior to the running leg low.
 * - Sweeping the IDM locks endTime precisely at the sweep candle wick/bar.
 */
function detectInducements(
  candles: Candle[],
  pivotLength: number,
  structureBreaks: MarketStructureBreakItem[],
  tfLabel: string,
  tfSlot: 1 | 2,
  tfSeconds: number,
  baseCandles: Candle[] | undefined,
  maxInducements: number,
  finalTrend: MarketStructureTrendDirection
): MarketStructureInducementItem[] {
  const pullbackLen = Math.max(2, Math.min(6, Math.floor(pivotLength / 2)));
  if (candles.length < pullbackLen * 2 + 4 || maxInducements <= 0) return [];

  const hasBase = Boolean(baseCandles && baseCandles.length > 0 && tfSeconds > 0);
  const baseGran = hasBase ? inferBaseGranularity(baseCandles, tfSeconds) : tfSeconds;
  const isHigherThanBase = hasBase && tfSeconds > baseGran;
  const isLowerThanBase = hasBase && tfSeconds < baseGran;
  const mapExtremeTime = (rawTime: number, kind: 'high' | 'low', price: number): number => {
    if (isHigherThanBase) return snapToBaseExtremeTime(baseCandles, rawTime, tfSeconds, kind, price);
    if (isLowerThanBase) return snapToContainingBaseCandleTime(baseCandles, rawTime);
    return rawTime;
  };
  const mapSweepTime = (
    rawTime: number,
    direction: 'bullish' | 'bearish',
    price: number
  ): number => {
    if (isHigherThanBase) {
      return snapToBaseBreakTime(baseCandles, rawTime, tfSeconds, direction, price, 'wick');
    }
    if (isLowerThanBase) return snapToContainingBaseCandleTime(baseCandles, rawTime);
    return rawTime;
  };

  const sortedBreaks = [...structureBreaks].sort((a, b) => a.endTime - b.endTime);
  let brkCursor = 0;

  let legTrend: 'bullish' | 'bearish' =
    sortedBreaks.length > 0
      ? sortedBreaks[0].type === 'CHOCH'
        ? sortedBreaks[0].direction === 'bullish'
          ? 'bearish'
          : 'bullish'
        : sortedBreaks[0].direction
      : finalTrend === 'bearish'
        ? 'bearish'
        : 'bullish';

  let lastPbHigh: { index: number; time: number; price: number } | null = null;
  let lastPbLow: { index: number; time: number; price: number } | null = null;
  const usedIdmStartIndices = new Set<number>();

  let legExtremePrice = legTrend === 'bullish' ? candles[0].high : candles[0].low;
  let legStartIndex = 0;

  let activeIdm: {
    pivotIdx: number;
    startTime: number;
    price: number;
    direction: 'bullish' | 'bearish';
  } | null = null;

  const sweptIdms: MarketStructureInducementItem[] = [];

  for (let i = pullbackLen * 2; i < candles.length; i++) {
    const bar = candles[i];

    while (brkCursor < sortedBreaks.length && bar.time >= sortedBreaks[brkCursor].endTime) {
      const brk = sortedBreaks[brkCursor++];
      legTrend = brk.direction;
      activeIdm = null;
      legStartIndex = i;
      legExtremePrice = brk.direction === 'bullish' ? bar.high : bar.low;
    }

    const pivotIdx = i - pullbackLen;
    const pivotBar = candles[pivotIdx];
    if (isPivotHighAt(candles, pivotIdx, pullbackLen)) {
      lastPbHigh = { index: pivotIdx, time: pivotBar.time, price: pivotBar.high };
    }
    if (isPivotLowAt(candles, pivotIdx, pullbackLen)) {
      lastPbLow = { index: pivotIdx, time: pivotBar.time, price: pivotBar.low };
    }

    if (legTrend === 'bullish') {
      if (activeIdm && activeIdm.direction === 'bullish' && i > activeIdm.pivotIdx && bar.low < activeIdm.price) {
        const endTime = mapSweepTime(bar.time, 'bearish', activeIdm.price);
        if (endTime >= activeIdm.startTime) {
          sweptIdms.push({
            id: `ms_idm_${tfLabel}_bull_${activeIdm.startTime}`,
            startTime: activeIdm.startTime,
            endTime,
            price: activeIdm.price,
            direction: 'bullish',
            swept: true,
            label: 'IDM',
            timeframeStr: tfLabel,
            tfSlot,
          });
        }
        activeIdm = null;
      }

      if (bar.high > legExtremePrice) {
        legExtremePrice = bar.high;
        if (
          lastPbLow &&
          lastPbLow.index >= legStartIndex &&
          lastPbLow.index < i &&
          lastPbLow.price < bar.high &&
          !usedIdmStartIndices.has(lastPbLow.index)
        ) {
          const snappedStart = mapExtremeTime(lastPbLow.time, 'low', lastPbLow.price);
          activeIdm = {
            pivotIdx: lastPbLow.index,
            startTime: snappedStart,
            price: lastPbLow.price,
            direction: 'bullish',
          };
          usedIdmStartIndices.add(lastPbLow.index);
        }
      }
    } else {
      if (activeIdm && activeIdm.direction === 'bearish' && i > activeIdm.pivotIdx && bar.high > activeIdm.price) {
        const endTime = mapSweepTime(bar.time, 'bullish', activeIdm.price);
        if (endTime >= activeIdm.startTime) {
          sweptIdms.push({
            id: `ms_idm_${tfLabel}_bear_${activeIdm.startTime}`,
            startTime: activeIdm.startTime,
            endTime,
            price: activeIdm.price,
            direction: 'bearish',
            swept: true,
            label: 'IDM',
            timeframeStr: tfLabel,
            tfSlot,
          });
        }
        activeIdm = null;
      }

      if (bar.low < legExtremePrice) {
        legExtremePrice = bar.low;
        if (
          lastPbHigh &&
          lastPbHigh.index >= legStartIndex &&
          lastPbHigh.index < i &&
          lastPbHigh.price > bar.low &&
          !usedIdmStartIndices.has(lastPbHigh.index)
        ) {
          const snappedStart = mapExtremeTime(lastPbHigh.time, 'high', lastPbHigh.price);
          activeIdm = {
            pivotIdx: lastPbHigh.index,
            startTime: snappedStart,
            price: lastPbHigh.price,
            direction: 'bearish',
          };
          usedIdmStartIndices.add(lastPbHigh.index);
        }
      }
    }
  }

  const keepSweptCount = activeIdm ? Math.max(0, maxInducements - 1) : maxInducements;
  const result: MarketStructureInducementItem[] = sweptIdms.slice(-keepSweptCount);
  if (activeIdm) {
    result.push({
      id: `ms_idm_${tfLabel}_live_${activeIdm.startTime}`,
      startTime: activeIdm.startTime,
      endTime: null,
      price: activeIdm.price,
      direction: activeIdm.direction,
      swept: false,
      label: 'IDM',
      timeframeStr: tfLabel,
      tfSlot,
    });
  }
  return result;
}

export function calculateMarketStructureForTimeframe(
  tfCandles: Candle[],
  tfLabel: string,
  tfSlot: 1 | 2,
  tfSeconds: number,
  settings: SmcMtfSettings,
  baseCandles?: Candle[]
): SmcMarketStructureTfOutput | null {
  if (!tfCandles || tfCandles.length < 10) return null;

  const showBreaks = settings.msShowBreaks !== false;
  const showLabels = settings.msShowLabels !== false;
  const showStrongWeak = settings.msShowStrongWeak !== false;
  const showEqhEql = settings.msShowEqhEql !== false;
  const showInducement = settings.msShowInducement !== false;

  const pivotLength = Math.max(2, Math.min(50, Math.round(settings.msPivotLength ?? 5)));
  const breakMode: 'close' | 'wick' = settings.msBreakMode === 'wick' ? 'wick' : 'close';
  const breakLabelStyle: 'CHOCH' | 'MSS' = settings.msBreakLabelStyle === 'MSS' ? 'MSS' : 'CHOCH';
  const eqThresholdAtr = Math.max(0.02, Math.min(0.8, settings.msEqhEqlThresholdAtr ?? 0.12));

  const maxBreaks = Math.max(1, Math.min(60, Math.round(settings.msMaxBreaks ?? 12)));
  const maxLabels = Math.max(2, Math.min(80, Math.round(settings.msMaxLabels ?? 18)));
  const maxInducements = Math.max(1, Math.min(12, Math.round(settings.msMaxInducements ?? 4)));

  const atr = computeAtr(tfCandles, 14);
  const upperTf = tfLabel.toUpperCase();

  const res = runCausalStructure(
    tfCandles,
    pivotLength,
    breakMode,
    breakLabelStyle,
    atr,
    showEqhEql,
    eqThresholdAtr,
    upperTf,
    tfSlot,
    tfSeconds,
    baseCandles
  );

  const trend: MarketStructureTrendDirection = res.trend;

  let strongHigh: MarketStructureBoundaryLevel | null = null;
  let weakHigh: MarketStructureBoundaryLevel | null = null;
  let strongLow: MarketStructureBoundaryLevel | null = null;
  let weakLow: MarketStructureBoundaryLevel | null = null;

  if (showStrongWeak) {
    const tHigh = res.trailingHigh;
    const tLow = res.trailingLow;

    if (trend === 'bullish') {
      if (tLow) {
        strongLow = {
          startTime: tLow.time,
          price: tLow.price,
          label: 'Strong Low',
          kind: 'strong_low',
          direction: 'bullish',
          timeframeStr: upperTf,
          tfSlot,
        };
      }
      if (tHigh) {
        weakHigh = {
          startTime: tHigh.time,
          price: tHigh.price,
          label: 'Weak High',
          kind: 'weak_high',
          direction: 'bullish',
          timeframeStr: upperTf,
          tfSlot,
        };
      }
    } else if (trend === 'bearish') {
      if (tHigh) {
        strongHigh = {
          startTime: tHigh.time,
          price: tHigh.price,
          label: 'Strong High',
          kind: 'strong_high',
          direction: 'bearish',
          timeframeStr: upperTf,
          tfSlot,
        };
      }
      if (tLow) {
        weakLow = {
          startTime: tLow.time,
          price: tLow.price,
          label: 'Weak Low',
          kind: 'weak_low',
          direction: 'bearish',
          timeframeStr: upperTf,
          tfSlot,
        };
      }
    }
  }

  const inducements = showInducement
    ? detectInducements(
        tfCandles,
        pivotLength,
        res.breaks,
        upperTf,
        tfSlot,
        tfSeconds,
        baseCandles,
        maxInducements,
        trend
      )
    : [];

  return {
    timeframeStr: upperTf,
    tfSlot,
    labels: showLabels ? res.labels.slice(-maxLabels) : [],
    breaks: showBreaks ? res.breaks.slice(-maxBreaks) : [],
    eqLevels: showEqhEql ? res.eqLevels.slice(-6) : [],
    inducements,
    strongHigh,
    weakHigh,
    strongLow,
    weakLow,
    trend,
    lastBreakLabel: res.lastBreak ? res.lastBreak.label : null,
    lastBreakDirection: res.lastBreak ? res.lastBreak.direction : 'neutral',
    lastTime:
      baseCandles && baseCandles.length > 0
        ? baseCandles[baseCandles.length - 1].time
        : tfCandles[tfCandles.length - 1]?.time ?? 0,
  };
}

export function mergeMarketStructureTfOutputs(
  tfOutputs: SmcMarketStructureTfOutput[]
): SmcMarketStructureOutput | null {
  if (!tfOutputs || tfOutputs.length === 0) return null;
  const primary = tfOutputs[tfOutputs.length - 1];
  return {
    labels: tfOutputs.flatMap((t) => t.labels),
    breaks: tfOutputs.flatMap((t) => t.breaks),
    eqLevels: tfOutputs.flatMap((t) => t.eqLevels),
    inducements: tfOutputs.flatMap((t) => t.inducements),
    strongHigh: primary.strongHigh,
    weakHigh: primary.weakHigh,
    strongLow: primary.strongLow,
    weakLow: primary.weakLow,
    trend: primary.trend,
    lastBreakLabel: primary.lastBreakLabel,
    lastBreakDirection: primary.lastBreakDirection,
    lastTime: primary.lastTime,
    byTimeframe: tfOutputs,
  };
}

/**
 * Single-TF fallback helper kept for convenience
 */
export function calculateMarketStructureEngine(
  candles: Candle[],
  currentGranularity: number,
  settings: SmcMtfSettings
): SmcMarketStructureOutput | null {
  if (!settings.showMarketStructure || !candles || candles.length < 10) {
    return null;
  }
  const sec = currentGranularity > 0 ? currentGranularity : 60;
  const tfLabel =
    sec < 60
      ? `${sec}s`
      : sec < 3600
        ? `M${Math.round(sec / 60)}`
        : sec < 86400
          ? `H${Math.round(sec / 3600)}`
          : sec < 604800
            ? `D${Math.round(sec / 86400)}`
            : `W${Math.round(sec / 604800)}`;
  const res = calculateMarketStructureForTimeframe(candles, tfLabel, 1, sec, settings);
  return res ? mergeMarketStructureTfOutputs([res]) : null;
}
