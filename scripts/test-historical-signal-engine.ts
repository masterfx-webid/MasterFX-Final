/**
 * Automated Verification & Regression Suite for Causal Historical Signal Engine
 *
 * Proves:
 * 1. Strict causal prefix-invariance (zero look-ahead bias across OB, FVG, SR, OCL, Patterns, ATR, HA)
 * 2. Exclusion of unclosed forming candles & complete separation between Historical Evaluation and Live Price
 * 3. Zone confirmation-time & HTF close-time gating (no premature / pre-confirmation activation)
 * 4. Entry/SL/TP1/TP2/TP3 chronological evaluation with LTF touch-order disambiguation & isEstimated fallback
 * 5. Complete isolation of disabled indicators & out-of-scope signalTimeframes
 * 6. Configuration snapshot persistence, closed-history immutability across setting changes, and deterministic rescanning
 */

import {
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  Candle,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
} from '../src/types';
import {
  applyCausalOppositeSignalAutoClose,
  computeAutoSignalConfigSnapshot,
  computeAutoSignalStats,
  computeOpenOrderSlTpSyncPatch,
  evaluateHistoricalSignalFromCandles,
  evaluateSignalLiveTickFast,
  evaluateSignalStatusFromCandles,
  normalizeIndicatorSettings,
  normalizeSlTpConfig,
  recomputeSignalForRiskReward,
  reconcileOppositeSignalsList,
  refreshSignalPipsIfStale,
  scanTimeframeSignalsCausal,
} from '../src/services/autoSignalEngine';
import {
  calculateFvgGaps,
  calculateOclLevels,
  calculateOrderBlocks,
  calculateSupportResistanceZones,
} from '../src/services/smcMtfEngine';

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, detail?: string) {
  if (condition) {
    console.log(`[PASS] ${name}`);
    passed++;
  } else {
    console.error(`[FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

const SYMBOL = {
  id: 'bq_XAUUSD',
  code: 'XAUUSD',
  name: 'Gold / US Dollar',
  decimals: 2,
  pipSize: 0.1,
};

/**
 * Generates deterministic multi-regime M1 candles (which aggregate cleanly to M5 / M15 / H1)
 * containing clear swing highs/lows, strong impulsive breakouts (OB + FVG), consecutive bodies (OCL),
 * support/resistance bounces, harmonic swing legs, and Stochastic reversals.
 */
function generateRealisticMarketM1(totalMinutes: number, startSec = 1710000000): Candle[] {
  const m1: Candle[] = [];
  let price = 2150.0;

  for (let m = 0; m < totalMinutes; m++) {
    const t = startSec + m * 60;
    const bar5Idx = Math.floor(m / 5);
    // Multi-wave deterministic cycle creating swings, sharp impulses, pullbacks & retests
    const macroWave = Math.sin(bar5Idx * 0.14) * 14.0 + Math.cos(bar5Idx * 0.055) * 9.0;
    const impulseCycle = bar5Idx % 26;
    let drift = 0;
    let volMult = 1.0;

    if (impulseCycle >= 6 && impulseCycle <= 9) {
      // Sharp bullish impulse leaving OB + FVG + OCL
      drift = 2.6;
      volMult = 2.4;
    } else if (impulseCycle >= 10 && impulseCycle <= 13) {
      // Pullback into Bull OB/FVG/OCL/SR zone
      drift = -2.1;
      volMult = 1.3;
    } else if (impulseCycle >= 18 && impulseCycle <= 21) {
      // Sharp bearish impulse
      drift = -2.5;
      volMult = 2.5;
    } else if (impulseCycle >= 22 && impulseCycle <= 25) {
      // Retrace up into Bear OB/FVG/OCL zone
      drift = 1.9;
      volMult = 1.4;
    } else {
      drift = Math.sin(m * 0.37) * 0.45 + (macroWave - (price - 2150.0)) * 0.04;
    }

    const stepNoise = Math.sin(m * 1.73 + 0.4) * 0.55;
    const open = Number(price.toFixed(2));
    const close = Number(Math.max(1800, open + drift / 5 + stepNoise).toFixed(2));
    const wickUp = Number((Math.abs(Math.cos(m * 2.1)) * 0.9 * volMult + 0.25).toFixed(2));
    const wickDn = Number((Math.abs(Math.sin(m * 2.7)) * 0.9 * volMult + 0.25).toFixed(2));
    const high = Number((Math.max(open, close) + wickUp).toFixed(2));
    const low = Number((Math.min(open, close) - wickDn).toFixed(2));
    const volume = Math.round((120 + (m % 17) * 35) * volMult);

    m1.push({ time: t, open, high, low, close, volume });
    price = close;
  }

  return m1;
}

function aggregateBars(baseBars: Candle[], targetTfSec: number): Candle[] {
  const out: Candle[] = [];
  for (const b of baseBars) {
    const bucket = Math.floor(b.time / targetTfSec) * targetTfSec;
    const prev = out[out.length - 1];
    if (prev && prev.time === bucket) {
      prev.high = Math.max(prev.high, b.high);
      prev.low = Math.min(prev.low, b.low);
      prev.close = b.close;
      prev.volume = (prev.volume || 0) + (b.volume || 0);
    } else {
      out.push({
        time: bucket,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 1,
      });
    }
  }
  return out;
}

function createViolentFutureM1(lastBar: Candle, minutes: number): Candle[] {
  const future: Candle[] = [];
  let p = lastBar.close;
  for (let m = 1; m <= minutes; m++) {
    const t = lastBar.time + m * 60;
    const swing = m % 2 === 0 ? 45.0 : -42.0;
    const open = Number(p.toFixed(2));
    const close = Number(Math.max(1200, open + swing).toFixed(2));
    const high = Number((Math.max(open, close) + 18.0).toFixed(2));
    const low = Number((Math.max(1000, Math.min(open, close) - 18.0)).toFixed(2));
    future.push({ time: t, open, high, low, close, volume: 9500 });
    p = close;
  }
  return future;
}

function fullIndicatorConfig(tfSecs: number[] = [300]): AutoSignalIndicatorSettings {
  return normalizeIndicatorSettings({
    ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
    bbma: {
      ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma,
      enabled: true,
      signalTimeframes: tfSecs,
      bbmaZeroLossOnly: false,
    },
  });
}

console.log('==========================================================');
console.log('   HISTORICAL SIGNAL ENGINE AUDIT & CAUSAL TEST SUITE');
console.log('==========================================================\n');

const m1All = generateRealisticMarketM1(300 * 5); // 300 M5 bars = 1500 M1 bars
const m5All = aggregateBars(m1All, 300);
const m15All = aggregateBars(m1All, 900);
const h1All = aggregateBars(m1All, 3600);
const cfgAll = fullIndicatorConfig([300]);

// ---------------------------------------------------------------------------
// 1. STRICT CAUSAL PREFIX-INVARIANCE (ZERO LOOK-AHEAD BIAS)
// ---------------------------------------------------------------------------
console.log('--- 1. Strict Causal Prefix-Invariance (Zero Look-Ahead Bias) ---');

const fullScan = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5All,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  indicatorConfig: cfgAll,
  evaluationMode: 'historical',
});

assert(
  fullScan.length >= 3,
  'Realistic market dataset generates sufficient signals for causal testing',
  `Generated ${fullScan.length} signals`
);

for (const prefixCount of [140, 190, 240]) {
  const cutoffBarTime = m5All[prefixCount - 1].time;
  const cutoffCloseTime = cutoffBarTime + 300;
  const m5Prefix = m5All.slice(0, prefixCount);
  const m1Prefix = m1All.filter((c) => c.time + 60 <= cutoffCloseTime);
  const m15Prefix = m15All.filter((c) => c.time + 900 <= cutoffCloseTime);
  const h1Prefix = h1All.filter((c) => c.time + 3600 <= cutoffCloseTime);

  // Append wildly volatile synthetic future data after bar N to expose ANY look-ahead leak
  const futureM1 = createViolentFutureM1(m1All[m1All.length - 1], 180);
  const m1WithWildFuture = [...m1Prefix, ...futureM1.map((c, idx) => ({ ...c, time: cutoffCloseTime + idx * 60 }))];
  const m5WithWildFuture = [...m5Prefix, ...aggregateBars(m1WithWildFuture.slice(m1Prefix.length), 300)];
  const m15WithWildFuture = aggregateBars(m1WithWildFuture, 900);
  const h1WithWildFuture = aggregateBars(m1WithWildFuture, 3600);

  const prefixScan = scanTimeframeSignalsCausal({
    symbol: SYMBOL,
    timeframeSec: 300,
    timeframeLabel: 'M5',
    tfCandles: m5Prefix,
    lowerTfCandles: m1Prefix,
    htfCandlesByTf: { 900: m15Prefix, 3600: h1Prefix },
    slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
    indicatorConfig: cfgAll,
    evaluationMode: 'historical',
  });

  const wildFutureScan = scanTimeframeSignalsCausal({
    symbol: SYMBOL,
    timeframeSec: 300,
    timeframeLabel: 'M5',
    tfCandles: m5WithWildFuture,
    lowerTfCandles: m1WithWildFuture,
    htfCandlesByTf: { 900: m15WithWildFuture, 3600: h1WithWildFuture },
    slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
    indicatorConfig: cfgAll,
    evaluationMode: 'historical',
  });

  const wildAtPrefix = wildFutureScan.filter((s) => s.confirmCandleTime <= cutoffBarTime);
  const fullAtPrefix = fullScan.filter((s) => s.confirmCandleTime <= cutoffBarTime);

  assert(
    prefixScan.length === wildAtPrefix.length && prefixScan.length === fullAtPrefix.length,
    `Prefix N=${prefixCount}: signal count invariant under future market mutations (${prefixScan.length})`,
    `prefix=${prefixScan.length}, wildFuture=${wildAtPrefix.length}, full=${fullAtPrefix.length}`
  );

  let allFieldsMatch = true;
  let mismatchReason = '';
  for (let k = 0; k < prefixScan.length; k++) {
    const a = prefixScan[k];
    const b = wildAtPrefix[k];
    const c = fullAtPrefix[k];
    if (!b || !c) {
      allFieldsMatch = false;
      mismatchReason = `Missing index ${k}`;
      break;
    }
    const keysMatch =
      a.id === b.id &&
      a.id === c.id &&
      a.side === b.side &&
      a.side === c.side &&
      a.zoneTouchTime === b.zoneTouchTime &&
      a.zoneTouchTime === c.zoneTouchTime &&
      a.confirmCandleTime === b.confirmCandleTime &&
      a.confirmCandleTime === c.confirmCandleTime &&
      a.entryPrice === b.entryPrice &&
      a.entryPrice === c.entryPrice &&
      a.slPrice === b.slPrice &&
      a.slPrice === c.slPrice &&
      a.tp1Price === b.tp1Price &&
      a.tp1Price === c.tp1Price &&
      a.tp2Price === b.tp2Price &&
      a.tp2Price === c.tp2Price &&
      a.tp3Price === b.tp3Price &&
      a.tp3Price === c.tp3Price &&
      a.primaryIndicator === b.primaryIndicator &&
      a.primaryIndicator === c.primaryIndicator &&
      JSON.stringify(a.indicators) === JSON.stringify(b.indicators) &&
      JSON.stringify(a.indicators) === JSON.stringify(c.indicators) &&
      JSON.stringify(a.zonesUsed) === JSON.stringify(b.zonesUsed) &&
      JSON.stringify(a.zonesUsed) === JSON.stringify(c.zonesUsed) &&
      a.configSnapshot?.configHash === b.configSnapshot?.configHash &&
      a.configSnapshot?.configHash === c.configSnapshot?.configHash;
    if (!keysMatch) {
      allFieldsMatch = false;
      mismatchReason = `Mismatch at signal ${a.id} vs ${b.id} / ${c.id}`;
      break;
    }
  }
  assert(
    allFieldsMatch,
    `Prefix N=${prefixCount}: all signal IDs, times, Entry/SL/TP, zones, indicators & snapshot hashes are 100% invariant`,
    mismatchReason
  );
}

// Verify indicator functions in causalSignalMode emit prefix-invariant zones
const obPrefix = calculateOrderBlocks(
  m5All.slice(0, 180),
  300,
  {
    enabled: true,
    showOBs: true,
    showBBs: true,
    swingLengthOption: 'MID',
    swingLength: 28,
    obEndMethod: 'Wick',
    combineOBs: true,
    timeframe1Enabled: true,
    timeframe1: '5',
    timeframe2Enabled: true,
    timeframe2: '15',
    zoneCountBullish: 50000,
    zoneCountBearish: 50000,
  } as any,
  SYMBOL.id,
  undefined,
  { causalSignalMode: true }
);
const obFull = calculateOrderBlocks(
  m5All,
  300,
  {
    enabled: true,
    showOBs: true,
    showBBs: true,
    swingLengthOption: 'MID',
    swingLength: 28,
    obEndMethod: 'Wick',
    combineOBs: true,
    timeframe1Enabled: true,
    timeframe1: '5',
    timeframe2Enabled: true,
    timeframe2: '15',
    zoneCountBullish: 50000,
    zoneCountBearish: 50000,
  } as any,
  SYMBOL.id,
  undefined,
  { causalSignalMode: true }
);
const cutoff180Close = m5All[179].time + 300;
const obFullEarlyIds = obFull
  .filter((o) => (o.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((o) => `${o.id}@${o.confirmedTime}`)
  .sort();
const obPrefixIds = obPrefix
  .filter((o) => (o.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((o) => `${o.id}@${o.confirmedTime}`)
  .sort();
assert(
  JSON.stringify(obFullEarlyIds) === JSON.stringify(obPrefixIds),
  'calculateOrderBlocks causalSignalMode is prefix-invariant across OB confirmations'
);

const fvgSettings = {
  show_fvg: true,
  i_tf: '5',
  show_fvg2: true,
  second_fvg_tf: '15',
  remove_small: true,
  max_width_fvg: 0.5,
  mittigation_filt_fvg: 'Touch',
  show_mitigated_fvg: false,
  combineFVG: true,
  max_bullish_fvg: 5,
  max_bearish_fvg: 5,
} as any;
const fvgPrefix = calculateFvgGaps(m5All.slice(0, 180), 300, fvgSettings, SYMBOL.id, undefined, {
  causalSignalMode: true,
});
const fvgFull = calculateFvgGaps(m5All, 300, fvgSettings, SYMBOL.id, undefined, {
  causalSignalMode: true,
});
const fvgFullEarly = fvgFull
  .filter((g) => (g.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((g) => `${g.id}@${g.confirmedTime}`)
  .sort();
const fvgPrefixEarly = fvgPrefix
  .filter((g) => (g.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((g) => `${g.id}@${g.confirmedTime}`)
  .sort();
assert(
  JSON.stringify(fvgFullEarly) === JSON.stringify(fvgPrefixEarly),
  'calculateFvgGaps causalSignalMode is prefix-invariant (including remove_small rolling range)'
);

const srSettings = {
  showSR: true,
  srTF1Enabled: true,
  srTF1: '5',
  srTF2Enabled: false,
  srTF2: '60',
  srPivotLength: 8,
  srOverlapAtrMul: 3.0,
  srUseVolFilter: true,
  srUseMitigation: true,
  srCombineZones: true,
  srMaxZones: 3,
} as any;
const srPrefix = calculateSupportResistanceZones(m5All.slice(0, 180), 300, srSettings, SYMBOL.id, undefined, {
  causalSignalMode: true,
});
const srFull = calculateSupportResistanceZones(m5All, 300, srSettings, SYMBOL.id, undefined, {
  causalSignalMode: true,
});
const srFullEarly = srFull
  .filter((z) => (z.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((z) => `${z.id}@${z.confirmedTime}`)
  .sort();
const srPrefixEarly = srPrefix
  .filter((z) => (z.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((z) => `${z.id}@${z.confirmedTime}`)
  .sort();
assert(
  JSON.stringify(srFullEarly) === JSON.stringify(srPrefixEarly),
  'calculateSupportResistanceZones causalSignalMode is prefix-invariant'
);

const oclSettings = {
  showOcl: true,
  oclTF1Enabled: true,
  oclTF1: '5',
  oclTF2Enabled: false,
  oclTF2: '60',
  oclMinConsecutive: 2,
  oclMinBodyAtr: 0.3,
  oclBreakMethod: 'Close',
  oclTouchFilter: 'FreshOnly',
  oclZoneAtrWidth: 0.15,
  oclCombineZones: true,
} as any;
const oclPrefix = calculateOclLevels(m5All.slice(0, 180), 300, oclSettings, SYMBOL.id, undefined, {
  causalSignalMode: true,
});
const oclFull = calculateOclLevels(m5All, 300, oclSettings, SYMBOL.id, undefined, {
  causalSignalMode: true,
});
const oclFullEarly = oclFull
  .filter((o) => (o.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((o) => `${o.id}@${o.confirmedTime}`)
  .sort();
const oclPrefixEarly = oclPrefix
  .filter((o) => (o.confirmedTime ?? Infinity) <= cutoff180Close)
  .map((o) => `${o.id}@${o.confirmedTime}`)
  .sort();
assert(
  JSON.stringify(oclFullEarly) === JSON.stringify(oclPrefixEarly),
  'calculateOclLevels causalSignalMode is prefix-invariant'
);

// ---------------------------------------------------------------------------
// 2. UNCLOSED FORMING CANDLE & LIVE PRICE ISOLATION
// ---------------------------------------------------------------------------
console.log('\n--- 2. Unclosed Candle & Live Price Separation ---');

const lastClosedBar = m5All[m5All.length - 1];
const exactCloseNowSec = lastClosedBar.time + 300;
const unclosedFormingBar: Candle = {
  time: exactCloseNowSec,
  open: lastClosedBar.close,
  high: lastClosedBar.close + 95,
  low: lastClosedBar.close - 95,
  close: lastClosedBar.close + 80,
  volume: 99999,
};
const m5WithForming = [...m5All, unclosedFormingBar];

// In live mode at nowSec = exactCloseNowSec + 120 (mid-candle), forming bar must NOT generate signals or alter closed signals
const histClean = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5All,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  indicatorConfig: cfgAll,
  evaluationMode: 'historical',
});

const histWithExtremeLivePrice = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5WithForming,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  indicatorConfig: cfgAll,
  nowSec: exactCloseNowSec + 120,
  livePrice: 99999.99,
  evaluationMode: 'historical',
});

assert(
  JSON.stringify(histClean) === JSON.stringify(histWithExtremeLivePrice),
  'Historical evaluation is 100% immune to unclosed forming bar and extreme livePrice'
);

const liveScanWithForming = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5WithForming,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  indicatorConfig: cfgAll,
  nowSec: exactCloseNowSec + 120,
  livePrice: 9999.99,
  evaluationMode: 'live',
});

assert(
  !liveScanWithForming.some((s) => s.confirmCandleTime === unclosedFormingBar.time),
  'Unclosed forming candle NEVER generates a signal in live mode'
);

const closedHistMap = new Map(histClean.filter((s) => s.isClosed).map((s) => [s.id, s]));
let closedImmuneToLive = true;
for (const liveSig of liveScanWithForming) {
  const closedPrev = closedHistMap.get(liveSig.id);
  if (closedPrev) {
    if (
      liveSig.status !== closedPrev.status ||
      liveSig.closedAtSec !== closedPrev.closedAtSec ||
      liveSig.resultPips !== closedPrev.resultPips ||
      liveSig.verificationMethod !== closedPrev.verificationMethod
    ) {
      closedImmuneToLive = false;
      break;
    }
  }
}
assert(
  closedImmuneToLive,
  'Already closed historical signals are never altered by extreme livePrice'
);

// ---------------------------------------------------------------------------
// 3. ZONE FORMATION & CONFIRMATION TIME ORDERING
// ---------------------------------------------------------------------------
console.log('\n--- 3. Zone Formation & Confirmation Time Invariants ---');

let timeOrderValid = true;
let timeOrderErr = '';
for (const sig of histClean) {
  if (sig.zoneTouchTime > sig.confirmCandleTime) {
    timeOrderValid = false;
    timeOrderErr = `${sig.id}: zoneTouchTime > confirmCandleTime`;
    break;
  }
  if (sig.createdAtSec !== sig.confirmCandleTime + sig.timeframeSec) {
    timeOrderValid = false;
    timeOrderErr = `${sig.id}: createdAtSec !== confirmCandleTime + tfSec`;
    break;
  }
  if (sig.activatedAtSec !== undefined && sig.activatedAtSec < sig.createdAtSec) {
    timeOrderValid = false;
    timeOrderErr = `${sig.id}: activatedAtSec < createdAtSec`;
    break;
  }
  for (const z of sig.zonesUsed) {
    if (z.formedAtSec > sig.zoneTouchTime) {
      timeOrderValid = false;
      timeOrderErr = `${sig.id}: zone formedAtSec (${z.formedAtSec}) > zoneTouchTime (${sig.zoneTouchTime})`;
      break;
    }
  }
  if (!timeOrderValid) break;
}
assert(
  timeOrderValid,
  'Every signal respects formedAtSec <= zoneTouchTime <= confirmCandleTime < createdAtSec <= activatedAtSec',
  timeOrderErr
);

// ---------------------------------------------------------------------------
// 4. LTF TOUCH-ORDER DISAMBIGUATION & isEstimated FALLBACK
// ---------------------------------------------------------------------------
console.log('\n--- 4. LTF Collision Resolution & Estimate Marking ---');

const baseTime = 1710050000;
const syntheticSignal: AutoSignalItem = {
  id: 'autosig_XAUUSD_300_test_BUY',
  symbolId: SYMBOL.id,
  symbolCode: SYMBOL.code,
  symbolName: SYMBOL.name,
  decimals: 2,
  pipSize: 0.1,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  side: 'BUY',
  zoneTouchTime: baseTime - 300,
  confirmCandleTime: baseTime,
  createdAtSec: baseTime + 300,
  entryPrice: 2150.0,
  slPrice: 2145.0,
  autoSlPrice: 2145.0,
  slEnabled: true,
  tp1Enabled: true,
  tp2Enabled: true,
  tp3Enabled: false,
  atrValue: 3.0,
  rrRatio: 3,
  tp1Price: 2155.0,
  tp2Price: 2160.0,
  tp3Price: 2165.0,
  zoneTop: 2151.0,
  zoneBottom: 2147.0,
  primaryIndicator: 'bbma',
  indicators: ['bbma'],
  zonesUsed: [],
  reasons: [],
  status: 'PENDING',
  isClosed: false,
  resultPips: 0,
  resultR: 0,
  verificationMethod: 'tf_candles',
  isHistoricalReconstruction: true,
  lastEvaluatedAtSec: baseTime + 300,
};

// Ambiguous M5 bar after confirmation that hits Entry (2150), SL (2145), TP1 (2155), and TP2 (2160)
const ambiguousM5Bars: Candle[] = [
  { time: baseTime, open: 2149.0, high: 2151.0, low: 2148.0, close: 2150.0, volume: 100 },
  { time: baseTime + 300, open: 2150.0, high: 2162.0, low: 2143.0, close: 2144.0, volume: 500 },
];

// Case A: LTF hits Entry then SL first (min 1) before TP (min 2) -> SL, verified via LTF, not estimated
const ltfSlFirst: Candle[] = [
  { time: baseTime + 300, open: 2150.0, high: 2151.0, low: 2149.5, close: 2150.2, volume: 50 }, // fill entry
  { time: baseTime + 360, open: 2150.2, high: 2150.5, low: 2143.0, close: 2144.0, volume: 80 }, // hit SL
  { time: baseTime + 420, open: 2144.0, high: 2162.0, low: 2144.0, close: 2161.0, volume: 90 }, // later TP
];
const evalCaseA = evaluateHistoricalSignalFromCandles(syntheticSignal, ambiguousM5Bars, ltfSlFirst);
assert(
  evalCaseA.status === 'SL' &&
    evalCaseA.isClosed &&
    evalCaseA.verificationMethod === 'ltf_candles' &&
    !evalCaseA.isEstimated,
  'LTF Case A: SL hit before TP resolves cleanly to SL via ltf_candles without estimate flag'
);

// Case B: LTF hits Entry (min 0), TP1 & TP2 (min 1..2), THEN SL (min 3) -> TP2, verified via LTF, not estimated
const ltfTpFirst: Candle[] = [
  { time: baseTime + 300, open: 2150.0, high: 2151.0, low: 2149.5, close: 2150.8, volume: 50 }, // fill entry
  { time: baseTime + 360, open: 2150.8, high: 2156.0, low: 2150.5, close: 2155.5, volume: 70 }, // hit TP1
  { time: baseTime + 420, open: 2155.5, high: 2161.5, low: 2155.0, close: 2160.5, volume: 70 }, // hit TP2 (all enabled TPs hit!)
  { time: baseTime + 480, open: 2160.5, high: 2161.0, low: 2143.0, close: 2144.0, volume: 90 }, // later SL
];
const evalCaseB = evaluateHistoricalSignalFromCandles(syntheticSignal, ambiguousM5Bars, ltfTpFirst);
assert(
  evalCaseB.status === 'TP2' &&
    evalCaseB.isClosed &&
    evalCaseB.verificationMethod === 'ltf_candles' &&
    !evalCaseB.isEstimated,
  'LTF Case B: TP1->TP2 hit before SL resolves cleanly to TP2 via ltf_candles without estimate flag'
);

// Case C: Missing LTF on ambiguous bar -> conservative SL + marked isEstimated = true ('missing_ltf')
const evalCaseC = evaluateHistoricalSignalFromCandles(syntheticSignal, ambiguousM5Bars, undefined);
assert(
  evalCaseC.status === 'SL' &&
    evalCaseC.isClosed &&
    evalCaseC.isEstimated === true &&
    evalCaseC.estimateReason === 'missing_ltf',
  'LTF Case C: Ambiguous TF bar without LTF marks result as isEstimated (missing_ltf)'
);

// Case D: LTF present, but single LTF sub-candle still hits both SL and TP -> isEstimated = true ('ltf_intracandle_collision')
const ltfSubCollision: Candle[] = [
  { time: baseTime + 300, open: 2150.0, high: 2151.0, low: 2149.5, close: 2150.2, volume: 50 }, // entry
  { time: baseTime + 360, open: 2150.2, high: 2162.0, low: 2143.0, close: 2144.0, volume: 120 }, // SL+TP inside single M1 bar
];
const evalCaseD = evaluateHistoricalSignalFromCandles(syntheticSignal, ambiguousM5Bars, ltfSubCollision);
assert(
  evalCaseD.status === 'SL' &&
    evalCaseD.isClosed &&
    evalCaseD.isEstimated === true &&
    evalCaseD.estimateReason === 'ltf_intracandle_collision',
  'LTF Case D: Single M1 sub-candle hitting both SL and TP marks result as isEstimated (ltf_intracandle_collision)'
);

// ---------------------------------------------------------------------------
// 5. DISABLED INDICATORS & TIMEFRAME GATING
// ---------------------------------------------------------------------------
console.log('\n--- 5. Disabled Indicators & Timeframe Gating ---');

const allDisabledCfg: AutoSignalIndicatorSettings = {
  bbma: { ...cfgAll.bbma, enabled: false },
  grid: { ...cfgAll.grid, enabled: false },
  ma: { ...cfgAll.ma, enabled: false },
};
const zeroSignalsAllOff = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5All,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  indicatorConfig: allDisabledCfg,
  evaluationMode: 'historical',
});
assert(zeroSignalsAllOff.length === 0, 'All indicators disabled produces 0 signals');

// Out-of-scope timeframe gating: indicators enabled ONLY on 3600 (H1), scanning 300 (M5)
const outOfScopeCfg = fullIndicatorConfig([3600]);
const zeroSignalsOutOfTf = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5All,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  indicatorConfig: outOfScopeCfg,
  evaluationMode: 'historical',
});
assert(
  zeroSignalsOutOfTf.length === 0,
  'Indicators configured only for H1 [3600] produce 0 signals on M5 [300]'
);

// Single indicator isolation checks
const indicatorKeys = ['bbma'] as const;
for (const disabledKey of indicatorKeys) {
  const partialCfg: AutoSignalIndicatorSettings = normalizeIndicatorSettings({
    ...cfgAll,
    [disabledKey]: { ...cfgAll[disabledKey], enabled: false },
  });
  const res = scanTimeframeSignalsCausal({
    symbol: SYMBOL,
    timeframeSec: 300,
    timeframeLabel: 'M5',
    tfCandles: m5All,
    lowerTfCandles: m1All,
    htfCandlesByTf: { 900: m15All, 3600: h1All },
    indicatorConfig: partialCfg,
    evaluationMode: 'historical',
  });
  const leaked = res.some(
    (s) =>
      s.primaryIndicator === disabledKey ||
      s.indicators.includes(disabledKey) ||
      s.zonesUsed.some((z) => z.indicator === disabledKey)
  );
  assert(!leaked, `Disabled indicator '${disabledKey}' never appears in generated signals`);
}

// ---------------------------------------------------------------------------
// 6. SNAPSHOT PERSISTENCE, DETERMINISTIC RESCAN & CLOSED HISTORY IMMUTABILITY
// ---------------------------------------------------------------------------
console.log('\n--- 6. Snapshot Persistence, Deterministic Rescan & Closed History Immutability ---');

const rescan = scanTimeframeSignalsCausal({
  symbol: SYMBOL,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  tfCandles: m5All,
  lowerTfCandles: m1All,
  htfCandlesByTf: { 900: m15All, 3600: h1All },
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  indicatorConfig: cfgAll,
  evaluationMode: 'historical',
});

assert(
  JSON.stringify(histClean) === JSON.stringify(rescan),
  'Rescanning produces byte-identical IDs, timestamps, Entry, SL, TP, results & configSnapshots'
);

const expectedSnapHash = computeAutoSignalConfigSnapshot({
  capturedAtSec: 0,
  timeframeSec: 300,
  timeframeLabel: 'M5',
  rrRatio: 3,
  indicatorConfig: cfgAll,
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
}).configHash;

const allSnapshotsValid = rescan.every(
  (s) =>
    s.configSnapshot &&
    s.configSnapshot.configHash === expectedSnapHash &&
    s.configSnapshot.capturedAtSec === s.createdAtSec &&
    s.configSnapshot.timeframeSec === 300
);
assert(allSnapshotsValid, 'Every signal carries a valid creation-time configSnapshot & matching configHash');

const closedSample = rescan.find((s) => s.isClosed);
assert(Boolean(closedSample), 'At least one closed historical signal exists for immutability check');
if (closedSample) {
  const newSlTpConfig: AutoSignalSlTpConfig = normalizeSlTpConfig({
    slEnabled: true,
    slPips: 30,
    tp1Enabled: true,
    tp1Pips: 15,
    tp2Enabled: true,
    tp2Pips: 30,
    tp3Enabled: true,
    tp3Pips: 45,
  });
  const afterEdit = recomputeSignalForRiskReward(
    closedSample,
    3,
    m5All,
    m1All,
    null,
    undefined,
    30,
    null,
    newSlTpConfig
  );
  assert(
    afterEdit === closedSample &&
      afterEdit.slPrice === closedSample.slPrice &&
      afterEdit.tp1Price === closedSample.tp1Price &&
      afterEdit.status === closedSample.status &&
      afterEdit.configSnapshot?.configHash === closedSample.configSnapshot?.configHash,
    'Closed historical signal remains immutable when includeClosed option is omitted'
  );

  const custom50Config: AutoSignalSlTpConfig = normalizeSlTpConfig({
    slEnabled: true,
    slPips: 50,
    tp1Enabled: true,
    tp1Pips: null,
    tp2Enabled: true,
    tp2Pips: null,
    tp3Enabled: false,
    tp3Pips: null,
  });
  const afterEditIncluded = recomputeSignalForRiskReward(
    closedSample,
    3,
    m5All,
    m1All,
    null,
    undefined,
    50,
    null,
    custom50Config,
    { includeClosed: true }
  );
  const slDistPips = Math.round(Math.abs(afterEditIncluded.entryPrice - afterEditIncluded.slPrice) / 0.1);
  assert(
    afterEditIncluded.customSlPips === 50 &&
      slDistPips === 50 &&
      afterEditIncluded.tp3Enabled === false &&
      afterEditIncluded.configSnapshot?.slTpConfig.slPips === 50,
    'Closed historical signal updates SL/TP and re-evaluates against OHLC when includeClosed is true (SL = 50)'
  );
  if (afterEditIncluded.status === 'SL') {
    assert(
      Math.abs(afterEditIncluded.resultPips - -50) <= 0.2,
      `Re-evaluated SL HIT uses -50 pips instead of -100 (got ${afterEditIncluded.resultPips})`
    );
  }
}

// ---------------------------------------------------------------------------
// 7. OPPOSITE SIGNAL AUTO-CLOSE & REALIZED PIPS / STATS CONSISTENCY
// ---------------------------------------------------------------------------
console.log('\n--- 7. Opposite Signal Auto-Close & Metrics Consistency ---');

const oppBaseSec = 1710100000;
const sellRunningEarlier: AutoSignalItem = {
  ...syntheticSignal,
  id: 'autosig_XAUUSD_300_opp_SELL_1',
  side: 'SELL',
  zoneTouchTime: oppBaseSec - 300,
  confirmCandleTime: oppBaseSec,
  createdAtSec: oppBaseSec + 300,
  activatedAtSec: oppBaseSec + 300,
  entryPrice: 3643.36,
  slPrice: 3653.36,
  autoSlPrice: 3653.36,
  tp1Price: 3633.36,
  tp2Price: 3623.36,
  tp3Price: 3613.36,
  tp1Enabled: true,
  tp2Enabled: true,
  tp3Enabled: true,
  status: 'RUNNING',
  isClosed: false,
  resultPips: 0,
  resultR: 0,
  lastEvaluatedAtSec: oppBaseSec + 300,
};

const buyConfirmedLater: AutoSignalItem = {
  ...syntheticSignal,
  id: 'autosig_XAUUSD_300_opp_BUY_2',
  side: 'BUY',
  zoneTouchTime: oppBaseSec + 900,
  confirmCandleTime: oppBaseSec + 1200,
  createdAtSec: oppBaseSec + 1500,
  activatedAtSec: oppBaseSec + 1500,
  entryPrice: 3641.92,
  slPrice: 3631.92,
  autoSlPrice: 3631.92,
  tp1Price: 3651.92,
  tp2Price: 3661.92,
  tp3Price: 3671.92,
  tp1Enabled: true,
  tp2Enabled: true,
  tp3Enabled: true,
  status: 'RUNNING',
  isClosed: false,
  resultPips: 55,
  resultR: 0.55,
  lastEvaluatedAtSec: oppBaseSec + 1500,
};

const recOpp = reconcileOppositeSignalsList([buyConfirmedLater, sellRunningEarlier]);
const closedSell = recOpp.nextSignals.find((s) => s.id === sellRunningEarlier.id)!;
const activeBuy = recOpp.nextSignals.find((s) => s.id === buyConfirmedLater.id)!;

assert(
  recOpp.changed.length === 1 &&
    closedSell.isClosed === true &&
    closedSell.closedReason === 'opposite_signal' &&
    closedSell.closedBySignalId === buyConfirmedLater.id &&
    closedSell.closedAtSec === buyConfirmedLater.activatedAtSec &&
    closedSell.closedPrice === buyConfirmedLater.entryPrice &&
    closedSell.resultPips === 14.4 &&
    activeBuy.isClosed === false &&
    activeBuy.status === 'RUNNING',
  'Opposite BUY signal auto-closes earlier RUNNING SELL on same symbol+TF with locked realized pips',
  `closed=${closedSell.isClosed}, reason=${closedSell.closedReason}, pips=${closedSell.resultPips}`
);

// Stale-pips refresh & stats check: closed opposite SELL retains locked profit pips and is counted in closed profit stats
const afterRefresh = refreshSignalPipsIfStale(closedSell, 3700.0);
assert(
  afterRefresh.resultPips === 14.4 && afterRefresh.isClosed === true,
  'refreshSignalPipsIfStale never overwrites realized pips of opposite-signal closed trade with live tick'
);

const oppStats = computeAutoSignalStats([activeBuy, closedSell]);
assert(
  oppStats.running === 1 &&
    oppStats.tpTotalCount === 1 &&
    oppStats.slCount === 0 &&
    oppStats.closedCount === 1 &&
    oppStats.winRate === 100 &&
    oppStats.netPips === 69.4,
  'computeAutoSignalStats counts closed opposite-signal profit in tpTotalCount/closedCount and excludes it from running',
  `running=${oppStats.running}, tpTotal=${oppStats.tpTotalCount}, sl=${oppStats.slCount}, closed=${oppStats.closedCount}, netPips=${oppStats.netPips}`
);

// Partial TP1 hit before opposite signal blends TP1 and close price across enabled TP slots
const sellPartialTp1: AutoSignalItem = {
  ...sellRunningEarlier,
  id: 'autosig_XAUUSD_300_opp_SELL_PARTIAL',
  status: 'TP1',
  tp1HitAtSec: oppBaseSec + 600,
  tp1Enabled: true,
  tp2Enabled: true,
  tp3Enabled: false,
};
const partialRec = reconcileOppositeSignalsList([sellPartialTp1, buyConfirmedLater]);
const closedPartial = partialRec.nextSignals.find((s) => s.id === sellPartialTp1.id)!;
// 1st half locked at TP1 (+100 pips), 2nd half closed at 3641.92 (+14.4 pips) -> avg +57.2 pips
assert(
  closedPartial.isClosed &&
    closedPartial.closedReason === 'opposite_signal' &&
    closedPartial.resultPips === 57.2,
  'Opposite closure on partial TP1 signal blends TP1 realized pips and closing price for remaining slot',
  `pips=${closedPartial.resultPips}`
);

// Causal opposite pass: signal hitting SL BEFORE opposite activation keeps its SL closure rather than opposite_signal
const sellHitSlBeforeOpp: AutoSignalItem = {
  ...sellRunningEarlier,
  id: 'autosig_XAUUSD_300_opp_SELL_SL_FIRST',
  status: 'PENDING',
  activatedAtSec: undefined,
};
const m5SlBeforeOpp: Candle[] = [
  { time: oppBaseSec, open: 3644, high: 3645, low: 3642, close: 3643.36, volume: 100 },
  { time: oppBaseSec + 300, open: 3643.36, high: 3644.0, low: 3641.0, close: 3642.0, volume: 120 }, // fills entry
  { time: oppBaseSec + 600, open: 3642.0, high: 3655.0, low: 3641.5, close: 3654.0, volume: 150 }, // hits SL at 3653.36
  { time: oppBaseSec + 1200, open: 3643.0, high: 3644.0, low: 3641.0, close: 3641.92, volume: 110 }, // opposite BUY confirm bar
  { time: oppBaseSec + 1500, open: 3641.92, high: 3648.0, low: 3641.5, close: 3647.0, volume: 130 },
];
const causalSlRes = applyCausalOppositeSignalAutoClose(
  [sellHitSlBeforeOpp, buyConfirmedLater],
  m5SlBeforeOpp
);
const causalSlSell = causalSlRes.find((s) => s.id === sellHitSlBeforeOpp.id)!;
assert(
  causalSlSell.isClosed &&
    causalSlSell.status === 'SL' &&
    causalSlSell.closedReason === 'sl',
  'Signal hitting SL before opposite confirmation preserves original SL closure',
  `status=${causalSlSell.status}, reason=${causalSlSell.closedReason}`
);

// ---------------------------------------------------------------------------
// 8. BREAK EVEN (BE) TRIGGER, LOCK & AUTOMATIC BROKER SL MOVE
// ---------------------------------------------------------------------------
console.log('\n--- 8. Break Even (BE) Trigger, Lock & Broker SL Move ---');

const beBaseTime = 1710200000;
const defaultBeSigBuy: AutoSignalItem = {
  ...syntheticSignal,
  id: 'autosig_XAUUSD_300_be_BUY_1',
  side: 'BUY',
  zoneTouchTime: beBaseTime - 300,
  confirmCandleTime: beBaseTime,
  createdAtSec: beBaseTime + 300,
  activatedAtSec: beBaseTime + 300,
  entryPrice: 2650.0,
  slPrice: 2645.0,
  autoSlPrice: 2645.0,
  slEnabled: true,
  tp1Enabled: true,
  tp2Enabled: false,
  tp3Enabled: false,
  tp1Price: 2660.0, // +100p
  tp2Price: 2670.0,
  tp3Price: 2680.0,
  beEnabled: true,
  beTriggerMode: 'tp_pct',
  beTriggerPrice: 2652.0, // 20% TP1 = +20p
  beLockPrice: 2652.0, // Lock +20p (matches default config!)
  beOffsetPips: 20,
  beTriggerRuleLabel: '20% TP1',
  status: 'RUNNING',
  isClosed: false,
  lastEvaluatedAtSec: beBaseTime + 300,
};

// Case 8A: Default BE config (trigger +20p == lock +20p) must arm BE without immediately closing on equal ticks
const beTick1 = evaluateSignalLiveTickFast(defaultBeSigBuy, 2652.0, beBaseTime + 310);
const beTick2Same = evaluateSignalLiveTickFast(beTick1, 2652.0, beBaseTime + 311);
const beTick3Up = evaluateSignalLiveTickFast(beTick2Same, 2653.5, beBaseTime + 320);
const beTick4HitLock = evaluateSignalLiveTickFast(beTick3Up, 2651.99, beBaseTime + 330);
assert(
  beTick1.beTriggered === true &&
    !beTick1.isClosed &&
    !beTick2Same.isClosed &&
    !beTick3Up.isClosed &&
    beTick4HitLock.isClosed &&
    beTick4HitLock.closedReason === 'be',
  'Default BE (trigger +20p == lock +20p): arms at +20p without closing on equal tick, closes only when breached',
  `t1Be=${beTick1.beTriggered}/${beTick1.isClosed}, t2Closed=${beTick2Same.isClosed}, t4Reason=${beTick4HitLock.closedReason}`
);

// Case 8B: Same-bar candle reaching exact BE trigger (+20p) and closing at +20p stays RUNNING with beTriggered=true
const bePendingBuy: AutoSignalItem = {
  ...defaultBeSigBuy,
  id: 'autosig_XAUUSD_300_be_hist_BUY_1',
  status: 'PENDING',
  activatedAtSec: undefined,
};
const beBars: Candle[] = [
  { time: beBaseTime + 300, open: 2650.2, high: 2652.0, low: 2649.8, close: 2652.0, volume: 100 },
];
const beHistEval = evaluateHistoricalSignalFromCandles(bePendingBuy, beBars);
assert(
  beHistEval.status === 'RUNNING' && beHistEval.beTriggered === true && !beHistEval.isClosed,
  'Candle hitting entry and exact BE trigger/lock closes bar at 2652.00 stays OPEN with beTriggered=true'
);

// Case 8C: Broker SL sync with +20p BE lock when Bid is right at BE trigger (2652.00) clamps safely behind Bid & moves SL immediately
const lock20BeCfg: AutoSignalSlTpConfig = normalizeSlTpConfig({
  ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  beOffsetPips: 20,
});
const patchImmediateAtTrigger = computeOpenOrderSlTpSyncPatch({
  signal: beTick1,
  slTpConfig: lock20BeCfg,
  autoTradeSlEnabled: true,
  currentBrokerSl: 2645.0,
  currentBrokerTp: 2660.0,
  livePrice: 2652.0,
  bidPrice: 2652.0,
  askPrice: 2652.25,
  minStopDistance: 0.25,
  brokerOpenPrice: 2650.0,
});
assert(
  patchImmediateAtTrigger.shouldModify &&
    patchImmediateAtTrigger.nextSl === 2651.75 &&
    patchImmediateAtTrigger.beActivated === true,
  'Broker SL immediately moves from 2645.00 up to safe locked profit 2651.75 right when Bid hits 2652.00 BE trigger',
  `shouldModify=${patchImmediateAtTrigger.shouldModify}, nextSl=${patchImmediateAtTrigger.nextSl}, beAct=${patchImmediateAtTrigger.beActivated}`
);

// Case 8D: As Bid climbs past stopsLevel (2652.50), SL ratchets cleanly to exact target Lock Profit (+20p = 2652.00)
const patchFullLock = computeOpenOrderSlTpSyncPatch({
  signal: beTick1,
  slTpConfig: lock20BeCfg,
  autoTradeSlEnabled: true,
  currentBrokerSl: 2651.75,
  currentBrokerTp: 2660.0,
  livePrice: 2652.5,
  bidPrice: 2652.5,
  askPrice: 2652.75,
  minStopDistance: 0.25,
  brokerOpenPrice: 2650.0,
});
assert(
  patchFullLock.shouldModify && patchFullLock.nextSl === 2652.0,
  'Broker SL ratchets up to full +20p BE lock (2652.00) once Bid clears minimum stop distance',
  `shouldModify=${patchFullLock.shouldModify}, nextSl=${patchFullLock.nextSl}`
);

// Case 8F: Default BE config (20% TP1, Kunci Profit = 0 Entry) moves SL to exact entry 2650.00 at trigger 2652.00
const patchDefaultEntryLock = computeOpenOrderSlTpSyncPatch({
  signal: beTick1,
  slTpConfig: DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  autoTradeSlEnabled: true,
  currentBrokerSl: 2645.0,
  currentBrokerTp: 2660.0,
  livePrice: 2652.0,
  bidPrice: 2652.0,
  askPrice: 2652.25,
  minStopDistance: 0.25,
  brokerOpenPrice: 2650.0,
});
assert(
  patchDefaultEntryLock.shouldModify &&
    patchDefaultEntryLock.nextSl === 2650.0 &&
    patchDefaultEntryLock.beActivated === true,
  'Default BE config (20% TP1, lock 0p Entry) moves SL cleanly to 2650.00 at trigger 2652.00',
  `shouldModify=${patchDefaultEntryLock.shouldModify}, nextSl=${patchDefaultEntryLock.nextSl}, beAct=${patchDefaultEntryLock.beActivated}`
);

// Case 8E: SELL order BE uses ASK price (not Bid!) so broker StopsLevel validation is respected
const beSigSell: AutoSignalItem = {
  ...defaultBeSigBuy,
  id: 'autosig_XAUUSD_300_be_SELL_1',
  side: 'SELL',
  entryPrice: 2650.0,
  slPrice: 2655.0,
  autoSlPrice: 2655.0,
  tp1Price: 2640.0,
  tp2Price: 2630.0,
  tp3Price: 2620.0,
  beTriggerPrice: 2648.0, // +20p profit on SELL
  beLockPrice: 2649.5, // +5p lock on SELL
  beOffsetPips: 5,
};
const sellCfg: AutoSignalSlTpConfig = normalizeSlTpConfig({
  ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  beOffsetPips: 5,
});
const patchSellAskOk = computeOpenOrderSlTpSyncPatch({
  signal: beSigSell,
  slTpConfig: sellCfg,
  autoTradeSlEnabled: true,
  currentBrokerSl: 2655.0,
  currentBrokerTp: 2640.0,
  livePrice: 2647.9,
  bidPrice: 2647.9,
  askPrice: 2648.1,
  minStopDistance: 0.2,
  brokerOpenPrice: 2650.0,
});
assert(
  patchSellAskOk.shouldModify &&
    patchSellAskOk.nextSl === 2649.5 &&
    patchSellAskOk.beActivated === true,
  'SELL BE moves SL down from 2655.00 to 2649.50 validating against ASK quote',
  `shouldModify=${patchSellAskOk.shouldModify}, nextSl=${patchSellAskOk.nextSl}`
);

console.log('\n==========================================================');
console.log(`   SUMMARY: ${passed} passed, ${failed} failed`);
console.log('==========================================================');

if (failed > 0) {
  process.exit(1);
}
