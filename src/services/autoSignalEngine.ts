import {
  AutoSignalBeTriggerMode,
  AutoSignalBotExecutionRules,
  AutoSignalConfigSnapshot,
  AutoSignalGridConfig,
  AutoSignalGridLevelSnapshot,
  AutoSignalGridSnapshot,
  AutoSignalIndicatorKey,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalMaConfig,
  AutoSignalMaLineConfig,
  AutoSignalMaRuleConfig,
  AutoSignalMaRuleOperator,
  AutoSignalMaSnapshot,
  AutoSignalMaSnapshotLine,
  AutoSignalMaTriggerMode,
  AutoSignalRiskReward,
  AutoSignalSlTpConfig,
  AutoSignalStats,
  AutoSignalStatus,
  AutoSignalZoneSummary,
  Candle,
  DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO,
  DEFAULT_SMC_MTF_SETTINGS,
  EconomicEvent,
  GridDirectionMode,
  GridRangeMode,
  GridSpacingMode,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  MovingAverageSource,
  MovingAverageType,
  SmcMtfSettings,
} from '../types';
import {
  calculateBbmaEngine,
  computeAtr,
  findFirstCandleIndexAtOrAfter,
  getCandlesForTimeframe,
  parseTimeframeToSeconds,
  registerHtfCacheForMap,
} from './smcMtfEngine';
import { computeMovingAverageValues, MOVING_AVERAGE_TYPES } from './movingAverageEngine';
import { getSymbolPipInfo } from '../utils/formatters';
import { getTimeframeBucket } from '../utils/cache';
import {
  evaluateInstitutionalEntryGuard,
  evaluateInstitutionalHmrGuard,
  evaluateInstitutionalNewsFilter,
  resolveSymbolInfoForGuard,
} from './institutionalRobotGuard';

const CAUSAL_ZONE_CACHE_LIMIT = 512;
const causalZoneCache = new Map<string, any>();

function getCausalZoneCache<T>(key: string): T | undefined {
  const hit = causalZoneCache.get(key);
  if (hit === undefined) return undefined;
  causalZoneCache.delete(key);
  causalZoneCache.set(key, hit);
  return hit as T;
}

function setCausalZoneCache<T>(key: string, value: T): T {
  if (causalZoneCache.has(key)) {
    causalZoneCache.delete(key);
  } else {
    while (causalZoneCache.size >= CAUSAL_ZONE_CACHE_LIMIT) {
      const oldest = causalZoneCache.keys().next().value;
      if (!oldest) break;
      causalZoneCache.delete(oldest);
    }
  }
  causalZoneCache.set(key, value);
  return value;
}

function buildCandleSliceSig(candles: Candle[]): string {
  const len = candles.length;
  if (len === 0) return '0';
  const first = candles[0];
  const mid = candles[len >> 1];
  const last = candles[len - 1];
  return `${len}:${first.time}:${mid.time}:${mid.close}:${last.time}:${last.close}:${last.high}:${last.low}`;
}

export interface SignalScanSymbolMeta {
  id: string;
  code: string;
  name: string;
  decimals: number;
  pipSize?: number;
}

export interface ScanTimeframeInput {
  symbol: SignalScanSymbolMeta;
  timeframeSec: number;
  timeframeLabel: string;
  tfCandles: Candle[];
  lowerTfCandles?: Candle[];
  htfCandlesByTf?: Record<number, Candle[]>;
  /** Optional MA-only MTF candle caches so MA line timeframes never alter BBMA HTF filtering */
  maHtfCandlesByTf?: Record<number, Candle[]>;
  rrRatio?: AutoSignalRiskReward;
  slTpConfig?: AutoSignalSlTpConfig;
  indicatorConfig?: AutoSignalIndicatorSettings | null;
  slPips?: number | null;
  tpPips?: number | null;
  nowSec?: number;
  livePrice?: number | null;
  /** 'historical' = strict closed-candle reconstruction ignoring livePrice/wall-clock; 'live' = historical + open live tick update */
  evaluationMode?: 'historical' | 'live';
  /** Bypass per-strategy symbolId filtering (e.g. explicit single-symbol backtest override) */
  ignoreStrategySymbolFilter?: boolean;
  /** Global fallback execution/protection rules if a strategy has no override */
  botExecutionRules?: Partial<AutoSignalBotExecutionRules> | null;
  /** Economic calendar events for News & HMR protection filtering */
  economicEvents?: EconomicEvent[];
  /** Existing persisted signal IDs so live-only spread/HMR spikes never wipe already-created signals */
  existingSignalIds?: string[];
  /** Signal IDs with real MT orders placed so protection filters never erase ordered signals */
  protectedSignalIds?: string[];
  /** Signal IDs previously blocked by live protection filters in this config generation */
  blockedSignalIds?: string[];
  /** Optional output array receiving candidate signal IDs blocked by protection filters */
  blockedIdsOut?: string[];
  /** Optional diagnostic callback fired whenever a live-window signal is held/blocked by protection filters */
  onProtectionBlocked?: (info: {
    candId: string;
    indKey: AutoSignalIndicatorKey;
    side: 'BUY' | 'SELL';
    timeframeLabel: string;
    reasonCode: string;
    reason: string;
    isTransient: boolean;
  }) => void;
  /** Optional diagnostic callback fired when a recent closed Grid bar is skipped due to fee/min-profit threshold */
  onGridStepFiltered?: (info: {
    timeframeLabel: string;
    netProfitPct: number;
    minNetProfitPct: number;
    feePct: number;
    stepAbs: number;
  }) => void;
  /** Skip institutional protection filters (e.g. isolated strategy benchmark backtests) */
  bypassProtectionFilters?: boolean;
  /** Live broker quote/account context for Filter Spread & Filter HMR */
  liveGuard?: {
    brokerSymbol?: string;
    decimals?: number;
    pipSize?: number;
    bid?: number | null;
    ask?: number | null;
    spreadPrice?: number | null;
    spreadPoints?: number | null;
    session?: JournalAccountSession | null;
    summary?: JournalAccountSummary | null;
    openTrades?: JournalTrade[];
  };
}

const VALID_MTF_TIMEFRAME_STRINGS = new Set([
  '',
  '1',
  '3',
  '5',
  '15',
  '30',
  '60',
  '120',
  '240',
  'D',
  'W',
]);

function normalizeMtfTimeframeValue(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (VALID_MTF_TIMEFRAME_STRINGS.has(trimmed)) return trimmed;
  const upper = trimmed.toUpperCase();
  if (upper === 'D' || upper === '1D') return 'D';
  if (upper === 'W' || upper === '1W') return 'W';
  return fallback;
}

export const ALL_SIGNAL_TF_SECONDS_LIST = [
  60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800,
];
const VALID_SIGNAL_TF_SECONDS = new Set(ALL_SIGNAL_TF_SECONDS_LIST);

export function secondsToMtfParam(tfSec: number): string {
  switch (tfSec) {
    case 60:
      return '1';
    case 180:
      return '3';
    case 300:
      return '5';
    case 900:
      return '15';
    case 1800:
      return '30';
    case 3600:
      return '60';
    case 7200:
      return '120';
    case 14400:
      return '240';
    case 86400:
      return 'D';
    case 604800:
      return 'W';
    default: {
      const mins = Math.max(1, Math.round(tfSec / 60));
      return String(mins);
    }
  }
}

function normalizeSignalTimeframes(raw: unknown, fallback: number[]): number[] {
  if (!Array.isArray(raw)) return [...fallback];
  return Array.from(
    new Set(
      raw.filter((v): v is number => typeof v === 'number' && VALID_SIGNAL_TF_SECONDS.has(v))
    )
  ).sort((a, b) => a - b);
}


export const AUTO_SIGNAL_INDICATOR_KEYS: readonly AutoSignalIndicatorKey[] = [
  'bbma',
  'grid',
  'ma',
] as const;

const VALID_MA_TYPES = new Set<MovingAverageType>(MOVING_AVERAGE_TYPES.map((d) => d.type));
const VALID_MA_SOURCES = new Set<MovingAverageSource>([
  'close',
  'open',
  'high',
  'low',
  'hl2',
  'hlc3',
  'ohlc4',
]);

export function getMaLineTimeframes(
  line: Pick<AutoSignalMaLineConfig, 'timeframes' | 'timeframeSec'> | null | undefined
): number[] {
  if (!line) return [];
  if (Array.isArray(line.timeframes)) {
    return Array.from(
      new Set(
        line.timeframes
          .map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0))
          .filter((v) => v > 0 && VALID_SIGNAL_TF_SECONDS.has(v))
      )
    ).sort((a, b) => a - b);
  }
  const legacy =
    typeof line.timeframeSec === 'number' && Number.isFinite(line.timeframeSec)
      ? Math.round(line.timeframeSec)
      : 0;
  if (legacy > 0 && VALID_SIGNAL_TF_SECONDS.has(legacy)) {
    return [legacy];
  }
  return [];
}

export function pickMaLineTimeframeForScan(
  line: Pick<AutoSignalMaLineConfig, 'timeframes' | 'timeframeSec'> | null | undefined,
  scanTfSec: number
): number {
  const tfs = getMaLineTimeframes(line);
  if (tfs.length === 0) return scanTfSec;
  if (tfs.includes(scanTfSec)) return scanTfSec;
  const higher = tfs.filter((t) => t > scanTfSec);
  if (higher.length > 0) return higher[0];
  return tfs[tfs.length - 1];
}

export function getEffectiveMaScanTimeframes(
  maLines: Array<Pick<AutoSignalMaLineConfig, 'id' | 'timeframes' | 'timeframeSec'>>,
  triggerLineId: string | null | undefined,
  fallbackTfs: number[]
): number[] {
  const triggerLine =
    (triggerLineId ? maLines.find((l) => l.id === triggerLineId) : undefined) || maLines[0];
  const trigTfs = getMaLineTimeframes(triggerLine);
  if (trigTfs.length > 0) {
    return trigTfs;
  }
  // If trigger line explicitly uses "Semua TF" (empty array), never collapse
  // scan timeframes to a single non-trigger helper line's timeframe.
  if (triggerLine) {
    return [];
  }
  const union = new Set<number>();
  for (const line of maLines) {
    for (const tf of getMaLineTimeframes(line)) {
      union.add(tf);
    }
  }
  if (union.size > 0) {
    return Array.from(union).sort((a, b) => a - b);
  }
  return [...fallbackTfs];
}

export function formatMaLineLabel(
  line: Pick<AutoSignalMaLineConfig, 'type' | 'period' | 'timeframes' | 'timeframeSec'>,
  scanTfSec?: number
): string {
  const base = `${line.type} ${line.period}`;
  if (typeof scanTfSec === 'number' && scanTfSec > 0) {
    const effTf = pickMaLineTimeframeForScan(line, scanTfSec);
    if (effTf !== scanTfSec) {
      return `${base} [${formatSignalTimeframeLabel(effTf)}]`;
    }
    return base;
  }
  const tfs = getMaLineTimeframes(line);
  if (tfs.length === 0) return base;
  if (tfs.length <= 2) {
    return `${base} [${tfs.map((t) => formatSignalTimeframeLabel(t)).join(',')}]`;
  }
  return `${base} [${formatSignalTimeframeLabel(tfs[0])}+${tfs.length - 1}]`;
}

export function getRequiredMaMtfTimeframes(
  cfg: AutoSignalIndicatorSettings | null | undefined,
  scanTfSec: number
): number[] {
  const ma = cfg?.ma;
  if (!ma?.enabled || !Array.isArray(ma.maLines)) return [];
  const out = new Set<number>();
  for (const line of ma.maLines) {
    const effTf = pickMaLineTimeframeForScan(line, scanTfSec);
    if (effTf > 0 && effTf !== scanTfSec && VALID_SIGNAL_TF_SECONDS.has(effTf)) {
      out.add(effTf);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export function buildGridLevels(params: {
  lower: number;
  upper: number;
  gridCount: number;
  spacing: GridSpacingMode;
}): { levels: number[]; stepValue: number; stepRatio: number } {
  const count = Math.max(2, Math.min(40, Math.round(params.gridCount)));
  const lower = Number(params.lower);
  const upper = Number(params.upper);
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower <= 0 || upper <= lower) {
    return { levels: [], stepValue: 0, stepRatio: 1 };
  }
  const levels: number[] = [];
  if (params.spacing === 'geometric') {
    const stepRatio = Math.pow(upper / lower, 1 / count);
    for (let k = 0; k <= count; k++) {
      levels.push(lower * Math.pow(stepRatio, k));
    }
    return { levels, stepValue: (stepRatio - 1) * 100, stepRatio };
  }
  const stepValue = (upper - lower) / count;
  for (let k = 0; k <= count; k++) {
    levels.push(lower + k * stepValue);
  }
  return { levels, stepValue, stepRatio: upper / lower };
}

/**
 * Menghitung estimasi Profit per Grid bersih (%) sesuai dokumentasi Binance/Pionex:
 * - Geometric: r * (1 - fee)^2 - 1
 * - Arithmetic: rentang min (atas) s/d max (bawah) setelah biaya bolak-balik
 */
export function computeGridProfitPerGridStats(params: {
  lower: number;
  upper: number;
  gridCount: number;
  spacing: GridSpacingMode;
  feePct: number;
}): {
  minNetPct: number;
  maxNetPct: number;
  avgNetPct: number;
  stepValue: number;
  stepRatioPct: number;
} {
  const { levels, stepValue, stepRatio } = buildGridLevels(params);
  if (levels.length < 2) {
    return { minNetPct: 0, maxNetPct: 0, avgNetPct: 0, stepValue: 0, stepRatioPct: 0 };
  }
  const fee = Math.max(0, Math.min(2, Number(params.feePct) || 0)) / 100;
  const feeFactor = (1 - fee) * (1 - fee);

  if (params.spacing === 'geometric') {
    const netPct = (stepRatio * feeFactor - 1) * 100;
    return {
      minNetPct: netPct,
      maxNetPct: netPct,
      avgNetPct: netPct,
      stepValue,
      stepRatioPct: (stepRatio - 1) * 100,
    };
  }

  let minNet = Infinity;
  let maxNet = -Infinity;
  let sumNet = 0;
  let steps = 0;
  for (let k = 0; k < levels.length - 1; k++) {
    const lo = levels[k];
    const hi = levels[k + 1];
    if (lo <= 0) continue;
    const net = ((hi / lo) * feeFactor - 1) * 100;
    if (net < minNet) minNet = net;
    if (net > maxNet) maxNet = net;
    sumNet += net;
    steps++;
  }
  if (steps === 0) {
    return { minNetPct: 0, maxNetPct: 0, avgNetPct: 0, stepValue, stepRatioPct: 0 };
  }
  return {
    minNetPct: minNet,
    maxNetPct: maxNet,
    avgNetPct: sumNet / steps,
    stepValue,
    stepRatioPct: ((levels[1] - levels[0]) / levels[0]) * 100,
  };
}

export function initializeGridOrderSides(
  levels: number[],
  refPrice: number,
  direction: GridDirectionMode
): Array<'BUY' | 'SELL' | 'IDLE'> {
  if (!Array.isArray(levels) || levels.length === 0) return [];
  let centerIdx = 0;
  let bestDist = Infinity;
  for (let k = 0; k < levels.length; k++) {
    const d = Math.abs(levels[k] - refPrice);
    if (d < bestDist) {
      bestDist = d;
      centerIdx = k;
    }
  }
  const sides: Array<'BUY' | 'SELL' | 'IDLE'> = [];
  for (let k = 0; k < levels.length; k++) {
    if (k === centerIdx) {
      sides.push('IDLE');
    } else if (k < centerIdx) {
      sides.push(direction === 'short' ? 'IDLE' : 'BUY');
    } else {
      sides.push(direction === 'long' ? 'IDLE' : 'SELL');
    }
  }
  return sides;
}

const SIGNAL_SYMBOL_ALIAS_MAP: Record<string, string> = {
  GOLD: 'XAUUSD',
  XAUUSD: 'XAUUSD',
  SILVER: 'XAGUSD',
  XAGUSD: 'XAGUSD',
  USOIL: 'USOIL',
  WTI: 'USOIL',
  XTIUSD: 'USOIL',
  UKOIL: 'UKOIL',
  BRENT: 'UKOIL',
  XBRUSD: 'UKOIL',
  USTEC: 'NAS100',
  USTECH: 'NAS100',
  NAS100: 'NAS100',
  US100: 'NAS100',
  NDX: 'NAS100',
  DJ30: 'US30',
  US30: 'US30',
  SPX500: 'US500',
  SP500: 'US500',
  US500: 'US500',
  DE40: 'GER40',
  GER40: 'GER40',
  GER30: 'GER40',
  BTC: 'BTCUSD',
  ETH: 'ETHUSD',
};

export function normalizeSignalSymbolCode(ref?: string | null): string {
  const raw = String(ref || '').trim();
  if (!raw) return 'XAUUSD';
  const upper = raw
    .replace(/^bq_(?:broker_)?/i, '')
    .replace(/^frx/i, '')
    .replace(/^cry/i, '')
    .trim()
    .toUpperCase();
  if (SIGNAL_SYMBOL_ALIAS_MAP[upper]) return SIGNAL_SYMBOL_ALIAS_MAP[upper];
  const stripped = upper
    .replace(
      /[._#+-](PRO|RAW|ECN|STD|CENT|MINI|MICRO|FX|CASH|SPOT|CFD|PR|PM|VIP|STD2|M|C|I|R|E|S|Z|B|A|P|K|X|H)$/i,
      ''
    )
    .replace(/[._#+\-!]+$/g, '');
  if (SIGNAL_SYMBOL_ALIAS_MAP[stripped]) return SIGNAL_SYMBOL_ALIAS_MAP[stripped];
  const m = stripped.match(/^([A-Z]{6})(?:M|C|I|R|E|S|Z|B|K|P|X|H|PRO|ECN|RAW|CENT|STD|MINI|MICRO)$/);
  if (m && m[1]) return SIGNAL_SYMBOL_ALIAS_MAP[m[1]] || m[1];
  return stripped || upper || 'XAUUSD';
}

export function normalizeStrategySymbolId(
  raw?: unknown,
  fallback: string = 'bq_XAUUSD'
): string {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return typeof fallback === 'string' && fallback.trim().length > 0 ? fallback.trim() : 'bq_XAUUSD';
}

export function doesStrategyTargetSymbol(
  strategySymbolId?: string | null,
  targetSymbolId?: string | null,
  targetSymbolCode?: string | null
): boolean {
  const cleanStrat = normalizeStrategySymbolId(strategySymbolId, 'bq_XAUUSD');
  const cleanTargetId = typeof targetSymbolId === 'string' ? targetSymbolId.trim() : '';
  if (cleanTargetId && cleanStrat === cleanTargetId) return true;
  const stratNorm = normalizeSignalSymbolCode(cleanStrat);
  if (cleanTargetId && stratNorm === normalizeSignalSymbolCode(cleanTargetId)) return true;
  const cleanCode = typeof targetSymbolCode === 'string' ? targetSymbolCode.trim() : '';
  if (cleanCode && stratNorm === normalizeSignalSymbolCode(cleanCode)) return true;
  return false;
}

export function getStrategySymbolId(
  cfg?: Partial<AutoSignalIndicatorSettings> | null,
  key?: AutoSignalIndicatorKey,
  fallback: string = 'bq_XAUUSD'
): string {
  if (!key || !cfg) return normalizeStrategySymbolId(undefined, fallback);
  const entry = cfg[key] as { symbolId?: unknown } | undefined;
  return normalizeStrategySymbolId(entry?.symbolId, fallback);
}

export function getStrategySlTpConfig(
  cfg?: Partial<AutoSignalIndicatorSettings> | null,
  key?: AutoSignalIndicatorKey | null,
  fallbackSlTp?: Partial<AutoSignalSlTpConfig> | null,
  symbolRef?: SlTpSymbolRef
): AutoSignalSlTpConfig {
  const rawStratSlTp =
    key && cfg
      ? (cfg[key] as { slTpConfig?: Partial<AutoSignalSlTpConfig> | null } | undefined)?.slTpConfig
      : undefined;
  if (rawStratSlTp && typeof rawStratSlTp === 'object') {
    return normalizeSlTpConfig(rawStratSlTp, symbolRef);
  }
  if (fallbackSlTp && typeof fallbackSlTp === 'object') {
    return normalizeSlTpConfig(fallbackSlTp, symbolRef);
  }
  return normalizeSlTpConfig(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO, symbolRef);
}

export function normalizeBotExecutionRules(
  raw?: Partial<AutoSignalBotExecutionRules> | null,
  fallback?: Partial<AutoSignalBotExecutionRules> | null
): AutoSignalBotExecutionRules {
  const base = DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES;
  const fbLotRaw = Number(fallback?.lotSize);
  const fbLot =
    Number.isFinite(fbLotRaw) && fbLotRaw >= 0.01 && fbLotRaw <= 100
      ? Math.round(fbLotRaw * 100) / 100
      : base.lotSize;
  const rawLot = Number(raw?.lotSize);
  const lotSize =
    Number.isFinite(rawLot) && rawLot >= 0.01 && rawLot <= 100
      ? Math.round(rawLot * 100) / 100
      : fbLot;
  const fbSlEnabled =
    typeof fallback?.slEnabled === 'boolean' ? fallback.slEnabled : base.slEnabled;
  const fbAutoCloseEnd =
    typeof fallback?.autoCloseOnSignalEnd === 'boolean'
      ? fallback.autoCloseOnSignalEnd
      : base.autoCloseOnSignalEnd;
  const fbAutoCloseOpp =
    typeof fallback?.autoCloseOnOppositeSignal === 'boolean'
      ? fallback.autoCloseOnOppositeSignal
      : base.autoCloseOnOppositeSignal;

  const fbNewsEnabled =
    typeof fallback?.newsFilterEnabled === 'boolean'
      ? fallback.newsFilterEnabled
      : base.newsFilterEnabled;
  const fbNewsImpact =
    fallback?.newsImpactScope === 'medium_high' || fallback?.newsImpactScope === 'high'
      ? fallback.newsImpactScope
      : base.newsImpactScope;
  const clampNewsMins = (val: unknown, defVal: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return defVal;
    return Math.max(5, Math.min(120, Math.round(n)));
  };
  const fbNewsBefore = clampNewsMins(fallback?.newsBeforeMinutes, base.newsBeforeMinutes);
  const fbNewsAfter = clampNewsMins(fallback?.newsAfterMinutes, base.newsAfterMinutes);

  const fbHmrEnabled =
    typeof fallback?.hmrFilterEnabled === 'boolean'
      ? fallback.hmrFilterEnabled
      : base.hmrFilterEnabled;
  const fbHmrMode =
    fallback?.hmrGuardMode === 'active_only' || fallback?.hmrGuardMode === 'active_and_imminent'
      ? fallback.hmrGuardMode
      : base.hmrGuardMode;

  const fbSpreadEnabled =
    typeof fallback?.spreadFilterEnabled === 'boolean'
      ? fallback.spreadFilterEnabled
      : base.spreadFilterEnabled;
  const normalizeMaxSpread = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.max(0.1, Math.min(500, Math.round(n * 10) / 10));
  };
  const fbMaxSpread =
    fallback?.maxSpreadPips !== undefined
      ? normalizeMaxSpread(fallback.maxSpreadPips)
      : base.maxSpreadPips;

  const fbBasketEnabled =
    typeof fallback?.basketTpEnabled === 'boolean'
      ? fallback.basketTpEnabled
      : base.basketTpEnabled;
  const isBasketMode = (v: unknown): v is 'currency' | 'pips' | 'percent' =>
    v === 'currency' || v === 'pips' || v === 'percent';
  const fbBasketMode = isBasketMode(fallback?.basketTpMode)
    ? fallback!.basketTpMode
    : base.basketTpMode;
  const normalizeBasketTarget = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.max(0.1, Math.min(100_000_000, Math.round(n * 100) / 100));
  };
  const fbBasketTarget =
    fallback?.basketTpTarget !== undefined
      ? normalizeBasketTarget(fallback.basketTpTarget)
      : base.basketTpTarget;

  return {
    lotSize,
    slEnabled: typeof raw?.slEnabled === 'boolean' ? raw.slEnabled : fbSlEnabled,
    autoCloseOnSignalEnd:
      typeof raw?.autoCloseOnSignalEnd === 'boolean'
        ? raw.autoCloseOnSignalEnd
        : fbAutoCloseEnd,
    autoCloseOnOppositeSignal:
      typeof raw?.autoCloseOnOppositeSignal === 'boolean'
        ? raw.autoCloseOnOppositeSignal
        : fbAutoCloseOpp,
    newsFilterEnabled:
      typeof raw?.newsFilterEnabled === 'boolean' ? raw.newsFilterEnabled : fbNewsEnabled,
    newsImpactScope:
      raw?.newsImpactScope === 'medium_high' || raw?.newsImpactScope === 'high'
        ? raw.newsImpactScope
        : fbNewsImpact,
    newsBeforeMinutes:
      raw?.newsBeforeMinutes !== undefined
        ? clampNewsMins(raw.newsBeforeMinutes, fbNewsBefore)
        : fbNewsBefore,
    newsAfterMinutes:
      raw?.newsAfterMinutes !== undefined
        ? clampNewsMins(raw.newsAfterMinutes, fbNewsAfter)
        : fbNewsAfter,
    hmrFilterEnabled:
      typeof raw?.hmrFilterEnabled === 'boolean' ? raw.hmrFilterEnabled : fbHmrEnabled,
    hmrGuardMode:
      raw?.hmrGuardMode === 'active_only' || raw?.hmrGuardMode === 'active_and_imminent'
        ? raw.hmrGuardMode
        : fbHmrMode,
    spreadFilterEnabled:
      typeof raw?.spreadFilterEnabled === 'boolean' ? raw.spreadFilterEnabled : fbSpreadEnabled,
    maxSpreadPips:
      raw?.maxSpreadPips !== undefined ? normalizeMaxSpread(raw.maxSpreadPips) : fbMaxSpread,
    basketTpEnabled:
      typeof raw?.basketTpEnabled === 'boolean' ? raw.basketTpEnabled : fbBasketEnabled,
    basketTpMode: isBasketMode(raw?.basketTpMode) ? raw!.basketTpMode : fbBasketMode,
    basketTpTarget:
      raw?.basketTpTarget !== undefined ? normalizeBasketTarget(raw.basketTpTarget) : fbBasketTarget,
  };
}

export function getStrategyBotRules(
  cfg?: Partial<AutoSignalIndicatorSettings> | null,
  key?: AutoSignalIndicatorKey | null,
  fallback?: Partial<AutoSignalBotExecutionRules> | null
): AutoSignalBotExecutionRules {
  const rawRules =
    key && cfg
      ? (cfg[key] as { botRules?: Partial<AutoSignalBotExecutionRules> | null } | undefined)
          ?.botRules
      : undefined;
  if (rawRules && typeof rawRules === 'object') {
    return normalizeBotExecutionRules(rawRules, fallback);
  }
  return normalizeBotExecutionRules(fallback, DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES);
}

export function collectStrategySymbolIds(
  cfg?: Partial<AutoSignalIndicatorSettings> | null,
  options?: { enabledOnly?: boolean; fallbackSymbolIds?: string[] }
): string[] {
  const norm = normalizeIndicatorSettings(cfg);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of AUTO_SIGNAL_INDICATOR_KEYS) {
    const entry = norm[key];
    if (options?.enabledOnly && !entry.enabled) continue;
    const symId = normalizeStrategySymbolId(entry.symbolId, '');
    if (symId && !seen.has(symId)) {
      seen.add(symId);
      out.push(symId);
    }
  }
  if (out.length === 0 && options?.fallbackSymbolIds && options.fallbackSymbolIds.length > 0) {
    for (const id of options.fallbackSymbolIds) {
      const clean = String(id || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  if (out.length === 0) {
    for (const key of AUTO_SIGNAL_INDICATOR_KEYS) {
      const symId = normalizeStrategySymbolId(norm[key].symbolId, '');
      if (symId && !seen.has(symId)) {
        seen.add(symId);
        out.push(symId);
      }
    }
  }
  return out.length > 0 ? out : ['bq_XAUUSD'];
}

export function normalizeIndicatorSettings(
  raw?: Partial<AutoSignalIndicatorSettings> | null,
  fallback?: {
    symbolId?: string;
    slTpConfig?: Partial<AutoSignalSlTpConfig> | null;
    botRules?: Partial<AutoSignalBotExecutionRules> | null;
  }
): AutoSignalIndicatorSettings {
  const def = DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS;
  const fallbackSymbolId = normalizeStrategySymbolId(fallback?.symbolId, 'bq_XAUUSD');
  const rawBbma = raw?.bbma;

  const resolveEntrySymbolId = (rawSym: unknown, defSym: unknown) =>
    normalizeStrategySymbolId(
      rawSym,
      fallback?.symbolId ? fallbackSymbolId : normalizeStrategySymbolId(defSym, fallbackSymbolId)
    );
  const resolveEntrySlTp = (rawSlTp: unknown, symRef: string) =>
    rawSlTp && typeof rawSlTp === 'object'
      ? normalizeSlTpConfig(rawSlTp as Partial<AutoSignalSlTpConfig>, symRef)
      : fallback?.slTpConfig
        ? normalizeSlTpConfig(fallback.slTpConfig, symRef)
        : normalizeSlTpConfig(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO, symRef);
  const resolveEntryBotRules = (rawRules: unknown) =>
    rawRules && typeof rawRules === 'object'
      ? normalizeBotExecutionRules(
          rawRules as Partial<AutoSignalBotExecutionRules>,
          fallback?.botRules
        )
      : normalizeBotExecutionRules(fallback?.botRules, DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES);

  const bbmaSymbolId = resolveEntrySymbolId(rawBbma?.symbolId, def.bbma.symbolId);
  const rawGrid = raw?.grid;
  const gridSymbolId = resolveEntrySymbolId(rawGrid?.symbolId, def.grid.symbolId);
  const gridDefRules: Partial<AutoSignalBotExecutionRules> = {
    ...DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES,
    ...(fallback?.botRules || {}),
    autoCloseOnOppositeSignal: false,
  };
  const gridSpacing: GridSpacingMode =
    rawGrid?.gridSpacing === 'geometric' ? 'geometric' : 'arithmetic';
  const gridDirection: GridDirectionMode =
    rawGrid?.gridDirection === 'long' || rawGrid?.gridDirection === 'short'
      ? rawGrid.gridDirection
      : 'neutral';
  const gridRangeMode: GridRangeMode =
    rawGrid?.gridRangeMode === 'manual' ? 'manual' : 'auto';
  const rawManualUpper =
    typeof rawGrid?.gridManualUpper === 'number' &&
    Number.isFinite(rawGrid.gridManualUpper) &&
    rawGrid.gridManualUpper > 0
      ? rawGrid.gridManualUpper
      : null;
  const rawManualLower =
    typeof rawGrid?.gridManualLower === 'number' &&
    Number.isFinite(rawGrid.gridManualLower) &&
    rawGrid.gridManualLower > 0
      ? rawGrid.gridManualLower
      : null;

  return {
    bbma: {
      enabled: rawBbma?.enabled ?? def.bbma.enabled,
      symbolId: bbmaSymbolId,
      slTpConfig: resolveEntrySlTp(rawBbma?.slTpConfig, bbmaSymbolId),
      botRules: resolveEntryBotRules(rawBbma?.botRules),
      signalTimeframes: normalizeSignalTimeframes(
        rawBbma?.signalTimeframes,
        def.bbma.signalTimeframes
      ),
      bbmaBbPeriod:
        typeof rawBbma?.bbmaBbPeriod === 'number' && Number.isFinite(rawBbma.bbmaBbPeriod)
          ? Math.max(5, Math.min(100, Math.round(rawBbma.bbmaBbPeriod)))
          : def.bbma.bbmaBbPeriod,
      bbmaBbDeviation:
        typeof rawBbma?.bbmaBbDeviation === 'number' && Number.isFinite(rawBbma.bbmaBbDeviation)
          ? Math.max(0.5, Math.min(5, Number(rawBbma.bbmaBbDeviation.toFixed(1))))
          : def.bbma.bbmaBbDeviation,
      bbmaMaFastPeriod:
        typeof rawBbma?.bbmaMaFastPeriod === 'number' && Number.isFinite(rawBbma.bbmaMaFastPeriod)
          ? Math.max(2, Math.min(30, Math.round(rawBbma.bbmaMaFastPeriod)))
          : def.bbma.bbmaMaFastPeriod,
      bbmaMaSlowPeriod:
        typeof rawBbma?.bbmaMaSlowPeriod === 'number' && Number.isFinite(rawBbma.bbmaMaSlowPeriod)
          ? Math.max(3, Math.min(60, Math.round(rawBbma.bbmaMaSlowPeriod)))
          : def.bbma.bbmaMaSlowPeriod,
      bbmaEmaTrendPeriod:
        typeof rawBbma?.bbmaEmaTrendPeriod === 'number' && Number.isFinite(rawBbma.bbmaEmaTrendPeriod)
          ? Math.max(10, Math.min(200, Math.round(rawBbma.bbmaEmaTrendPeriod)))
          : def.bbma.bbmaEmaTrendPeriod,
      bbmaShowExtreme: rawBbma?.bbmaShowExtreme ?? def.bbma.bbmaShowExtreme,
      bbmaShowMhv: rawBbma?.bbmaShowMhv ?? def.bbma.bbmaShowMhv,
      bbmaShowCsak: rawBbma?.bbmaShowCsak ?? def.bbma.bbmaShowCsak,
      bbmaShowMomentum: rawBbma?.bbmaShowMomentum ?? def.bbma.bbmaShowMomentum,
      bbmaShowReentry: rawBbma?.bbmaShowReentry ?? def.bbma.bbmaShowReentry,
      bbmaZeroLossOnly: rawBbma?.bbmaZeroLossOnly ?? def.bbma.bbmaZeroLossOnly,
      bbmaRequireMtf: rawBbma?.bbmaRequireMtf ?? def.bbma.bbmaRequireMtf ?? true,
    },
    grid: {
      enabled: rawGrid?.enabled ?? def.grid.enabled,
      symbolId: gridSymbolId,
      slTpConfig:
        rawGrid?.slTpConfig && typeof rawGrid.slTpConfig === 'object'
          ? normalizeSlTpConfig(rawGrid.slTpConfig as Partial<AutoSignalSlTpConfig>, gridSymbolId)
          : normalizeSlTpConfig(def.grid.slTpConfig, gridSymbolId),
      botRules:
        rawGrid?.botRules && typeof rawGrid.botRules === 'object'
          ? normalizeBotExecutionRules(rawGrid.botRules, gridDefRules)
          : normalizeBotExecutionRules(gridDefRules, DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES),
      signalTimeframes: normalizeSignalTimeframes(
        rawGrid?.signalTimeframes,
        def.grid.signalTimeframes
      ),
      gridSpacing,
      gridDirection,
      gridRangeMode,
      gridCount:
        typeof rawGrid?.gridCount === 'number' && Number.isFinite(rawGrid.gridCount)
          ? Math.max(4, Math.min(40, Math.round(rawGrid.gridCount)))
          : def.grid.gridCount,
      gridLookbackBars:
        typeof rawGrid?.gridLookbackBars === 'number' && Number.isFinite(rawGrid.gridLookbackBars)
          ? Math.max(12, Math.min(300, Math.round(rawGrid.gridLookbackBars)))
          : def.grid.gridLookbackBars,
      gridRangeAtrMult:
        typeof rawGrid?.gridRangeAtrMult === 'number' && Number.isFinite(rawGrid.gridRangeAtrMult)
          ? Math.max(0, Math.min(3, Math.round(rawGrid.gridRangeAtrMult * 10) / 10))
          : def.grid.gridRangeAtrMult,
      gridManualUpper: rawManualUpper,
      gridManualLower: rawManualLower,
      gridStopBelowLower: rawGrid?.gridStopBelowLower ?? def.grid.gridStopBelowLower,
      gridStopAboveUpper: rawGrid?.gridStopAboveUpper ?? def.grid.gridStopAboveUpper,
      gridTrailEnabled: rawGrid?.gridTrailEnabled ?? def.grid.gridTrailEnabled,
      gridAutoFlipEnabled: rawGrid?.gridAutoFlipEnabled ?? def.grid.gridAutoFlipEnabled,
      gridFeePct:
        typeof rawGrid?.gridFeePct === 'number' && Number.isFinite(rawGrid.gridFeePct)
          ? Math.max(0, Math.min(1, Math.round(rawGrid.gridFeePct * 1000) / 1000))
          : def.grid.gridFeePct,
      gridMinProfitPct:
        typeof rawGrid?.gridMinProfitPct === 'number' && Number.isFinite(rawGrid.gridMinProfitPct)
          ? Math.max(0, Math.min(5, Math.round(rawGrid.gridMinProfitPct * 1000) / 1000))
          : def.grid.gridMinProfitPct,
      gridCooldownBars:
        typeof rawGrid?.gridCooldownBars === 'number' && Number.isFinite(rawGrid.gridCooldownBars)
          ? Math.max(0, Math.min(10, Math.round(rawGrid.gridCooldownBars)))
          : def.grid.gridCooldownBars,
      gridShowPreviewLines: rawGrid?.gridShowPreviewLines ?? def.grid.gridShowPreviewLines,
    },
    ma: (() => {
      const rawMa = raw?.ma;
      const maSymbolId = resolveEntrySymbolId(rawMa?.symbolId, def.ma.symbolId);
      const rawLines = Array.isArray(rawMa?.maLines) ? rawMa.maLines : def.ma.maLines;
      const seenLineIds = new Set<string>();
      const maLines: AutoSignalMaLineConfig[] = [];
      for (let idx = 0; idx < rawLines.length; idx++) {
        const item = rawLines[idx];
        if (!item || typeof item !== 'object') continue;
        let id = String(item.id || `ma_${idx + 1}`).trim() || `ma_${idx + 1}`;
        while (seenLineIds.has(id)) {
          id = `${id}_${idx + 1}`;
        }
        seenLineIds.add(id);
        const type: MovingAverageType = VALID_MA_TYPES.has(item.type as MovingAverageType)
          ? (item.type as MovingAverageType)
          : 'EMA';
        const period =
          typeof item.period === 'number' && Number.isFinite(item.period)
            ? Math.max(1, Math.min(500, Math.round(item.period)))
            : 21;
        const source: MovingAverageSource = VALID_MA_SOURCES.has(item.source as MovingAverageSource)
          ? (item.source as MovingAverageSource)
          : 'close';
        const timeframes = getMaLineTimeframes(item);
        const timeframeSec = timeframes.length === 1 ? timeframes[0] : null;
        maLines.push({ id, type, period, source, timeframes, timeframeSec });
      }
      if (maLines.length === 0) {
        maLines.push(
          ...def.ma.maLines.map((l) => ({
            ...l,
            timeframes: getMaLineTimeframes(l),
          }))
        );
      }
      const lineIdSet = new Set(maLines.map((l) => l.id));
      const normalizeRules = (
        rawRules: unknown,
        defaultRules: AutoSignalMaRuleConfig[]
      ): AutoSignalMaRuleConfig[] => {
        const src = Array.isArray(rawRules) ? rawRules : defaultRules;
        const out: AutoSignalMaRuleConfig[] = [];
        const seenRuleIds = new Set<string>();
        for (let rIdx = 0; rIdx < src.length; rIdx++) {
          const r = src[rIdx];
          if (!r || typeof r !== 'object') continue;
          const leftLineId = String((r as AutoSignalMaRuleConfig).leftLineId || '').trim();
          const rightLineId = String((r as AutoSignalMaRuleConfig).rightLineId || '').trim();
          if (!lineIdSet.has(leftLineId) || !lineIdSet.has(rightLineId) || leftLineId === rightLineId) {
            continue;
          }
          const operator: AutoSignalMaRuleOperator =
            (r as AutoSignalMaRuleConfig).operator === 'above' ? 'above' : 'below';
          let rId = String((r as AutoSignalMaRuleConfig).id || `rule_${rIdx + 1}`).trim() || `rule_${rIdx + 1}`;
          while (seenRuleIds.has(rId)) {
            rId = `${rId}_${rIdx + 1}`;
          }
          seenRuleIds.add(rId);
          out.push({ id: rId, leftLineId, operator, rightLineId });
        }
        return out;
      };
      const maBuyRules = normalizeRules(rawMa?.maBuyRules, def.ma.maBuyRules);
      const maSellRules = normalizeRules(rawMa?.maSellRules, def.ma.maSellRules);
      const maTriggerMode: AutoSignalMaTriggerMode =
        rawMa?.maTriggerMode === 'ma_cross' || rawMa?.maTriggerMode === 'both'
          ? rawMa.maTriggerMode
          : 'candle_cross';
      const rawTrigId =
        typeof rawMa?.maTriggerLineId === 'string' && rawMa.maTriggerLineId.trim()
          ? rawMa.maTriggerLineId.trim()
          : null;
      const maTriggerLineId = rawTrigId && lineIdSet.has(rawTrigId)
        ? rawTrigId
        : maLines[0]?.id ?? null;

      const fallbackSignalTfs = normalizeSignalTimeframes(
        rawMa?.signalTimeframes,
        def.ma.signalTimeframes
      );
      const derivedSignalTfs = getEffectiveMaScanTimeframes(
        maLines,
        maTriggerLineId,
        fallbackSignalTfs
      );

      return {
        enabled: rawMa?.enabled ?? def.ma.enabled,
        symbolId: maSymbolId,
        slTpConfig: resolveEntrySlTp(rawMa?.slTpConfig, maSymbolId),
        botRules: resolveEntryBotRules(rawMa?.botRules),
        signalTimeframes: derivedSignalTfs,
        maLines,
        maBuyRules,
        maAutoMirrorSell: rawMa?.maAutoMirrorSell ?? def.ma.maAutoMirrorSell,
        maSellRules,
        maTriggerMode,
        maTriggerLineId,
        maCooldownBars:
          typeof rawMa?.maCooldownBars === 'number' && Number.isFinite(rawMa.maCooldownBars)
            ? Math.max(0, Math.min(50, Math.round(rawMa.maCooldownBars)))
            : def.ma.maCooldownBars,
      };
    })(),
  };
}

export const AUTO_SIGNAL_STRATEGY_ID = 'bbma_grid_mtf_v1';

export function isIndicatorActiveOnTimeframe(
  cfg: AutoSignalIndicatorSettings,
  key: AutoSignalIndicatorKey,
  tfSec: number
): boolean {
  const entry = cfg[key];
  if (!entry || !entry.enabled) return false;
  if (key === 'bbma') {
    const bb = cfg.bbma;
    if (
      !bb.bbmaShowExtreme &&
      !bb.bbmaShowMhv &&
      !bb.bbmaShowCsak &&
      !bb.bbmaShowMomentum &&
      !bb.bbmaShowReentry
    ) {
      return false;
    }
  } else if (key === 'grid') {
    const g = cfg.grid;
    if (!g || g.gridCount < 4) return false;
    if (g.gridRangeMode === 'manual') {
      if (
        typeof g.gridManualUpper !== 'number' ||
        typeof g.gridManualLower !== 'number' ||
        g.gridManualLower <= 0 ||
        g.gridManualUpper <= g.gridManualLower
      ) {
        return false;
      }
    }
  } else if (key === 'ma') {
    const m = cfg.ma;
    if (!m || !Array.isArray(m.maLines) || m.maLines.length < 2) return false;
    const hasBuy = Array.isArray(m.maBuyRules) && m.maBuyRules.length > 0;
    const hasSell = m.maAutoMirrorSell ? hasBuy : Array.isArray(m.maSellRules) && m.maSellRules.length > 0;
    if (!hasBuy && !hasSell) return false;
  }
  if (Array.isArray(entry.signalTimeframes) && entry.signalTimeframes.length > 0) {
    return entry.signalTimeframes.includes(tfSec);
  }
  return true;
}

export function isIndicatorActiveOnSymbolAndTimeframe(
  cfg: AutoSignalIndicatorSettings,
  key: AutoSignalIndicatorKey,
  symbolId: string,
  tfSec: number,
  symbolCode?: string | null
): boolean {
  if (!isIndicatorActiveOnTimeframe(cfg, key, tfSec)) return false;
  return doesStrategyTargetSymbol(
    getStrategySymbolId(cfg, key),
    symbolId,
    symbolCode
  );
}

export function computeConfigHash(payload: {
  strategy: string;
  timeframeSec: number;
  rrRatio: AutoSignalRiskReward;
  indicatorConfig: AutoSignalIndicatorSettings;
  slTpConfig: AutoSignalSlTpConfig;
}): string {
  const canonical = JSON.stringify({
    strategy: payload.strategy,
    tf: payload.timeframeSec,
    rr: payload.rrRatio,
    ind: payload.indicatorConfig,
    slTp: payload.slTpConfig,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `cfg_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeUserSignalConfigHash(params: {
  indicatorConfig?: Partial<AutoSignalIndicatorSettings> | null;
  slTpConfig?: Partial<AutoSignalSlTpConfig> | null;
  signalScope?: { symbolIds?: string[] } | null;
}): string {
  const normInd = normalizeIndicatorSettings(params.indicatorConfig);
  const normSlTp = normalizeSlTpConfig(params.slTpConfig);
  const rawScopeIds = Array.isArray(params.signalScope?.symbolIds)
    ? params.signalScope!.symbolIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : collectStrategySymbolIds(normInd, { enabledOnly: true, fallbackSymbolIds: ['bq_XAUUSD'] });
  const scope = {
    symbolIds: rawScopeIds.length > 0 ? Array.from(new Set(rawScopeIds)) : ['bq_XAUUSD'],
  };
  const canonical = JSON.stringify({ ind: normInd, slTp: normSlTp, scope });
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `ucfg_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeAutoSignalConfigSnapshot(params: {
  capturedAtSec: number;
  timeframeSec: number;
  timeframeLabel: string;
  rrRatio?: AutoSignalRiskReward;
  indicatorConfig: AutoSignalIndicatorSettings;
  slTpConfig: AutoSignalSlTpConfig;
}): AutoSignalConfigSnapshot {
  const normInd = normalizeIndicatorSettings(params.indicatorConfig);
  const normSlTp = normalizeSlTpConfig(params.slTpConfig);
  const rrRatio: AutoSignalRiskReward = params.rrRatio ?? 3;
  const strategy = AUTO_SIGNAL_STRATEGY_ID;
  const configHash = computeConfigHash({
    strategy,
    timeframeSec: params.timeframeSec,
    rrRatio,
    indicatorConfig: normInd,
    slTpConfig: normSlTp,
  });
  return {
    capturedAtSec: params.capturedAtSec,
    configHash,
    strategy,
    timeframeSec: params.timeframeSec,
    timeframeLabel: params.timeframeLabel,
    rrRatio,
    indicatorConfig: JSON.parse(JSON.stringify(normInd)) as AutoSignalIndicatorSettings,
    slTpConfig: { ...normSlTp },
  };
}

export function formatSignalTimeframeLabel(tfSec: number): string {
  if (tfSec < 60) return `${tfSec}S`;
  if (tfSec < 3600) return `M${Math.round(tfSec / 60)}`;
  if (tfSec < 86400) return `H${Math.round(tfSec / 3600)}`;
  if (tfSec < 604800) return `D${Math.round(tfSec / 86400)}`;
  return `W${Math.round(tfSec / 604800)}`;
}

export function formatEngineTimeframeParam(tfSec: number): string {
  if (tfSec < 60) return `${tfSec}s`;
  if (tfSec < 3600) return `${Math.round(tfSec / 60)}m`;
  if (tfSec < 86400) return `${Math.round(tfSec / 3600)}h`;
  if (tfSec < 604800) return `${Math.round(tfSec / 86400)}d`;
  return '1w';
}

export function roundPriceToDecimals(price: number, decimals: number): number {
  const safeDec = Math.max(0, Math.min(8, decimals));
  const factor = Math.pow(10, safeDec);
  return Math.round(price * factor) / factor;
}

export function getPipMultiplier(
  symbolCode: string,
  decimals: number,
  explicitPipSize?: number,
  category?: string,
  referencePrice?: number
): number {
  if (explicitPipSize && explicitPipSize > 0) return explicitPipSize;
  return getSymbolPipInfo(decimals, symbolCode, category, referencePrice).pipSize;
}

export function computePricePips(
  priceDiff: number,
  symbolCode: string,
  decimals: number,
  explicitPipSize?: number,
  category?: string,
  referencePrice?: number
): number {
  const pipSize = getPipMultiplier(symbolCode, decimals, explicitPipSize, category, referencePrice);
  if (!Number.isFinite(pipSize) || pipSize <= 0) return 0;
  const raw = priceDiff / pipSize;
  return Math.round(raw * 10) / 10;
}

export function getTakeProfitMultipliers(_rrRatio?: AutoSignalRiskReward): [number, number, number] {
  return [1, 2, 3];
}

export function buildTakeProfitLevels(
  side: 'BUY' | 'SELL',
  entryPrice: number,
  slPrice: number,
  _rrRatio: AutoSignalRiskReward | undefined,
  decimals: number
): { tp1Price: number; tp2Price: number; tp3Price: number } {
  const risk = Math.abs(entryPrice - slPrice);
  const [m1, m2, m3] = getTakeProfitMultipliers();
  const dir = side === 'BUY' ? 1 : -1;
  return {
    tp1Price: roundPriceToDecimals(entryPrice + dir * risk * m1, decimals),
    tp2Price: roundPriceToDecimals(entryPrice + dir * risk * m2, decimals),
    tp3Price: roundPriceToDecimals(entryPrice + dir * risk * m3, decimals),
  };
}

export function normalizeCustomPips(value?: number | null): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? rounded : null;
}

export function normalizeBeTriggerMode(mode?: unknown): AutoSignalBeTriggerMode {
  if (mode === 'auto' || mode === 'tp_pct' || mode === 'pips') {
    return mode;
  }
  return DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerMode;
}

export function normalizeBeTriggerPct(value?: number | null): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  const rounded = Math.round(value);
  return rounded >= 1 ? rounded : 1;
}

export function normalizeBeOffsetPips(value?: number | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value * 10) / 10;
}

export type SlTpSymbolRef =
  | string
  | { id?: string; code?: string; brokerSymbol?: string }
  | null
  | undefined;

export function getDefaultSlTpConfigForSymbol(
  _symbolOrCode?: SlTpSymbolRef
): AutoSignalSlTpConfig {
  return { ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO };
}

export function getDefaultSlTpConfigForSymbols(
  _symbols?: SlTpSymbolRef[] | null
): AutoSignalSlTpConfig {
  return { ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO };
}

export function normalizeSlTpConfig(
  config?: Partial<AutoSignalSlTpConfig> | null,
  symbolOrCode?: SlTpSymbolRef
): AutoSignalSlTpConfig {
  const baseDefault =
    symbolOrCode !== undefined
      ? getDefaultSlTpConfigForSymbol(symbolOrCode)
      : DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG;
  return {
    slEnabled: config?.slEnabled ?? baseDefault.slEnabled,
    slPips:
      config?.slPips !== undefined
        ? normalizeCustomPips(config.slPips)
        : baseDefault.slPips,
    tp1Enabled: config?.tp1Enabled ?? baseDefault.tp1Enabled,
    tp1Pips:
      config?.tp1Pips !== undefined
        ? normalizeCustomPips(config.tp1Pips)
        : baseDefault.tp1Pips,
    tp2Enabled: config?.tp2Enabled ?? baseDefault.tp2Enabled,
    tp2Pips: normalizeCustomPips(config?.tp2Pips),
    tp3Enabled: config?.tp3Enabled ?? baseDefault.tp3Enabled,
    tp3Pips: normalizeCustomPips(config?.tp3Pips),
    beEnabled: config?.beEnabled ?? baseDefault.beEnabled,
    beTriggerMode: normalizeBeTriggerMode(config?.beTriggerMode),
    beTriggerPct:
      config?.beTriggerPct !== undefined
        ? normalizeBeTriggerPct(config.beTriggerPct) ?? baseDefault.beTriggerPct
        : baseDefault.beTriggerPct,
    beTriggerPips: normalizeCustomPips(config?.beTriggerPips),
    beOffsetPips:
      config?.beOffsetPips !== undefined
        ? normalizeBeOffsetPips(config.beOffsetPips)
        : baseDefault.beOffsetPips ?? 0,
  };
}

export function resolveSignalSlTpPrices(params: {
  side: 'BUY' | 'SELL';
  entryPrice: number;
  autoSlPrice: number;
  autoTpPrice?: number;
  rrRatio?: AutoSignalRiskReward;
  symbolCode: string;
  decimals: number;
  pipSize?: number;
  slTpConfig?: Partial<AutoSignalSlTpConfig> | null;
  customSlPips?: number | null;
  customTpPips?: number | null;
}): {
  slPrice: number;
  tp1Price: number;
  tp2Price: number;
  tp3Price: number;
  slEnabled: boolean;
  tp1Enabled: boolean;
  tp2Enabled: boolean;
  tp3Enabled: boolean;
  appliedSlPips: number | null;
  appliedTp1Pips: number | null;
  appliedTp2Pips: number | null;
  appliedTp3Pips: number | null;
  appliedTpPips: number | null;
  beEnabled: boolean;
  beTriggerMode: AutoSignalBeTriggerMode;
  beTriggerPrice: number;
  beLockPrice: number;
  beOffsetPips: number;
  beTriggerRuleLabel: string;
} {
  const {
    side,
    entryPrice,
    autoSlPrice,
    autoTpPrice,
    symbolCode,
    decimals,
    pipSize: explicitPipSize,
    slTpConfig,
    customSlPips,
    customTpPips,
  } = params;
  const dir = side === 'BUY' ? 1 : -1;
  const pipUnit = getPipMultiplier(symbolCode, decimals, explicitPipSize, undefined, entryPrice);
  const minPrice = Math.pow(10, -Math.max(0, Math.min(8, decimals)));

  const baseDefault = getDefaultSlTpConfigForSymbol(symbolCode);
  const slEnabled = slTpConfig?.slEnabled ?? baseDefault.slEnabled;
  const tp1Enabled = slTpConfig?.tp1Enabled ?? baseDefault.tp1Enabled;
  const tp2Enabled = slTpConfig?.tp2Enabled ?? baseDefault.tp2Enabled;
  const tp3Enabled = slTpConfig?.tp3Enabled ?? baseDefault.tp3Enabled;

  const appliedSlPips = normalizeCustomPips(
    slTpConfig
      ? slTpConfig.slPips
      : customSlPips !== undefined
        ? customSlPips
        : baseDefault.slPips
  );
  const legacyTpPips = normalizeCustomPips(customTpPips);
  const appliedTp1Pips = normalizeCustomPips(
    slTpConfig
      ? slTpConfig.tp1Pips
      : customTpPips !== undefined
        ? legacyTpPips
        : baseDefault.tp1Pips
  );
  const appliedTp2Pips = normalizeCustomPips(
    slTpConfig ? slTpConfig.tp2Pips : legacyTpPips
  );
  const appliedTp3Pips = normalizeCustomPips(
    slTpConfig ? slTpConfig.tp3Pips : legacyTpPips
  );

  const slPrice = appliedSlPips
    ? Math.max(
        minPrice,
        roundPriceToDecimals(entryPrice - dir * appliedSlPips * pipUnit, decimals)
      )
    : autoSlPrice;

  const risk = Math.max(minPrice, Math.abs(entryPrice - slPrice));
  const [m1, m2, m3] = getTakeProfitMultipliers();

  const validAutoTp =
    typeof autoTpPrice === 'number' &&
    Number.isFinite(autoTpPrice) &&
    autoTpPrice > 0 &&
    dir * (autoTpPrice - entryPrice) > minPrice
      ? Math.max(minPrice, roundPriceToDecimals(autoTpPrice, decimals))
      : null;
  const autoTpDist = validAutoTp !== null ? Math.max(minPrice, Math.abs(validAutoTp - entryPrice)) : null;

  const tp1Price = appliedTp1Pips
    ? Math.max(
        minPrice,
        roundPriceToDecimals(entryPrice + dir * appliedTp1Pips * pipUnit, decimals)
      )
    : validAutoTp !== null
      ? validAutoTp
      : Math.max(minPrice, roundPriceToDecimals(entryPrice + dir * risk * m1, decimals));

  const tp2Price = appliedTp2Pips
    ? Math.max(
        minPrice,
        roundPriceToDecimals(entryPrice + dir * appliedTp2Pips * pipUnit, decimals)
      )
    : autoTpDist !== null
      ? Math.max(minPrice, roundPriceToDecimals(entryPrice + dir * autoTpDist * 1.5, decimals))
      : Math.max(minPrice, roundPriceToDecimals(entryPrice + dir * risk * m2, decimals));

  const tp3Price = appliedTp3Pips
    ? Math.max(
        minPrice,
        roundPriceToDecimals(entryPrice + dir * appliedTp3Pips * pipUnit, decimals)
      )
    : autoTpDist !== null
      ? Math.max(minPrice, roundPriceToDecimals(entryPrice + dir * autoTpDist * 2.0, decimals))
      : Math.max(minPrice, roundPriceToDecimals(entryPrice + dir * risk * m3, decimals));

  const beEnabled = slTpConfig?.beEnabled ?? DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beEnabled;
  const beTriggerMode = normalizeBeTriggerMode(slTpConfig?.beTriggerMode);
  const beOffsetPips = normalizeBeOffsetPips(
    slTpConfig?.beOffsetPips ?? DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beOffsetPips
  );

  const activeTps: Array<{ slot: 'TP1' | 'TP2' | 'TP3'; price: number }> = [];
  if (tp1Enabled) activeTps.push({ slot: 'TP1', price: tp1Price });
  if (tp2Enabled) activeTps.push({ slot: 'TP2', price: tp2Price });
  if (tp3Enabled) activeTps.push({ slot: 'TP3', price: tp3Price });

  let beTriggerPrice = 0;
  let beLockPrice = 0;
  let beTriggerRuleLabel = 'Off';

  if (beEnabled) {
    beLockPrice = Math.max(
      minPrice,
      roundPriceToDecimals(entryPrice + dir * beOffsetPips * pipUnit, decimals)
    );

    if (beTriggerMode === 'pips') {
      const trigPips = normalizeCustomPips(slTpConfig?.beTriggerPips) ?? 25;
      beTriggerPrice = roundPriceToDecimals(entryPrice + dir * trigPips * pipUnit, decimals);
      beTriggerRuleLabel = `+${trigPips}p`;
    } else if (beTriggerMode === 'tp_pct') {
      const pct =
        normalizeBeTriggerPct(slTpConfig?.beTriggerPct) ??
        DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ??
        20;
      if (activeTps.length >= 1) {
        const refTp = activeTps[0];
        const dist = Math.abs(refTp.price - entryPrice);
        beTriggerPrice = roundPriceToDecimals(entryPrice + dir * dist * (pct / 100), decimals);
        beTriggerRuleLabel = `${pct}% ${refTp.slot}`;
      } else {
        const refDist = slEnabled && risk > minPrice ? risk : 50 * pipUnit;
        beTriggerPrice = roundPriceToDecimals(entryPrice + dir * refDist * (pct / 100), decimals);
        beTriggerRuleLabel = `${pct}% 1R`;
      }
    } else {
      // Adaptive Auto mode: 1 TP -> 50% distance to TP; 2-3 TPs -> First TP Hit; 0 TP -> 1:1 Risk
      if (activeTps.length === 1) {
        const onlyTp = activeTps[0];
        const dist = Math.abs(onlyTp.price - entryPrice);
        beTriggerPrice = roundPriceToDecimals(entryPrice + dir * dist * 0.5, decimals);
        beTriggerRuleLabel = `50% ${onlyTp.slot}`;
      } else if (activeTps.length >= 2) {
        const firstTp = activeTps[0];
        beTriggerPrice = firstTp.price;
        beTriggerRuleLabel = `${firstTp.slot} Hit`;
      } else {
        const refDist = slEnabled && risk > minPrice ? risk : 50 * pipUnit;
        beTriggerPrice = roundPriceToDecimals(entryPrice + dir * refDist, decimals);
        beTriggerRuleLabel = slEnabled ? '1:1 Risk' : '+50p';
      }
    }

    beTriggerPrice = Math.max(
      minPrice,
      dir === 1 ? Math.max(beTriggerPrice, beLockPrice) : Math.min(beTriggerPrice, beLockPrice)
    );
  }

  return {
    slPrice,
    tp1Price,
    tp2Price,
    tp3Price,
    slEnabled,
    tp1Enabled,
    tp2Enabled,
    tp3Enabled,
    appliedSlPips,
    appliedTp1Pips,
    appliedTp2Pips,
    appliedTp3Pips,
    appliedTpPips: null,
    beEnabled,
    beTriggerMode,
    beTriggerPrice,
    beLockPrice,
    beOffsetPips,
    beTriggerRuleLabel,
  };
}


function formatSingleZoneTfTag(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^\d+$/.test(s)) {
    const mins = Number(s);
    if (mins < 60) return `M${mins}`;
    if (mins < 1440) return `H${Math.round(mins / 60)}`;
    if (mins < 10080) return `D${Math.round(mins / 1440)}`;
    return `W${Math.round(mins / 10080)}`;
  }
  const lower = s.toLowerCase();
  if (lower === 'd' || lower === '1d') return 'D1';
  if (lower === 'w' || lower === '1w') return 'W1';
  const mMatch = lower.match(/^(\d+)m$/);
  if (mMatch) return `M${mMatch[1]}`;
  const hMatch = lower.match(/^(\d+)h$/);
  if (hMatch) return `H${hMatch[1]}`;
  const dMatch = lower.match(/^(\d+)d$/);
  if (dMatch) return `D${dMatch[1]}`;
  const wMatch = lower.match(/^(\d+)w$/);
  if (wMatch) return `W${wMatch[1]}`;
  return s.toUpperCase();
}

function formatZoneTfDisplayLabel(timeframeStr: string | undefined, fallbackLabel: string): string {
  if (!timeframeStr || !timeframeStr.trim()) return fallbackLabel;
  const parts = timeframeStr
    .split('&')
    .map((p) => formatSingleZoneTfTag(p))
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' & ') : fallbackLabel;
}

function buildIsolatedTfSettings(
  tfStr: string,
  tfSec: number,
  cfg: AutoSignalIndicatorSettings,
  targetSymbolId?: string,
  targetSymbolCode?: string,
  ignoreSymbolFilter?: boolean
): SmcMtfSettings {
  const isActive = (k: AutoSignalIndicatorKey) =>
    ignoreSymbolFilter || !targetSymbolId
      ? isIndicatorActiveOnTimeframe(cfg, k, tfSec)
      : isIndicatorActiveOnSymbolAndTimeframe(cfg, k, targetSymbolId, tfSec, targetSymbolCode);
  const bbmaActive = isActive('bbma');

  return {
    ...DEFAULT_SMC_MTF_SETTINGS,
    enabled: true,

    showOBs: false,
    showBBs: false,
    showLiquidity: false,
    show_fvg: false,
    show_fvg2: false,
    showTrendlines: false,
    showFibInput: false,
    showFib2Input: false,
    showSessions: false,
    showSR: false,
    showOcl: false,
    showDailyBias: false,
    dailyBiasTF1Enabled: false,
    dailyBiasTF2Enabled: false,

    showKramat: false,
    kramatTF1Enabled: false,
    kramatTF2Enabled: false,

    showVolumeProfile: false,
    showObOs: false,
    showButterfly: false,
    showCandlePatterns: false,
    candlePatternTF1Enabled: false,
    candlePatternTF2Enabled: false,

    // BBMA Oma Ally (Bollinger Bands 20/2 + LWMA 5/10 High/Low + EMA 50)
    showBbma: bbmaActive,
    bbmaTimeframes: bbmaActive ? [tfStr] : [],
    bbmaTF1Enabled: bbmaActive,
    bbmaTF1: tfStr,
    bbmaTF2Enabled: false,
    bbmaTF2: tfStr,
    bbmaTF3Enabled: false,
    bbmaBbPeriod: cfg.bbma.bbmaBbPeriod,
    bbmaBbDeviation: cfg.bbma.bbmaBbDeviation,
    bbmaMaFastPeriod: cfg.bbma.bbmaMaFastPeriod,
    bbmaMaSlowPeriod: cfg.bbma.bbmaMaSlowPeriod,
    bbmaEmaTrendPeriod: cfg.bbma.bbmaEmaTrendPeriod,
    bbmaShowExtreme: cfg.bbma.bbmaShowExtreme,
    bbmaShowMhv: cfg.bbma.bbmaShowMhv,
    bbmaShowCsak: cfg.bbma.bbmaShowCsak,
    bbmaShowMomentum: cfg.bbma.bbmaShowMomentum,
    bbmaShowReentry: cfg.bbma.bbmaShowReentry,
    bbmaZeroLossOnly: cfg.bbma.bbmaZeroLossOnly,
  };
}

function resolveHighestTpStatus(
  tp1HitAtSec: number | undefined,
  tp2HitAtSec: number | undefined,
  tp3HitAtSec: number | undefined
): AutoSignalStatus {
  if (tp3HitAtSec) return 'TP3';
  if (tp2HitAtSec) return 'TP2';
  if (tp1HitAtSec) return 'TP1';
  return 'RUNNING';
}

function computeSignalResultMetrics(params: {
  signal: AutoSignalItem;
  status: AutoSignalStatus;
  slHitAfterTp: boolean;
  tp1HitAtSec?: number;
  tp2HitAtSec?: number;
  tp3HitAtSec?: number;
  livePrice?: number | null;
  closedReason?: AutoSignalItem['closedReason'];
  closedPrice?: number;
}): { resultPips: number; resultR: number } {
  const {
    signal,
    status,
    slHitAfterTp,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    livePrice,
    closedReason,
    closedPrice,
  } = params;
  const isBuy = signal.side === 'BUY';
  const dir = isBuy ? 1 : -1;
  const risk = Math.max(1e-9, Math.abs(signal.entryPrice - signal.slPrice));

  if (status === 'PENDING') {
    return { resultR: 0, resultPips: 0 };
  }

  if (status === 'SL') {
    return {
      resultR: -1,
      resultPips: computePricePips(
        dir * (signal.slPrice - signal.entryPrice),
        signal.symbolCode,
        signal.decimals,
        signal.pipSize,
        undefined,
        signal.entryPrice
      ),
    };
  }

  const hasValidClosedPrice =
    closedReason === 'opposite_signal' &&
    typeof closedPrice === 'number' &&
    Number.isFinite(closedPrice) &&
    closedPrice > 0;
  const beLockExitPrice =
    typeof signal.beLockPrice === 'number' &&
    Number.isFinite(signal.beLockPrice) &&
    signal.beLockPrice > 0
      ? signal.beLockPrice
      : signal.entryPrice;

  if (status === 'TP1' || status === 'TP2' || status === 'TP3') {
    const tp1Active = signal.tp1Enabled !== false;
    const tp2Active = signal.tp2Enabled !== false;
    const tp3Active = signal.tp3Enabled !== false;
    const allEnabledTpsHit =
      (tp1Active || tp2Active || tp3Active) &&
      (!tp1Active || Boolean(tp1HitAtSec)) &&
      (!tp2Active || Boolean(tp2HitAtSec)) &&
      (!tp3Active || Boolean(tp3HitAtSec));

    if (!slHitAfterTp && closedReason !== 'be' && (!hasValidClosedPrice || allEnabledTpsHit)) {
      const targetPrice =
        status === 'TP3'
          ? signal.tp3Price
          : status === 'TP2'
            ? signal.tp2Price
            : signal.tp1Price;
      const reward = Math.abs(targetPrice - signal.entryPrice);
      const delta = dir * (targetPrice - signal.entryPrice);
      return {
        resultR: Number((reward / risk).toFixed(2)),
        resultPips: computePricePips(
          delta,
          signal.symbolCode,
          signal.decimals,
          signal.pipSize,
          undefined,
          signal.entryPrice
        ),
      };
    }

    const enabledSlots: Array<{ hit: boolean; price: number }> = [];
    if (tp1Active) enabledSlots.push({ hit: Boolean(tp1HitAtSec), price: signal.tp1Price });
    if (tp2Active) enabledSlots.push({ hit: Boolean(tp2HitAtSec), price: signal.tp2Price });
    if (tp3Active) enabledSlots.push({ hit: Boolean(tp3HitAtSec), price: signal.tp3Price });

    if (enabledSlots.length > 0) {
      const fallbackExitPrice =
        closedReason === 'be'
          ? beLockExitPrice
          : !slHitAfterTp && hasValidClosedPrice
            ? (closedPrice as number)
            : signal.slPrice;
      let sumDelta = 0;
      let sumR = 0;
      for (const slot of enabledSlots) {
        if (slot.hit) {
          const d = dir * (slot.price - signal.entryPrice);
          sumDelta += d;
          sumR += d / risk;
        } else {
          const d = dir * (fallbackExitPrice - signal.entryPrice);
          sumDelta += d;
          sumR += d / risk;
        }
      }
      return {
        resultR: Number((sumR / enabledSlots.length).toFixed(2)),
        resultPips: computePricePips(
          sumDelta / enabledSlots.length,
          signal.symbolCode,
          signal.decimals,
          signal.pipSize,
          undefined,
          signal.entryPrice
        ),
      };
    }
  }

  if (status === 'RUNNING' && closedReason === 'be') {
    const delta = dir * (beLockExitPrice - signal.entryPrice);
    return {
      resultR: Number((delta / risk).toFixed(2)),
      resultPips: computePricePips(
        delta,
        signal.symbolCode,
        signal.decimals,
        signal.pipSize,
        undefined,
        signal.entryPrice
      ),
    };
  }

  const runningExitPrice = hasValidClosedPrice ? closedPrice : livePrice;
  if (status === 'RUNNING' && typeof runningExitPrice === 'number' && runningExitPrice > 0) {
    const delta = dir * (runningExitPrice - signal.entryPrice);
    return {
      resultR: Number((delta / risk).toFixed(2)),
      resultPips: computePricePips(
        delta,
        signal.symbolCode,
        signal.decimals,
        signal.pipSize,
        undefined,
        signal.entryPrice
      ),
    };
  }

  return { resultR: 0, resultPips: 0 };
}

export function refreshSignalPipsIfStale(
  signal: AutoSignalItem,
  livePrice?: number | null
): AutoSignalItem {
  if (signal.status === 'PENDING') {
    return signal.resultPips === 0 && signal.resultR === 0
      ? signal
      : { ...signal, resultPips: 0, resultR: 0 };
  }
  if (signal.isClosed) {
    if (
      signal.status === 'RUNNING' &&
      signal.closedReason !== 'be' &&
      !(typeof signal.closedPrice === 'number' && signal.closedPrice > 0)
    ) {
      return signal;
    }
  } else if (signal.status === 'RUNNING' && !(typeof livePrice === 'number' && livePrice > 0)) {
    return signal;
  }
  const { resultPips, resultR } = computeSignalResultMetrics({
    signal,
    status: signal.status,
    slHitAfterTp: Boolean(signal.slHitAfterTp),
    tp1HitAtSec: signal.tp1HitAtSec,
    tp2HitAtSec: signal.tp2HitAtSec,
    tp3HitAtSec: signal.tp3HitAtSec,
    livePrice: signal.isClosed ? null : livePrice,
    closedReason: signal.closedReason,
    closedPrice: signal.closedPrice,
  });
  if (Math.abs((signal.resultPips ?? 0) - resultPips) > 0.05 || Math.abs((signal.resultR ?? 0) - resultR) > 0.01) {
    return { ...signal, resultPips, resultR };
  }
  return signal;
}

export function isStaleUnfilledPendingSignal(
  signal: AutoSignalItem,
  livePrice?: number | null,
  nowSec: number = Math.floor(Date.now() / 1000),
  latestBarTime?: number | null
): boolean {
  if (signal.status !== 'PENDING' || signal.isClosed) return false;
  const tfSec = Math.max(60, signal.timeframeSec);

  // If 3+ bars have already formed after the signal candle without ever filling entry, the setup expired
  if (
    typeof latestBarTime === 'number' &&
    Number.isFinite(latestBarTime) &&
    latestBarTime > signal.confirmCandleTime + tfSec * 2
  ) {
    return true;
  }
  if (nowSec - signal.createdAtSec > Math.max(tfSec * 3, 1800)) {
    return true;
  }

  // If live market price already crossed SL or primary TP without ever filling entry, setup is missed/invalidated
  if (typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0) {
    const isBuy = signal.side === 'BUY';
    const slActive = signal.slEnabled !== false;
    const tp1Active = signal.tp1Enabled !== false;
    const tp2Active = signal.tp2Enabled !== false;
    const tp3Active = signal.tp3Enabled !== false;
    const primaryTp = tp1Active
      ? signal.tp1Price
      : tp2Active
        ? signal.tp2Price
        : tp3Active
          ? signal.tp3Price
          : null;
    if (slActive && (isBuy ? livePrice <= signal.slPrice : livePrice >= signal.slPrice)) {
      return true;
    }
    if (
      primaryTp !== null &&
      (isBuy ? livePrice >= primaryTp : livePrice <= primaryTp)
    ) {
      return true;
    }
  }

  return false;
}

export function getPreferredLowerTimeframe(tfSec: number): number | null {
  if (tfSec <= 60) return null;
  if (tfSec <= 1800) return 60; // M3, M5, M15, M30 -> verify with M1
  if (tfSec <= 3600) return 300; // H1 -> verify with M5
  if (tfSec <= 14400) return 900; // H4 -> verify with M15
  if (tfSec <= 86400) return 3600; // D1 -> verify with H1
  return 14400; // W1 -> verify with H4
}

export function getRequiredBbmaHtfTimeframe(tfSec: number): number | null {
  if (tfSec <= 60) return 300; // M1 -> M5
  if (tfSec <= 180) return 900; // M3 -> M15
  if (tfSec <= 300) return 900; // M5 -> M15
  if (tfSec <= 900) return 3600; // M15 -> H1
  if (tfSec <= 1800) return 3600; // M30 -> H1
  if (tfSec <= 3600) return 14400; // H1 -> H4
  if (tfSec <= 14400) return 86400; // H4 -> D1
  if (tfSec <= 86400) return 604800; // D1 -> W1
  return null;
}

export function areIndicatorSubConfigsEqual(
  key: AutoSignalIndicatorKey,
  cfgA: AutoSignalIndicatorSettings,
  cfgB: AutoSignalIndicatorSettings,
  _tfSec?: number
): boolean {
  const a = normalizeIndicatorSettings(cfgA);
  const b = normalizeIndicatorSettings(cfgB);

  if (key === 'bbma') {
    const ba = a.bbma;
    const bb = b.bbma;
    return (
      ba.bbmaBbPeriod === bb.bbmaBbPeriod &&
      ba.bbmaBbDeviation === bb.bbmaBbDeviation &&
      ba.bbmaMaFastPeriod === bb.bbmaMaFastPeriod &&
      ba.bbmaMaSlowPeriod === bb.bbmaMaSlowPeriod &&
      ba.bbmaEmaTrendPeriod === bb.bbmaEmaTrendPeriod &&
      ba.bbmaShowExtreme === bb.bbmaShowExtreme &&
      ba.bbmaShowMhv === bb.bbmaShowMhv &&
      ba.bbmaShowCsak === bb.bbmaShowCsak &&
      ba.bbmaShowMomentum === bb.bbmaShowMomentum &&
      ba.bbmaShowReentry === bb.bbmaShowReentry &&
      ba.bbmaZeroLossOnly === bb.bbmaZeroLossOnly &&
      Boolean(ba.bbmaRequireMtf ?? true) === Boolean(bb.bbmaRequireMtf ?? true)
    );
  }

  if (key === 'grid') {
    const ga = a.grid;
    const gb = b.grid;
    return (
      ga.gridSpacing === gb.gridSpacing &&
      ga.gridDirection === gb.gridDirection &&
      ga.gridRangeMode === gb.gridRangeMode &&
      ga.gridCount === gb.gridCount &&
      ga.gridLookbackBars === gb.gridLookbackBars &&
      ga.gridRangeAtrMult === gb.gridRangeAtrMult &&
      ga.gridManualUpper === gb.gridManualUpper &&
      ga.gridManualLower === gb.gridManualLower &&
      ga.gridStopBelowLower === gb.gridStopBelowLower &&
      ga.gridStopAboveUpper === gb.gridStopAboveUpper &&
      ga.gridTrailEnabled === gb.gridTrailEnabled &&
      ga.gridAutoFlipEnabled === gb.gridAutoFlipEnabled &&
      ga.gridFeePct === gb.gridFeePct &&
      ga.gridMinProfitPct === gb.gridMinProfitPct &&
      ga.gridCooldownBars === gb.gridCooldownBars
    );
  }

  if (key === 'ma') {
    const ma = a.ma;
    const mb = b.ma;
    if (
      ma.maAutoMirrorSell !== mb.maAutoMirrorSell ||
      ma.maTriggerMode !== mb.maTriggerMode ||
      ma.maTriggerLineId !== mb.maTriggerLineId ||
      ma.maCooldownBars !== mb.maCooldownBars ||
      ma.maLines.length !== mb.maLines.length ||
      ma.maBuyRules.length !== mb.maBuyRules.length ||
      ma.maSellRules.length !== mb.maSellRules.length
    ) {
      return false;
    }
    for (let i = 0; i < ma.maLines.length; i++) {
      const la = ma.maLines[i];
      const lb = mb.maLines[i];
      const tfa = getMaLineTimeframes(la);
      const tfb = getMaLineTimeframes(lb);
      if (
        la.id !== lb.id ||
        la.type !== lb.type ||
        la.period !== lb.period ||
        la.source !== lb.source ||
        tfa.length !== tfb.length ||
        tfa.some((v, idx) => v !== tfb[idx])
      ) {
        return false;
      }
    }
    for (let i = 0; i < ma.maBuyRules.length; i++) {
      const ra = ma.maBuyRules[i];
      const rb = mb.maBuyRules[i];
      if (
        ra.leftLineId !== rb.leftLineId ||
        ra.operator !== rb.operator ||
        ra.rightLineId !== rb.rightLineId
      ) {
        return false;
      }
    }
    for (let i = 0; i < ma.maSellRules.length; i++) {
      const ra = ma.maSellRules[i];
      const rb = mb.maSellRules[i];
      if (
        ra.leftLineId !== rb.leftLineId ||
        ra.operator !== rb.operator ||
        ra.rightLineId !== rb.rightLineId
      ) {
        return false;
      }
    }
    return true;
  }

  return false;
}

export function doesSignalMatchIndicatorConfig(
  signal: AutoSignalItem,
  key: AutoSignalIndicatorKey,
  indicatorConfig: AutoSignalIndicatorSettings,
  options?: { checkClosedConfig?: boolean; ignoreSymbolMatch?: boolean }
): boolean {
  const normInd = normalizeIndicatorSettings(indicatorConfig);
  const isActiveMatch = options?.ignoreSymbolMatch
    ? isIndicatorActiveOnTimeframe(normInd, key, signal.timeframeSec)
    : isIndicatorActiveOnSymbolAndTimeframe(
        normInd,
        key,
        signal.symbolId,
        signal.timeframeSec,
        signal.symbolCode
      );
  if (!isActiveMatch) return false;
  const inds =
    Array.isArray(signal.indicators) && signal.indicators.length > 0
      ? signal.indicators
      : signal.primaryIndicator
        ? [signal.primaryIndicator]
        : [];
  if (!inds.includes(key)) return false;
  if ((!signal.isClosed || options?.checkClosedConfig) && signal.configSnapshot?.indicatorConfig) {
    return areIndicatorSubConfigsEqual(
      key,
      signal.configSnapshot.indicatorConfig,
      normInd,
      signal.timeframeSec
    );
  }
  return true;
}

export function isSignalMatchingUserConfig(
  signal: AutoSignalItem,
  signalScope?: { symbolIds?: string[] } | null,
  indicatorConfig?: AutoSignalIndicatorSettings | null,
  options?: { checkClosedConfig?: boolean }
): boolean {
  if (!signal || signal.timeframeSec < 60) return false;

  if (signalScope) {
    if (Array.isArray(signalScope.symbolIds) && signalScope.symbolIds.length > 0) {
      const scopeMatch = signalScope.symbolIds.some((id) =>
        doesStrategyTargetSymbol(id, signal.symbolId, signal.symbolCode)
      );
      if (!scopeMatch) {
        return false;
      }
    }
  }

  if (indicatorConfig) {
    const normInd = normalizeIndicatorSettings(indicatorConfig);
    const inds =
      Array.isArray(signal.indicators) && signal.indicators.length > 0
        ? signal.indicators
        : signal.primaryIndicator
          ? [signal.primaryIndicator]
          : [];
    const activeInds = inds.filter((ind) =>
      isIndicatorActiveOnSymbolAndTimeframe(
        normInd,
        ind,
        signal.symbolId,
        signal.timeframeSec,
        signal.symbolCode
      )
    );
    if (activeInds.length === 0) return false;

    if ((!signal.isClosed || options?.checkClosedConfig) && signal.configSnapshot?.indicatorConfig) {
      const allActiveSubConfigsMatch = activeInds.every((ind) =>
        areIndicatorSubConfigsEqual(
          ind,
          signal.configSnapshot!.indicatorConfig,
          normInd,
          signal.timeframeSec
        )
      );
      if (!allActiveSubConfigsMatch) return false;
    }
  }

  return true;
}

export function isSignalTrulyActive(
  signal: AutoSignalItem,
  opts?: {
    signalScope?: { symbolIds?: string[] } | null;
    indicatorConfig?: AutoSignalIndicatorSettings | null;
    livePrice?: number | null;
    latestBarTime?: number | null;
    nowSec?: number;
  }
): boolean {
  if (!signal || signal.isClosed) return false;
  if (
    signal.status !== 'PENDING' &&
    signal.status !== 'RUNNING' &&
    signal.status !== 'TP1' &&
    signal.status !== 'TP2'
  ) {
    return false;
  }
  if (!isSignalMatchingUserConfig(signal, opts?.signalScope, opts?.indicatorConfig)) {
    return false;
  }
  if (
    signal.status === 'PENDING' &&
    isStaleUnfilledPendingSignal(
      signal,
      opts?.livePrice,
      opts?.nowSec ?? Math.floor(Date.now() / 1000),
      opts?.latestBarTime
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Preserves live-tick entry activation timestamp across subsequent candle-based re-evaluations
 * when the live tick happened within the same activating candle/LTF window.
 */
export function mergePreservedSignalActivation(
  prev: AutoSignalItem | undefined,
  next: AutoSignalItem
): AutoSignalItem {
  if (
    !prev ||
    prev.status === 'PENDING' ||
    next.status === 'PENDING' ||
    prev.verificationMethod !== 'live_tick' ||
    typeof prev.activatedAtSec !== 'number' ||
    !Number.isFinite(prev.activatedAtSec) ||
    typeof next.activatedAtSec !== 'number' ||
    !Number.isFinite(next.activatedAtSec) ||
    next.verificationMethod === 'live_tick'
  ) {
    return next;
  }

  const nextUnitSec =
    next.verificationMethod === 'ltf_candles'
      ? Math.max(60, getPreferredLowerTimeframe(next.timeframeSec) ?? 60)
      : Math.max(60, next.timeframeSec);

  if (
    prev.activatedAtSec >= next.activatedAtSec &&
    prev.activatedAtSec <= next.activatedAtSec + nextUnitSec
  ) {
    return {
      ...next,
      activatedAtSec: prev.activatedAtSec,
      verificationMethod:
        !next.isClosed || next.verificationMethod === 'tf_candles'
          ? 'live_tick'
          : next.verificationMethod,
    };
  }
  return next;
}

/**
 * Evaluates whether a confirmed RUNNING signal qualifies for auto-order execution
 * relative to when Auto-Trade was armed, accounting for bar-open timestamps on candle evaluations.
 */
export function isSignalQualifiedForAutoOrderWindow(
  sig: AutoSignalItem,
  armedAtSec: number,
  nowSec: number
): boolean {
  if (!sig || sig.isClosed) return false;
  // Strictly require confirmed entry activation (RUNNING). Never open market orders on unfilled PENDING signals.
  if (sig.status !== 'RUNNING') return false;
  if (!sig.activatedAtSec || !Number.isFinite(sig.activatedAtSec)) return false;

  const preArmPendingGraceSec = Math.max(900, sig.timeframeSec * 3);
  if (sig.createdAtSec < armedAtSec - preArmPendingGraceSec) return false;

  // Candle-based evaluators store bar-open time in activatedAtSec; causal confirmation completes at bar close.
  const evalUnitSec =
    sig.verificationMethod === 'live_tick'
      ? 0
      : sig.verificationMethod === 'ltf_candles'
        ? Math.max(60, getPreferredLowerTimeframe(sig.timeframeSec) ?? 60)
        : Math.max(60, sig.timeframeSec);
  const activationConfirmSec = sig.activatedAtSec + evalUnitSec;

  if (activationConfirmSec < armedAtSec - 15) return false;
  const maxAge = Math.max(900, sig.timeframeSec * 2);
  if (nowSec - activationConfirmSec > maxAge) return false;
  return true;
}

/**
 * Pure Historical Evaluation strictly from closed OHLC bars AFTER confirmCandleTime.
 * Never consumes livePrice or wall-clock time. Marks intra-bar collision outcomes without clean LTF disambiguation as estimated.
 */
export function evaluateHistoricalSignalFromCandles(
  signal: AutoSignalItem,
  closedTfCandles: Candle[],
  closedLowerTfCandles?: Candle[],
  deterministicEvalSec?: number
): AutoSignalItem {
  const isBuy = signal.side === 'BUY';
  const tfSec = Math.max(1, signal.timeframeSec);
  const afterTime = signal.confirmCandleTime + tfSec;
  const entryGapTol = Math.max(signal.atrValue * 0.08, Math.abs(signal.entryPrice) * 0.00015);

  const slActive = signal.slEnabled !== false;
  const tp1Active = signal.tp1Enabled !== false;
  const tp2Active = signal.tp2Enabled !== false;
  const tp3Active = signal.tp3Enabled !== false;
  const anyTpActive = tp1Active || tp2Active || tp3Active;
  const beTriggerPrice =
    typeof signal.beTriggerPrice === 'number' &&
    Number.isFinite(signal.beTriggerPrice) &&
    signal.beTriggerPrice > 0
      ? signal.beTriggerPrice
      : 0;
  const beLockPrice =
    typeof signal.beLockPrice === 'number' && Number.isFinite(signal.beLockPrice) && signal.beLockPrice > 0
      ? signal.beLockPrice
      : signal.entryPrice;
  const beActive = signal.beEnabled === true && beTriggerPrice > 0 && beLockPrice > 0;
  const ratchetedBeStop = slActive
    ? isBuy
      ? Math.max(signal.slPrice, beLockPrice)
      : Math.min(signal.slPrice, beLockPrice)
    : beLockPrice;
  const priceDecimals = Math.max(0, Math.min(8, Math.round(signal.decimals || 2)));
  const priceEps = Math.pow(10, -priceDecimals) * 0.5;
  const beLockAtTrigger = beActive && Math.abs(beTriggerPrice - ratchetedBeStop) <= priceEps;

  let status: AutoSignalStatus = 'PENDING';
  let activatedAtSec: number | undefined;
  let tp1HitAtSec: number | undefined;
  let tp2HitAtSec: number | undefined;
  let tp3HitAtSec: number | undefined;
  let slHitAtSec: number | undefined;
  let beTriggered = false;
  let beTriggeredAtSec: number | undefined;
  let beHitAtSec: number | undefined;
  let closedAtSec: number | undefined;
  let closedPrice: number | undefined;
  let slHitAfterTp = false;
  let closedReason: AutoSignalItem['closedReason'];
  let isClosed = false;
  let verificationMethod: 'ltf_candles' | 'tf_candles' | 'live_tick' = 'tf_candles';
  let isEstimated = false;
  let estimateReason: 'missing_ltf' | 'ltf_intracandle_collision' | undefined;

  const ltf = closedLowerTfCandles && closedLowerTfCandles.length > 0 ? closedLowerTfCandles : undefined;

  const checkAllEnabledTpsHit = () =>
    anyTpActive &&
    (!tp1Active || Boolean(tp1HitAtSec)) &&
    (!tp2Active || Boolean(tp2HitAtSec)) &&
    (!tp3Active || Boolean(tp3HitAtSec));

  const checkSubCandlesForWindow = (
    winStart: number,
    winEnd: number,
    needsActivation: boolean
  ): boolean => {
    if (!ltf) return false;
    const startIdx = findFirstCandleIndexAtOrAfter(ltf, winStart);
    if (startIdx >= ltf.length || ltf[startIdx].time >= winEnd) return false;

    let usedLtf = false;
    for (let k = startIdx; k < ltf.length; k++) {
      const sub = ltf[k];
      if (sub.time >= winEnd) break;
      usedLtf = true;

      const wasSubPending = status === 'PENDING';
      if (wasSubPending && needsActivation) {
        const touchedEntry =
          sub.low <= signal.entryPrice + entryGapTol &&
          signal.entryPrice - entryGapTol <= sub.high;
        if (!touchedEntry) continue;
        status = 'RUNNING';
        activatedAtSec = sub.time;
      }

      if (isClosed) break;

      const wasBeArmed = beTriggered;
      const hitStopBeforeBar = wasBeArmed
        ? isBuy
          ? beLockAtTrigger
            ? sub.low < ratchetedBeStop - priceEps
            : sub.low <= ratchetedBeStop
          : beLockAtTrigger
            ? sub.high > ratchetedBeStop + priceEps
            : sub.high >= ratchetedBeStop
        : slActive && (isBuy ? sub.low <= signal.slPrice : sub.high >= signal.slPrice);

      const hitTp1 = tp1Active && !tp1HitAtSec && (isBuy ? sub.high >= signal.tp1Price : sub.low <= signal.tp1Price);
      const hitTp2 = tp2Active && !tp2HitAtSec && (isBuy ? sub.high >= signal.tp2Price : sub.low <= signal.tp2Price);
      const hitTp3 = tp3Active && !tp3HitAtSec && (isBuy ? sub.high >= signal.tp3Price : sub.low <= signal.tp3Price);
      const hitBeTrigger =
        beActive &&
        !wasBeArmed &&
        (isBuy ? sub.high >= beTriggerPrice : sub.low <= beTriggerPrice);
      const closeBreachedBeLock = beLockAtTrigger
        ? false
        : isBuy
          ? sub.close < ratchetedBeStop - priceEps
          : sub.close > ratchetedBeStop + priceEps;

      const subHasCollision =
        (wasSubPending && (hitStopBeforeBar || hitTp1 || hitTp2 || hitTp3 || hitBeTrigger)) ||
        (hitStopBeforeBar && (hitTp1 || hitTp2 || hitTp3 || hitBeTrigger)) ||
        (hitBeTrigger && closeBreachedBeLock);

      if (subHasCollision) {
        isEstimated = true;
        estimateReason = 'ltf_intracandle_collision';
      }

      // Conservative resolution within a single lowest-TF sub-candle: existing stop takes precedence
      if (hitStopBeforeBar) {
        closedAtSec = sub.time;
        isClosed = true;
        if (wasBeArmed) {
          beHitAtSec = sub.time;
          closedReason = 'be';
          if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
            status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
          } else {
            status = 'RUNNING';
          }
        } else {
          slHitAtSec = sub.time;
          closedReason = 'sl';
          if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
            slHitAfterTp = true;
            status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
          } else {
            status = 'SL';
          }
        }
        break;
      }

      if (hitBeTrigger) {
        beTriggered = true;
        beTriggeredAtSec = sub.time;
      }

      if (hitTp1) tp1HitAtSec = sub.time;
      if (hitTp2) tp2HitAtSec = sub.time;
      if (hitTp3) tp3HitAtSec = sub.time;
      if (hitTp1 || hitTp2 || hitTp3) {
        status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        if (checkAllEnabledTpsHit()) {
          closedAtSec = sub.time;
          closedReason = 'tp';
          isClosed = true;
          break;
        }
      }

      // If BE armed inside this same sub-bar AND close finished strictly past a distinct BE lock level, close cleanly at BE
      if (!wasBeArmed && beTriggered && closeBreachedBeLock) {
        beHitAtSec = sub.time;
        closedAtSec = sub.time;
        closedReason = 'be';
        isClosed = true;
        if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
          status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        } else {
          status = 'RUNNING';
        }
        break;
      }
    }

    if (usedLtf) {
      verificationMethod = 'ltf_candles';
    }
    return usedLtf;
  };

  if (closedTfCandles && closedTfCandles.length > 0) {
    const startIdx = findFirstCandleIndexAtOrAfter(closedTfCandles, afterTime);

    for (let i = startIdx; i < closedTfCandles.length; i++) {
      if (isClosed) break;
      const bar = closedTfCandles[i];
      if (bar.time < afterTime) continue;

      const barEnd = bar.time + tfSec;
      const wasPending = status === 'PENDING';
      const touchedEntry = wasPending
        ? bar.low <= signal.entryPrice + entryGapTol &&
          signal.entryPrice - entryGapTol <= bar.high
        : true;

      if (wasPending && !touchedEntry) {
        continue;
      }

      const wasBeArmed = beTriggered;
      const hitStopBeforeBar = wasBeArmed
        ? isBuy
          ? beLockAtTrigger
            ? bar.low < ratchetedBeStop - priceEps
            : bar.low <= ratchetedBeStop
          : beLockAtTrigger
            ? bar.high > ratchetedBeStop + priceEps
            : bar.high >= ratchetedBeStop
        : slActive && (isBuy ? bar.low <= signal.slPrice : bar.high >= signal.slPrice);

      const hitTp1 = tp1Active && !tp1HitAtSec && (isBuy ? bar.high >= signal.tp1Price : bar.low <= signal.tp1Price);
      const hitTp2 = tp2Active && !tp2HitAtSec && (isBuy ? bar.high >= signal.tp2Price : bar.low <= signal.tp2Price);
      const hitTp3 = tp3Active && !tp3HitAtSec && (isBuy ? bar.high >= signal.tp3Price : bar.low <= signal.tp3Price);
      const hitBeTrigger =
        beActive &&
        !wasBeArmed &&
        (isBuy ? bar.high >= beTriggerPrice : bar.low <= beTriggerPrice);
      const wickTouchedBeLockOnActivationBar =
        hitBeTrigger &&
        !beLockAtTrigger &&
        (isBuy ? bar.low <= ratchetedBeStop : bar.high >= ratchetedBeStop);

      const hasCollision =
        (wasPending && (hitStopBeforeBar || hitTp1 || hitTp2 || hitTp3 || hitBeTrigger)) ||
        (hitStopBeforeBar && (hitTp1 || hitTp2 || hitTp3 || hitBeTrigger)) ||
        wickTouchedBeLockOnActivationBar;

      if (hasCollision) {
        if (ltf) {
          const resolvedViaLtf = checkSubCandlesForWindow(bar.time, barEnd, wasPending);
          if (resolvedViaLtf) {
            continue;
          }
        }
        // Ambiguous intra-bar touch order without LTF coverage -> mark outcome as estimate
        isEstimated = true;
        estimateReason = 'missing_ltf';
      }

      // No LTF resolution needed or available
      if (wasPending) {
        status = 'RUNNING';
        activatedAtSec = bar.time;
      }

      // Conservative fallback when existing stop and TP are touched inside the same bar without lower-TF clarity
      if (hitStopBeforeBar) {
        closedAtSec = bar.time;
        isClosed = true;
        if (wasBeArmed) {
          beHitAtSec = bar.time;
          closedReason = 'be';
          if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
            status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
          } else {
            status = 'RUNNING';
          }
        } else {
          slHitAtSec = bar.time;
          closedReason = 'sl';
          if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
            slHitAfterTp = true;
            status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
          } else {
            status = 'SL';
          }
        }
        break;
      }

      if (hitBeTrigger) {
        beTriggered = true;
        beTriggeredAtSec = bar.time;
      }

      if (hitTp1) tp1HitAtSec = bar.time;
      if (hitTp2) tp2HitAtSec = bar.time;
      if (hitTp3) tp3HitAtSec = bar.time;
      if (hitTp1 || hitTp2 || hitTp3) {
        status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        if (checkAllEnabledTpsHit()) {
          closedAtSec = bar.time;
          closedReason = 'tp';
          isClosed = true;
          break;
        }
      }

      if (
        !wasBeArmed &&
        beTriggered &&
        !beLockAtTrigger &&
        (isBuy ? bar.close < ratchetedBeStop - priceEps : bar.close > ratchetedBeStop + priceEps)
      ) {
        beHitAtSec = bar.time;
        closedAtSec = bar.time;
        closedReason = 'be';
        isClosed = true;
        if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
          status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        } else {
          status = 'RUNNING';
        }
        break;
      }
    }
  }

  const lastClosedCloseSec =
    closedTfCandles.length > 0
      ? closedTfCandles[closedTfCandles.length - 1].time + tfSec
      : signal.createdAtSec;
  const evalSec = deterministicEvalSec ?? lastClosedCloseSec;

  const { resultR, resultPips } = computeSignalResultMetrics({
    signal,
    status,
    slHitAfterTp,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    livePrice: null,
    closedReason,
    closedPrice,
  });

  return {
    ...signal,
    status,
    activatedAtSec,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    slHitAtSec,
    beTriggered,
    beTriggeredAtSec,
    beHitAtSec,
    closedAtSec,
    slHitAfterTp,
    closedReason,
    closedPrice,
    closedBySignalId: undefined,
    isClosed,
    resultPips,
    resultR,
    verificationMethod,
    isEstimated,
    estimateReason,
    lastEvaluatedAtSec: evalSec,
  };
}

/**
 * Pure Live Evaluation update on top of an already-evaluated open signal.
 * Never mutates closed historical signals.
 */
function shouldActivateImmediateCloseSignalLive(
  signal: AutoSignalItem,
  livePrice: number,
  nowSec: number
): boolean {
  if (signal.status !== 'PENDING' || signal.isClosed) return false;
  const tfSec = Math.max(60, signal.timeframeSec);
  const afterTime = signal.confirmCandleTime + tfSec;
  if (nowSec < afterTime) return false;
  const maxFreshWindowSec = Math.max(120, Math.min(300, tfSec));
  if (nowSec - signal.createdAtSec > maxFreshWindowSec) return false;
  const isCloseEntry =
    Array.isArray(signal.reasons) &&
    signal.reasons.some((r) => String(r || '').includes('Eksekusi Langsung Candle Close'));
  if (!isCloseEntry) return false;

  const isBuy = signal.side === 'BUY';
  if (signal.slEnabled !== false && signal.slPrice > 0) {
    if (isBuy ? livePrice <= signal.slPrice : livePrice >= signal.slPrice) {
      return false;
    }
  }
  const tp1Active = signal.tp1Enabled !== false && signal.tp1Price > 0;
  const tp2Active = signal.tp2Enabled !== false && signal.tp2Price > 0;
  const tp3Active = signal.tp3Enabled !== false && signal.tp3Price > 0;
  const furthestTp = tp3Active
    ? signal.tp3Price
    : tp2Active
      ? signal.tp2Price
      : tp1Active
        ? signal.tp1Price
        : null;
  if (furthestTp !== null && (isBuy ? livePrice >= furthestTp : livePrice <= furthestTp)) {
    return false;
  }
  return true;
}

export function evaluateLiveSignalUpdate(
  signal: AutoSignalItem,
  livePrice: number | null | undefined,
  nowSec: number
): AutoSignalItem {
  if (signal.isClosed || typeof livePrice !== 'number' || !Number.isFinite(livePrice) || livePrice <= 0) {
    return signal;
  }

  const tfSec = Math.max(1, signal.timeframeSec);
  const afterTime = signal.confirmCandleTime + tfSec;
  if (nowSec < afterTime && signal.status === 'PENDING') {
    return signal;
  }

  const isBuy = signal.side === 'BUY';
  const slActive = signal.slEnabled !== false;
  const tp1Active = signal.tp1Enabled !== false;
  const tp2Active = signal.tp2Enabled !== false;
  const tp3Active = signal.tp3Enabled !== false;
  const anyTpActive = tp1Active || tp2Active || tp3Active;
  const beTriggerPrice =
    typeof signal.beTriggerPrice === 'number' && Number.isFinite(signal.beTriggerPrice) && signal.beTriggerPrice > 0
      ? signal.beTriggerPrice
      : 0;
  const beLockPrice =
    typeof signal.beLockPrice === 'number' && Number.isFinite(signal.beLockPrice) && signal.beLockPrice > 0
      ? signal.beLockPrice
      : signal.entryPrice;
  const beActive = signal.beEnabled === true && beTriggerPrice > 0 && beLockPrice > 0;
  const ratchetedBeStop = slActive
    ? isBuy
      ? Math.max(signal.slPrice, beLockPrice)
      : Math.min(signal.slPrice, beLockPrice)
    : beLockPrice;
  const priceDecimals = Math.max(0, Math.min(8, Math.round(signal.decimals || 2)));
  const priceEps = Math.pow(10, -priceDecimals) * 0.5;
  const beLockAtTrigger = beActive && Math.abs(beTriggerPrice - ratchetedBeStop) <= priceEps;

  let status: AutoSignalStatus = signal.status;
  let activatedAtSec = signal.activatedAtSec;
  let tp1HitAtSec = signal.tp1HitAtSec;
  let tp2HitAtSec = signal.tp2HitAtSec;
  let tp3HitAtSec = signal.tp3HitAtSec;
  let slHitAtSec = signal.slHitAtSec;
  let beTriggered = Boolean(signal.beTriggered);
  let beTriggeredAtSec = signal.beTriggeredAtSec;
  let beHitAtSec = signal.beHitAtSec;
  let closedAtSec = signal.closedAtSec;
  let slHitAfterTp = Boolean(signal.slHitAfterTp);
  let closedReason = signal.closedReason;
  let isClosed = false;
  let verificationMethod = signal.verificationMethod;

  if (status === 'PENDING') {
    const entryGapTol = Math.max(signal.atrValue * 0.08, Math.abs(signal.entryPrice) * 0.00015);
    const touchedLiveEntry = isBuy
      ? livePrice <= signal.entryPrice + entryGapTol
      : livePrice >= signal.entryPrice - entryGapTol;
    if (touchedLiveEntry || shouldActivateImmediateCloseSignalLive(signal, livePrice, nowSec)) {
      status = 'RUNNING';
      activatedAtSec = nowSec;
      verificationMethod = 'live_tick';
    }
  }

  if (status !== 'PENDING') {
    const wasBeArmed = beTriggered;
    const hitStopLive = wasBeArmed
      ? isBuy
        ? beLockAtTrigger
          ? livePrice < ratchetedBeStop - priceEps
          : livePrice <= ratchetedBeStop
        : beLockAtTrigger
          ? livePrice > ratchetedBeStop + priceEps
          : livePrice >= ratchetedBeStop
      : slActive && (isBuy ? livePrice <= signal.slPrice : livePrice >= signal.slPrice);
    const hitTp1Live = tp1Active && !tp1HitAtSec && (isBuy ? livePrice >= signal.tp1Price : livePrice <= signal.tp1Price);
    const hitTp2Live = tp2Active && !tp2HitAtSec && (isBuy ? livePrice >= signal.tp2Price : livePrice <= signal.tp2Price);
    const hitTp3Live = tp3Active && !tp3HitAtSec && (isBuy ? livePrice >= signal.tp3Price : livePrice <= signal.tp3Price);
    const hitBeTriggerLive =
      beActive && !wasBeArmed && (isBuy ? livePrice >= beTriggerPrice : livePrice <= beTriggerPrice);

    if (hitStopLive) {
      closedAtSec = nowSec;
      isClosed = true;
      verificationMethod = 'live_tick';
      if (wasBeArmed) {
        beHitAtSec = nowSec;
        closedReason = 'be';
        if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
          status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        } else {
          status = 'RUNNING';
        }
      } else {
        slHitAtSec = nowSec;
        closedReason = 'sl';
        if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
          slHitAfterTp = true;
          status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        } else {
          status = 'SL';
        }
      }
    } else {
      if (hitBeTriggerLive) {
        beTriggered = true;
        beTriggeredAtSec = beTriggeredAtSec ?? nowSec;
        verificationMethod = 'live_tick';
      }
      if (hitTp1Live) tp1HitAtSec = nowSec;
      if (hitTp2Live) tp2HitAtSec = nowSec;
      if (hitTp3Live) tp3HitAtSec = nowSec;
      if (hitTp1Live || hitTp2Live || hitTp3Live) {
        status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        verificationMethod = 'live_tick';
      }
      const allEnabledTpsHit =
        anyTpActive &&
        (!tp1Active || Boolean(tp1HitAtSec)) &&
        (!tp2Active || Boolean(tp2HitAtSec)) &&
        (!tp3Active || Boolean(tp3HitAtSec));
      if (allEnabledTpsHit) {
        status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
        closedAtSec = closedAtSec ?? nowSec;
        closedReason = 'tp';
        isClosed = true;
      }
    }
  }

  const { resultR, resultPips } = computeSignalResultMetrics({
    signal,
    status,
    slHitAfterTp,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    livePrice: isClosed ? null : livePrice,
    closedReason,
  });

  return {
    ...signal,
    status,
    activatedAtSec,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    slHitAtSec,
    beTriggered,
    beTriggeredAtSec,
    beHitAtSec,
    closedAtSec,
    slHitAfterTp,
    closedReason,
    isClosed,
    resultPips,
    resultR,
    verificationMethod,
    lastEvaluatedAtSec: nowSec,
  };
}

/**
 * Evaluates a single signal's chronological status progression strictly from closed OHLC bars AFTER
 * confirmCandleTime (Historical Evaluation), and only applies Live Evaluation if still open and livePrice is active.
 */
export function evaluateSignalStatusFromCandles(
  signal: AutoSignalItem,
  tfCandles: Candle[],
  lowerTfCandles: Candle[] | undefined,
  livePrice?: number | null,
  nowSec?: number,
  options?: { evaluationMode?: 'historical' | 'live' }
): AutoSignalItem {
  const tfSec = Math.max(1, signal.timeframeSec);
  const isHistoricalMode =
    options?.evaluationMode === 'historical' ||
    (nowSec === undefined && (livePrice === undefined || livePrice === null));

  let closedTf = tfCandles || [];
  let closedLtf = lowerTfCandles;
  let evalCloseLimit = Infinity;

  if (nowSec !== undefined) {
    let endIdx = closedTf.length;
    while (endIdx > 0 && closedTf[endIdx - 1].time + tfSec > nowSec) {
      endIdx--;
    }
    if (endIdx < closedTf.length) {
      closedTf = closedTf.slice(0, endIdx);
    }
    evalCloseLimit = nowSec;
  } else if (closedTf.length > 0) {
    evalCloseLimit = closedTf[closedTf.length - 1].time + tfSec;
  }

  if (closedLtf && closedLtf.length > 0 && Number.isFinite(evalCloseLimit)) {
    const ltfGran = getPreferredLowerTimeframe(tfSec) ?? 60;
    const cut = closedLtf.findIndex((c) => c.time + ltfGran > evalCloseLimit);
    if (cut !== -1) {
      closedLtf = closedLtf.slice(0, cut);
    }
  }

  const deterministicEvalSec =
    closedTf.length > 0
      ? closedTf[closedTf.length - 1].time + tfSec
      : signal.createdAtSec;

  const histRaw = evaluateHistoricalSignalFromCandles(
    signal,
    closedTf,
    closedLtf,
    isHistoricalMode ? deterministicEvalSec : nowSec ?? deterministicEvalSec
  );
  const hist = mergePreservedSignalActivation(signal, histRaw);

  if (isHistoricalMode || hist.isClosed) {
    return hist;
  }

  const effectiveLiveNow = nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0) {
    return evaluateLiveSignalUpdate(hist, livePrice, effectiveLiveNow);
  }
  return hist;
}

/**
 * Ultra-fast O(1) live price tick check for an open signal without re-scanning historical candles.
 * Only transitions state when livePrice actually crosses Entry, SL, TP1, TP2, or TP3.
 */
export function evaluateSignalLiveTickFast(
  signal: AutoSignalItem,
  livePrice: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): AutoSignalItem {
  if (signal.isClosed || !Number.isFinite(livePrice) || livePrice <= 0) {
    return signal;
  }

  const tfSec = Math.max(60, signal.timeframeSec);
  const afterTime = signal.confirmCandleTime + tfSec;
  if (nowSec < afterTime && signal.status === 'PENDING') {
    return signal;
  }

  const isBuy = signal.side === 'BUY';
  const slActive = signal.slEnabled !== false;
  const tp1Active = signal.tp1Enabled !== false;
  const tp2Active = signal.tp2Enabled !== false;
  const tp3Active = signal.tp3Enabled !== false;
  const anyTpActive = tp1Active || tp2Active || tp3Active;
  const beTriggerPrice =
    typeof signal.beTriggerPrice === 'number' && Number.isFinite(signal.beTriggerPrice) && signal.beTriggerPrice > 0
      ? signal.beTriggerPrice
      : 0;
  const beLockPrice =
    typeof signal.beLockPrice === 'number' && Number.isFinite(signal.beLockPrice) && signal.beLockPrice > 0
      ? signal.beLockPrice
      : signal.entryPrice;
  const beActive = signal.beEnabled === true && beTriggerPrice > 0 && beLockPrice > 0;
  const ratchetedBeStop = slActive
    ? isBuy
      ? Math.max(signal.slPrice, beLockPrice)
      : Math.min(signal.slPrice, beLockPrice)
    : beLockPrice;
  const priceDecimals = Math.max(0, Math.min(8, Math.round(signal.decimals || 2)));
  const priceEps = Math.pow(10, -priceDecimals) * 0.5;
  const beLockAtTrigger = beActive && Math.abs(beTriggerPrice - ratchetedBeStop) <= priceEps;

  let status: AutoSignalStatus = signal.status;
  let activatedAtSec = signal.activatedAtSec;
  let tp1HitAtSec = signal.tp1HitAtSec;
  let tp2HitAtSec = signal.tp2HitAtSec;
  let tp3HitAtSec = signal.tp3HitAtSec;
  let slHitAtSec = signal.slHitAtSec;
  let beTriggered = Boolean(signal.beTriggered);
  let beTriggeredAtSec = signal.beTriggeredAtSec;
  let beHitAtSec = signal.beHitAtSec;
  let closedAtSec = signal.closedAtSec;
  let slHitAfterTp = Boolean(signal.slHitAfterTp);
  let closedReason = signal.closedReason;
  let isClosed = false;
  let changed = false;

  if (status === 'PENDING') {
    const entryGapTol = Math.max(signal.atrValue * 0.08, Math.abs(signal.entryPrice) * 0.00015);
    const touchedLiveEntry = isBuy
      ? livePrice <= signal.entryPrice + entryGapTol
      : livePrice >= signal.entryPrice - entryGapTol;
    if (!touchedLiveEntry && !shouldActivateImmediateCloseSignalLive(signal, livePrice, nowSec)) {
      return signal;
    }
    status = 'RUNNING';
    activatedAtSec = nowSec;
    changed = true;
  }

  const wasBeArmed = beTriggered;
  const hitStopLive = wasBeArmed
    ? isBuy
      ? beLockAtTrigger
        ? livePrice < ratchetedBeStop - priceEps
        : livePrice <= ratchetedBeStop
      : beLockAtTrigger
        ? livePrice > ratchetedBeStop + priceEps
        : livePrice >= ratchetedBeStop
    : slActive && (isBuy ? livePrice <= signal.slPrice : livePrice >= signal.slPrice);
  const hitTp1Live = tp1Active && !tp1HitAtSec && (isBuy ? livePrice >= signal.tp1Price : livePrice <= signal.tp1Price);
  const hitTp2Live = tp2Active && !tp2HitAtSec && (isBuy ? livePrice >= signal.tp2Price : livePrice <= signal.tp2Price);
  const hitTp3Live = tp3Active && !tp3HitAtSec && (isBuy ? livePrice >= signal.tp3Price : livePrice <= signal.tp3Price);
  const hitBeTriggerLive =
    beActive && !wasBeArmed && (isBuy ? livePrice >= beTriggerPrice : livePrice <= beTriggerPrice);

  if (hitStopLive) {
    closedAtSec = nowSec;
    isClosed = true;
    changed = true;
    if (wasBeArmed) {
      beHitAtSec = nowSec;
      closedReason = 'be';
      if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
        status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
      } else {
        status = 'RUNNING';
      }
    } else {
      slHitAtSec = nowSec;
      closedReason = 'sl';
      if (tp1HitAtSec || tp2HitAtSec || tp3HitAtSec) {
        slHitAfterTp = true;
        status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
      } else {
        status = 'SL';
      }
    }
  } else {
    if (hitBeTriggerLive) {
      beTriggered = true;
      beTriggeredAtSec = beTriggeredAtSec ?? nowSec;
      changed = true;
    }
    if (hitTp1Live) {
      tp1HitAtSec = nowSec;
      changed = true;
    }
    if (hitTp2Live) {
      tp2HitAtSec = nowSec;
      changed = true;
    }
    if (hitTp3Live) {
      tp3HitAtSec = nowSec;
      changed = true;
    }
    if (hitTp1Live || hitTp2Live || hitTp3Live) {
      status = resolveHighestTpStatus(tp1HitAtSec, tp2HitAtSec, tp3HitAtSec);
      const allEnabledTpsHit =
        anyTpActive &&
        (!tp1Active || Boolean(tp1HitAtSec)) &&
        (!tp2Active || Boolean(tp2HitAtSec)) &&
        (!tp3Active || Boolean(tp3HitAtSec));
      if (allEnabledTpsHit) {
        closedAtSec = nowSec;
        closedReason = 'tp';
        isClosed = true;
      }
    }
  }

  if (!changed) {
    return signal;
  }

  const { resultR, resultPips } = computeSignalResultMetrics({
    signal,
    status,
    slHitAfterTp,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    livePrice: isClosed ? null : livePrice,
    closedReason,
  });

  return {
    ...signal,
    status,
    activatedAtSec,
    tp1HitAtSec,
    tp2HitAtSec,
    tp3HitAtSec,
    slHitAtSec,
    beTriggered,
    beTriggeredAtSec,
    beHitAtSec,
    closedAtSec,
    slHitAfterTp,
    closedReason,
    isClosed,
    resultPips,
    resultR,
    verificationMethod: 'live_tick',
    lastEvaluatedAtSec: nowSec,
  };
}

/**
 * Closes an open signal early when an opposite-direction signal confirms/activates
 * on the same symbol & timeframe, locking its realized result at the closing price.
 */
export function closeSignalByOppositeSignal(
  signal: AutoSignalItem,
  opts: {
    closedAtSec: number;
    closedPrice: number;
    closedBySignalId?: string;
  }
): AutoSignalItem {
  if (signal.isClosed) return signal;
  const closeTime = Math.max(signal.createdAtSec, Math.round(opts.closedAtSec));
  const validClosePx =
    typeof opts.closedPrice === 'number' && Number.isFinite(opts.closedPrice) && opts.closedPrice > 0
      ? roundPriceToDecimals(opts.closedPrice, signal.decimals)
      : signal.entryPrice;

  if (signal.status === 'PENDING') {
    return {
      ...signal,
      isClosed: true,
      closedAtSec: closeTime,
      closedPrice: validClosePx,
      closedReason: 'opposite_signal',
      closedBySignalId: opts.closedBySignalId,
      resultPips: 0,
      resultR: 0,
      lastEvaluatedAtSec: Math.max(signal.lastEvaluatedAtSec, closeTime),
    };
  }

  const { resultR, resultPips } = computeSignalResultMetrics({
    signal,
    status: signal.status,
    slHitAfterTp: Boolean(signal.slHitAfterTp),
    tp1HitAtSec: signal.tp1HitAtSec,
    tp2HitAtSec: signal.tp2HitAtSec,
    tp3HitAtSec: signal.tp3HitAtSec,
    livePrice: null,
    closedReason: 'opposite_signal',
    closedPrice: validClosePx,
  });

  return {
    ...signal,
    isClosed: true,
    closedAtSec: closeTime,
    closedPrice: validClosePx,
    closedReason: 'opposite_signal',
    closedBySignalId: opts.closedBySignalId,
    resultPips,
    resultR,
    lastEvaluatedAtSec: Math.max(signal.lastEvaluatedAtSec, closeTime),
  };
}

function sliceCandlesClosedBeforeCutoff(
  candles: Candle[],
  granularitySec: number,
  cutoffSec: number
): Candle[] {
  if (!candles || candles.length === 0) return [];
  const len = candles.length;
  if (candles[len - 1].time + granularitySec <= cutoffSec) return candles;
  let lo = 0;
  let hi = len - 1;
  let endIdx = len;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time + granularitySec > cutoffSec) {
      endIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return endIdx === len ? candles : candles.slice(0, endIdx);
}

function isOppositeAutoCloseEnabledForIndicator(
  indKey: string,
  indicatorConfig?: AutoSignalIndicatorSettings | null
): boolean {
  if (!indicatorConfig) return true;
  if (!(indKey in indicatorConfig)) return true;
  return getStrategyBotRules(indicatorConfig, indKey as AutoSignalIndicatorKey)
    .autoCloseOnOppositeSignal;
}

function isSignalChronologicallyEarlier(prev: AutoSignalItem, curr: AutoSignalItem): boolean {
  if (prev.timeframeSec === curr.timeframeSec) {
    if (prev.confirmCandleTime !== curr.confirmCandleTime) {
      return prev.confirmCandleTime < curr.confirmCandleTime;
    }
    return prev.createdAtSec < curr.createdAtSec;
  }
  const prevEventSec = prev.activatedAtSec ?? prev.createdAtSec;
  const currEventSec = curr.activatedAtSec ?? curr.createdAtSec;
  if (prevEventSec !== currEventSec) {
    return prevEventSec < currEventSec;
  }
  if (prev.createdAtSec !== curr.createdAtSec) {
    return prev.createdAtSec < curr.createdAtSec;
  }
  if (prev.confirmCandleTime !== curr.confirmCandleTime) {
    return prev.confirmCandleTime < curr.confirmCandleTime;
  }
  return prev.id < curr.id;
}

/**
 * Causal chronological pass: whenever an activated signal enters on a symbol+timeframe,
 * any earlier still-open opposite-side signal on the same symbol+timeframe is bounded
 * strictly before the new signal's activation time and auto-closed at the opposite entry price.
 */
export function applyCausalOppositeSignalAutoClose(
  signals: AutoSignalItem[],
  closedTfCandles: Candle[],
  closedLowerTfCandles?: Candle[],
  indicatorConfig?: AutoSignalIndicatorSettings | null
): AutoSignalItem[] {
  if (!signals || signals.length <= 1) return signals;

  const sorted = [...signals].sort(
    (a, b) =>
      (a.activatedAtSec ?? a.createdAtSec) - (b.activatedAtSec ?? b.createdAtSec) ||
      a.confirmCandleTime - b.confirmCandleTime ||
      a.createdAtSec - b.createdAtSec
  );

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    if (curr.status === 'PENDING' && (!curr.activatedAtSec || curr.isClosed)) continue;

    const currInd = curr.primaryIndicator || curr.indicators?.[0] || 'unknown';
    if (!isOppositeAutoCloseEnabledForIndicator(currInd, indicatorConfig)) {
      continue;
    }

    const closeTime = curr.activatedAtSec ?? curr.createdAtSec;
    const closePrice = curr.entryPrice;

    for (let j = 0; j < sorted.length; j++) {
      if (i === j) continue;
      const prev = sorted[j];
      const prevInd = prev.primaryIndicator || prev.indicators?.[0] || 'unknown';
      if (
        prev.symbolId !== curr.symbolId ||
        prev.timeframeSec !== curr.timeframeSec ||
        prevInd !== currInd ||
        prev.side === curr.side
      ) {
        continue;
      }
      if (!isSignalChronologicallyEarlier(prev, curr)) {
        continue;
      }
      if (prev.isClosed && prev.closedAtSec !== undefined && prev.closedAtSec <= closeTime) {
        continue;
      }

      const boundedTf = sliceCandlesClosedBeforeCutoff(closedTfCandles, prev.timeframeSec, closeTime);
      const ltfGran = getPreferredLowerTimeframe(prev.timeframeSec) ?? 60;
      const boundedLtf =
        closedLowerTfCandles && closedLowerTfCandles.length > 0
          ? sliceCandlesClosedBeforeCutoff(closedLowerTfCandles, ltfGran, closeTime)
          : undefined;

      const bounded = evaluateHistoricalSignalFromCandles(prev, boundedTf, boundedLtf, closeTime);
      if (bounded.isClosed) {
        sorted[j] = bounded;
      } else {
        sorted[j] = closeSignalByOppositeSignal(bounded, {
          closedAtSec: closeTime,
          closedPrice: closePrice,
          closedBySignalId: curr.id,
        });
      }
    }
  }

  return sorted;
}

/**
 * Reconciles persisted/live signals so any open signal whose opposite-side signal on the
 * same symbol+strategy (across all configured timeframes) has already confirmed/activated is closed cleanly.
 */
export function reconcileOppositeSignalsList(
  signals: AutoSignalItem[],
  options?: { indicatorConfig?: AutoSignalIndicatorSettings | null }
): {
  nextSignals: AutoSignalItem[];
  changed: AutoSignalItem[];
} {
  if (!signals || signals.length <= 1) {
    return { nextSignals: signals || [], changed: [] };
  }

  const nextSignals = [...signals];
  const byGroup = new Map<string, number[]>();

  for (let idx = 0; idx < nextSignals.length; idx++) {
    const s = nextSignals[idx];
    if (
      options?.indicatorConfig &&
      !isSignalMatchingUserConfig(s, undefined, options.indicatorConfig, { checkClosedConfig: true })
    ) {
      continue;
    }
    const indKey = s.primaryIndicator || s.indicators?.[0] || 'unknown';
    if (!isOppositeAutoCloseEnabledForIndicator(indKey, options?.indicatorConfig)) {
      continue;
    }
    const key = `${s.symbolId}_${indKey}`;
    let group = byGroup.get(key);
    if (!group) {
      group = [];
      byGroup.set(key, group);
    }
    group.push(idx);
  }

  const changed: AutoSignalItem[] = [];
  for (const indices of byGroup.values()) {
    if (indices.length <= 1) continue;
    indices.sort(
      (ia, ib) =>
        (nextSignals[ia].activatedAtSec ?? nextSignals[ia].createdAtSec) -
          (nextSignals[ib].activatedAtSec ?? nextSignals[ib].createdAtSec) ||
        nextSignals[ia].createdAtSec - nextSignals[ib].createdAtSec ||
        nextSignals[ia].confirmCandleTime - nextSignals[ib].confirmCandleTime
    );

    for (let p = 0; p < indices.length; p++) {
      const currIdx = indices[p];
      const curr = nextSignals[currIdx];
      if (curr.status === 'PENDING' && (!curr.activatedAtSec || curr.isClosed)) continue;

      const closeTime = curr.activatedAtSec ?? curr.createdAtSec;
      const closePrice = curr.entryPrice;

      for (let q = 0; q < indices.length; q++) {
        if (p === q) continue;
        const prevIdx = indices[q];
        const prev = nextSignals[prevIdx];
        if (prev.side === curr.side || prev.isClosed) {
          continue;
        }
        if (!isSignalChronologicallyEarlier(prev, curr)) {
          continue;
        }
        const closedPrev = closeSignalByOppositeSignal(prev, {
          closedAtSec: closeTime,
          closedPrice: closePrice,
          closedBySignalId: curr.id,
        });
        if (closedPrev !== prev) {
          nextSignals[prevIdx] = closedPrev;
          changed.push(closedPrev);
        }
      }
    }
  }

  return { nextSignals, changed };
}

export function reconcileOppositeSignalsWithCandles(
  signals: AutoSignalItem[],
  resolveCandles: (symbolId: string, timeframeSec: number) => {
    tfCandles?: Candle[];
    lowerTfCandles?: Candle[];
  },
  options?: { indicatorConfig?: AutoSignalIndicatorSettings | null }
): { nextSignals: AutoSignalItem[]; changed: AutoSignalItem[] } {
  if (!signals || signals.length <= 1) {
    return { nextSignals: signals || [], changed: [] };
  }

  const nextSignals = [...signals];
  const byGroup = new Map<string, number[]>();

  for (let idx = 0; idx < nextSignals.length; idx++) {
    const s = nextSignals[idx];
    if (
      options?.indicatorConfig &&
      !isSignalMatchingUserConfig(s, undefined, options.indicatorConfig, { checkClosedConfig: true })
    ) {
      continue;
    }
    const indKey = s.primaryIndicator || s.indicators?.[0] || 'unknown';
    if (!isOppositeAutoCloseEnabledForIndicator(indKey, options?.indicatorConfig)) {
      continue;
    }
    const key = `${s.symbolId}_${indKey}`;
    let group = byGroup.get(key);
    if (!group) {
      group = [];
      byGroup.set(key, group);
    }
    group.push(idx);
  }

  const changed: AutoSignalItem[] = [];
  for (const indices of byGroup.values()) {
    if (indices.length <= 1) continue;
    indices.sort(
      (ia, ib) =>
        (nextSignals[ia].activatedAtSec ?? nextSignals[ia].createdAtSec) -
          (nextSignals[ib].activatedAtSec ?? nextSignals[ib].createdAtSec) ||
        nextSignals[ia].createdAtSec - nextSignals[ib].createdAtSec ||
        nextSignals[ia].confirmCandleTime - nextSignals[ib].confirmCandleTime
    );

    for (let p = 0; p < indices.length; p++) {
      const currIdx = indices[p];
      const curr = nextSignals[currIdx];
      if (curr.status === 'PENDING' && (!curr.activatedAtSec || curr.isClosed)) continue;

      const closeTime = curr.activatedAtSec ?? curr.createdAtSec;
      const closePrice = curr.entryPrice;

      for (let q = 0; q < indices.length; q++) {
        if (p === q) continue;
        const prevIdx = indices[q];
        const prev = nextSignals[prevIdx];
        if (prev.side === curr.side) continue;
        if (!isSignalChronologicallyEarlier(prev, curr)) continue;
        if (prev.isClosed && prev.closedAtSec !== undefined && prev.closedAtSec <= closeTime) {
          continue;
        }

        const { tfCandles, lowerTfCandles } = resolveCandles(prev.symbolId, prev.timeframeSec);
        let nextPrev: AutoSignalItem = prev;
        if (tfCandles && tfCandles.length > 0) {
          const boundedTf = sliceCandlesClosedBeforeCutoff(tfCandles, prev.timeframeSec, closeTime);
          const ltfGran = getPreferredLowerTimeframe(prev.timeframeSec) ?? 60;
          const boundedLtf =
            lowerTfCandles && lowerTfCandles.length > 0
              ? sliceCandlesClosedBeforeCutoff(lowerTfCandles, ltfGran, closeTime)
              : undefined;
          const bounded = evaluateHistoricalSignalFromCandles(prev, boundedTf, boundedLtf, closeTime);
          nextPrev = bounded.isClosed
            ? bounded
            : closeSignalByOppositeSignal(bounded, {
                closedAtSec: closeTime,
                closedPrice: closePrice,
                closedBySignalId: curr.id,
              });
        } else if (!prev.isClosed) {
          nextPrev = closeSignalByOppositeSignal(prev, {
            closedAtSec: closeTime,
            closedPrice: closePrice,
            closedBySignalId: curr.id,
          });
        }

        if (nextPrev !== prev) {
          nextSignals[prevIdx] = nextPrev;
          changed.push(nextPrev);
        }
      }
    }
  }

  return { nextSignals, changed };
}

export function applySignalSlTpConfig(
  signal: AutoSignalItem,
  slTpConfig: Partial<AutoSignalSlTpConfig> | null | undefined,
  rrRatio: AutoSignalRiskReward = 3
): AutoSignalItem {
  const autoSlPrice =
    typeof signal.autoSlPrice === 'number' && signal.autoSlPrice > 0
      ? signal.autoSlPrice
      : signal.slPrice;
  const effectiveConfig: AutoSignalSlTpConfig = normalizeSlTpConfig(slTpConfig, signal.symbolCode);
  const {
    slPrice,
    tp1Price,
    tp2Price,
    tp3Price,
    slEnabled,
    tp1Enabled,
    tp2Enabled,
    tp3Enabled,
    appliedSlPips,
    appliedTp1Pips,
    appliedTp2Pips,
    appliedTp3Pips,
    beEnabled,
    beTriggerMode,
    beTriggerPrice,
    beLockPrice,
    beOffsetPips,
    beTriggerRuleLabel,
  } = resolveSignalSlTpPrices({
    side: signal.side,
    entryPrice: signal.entryPrice,
    autoSlPrice,
    autoTpPrice: signal.autoTpPrice,
    rrRatio,
    symbolCode: signal.symbolCode,
    decimals: signal.decimals,
    pipSize: signal.pipSize,
    slTpConfig: effectiveConfig,
  });

  const nextConfigSnapshot = signal.configSnapshot
    ? computeAutoSignalConfigSnapshot({
        capturedAtSec: signal.configSnapshot.capturedAtSec,
        timeframeSec: signal.timeframeSec,
        timeframeLabel: signal.timeframeLabel,
        rrRatio: 3,
        indicatorConfig: signal.configSnapshot.indicatorConfig,
        slTpConfig: effectiveConfig,
      })
    : undefined;

  return {
    ...signal,
    rrRatio: 3,
    autoSlPrice,
    ...(typeof signal.autoTpPrice === 'number' ? { autoTpPrice: signal.autoTpPrice } : {}),
    slPrice,
    tp1Price,
    tp2Price,
    tp3Price,
    slEnabled,
    tp1Enabled,
    tp2Enabled,
    tp3Enabled,
    customSlPips: appliedSlPips,
    customTp1Pips: appliedTp1Pips,
    customTp2Pips: appliedTp2Pips,
    customTp3Pips: appliedTp3Pips,
    customTpPips: null,
    beEnabled,
    beTriggerMode,
    beTriggerPrice,
    beLockPrice,
    beOffsetPips,
    beTriggerRuleLabel,
    ...(nextConfigSnapshot ? { configSnapshot: nextConfigSnapshot } : {}),
  };
}

export interface OpenOrderSlTpSyncInput {
  signal: AutoSignalItem;
  slTpConfig: Partial<AutoSignalSlTpConfig> | null | undefined;
  autoTradeSlEnabled: boolean;
  currentBrokerSl: number | null | undefined;
  currentBrokerTp: number | null | undefined;
  livePrice: number | null | undefined;
  bidPrice?: number | null;
  askPrice?: number | null;
  minStopDistance?: number | null;
  brokerOpenPrice?: number | null;
  brokerDecimals?: number | null;
  brokerPipSize?: number | null;
}

export interface OpenOrderSlTpSyncPatch {
  shouldModify: boolean;
  desiredSl: number;
  desiredTp: number;
  nextSl: number;
  nextTp: number;
  slDiffers: boolean;
  tpDiffers: boolean;
  beActivated: boolean;
  beLockPrice: number | null;
  syncedSignal: AutoSignalItem;
}

export function computeAdaptiveBrokerSlippagePoints(
  brokerSym?: {
    symbol?: string;
    digits?: number;
    pipSize?: number;
    spread?: number;
  } | null,
  fallbackSymbolCode?: string
): number {
  const rawSym = String(brokerSym?.symbol || fallbackSymbolCode || '').trim();
  const hasDigits =
    typeof brokerSym?.digits === 'number' &&
    Number.isFinite(brokerSym.digits) &&
    brokerSym.digits >= 0 &&
    brokerSym.digits <= 8;
  const digits = hasDigits ? Math.round(brokerSym!.digits!) : /jpy/i.test(rawSym) ? 3 : 5;
  const point = Math.pow(10, -digits);
  const pipSize =
    typeof brokerSym?.pipSize === 'number' && Number.isFinite(brokerSym.pipSize) && brokerSym.pipSize > 0
      ? brokerSym.pipSize
      : getPipMultiplier(rawSym, digits, undefined, undefined, undefined);
  const pointsPerPip =
    point > 0 && pipSize > 0 ? Math.max(1, Math.round(pipSize / point)) : digits === 5 || digits === 3 ? 10 : 1;
  const spreadPoints =
    typeof brokerSym?.spread === 'number' && Number.isFinite(brokerSym.spread) && brokerSym.spread > 0
      ? Math.round(brokerSym.spread)
      : 0;
  const baseTolerance = Math.max(pointsPerPip * 3, Math.round(spreadPoints * 1.5), 15);
  return Math.max(10, Math.min(500, baseTolerance));
}

export function computeOpenOrderSlTpSyncPatch(
  input: OpenOrderSlTpSyncInput
): OpenOrderSlTpSyncPatch {
  const hasBrokerDigits =
    typeof input.brokerDecimals === 'number' &&
    Number.isFinite(input.brokerDecimals) &&
    input.brokerDecimals >= 0 &&
    input.brokerDecimals <= 8;
  const hasBrokerPipSize =
    typeof input.brokerPipSize === 'number' &&
    Number.isFinite(input.brokerPipSize) &&
    input.brokerPipSize > 0;
  const baseSignal =
    hasBrokerDigits || hasBrokerPipSize
      ? {
          ...input.signal,
          ...(hasBrokerDigits ? { decimals: Math.round(input.brokerDecimals!) } : {}),
          ...(hasBrokerPipSize ? { pipSize: input.brokerPipSize! } : {}),
        }
      : input.signal;

  const syncedSignal = applySignalSlTpConfig(baseSignal, input.slTpConfig, 3);
  const decimals = Math.max(0, Math.min(8, Math.round(syncedSignal.decimals || 2)));
  const minPrice = Math.pow(10, -decimals);
  const roundPx = (px: number) =>
    Number.isFinite(px) && px > 0 ? Number(px.toFixed(decimals)) : 0;

  const isBuy = syncedSignal.side === 'BUY';
  const dir = isBuy ? 1 : -1;
  const pipUnit = getPipMultiplier(
    syncedSignal.symbolCode,
    decimals,
    syncedSignal.pipSize,
    undefined,
    syncedSignal.entryPrice
  );

  const curSl =
    typeof input.currentBrokerSl === 'number' &&
    Number.isFinite(input.currentBrokerSl) &&
    input.currentBrokerSl > 0
      ? roundPx(input.currentBrokerSl)
      : 0;
  const curTp =
    typeof input.currentBrokerTp === 'number' &&
    Number.isFinite(input.currentBrokerTp) &&
    input.currentBrokerTp > 0
      ? roundPx(input.currentBrokerTp)
      : 0;
  const livePx =
    typeof input.livePrice === 'number' && Number.isFinite(input.livePrice) && input.livePrice > 0
      ? input.livePrice
      : 0;
  const bidPx =
    typeof input.bidPrice === 'number' && Number.isFinite(input.bidPrice) && input.bidPrice > 0
      ? input.bidPrice
      : 0;
  const askPx =
    typeof input.askPrice === 'number' && Number.isFinite(input.askPrice) && input.askPrice > 0
      ? input.askPrice
      : 0;
  // In MetaTrader, BUY orders close at Bid and SELL orders close at Ask; SL/TP distance validation uses that closing side
  const closingPx = isBuy ? (bidPx || livePx || askPx) : (askPx || livePx || bidPx);

  const hasBrokerOpenPrice =
    typeof input.brokerOpenPrice === 'number' &&
    Number.isFinite(input.brokerOpenPrice) &&
    input.brokerOpenPrice > 0;
  const brokerEntry = hasBrokerOpenPrice ? input.brokerOpenPrice! : syncedSignal.entryPrice;

  let desiredSl =
    !input.autoTradeSlEnabled || syncedSignal.slEnabled === false || syncedSignal.slPrice <= 0
      ? 0
      : syncedSignal.customSlPips && syncedSignal.customSlPips > 0 && hasBrokerOpenPrice
        ? roundPx(Math.max(minPrice, brokerEntry - dir * syncedSignal.customSlPips * pipUnit))
        : roundPx(syncedSignal.slPrice);

  const beTriggerPrice =
    typeof syncedSignal.beTriggerPrice === 'number' &&
    Number.isFinite(syncedSignal.beTriggerPrice) &&
    syncedSignal.beTriggerPrice > 0
      ? syncedSignal.beTriggerPrice
      : 0;
  const beActive = syncedSignal.beEnabled === true && beTriggerPrice > 0;
  const beTriggerDist = beActive ? Math.abs(beTriggerPrice - syncedSignal.entryPrice) : 0;
  const brokerBeTriggerPrice =
    beActive && brokerEntry > 0 ? roundPx(Math.max(minPrice, brokerEntry + dir * beTriggerDist)) : 0;

  const eps = Math.pow(10, -decimals) * 0.5;
  const liveCrossedBe =
    beActive &&
    (hasBrokerOpenPrice
      ? (closingPx > 0 &&
          brokerBeTriggerPrice > 0 &&
          (isBuy ? closingPx >= brokerBeTriggerPrice : closingPx <= brokerBeTriggerPrice)) ||
        (closingPx <= 0 &&
          livePx > 0 &&
          brokerBeTriggerPrice > 0 &&
          (isBuy ? livePx >= brokerBeTriggerPrice : livePx <= brokerBeTriggerPrice))
      : (livePx > 0 && (isBuy ? livePx >= beTriggerPrice : livePx <= beTriggerPrice)) ||
        (closingPx > 0 && (isBuy ? closingPx >= beTriggerPrice : closingPx <= beTriggerPrice)));
  const alreadyLockedAtBrokerBe =
    beActive && curSl > eps && brokerEntry > 0 && (isBuy ? curSl >= brokerEntry - eps : curSl <= brokerEntry + eps);
  const beArmedForBroker = Boolean(
    beActive &&
      (liveCrossedBe ||
        alreadyLockedAtBrokerBe ||
        (!hasBrokerOpenPrice && syncedSignal.beTriggered))
  );

  const beOffsetPips = normalizeBeOffsetPips(syncedSignal.beOffsetPips ?? 0);
  const computedBrokerBeLock =
    beArmedForBroker && brokerEntry > 0
      ? roundPx(Math.max(minPrice, brokerEntry + dir * beOffsetPips * pipUnit))
      : null;

  const explicitBuffer =
    typeof input.minStopDistance === 'number' &&
    Number.isFinite(input.minStopDistance) &&
    input.minStopDistance >= 0
      ? input.minStopDistance
      : pipUnit * 0.3;
  const stopClearance = Math.max(minPrice, explicitBuffer);

  if (beArmedForBroker && computedBrokerBeLock && computedBrokerBeLock > 0) {
    const ratcheted =
      desiredSl > 0
        ? isBuy
          ? Math.max(desiredSl, computedBrokerBeLock)
          : Math.min(desiredSl, computedBrokerBeLock)
        : computedBrokerBeLock;
    desiredSl = roundPx(ratcheted);

    // If full BE lock sits at/above current Bid (BUY) or at/below current Ask (SELL) — e.g. when Trigger == Lock —
    // immediately pull SL up to the closest broker-permitted level and ratchet to full BE lock as price advances.
    if (closingPx > 0) {
      const tooCloseToMarket = isBuy
        ? desiredSl > closingPx - stopClearance + eps * 0.1
        : desiredSl < closingPx + stopClearance - eps * 0.1;
      if (tooCloseToMarket) {
        const clampedSafeSl = roundPx(
          isBuy ? Math.max(minPrice, closingPx - stopClearance) : closingPx + stopClearance
        );
        const improvesCurrentSl =
          curSl <= eps || (isBuy ? clampedSafeSl > curSl + eps : clampedSafeSl < curSl - eps);
        if (clampedSafeSl > 0 && improvesCurrentSl) {
          desiredSl = clampedSafeSl;
        }
      }
    }

    // Never widen SL backwards behind an already tighter broker SL once BE is armed
    if (curSl > eps && (isBuy ? desiredSl < curSl - eps : desiredSl > curSl + eps)) {
      desiredSl = curSl;
    }
  }

  let desiredTp = 0;
  if (syncedSignal.tp3Enabled !== false && syncedSignal.tp3Price > 0) {
    desiredTp =
      syncedSignal.customTp3Pips && syncedSignal.customTp3Pips > 0 && hasBrokerOpenPrice
        ? roundPx(Math.max(minPrice, brokerEntry + dir * syncedSignal.customTp3Pips * pipUnit))
        : roundPx(syncedSignal.tp3Price);
  } else if (syncedSignal.tp2Enabled !== false && syncedSignal.tp2Price > 0) {
    desiredTp =
      syncedSignal.customTp2Pips && syncedSignal.customTp2Pips > 0 && hasBrokerOpenPrice
        ? roundPx(Math.max(minPrice, brokerEntry + dir * syncedSignal.customTp2Pips * pipUnit))
        : roundPx(syncedSignal.tp2Price);
  } else if (syncedSignal.tp1Enabled !== false && syncedSignal.tp1Price > 0) {
    desiredTp =
      syncedSignal.customTp1Pips && syncedSignal.customTp1Pips > 0 && hasBrokerOpenPrice
        ? roundPx(Math.max(minPrice, brokerEntry + dir * syncedSignal.customTp1Pips * pipUnit))
        : roundPx(syncedSignal.tp1Price);
  }

  const slDiffers = desiredSl === 0 ? curSl > eps : Math.abs(curSl - desiredSl) > eps;
  const tpDiffers = desiredTp === 0 ? curTp > eps : Math.abs(curTp - desiredTp) > eps;

  const slCanApply =
    slDiffers &&
    (desiredSl === 0 ||
      (closingPx > 0 &&
        (isBuy
          ? desiredSl <= closingPx - minPrice + eps * 0.1
          : desiredSl >= closingPx + minPrice - eps * 0.1)));
  const tpCanApply =
    tpDiffers &&
    (desiredTp === 0 ||
      (closingPx > 0 &&
        (isBuy
          ? desiredTp >= closingPx + minPrice - eps * 0.1
          : desiredTp <= closingPx - minPrice + eps * 0.1)));

  const nextSl = slCanApply ? desiredSl : curSl;
  const nextTp = tpCanApply ? desiredTp : curTp;

  const beActivated = Boolean(
    beArmedForBroker &&
      slCanApply &&
      computedBrokerBeLock &&
      desiredSl > 0 &&
      (isBuy ? desiredSl > brokerEntry - eps : desiredSl < brokerEntry + eps) &&
      (curSl <= eps || (isBuy ? curSl < desiredSl - eps : curSl > desiredSl + eps))
  );

  return {
    shouldModify: slCanApply || tpCanApply,
    desiredSl,
    desiredTp,
    nextSl,
    nextTp,
    slDiffers,
    tpDiffers,
    beActivated,
    beLockPrice: computedBrokerBeLock,
    syncedSignal,
  };
}

export function recomputeSignalForRiskReward(
  signal: AutoSignalItem,
  newRrRatio: AutoSignalRiskReward,
  tfCandles: Candle[],
  lowerTfCandles: Candle[] | undefined,
  livePrice?: number | null,
  nowSec: number = Math.floor(Date.now() / 1000),
  customSlPips?: number | null,
  customTpPips?: number | null,
  slTpConfig?: Partial<AutoSignalSlTpConfig> | null,
  options?: { includeClosed?: boolean }
): AutoSignalItem {
  // Keep closed historical signals immutable unless caller explicitly opts in with OHLC candles
  if (signal.isClosed && !options?.includeClosed) {
    return signal;
  }
  if (signal.isClosed && options?.includeClosed) {
    if (!tfCandles || tfCandles.length === 0) {
      return signal;
    }
    const tfSec = Math.max(60, signal.timeframeSec);
    const afterTime = signal.confirmCandleTime + tfSec;
    const firstBarTime = tfCandles[0].time;
    const lastBarTime = tfCandles[tfCandles.length - 1].time;
    // Never overwrite a closed historical outcome with incomplete/truncated candle history
    if (
      firstBarTime > afterTime ||
      lastBarTime < afterTime ||
      (signal.closedAtSec !== undefined && signal.closedAtSec > lastBarTime + tfSec)
    ) {
      return signal;
    }
  }

  const symbolDefault = getDefaultSlTpConfigForSymbol(signal.symbolCode);
  const effectiveConfig: AutoSignalSlTpConfig = slTpConfig
    ? normalizeSlTpConfig(slTpConfig, signal.symbolCode)
    : normalizeSlTpConfig({
        slEnabled: signal.slEnabled ?? symbolDefault.slEnabled,
        slPips:
          customSlPips !== undefined
            ? customSlPips
            : signal.customSlPips !== undefined
              ? signal.customSlPips
              : symbolDefault.slPips,
        tp1Enabled: signal.tp1Enabled ?? symbolDefault.tp1Enabled,
        tp1Pips:
          customTpPips !== undefined
            ? customTpPips
            : signal.customTp1Pips !== undefined
              ? signal.customTp1Pips
              : symbolDefault.tp1Pips,
        tp2Enabled: signal.tp2Enabled ?? symbolDefault.tp2Enabled,
        tp2Pips: customTpPips !== undefined ? customTpPips : signal.customTp2Pips ?? null,
        tp3Enabled: signal.tp3Enabled ?? symbolDefault.tp3Enabled,
        tp3Pips: customTpPips !== undefined ? customTpPips : signal.customTp3Pips ?? null,
        beEnabled: signal.beEnabled ?? symbolDefault.beEnabled,
        beTriggerMode: signal.beTriggerMode ?? symbolDefault.beTriggerMode,
        beOffsetPips: signal.beOffsetPips ?? symbolDefault.beOffsetPips,
      }, signal.symbolCode);

  const updatedBase = applySignalSlTpConfig(signal, effectiveConfig, newRrRatio);
  if (!tfCandles || tfCandles.length === 0) {
    const withLive =
      typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
        ? evaluateLiveSignalUpdate(updatedBase, livePrice, nowSec)
        : updatedBase;
    return refreshSignalPipsIfStale(withLive, livePrice);
  }
  return evaluateSignalStatusFromCandles(updatedBase, tfCandles, lowerTfCandles, livePrice, nowSec);
}

/**
 * Reconstructs historical and live non-repaint signals strictly from authentic closed OHLC candles
 * for a single timeframe without any look-ahead bias or chart interference.
 */
export function scanTimeframeSignalsCausal(input: ScanTimeframeInput): AutoSignalItem[] {
  const {
    symbol,
    timeframeSec,
    timeframeLabel,
    tfCandles,
    lowerTfCandles,
    slTpConfig,
    slPips: customSlPips,
    tpPips: customTpPips,
    livePrice,
  } = input;

  const symbolDefault = getDefaultSlTpConfigForSymbol(symbol.code);
  const effectiveSlTpConfig = slTpConfig
    ? normalizeSlTpConfig(slTpConfig, symbol.code)
    : normalizeSlTpConfig({
        slEnabled: symbolDefault.slEnabled,
        slPips:
          customSlPips !== undefined
            ? customSlPips
            : symbolDefault.slPips,
        tp1Enabled: symbolDefault.tp1Enabled,
        tp1Pips:
          customTpPips !== undefined
            ? customTpPips
            : symbolDefault.tp1Pips,
        tp2Enabled: symbolDefault.tp2Enabled,
        tp2Pips: customTpPips,
        tp3Enabled: symbolDefault.tp3Enabled,
        tp3Pips: customTpPips,
      }, symbol.code);

  if (!tfCandles || tfCandles.length < 35 || timeframeSec < 60) return [];

  const isHistoricalMode =
    input.evaluationMode === 'historical' ||
    (input.nowSec === undefined && (livePrice === undefined || livePrice === null));
  const nowSec = input.nowSec ?? 0;
  const tfSec = Math.max(60, timeframeSec);

  // Clean & chronologically sort candles
  const sorted = tfCandles
    .filter(
      (c) =>
        c &&
        Number.isFinite(c.time) &&
        c.time > 0 &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.close > 0
    )
    .slice()
    .sort((a, b) => a.time - b.time);

  if (sorted.length < 35) return [];

  // Strict non-repaint gate: exclude any unclosed bar when evaluating relative to nowSec
  let closedCandles: Candle[];
  if (input.nowSec !== undefined) {
    let closedEnd = sorted.length;
    while (closedEnd > 0 && sorted[closedEnd - 1].time + tfSec > nowSec) {
      closedEnd--;
    }
    if (closedEnd < 35) return [];
    closedCandles = sorted.slice(0, closedEnd);
  } else {
    closedCandles = sorted;
  }
  if (closedCandles.length < 35) return [];

  const tfParam = formatEngineTimeframeParam(tfSec);
  const effectiveIndicatorConfig = normalizeIndicatorSettings(input.indicatorConfig, {
    symbolId: symbol.id,
    slTpConfig: effectiveSlTpConfig,
  });

  const isKeyActiveHere = (k: AutoSignalIndicatorKey) =>
    input.ignoreStrategySymbolFilter
      ? isIndicatorActiveOnTimeframe(effectiveIndicatorConfig, k, tfSec)
      : isIndicatorActiveOnSymbolAndTimeframe(
          effectiveIndicatorConfig,
          k,
          symbol.id,
          tfSec,
          symbol.code
        );

  const bbmaActiveOnTf = isKeyActiveHere('bbma');
  const gridActiveOnTf = isKeyActiveHere('grid');
  const maActiveOnTf = isKeyActiveHere('ma');
  if (!bbmaActiveOnTf && !gridActiveOnTf && !maActiveOnTf) {
    return [];
  }

  const isolatedSettings = buildIsolatedTfSettings(
    tfParam,
    tfSec,
    effectiveIndicatorConfig,
    symbol.id,
    symbol.code,
    input.ignoreStrategySymbolFilter
  );
  const cacheMap = new Map<string, { candles: Candle[]; tfSeconds: number; label: string }>();

  // Register causally trimmed MTF/HTF candle caches (both Worker and main thread) with zero look-ahead
  const lastClosedBar = closedCandles[closedCandles.length - 1];
  const maxAllowedCloseTime = lastClosedBar.time + tfSec;
  const effectiveEvalSec = isHistoricalMode
    ? maxAllowedCloseTime
    : Math.max(maxAllowedCloseTime, nowSec || maxAllowedCloseTime);

  const causalHtfCaches: Record<number, Candle[]> = {
    [tfSec]: closedCandles,
  };
  if (input.htfCandlesByTf) {
    for (const [rawSecKey, rawArr] of Object.entries(input.htfCandlesByTf)) {
      const mtfSec = Number(rawSecKey);
      if (!Number.isFinite(mtfSec) || mtfSec <= 0 || mtfSec === tfSec) continue;
      if (!Array.isArray(rawArr) || rawArr.length === 0) continue;
      const sliced = sliceCandlesClosedBeforeCutoff(rawArr, mtfSec, maxAllowedCloseTime);
      if (sliced.length > 0) {
        causalHtfCaches[mtfSec] = sliced;
      }
    }
  }
  const preferredLtfSec = getPreferredLowerTimeframe(tfSec);
  let closedLowerTfCandles: Candle[] | undefined;
  if (Array.isArray(lowerTfCandles) && lowerTfCandles.length > 0) {
    const ltfGran = preferredLtfSec ?? 60;
    const slicedLtf = sliceCandlesClosedBeforeCutoff(lowerTfCandles, ltfGran, maxAllowedCloseTime);
    if (slicedLtf.length > 0) {
      closedLowerTfCandles = slicedLtf;
      if (ltfGran === 60 && !causalHtfCaches[60] && tfSec > 60) {
        causalHtfCaches[60] = slicedLtf;
      }
    }
  }
  const causalMaHtfCaches: Record<number, Candle[]> = {
    ...causalHtfCaches,
  };
  if (input.maHtfCandlesByTf) {
    for (const [rawSecKey, rawArr] of Object.entries(input.maHtfCandlesByTf)) {
      const mtfSec = Number(rawSecKey);
      if (!Number.isFinite(mtfSec) || mtfSec <= 0 || mtfSec === tfSec) continue;
      if (!Array.isArray(rawArr) || rawArr.length === 0) continue;
      const sliced = sliceCandlesClosedBeforeCutoff(rawArr, mtfSec, maxAllowedCloseTime);
      if (sliced.length > 0) {
        causalMaHtfCaches[mtfSec] = sliced;
      }
    }
  }
  registerHtfCacheForMap(cacheMap, causalHtfCaches);

  // Lazy per-strategy SL/TP & deterministic config snapshot cache (avoids building snapshots for inactive strategies)
  const effectiveSlTpByInd: Partial<Record<AutoSignalIndicatorKey, AutoSignalSlTpConfig>> = {};
  const snapshotTemplateByInd: Partial<Record<AutoSignalIndicatorKey, AutoSignalConfigSnapshot>> = {};
  const getEffectiveSlTpForInd = (k: AutoSignalIndicatorKey): AutoSignalSlTpConfig => {
    let resolved = effectiveSlTpByInd[k];
    if (!resolved) {
      resolved = getStrategySlTpConfig(
        effectiveIndicatorConfig,
        k,
        effectiveSlTpConfig,
        symbol.code
      );
      effectiveSlTpByInd[k] = resolved;
    }
    return resolved;
  };
  const getSnapshotTemplateForInd = (k: AutoSignalIndicatorKey): AutoSignalConfigSnapshot => {
    let tpl = snapshotTemplateByInd[k];
    if (!tpl) {
      tpl = computeAutoSignalConfigSnapshot({
        capturedAtSec: maxAllowedCloseTime,
        timeframeSec: tfSec,
        timeframeLabel,
        rrRatio: 3,
        indicatorConfig: effectiveIndicatorConfig,
        slTpConfig: getEffectiveSlTpForInd(k),
      });
      snapshotTemplateByInd[k] = tpl;
    }
    return tpl;
  };

  const protectionBypassed = Boolean(input.bypassProtectionFilters);
  const botRulesByInd: Partial<Record<AutoSignalIndicatorKey, AutoSignalBotExecutionRules>> = {};
  const getBotRulesForInd = (k: AutoSignalIndicatorKey): AutoSignalBotExecutionRules => {
    let resolved = botRulesByInd[k];
    if (!resolved) {
      resolved = getStrategyBotRules(effectiveIndicatorConfig, k, input.botExecutionRules ?? null);
      botRulesByInd[k] = resolved;
    }
    return resolved;
  };
  const causalNewsBlockCache = new Map<string, boolean>();
  const causalHmrBlockCache = new Map<string, boolean>();
  const existingSignalIdSet =
    Array.isArray(input.existingSignalIds) && input.existingSignalIds.length > 0
      ? new Set(input.existingSignalIds)
      : null;
  const protectedSignalIdSet =
    Array.isArray(input.protectedSignalIds) && input.protectedSignalIds.length > 0
      ? new Set(input.protectedSignalIds)
      : null;
  const blockedSignalIdSet =
    Array.isArray(input.blockedSignalIds) && input.blockedSignalIds.length > 0
      ? new Set(input.blockedSignalIds)
      : null;
  const economicEventsList = Array.isArray(input.economicEvents) ? input.economicEvents : [];
  const guardSymbolCode = input.liveGuard?.brokerSymbol || symbol.code;
  const guardDecimals = input.liveGuard?.decimals ?? symbol.decimals;
  const guardPipSize = input.liveGuard?.pipSize ?? symbol.pipSize;
  const hmrSymbolInfo = input.liveGuard?.session
    ? resolveSymbolInfoForGuard(guardSymbolCode, guardDecimals, guardPipSize)
    : null;
  const liveLookbackWindowSec = Math.max(tfSec * 3, 600);
  const isBarInLiveCreationWindow = (createdAtSec: number): boolean =>
    !isHistoricalMode &&
    createdAtSec <= effectiveEvalSec + 60 &&
    effectiveEvalSec - createdAtSec <= liveLookbackWindowSec;

  const isProtectionBlockingSignal = (params: {
    barIdx: number;
    createdAtSec: number;
    candId: string;
    indKey: AutoSignalIndicatorKey;
    side: 'BUY' | 'SELL';
    entryPrice: number;
    stopLoss: number | null;
  }): boolean => {
    if (protectionBypassed) return false;
    const { createdAtSec, candId, indKey, side, entryPrice, stopLoss } = params;
    if (protectedSignalIdSet?.has(candId)) return false;
    const inLiveWindow = isBarInLiveCreationWindow(createdAtSec);
    if (blockedSignalIdSet?.has(candId)) {
      return true;
    }
    const rules = getBotRulesForInd(indKey);

    // 1. Causal Economic News Filter at candle close timestamp
    if (rules.newsFilterEnabled && economicEventsList.length > 0) {
      const newsKey = `${createdAtSec}:${rules.newsImpactScope}:${rules.newsBeforeMinutes}:${rules.newsAfterMinutes}`;
      let newsBlocked = causalNewsBlockCache.get(newsKey);
      let newsReason = '';
      if (newsBlocked === undefined || (newsBlocked && inLiveWindow && input.onProtectionBlocked)) {
        const newsRes = evaluateInstitutionalNewsFilter({
          symbolCode: guardSymbolCode,
          economicEvents: economicEventsList,
          rules,
          nowSec: createdAtSec,
        });
        newsBlocked = newsRes.blocked;
        newsReason = newsRes.reason || 'Filter News aktif';
        causalNewsBlockCache.set(newsKey, newsBlocked);
      }
      if (newsBlocked) {
        if (inLiveWindow) {
          input.blockedIdsOut?.push(candId);
          input.onProtectionBlocked?.({
            candId,
            indKey,
            side,
            timeframeLabel,
            reasonCode: 'news_window',
            reason: newsReason || 'Filter News aktif',
            isTransient: true,
          });
        }
        return true;
      }
    }

    // 2. Causal Broker HMR Window Filter at candle close timestamp
    if (rules.hmrFilterEnabled && hmrSymbolInfo && input.liveGuard?.session) {
      const hmrKey = `${createdAtSec}:${rules.hmrGuardMode}`;
      let hmrBlocked = causalHmrBlockCache.get(hmrKey);
      let hmrReason = '';
      let hmrCode = 'hmr_active';
      if (hmrBlocked === undefined || (hmrBlocked && inLiveWindow && input.onProtectionBlocked)) {
        const hmrCheck = evaluateInstitutionalHmrGuard({
          session: input.liveGuard.session,
          summary: null,
          openTrades: [],
          symbolInfo: hmrSymbolInfo,
          economicEvents: economicEventsList,
          brokerSpread: null,
          lotSize: rules.lotSize,
          entryPrice,
          rules,
          nowSec: createdAtSec,
        });
        hmrBlocked =
          hmrCheck.blocked &&
          (hmrCheck.reasonCode === 'hmr_active' || hmrCheck.reasonCode === 'hmr_imminent');
        hmrCode = hmrCheck.reasonCode || 'hmr_active';
        hmrReason = hmrCheck.reason || 'Jendela HMR broker aktif';
        causalHmrBlockCache.set(hmrKey, hmrBlocked);
      }
      if (hmrBlocked) {
        if (inLiveWindow) {
          input.blockedIdsOut?.push(candId);
          input.onProtectionBlocked?.({
            candId,
            indKey,
            side,
            timeframeLabel,
            reasonCode: hmrCode,
            reason: hmrReason || 'Jendela HMR broker aktif',
            isTransient: true,
          });
        }
        return true;
      }
    }

    // 3. Live Entry Protection (Filter Spread, live HMR free-margin & Live News)
    // Only gates newly created live signals so transient live spread/margin spikes never erase older signals.
    const isAlreadyPersisted = Boolean(existingSignalIdSet?.has(candId));
    if (
      inLiveWindow &&
      !isAlreadyPersisted &&
      (rules.newsFilterEnabled || rules.hmrFilterEnabled || rules.spreadFilterEnabled)
    ) {
      const liveGuard = input.liveGuard;
      const guardRes = evaluateInstitutionalEntryGuard({
        symbolCode: symbol.code,
        brokerSymbol: liveGuard?.brokerSymbol,
        decimals: guardDecimals,
        pipSize: guardPipSize,
        timeframeLabel,
        entryPrice,
        stopLoss,
        bid: liveGuard?.bid ?? null,
        ask: liveGuard?.ask ?? null,
        spreadPrice: liveGuard?.spreadPrice ?? null,
        spreadPoints: liveGuard?.spreadPoints ?? null,
        session: liveGuard?.session ?? null,
        summary: liveGuard?.summary ?? null,
        openTrades: liveGuard?.openTrades,
        economicEvents: economicEventsList,
        rules,
        nowSec: effectiveEvalSec,
      });
      if (!guardRes.allowed) {
        input.onProtectionBlocked?.({
          candId,
          indKey,
          side,
          timeframeLabel,
          reasonCode: guardRes.reasonCode || 'protected',
          reason: guardRes.reason || guardRes.reasonCode || 'Tertahan filter proteksi',
          isTransient: true,
        });
        return true;
      }
    }

    return false;
  };

  // Reuse existing MasterFX indicator engines with Duo MTF settings
  const baseSliceSig = buildCandleSliceSig(closedCandles);
  const atrCacheKey = `atr|${baseSliceSig}`;
  const atrs =
    getCausalZoneCache<number[]>(atrCacheKey) ??
    setCausalZoneCache(atrCacheKey, computeAtr(closedCandles, 14));

  const bbmaSubKey = JSON.stringify(effectiveIndicatorConfig.bbma);
  const bbmaTfStr = secondsToMtfParam(tfSec);
  const bbmaSeries =
    bbmaActiveOnTf && closedCandles.length >= 15
      ? (() => {
          const cacheKey = `bbma|${symbol.id}|${bbmaTfStr}|${baseSliceSig}|${maxAllowedCloseTime}|${bbmaSubKey}`;
          const cached = getCausalZoneCache<ReturnType<typeof calculateBbmaEngine>>(cacheKey);
          if (cached) return cached;
          return setCausalZoneCache(
            cacheKey,
            calculateBbmaEngine(
              closedCandles,
              tfSec,
              {
                ...isolatedSettings,
                showBbma: true,
                bbmaTimeframes: [bbmaTfStr],
                bbmaTF1Enabled: true,
                bbmaTF1: bbmaTfStr,
                bbmaTF2Enabled: false,
                bbmaTF3Enabled: false,
              },
              symbol.id,
              cacheMap,
              { causalSignalMode: true, maxAllowedCloseTime }
            )
          );
        })()
      : [];

  // Authentic Oma Ally MTF confirmation series (strictly causal: uses only closed HTF bars)
  const bbmaRequireMtf = effectiveIndicatorConfig.bbma.bbmaRequireMtf ?? true;
  const availableHtfSecs = Object.keys(causalHtfCaches)
    .map(Number)
    .filter((s) => Number.isFinite(s) && s > tfSec && (causalHtfCaches[s]?.length ?? 0) >= 4)
    .sort((a, b) => a - b);
  const immediateHtfSec = availableHtfSecs.length > 0 ? availableHtfSecs[0] : null;
  const htfBbmaSeries =
    bbmaActiveOnTf && bbmaRequireMtf && immediateHtfSec !== null
      ? (() => {
          const htfTfStr = secondsToMtfParam(immediateHtfSec);
          const htfCandles = causalHtfCaches[immediateHtfSec];
          const htfSig = buildCandleSliceSig(htfCandles);
          const htfCacheKey = `bbma_htf|${symbol.id}|${htfTfStr}|${htfSig}|${maxAllowedCloseTime}|${effectiveIndicatorConfig.bbma.bbmaBbPeriod}_${effectiveIndicatorConfig.bbma.bbmaBbDeviation}_${effectiveIndicatorConfig.bbma.bbmaMaFastPeriod}_${effectiveIndicatorConfig.bbma.bbmaMaSlowPeriod}_${effectiveIndicatorConfig.bbma.bbmaEmaTrendPeriod}`;
          const cached = getCausalZoneCache<ReturnType<typeof calculateBbmaEngine>>(htfCacheKey);
          if (cached) return cached;
          return setCausalZoneCache(
            htfCacheKey,
            calculateBbmaEngine(
              htfCandles,
              immediateHtfSec,
              {
                ...isolatedSettings,
                showBbma: true,
                bbmaTimeframes: [htfTfStr],
                bbmaTF1Enabled: true,
                bbmaTF1: htfTfStr,
                bbmaTF2Enabled: false,
                bbmaTF3Enabled: false,
                bbmaShowExtreme: true,
                bbmaShowMhv: true,
                bbmaShowCsak: true,
                bbmaShowMomentum: true,
                bbmaShowReentry: true,
                bbmaZeroLossOnly: false,
              },
              symbol.id,
              cacheMap,
              { causalSignalMode: true, maxAllowedCloseTime }
            )
          );
        })()
      : [];

  const generatedSignals: AutoSignalItem[] = [];
  const lastBuyBarByInd: Partial<Record<AutoSignalIndicatorKey, number>> = {};
  const lastSellBarByInd: Partial<Record<AutoSignalIndicatorKey, number>> = {};
  const COOLDOWN_BARS = 5;
  const activeIndicatorsOnTf: AutoSignalIndicatorKey[] = [];
  if (bbmaActiveOnTf && bbmaSeries.length > 0) activeIndicatorsOnTf.push('bbma');

  for (let i = 0; i < closedCandles.length; i++) {
    const bar = closedCandles[i];
    const atrVal = atrs[i] > 0 ? atrs[i] : Math.max(1e-6, bar.close * 0.002);

    // 2. Evaluate direct candle-close strategy signals
    if (i >= 30) {
      const evaluateIndicatorDirection = (
        indKey: AutoSignalIndicatorKey,
        side: 'BUY' | 'SELL'
      ) => {
        const isBuy = side === 'BUY';

        const lastBarIdx = isBuy
          ? (lastBuyBarByInd[indKey] ?? -100)
          : (lastSellBarByInd[indKey] ?? -100);
        if (i - lastBarIdx < COOLDOWN_BARS) return;

        const winStart = i;
        let bestTouchBarIdx = -1;
        let bestZones: AutoSignalZoneSummary[] = [];
        let bestReasons: string[] = [];

        for (let j = winStart; j <= i; j++) {
          const bj = closedCandles[j];
          const matchedZones: AutoSignalZoneSummary[] = [];
          const reasons: string[] = [];

          if (indKey === 'bbma') {
            const bjCloseTime = bj.time + tfSec;
            const bjPrevCloseTime = j > 0 ? closedCandles[j - 1].time + tfSec : bj.time;
            const expectedDir: 'bullish' | 'bearish' = isBuy ? 'bullish' : 'bearish';
            const zeroLossOnly = effectiveIndicatorConfig.bbma.bbmaZeroLossOnly;
            const allowReentryRetest = effectiveIndicatorConfig.bbma.bbmaShowReentry;

            for (let sIdx = 0; sIdx < bbmaSeries.length; sIdx++) {
              const bSeries = bbmaSeries[sIdx];
              const pts = bSeries.points;
              if (!pts || pts.length < 2) continue;
              const bTfSec = Math.max(60, bSeries.tfSeconds || tfSec);

              let lo = 0;
              let hi = pts.length - 1;
              let pIdx = -1;
              while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (pts[mid].time + bTfSec <= bjCloseTime) {
                  pIdx = mid;
                  lo = mid + 1;
                } else {
                  hi = mid - 1;
                }
              }
              if (pIdx < 1) continue;

              let matchedPt: typeof pts[number] | null = null;
              let isMtfReentryTap = false;
              for (let k = pIdx; k >= 0; k--) {
                const candPt = pts[k];
                const candCloseTime = candPt.time + bTfSec;
                if (candCloseTime <= bjPrevCloseTime) break;
                if (candPt.signal && candPt.signalDirection === expectedDir) {
                  matchedPt = candPt;
                  break;
                }
              }

              if (!matchedPt && allowReentryRetest && bTfSec > tfSec) {
                const latestPt = pts[pIdx];
                const recentDirMatch =
                  (latestPt.signal && latestPt.signalDirection === expectedDir) ||
                  (pIdx >= 1 && pts[pIdx - 1].signal && pts[pIdx - 1].signalDirection === expectedDir);
                const zeroLossPass =
                  !zeroLossOnly ||
                  (isBuy ? bj.close >= latestPt.ema50 : bj.close <= latestPt.ema50);
                if (recentDirMatch && zeroLossPass) {
                  const maZoneLow = isBuy
                    ? Math.min(latestPt.ma5Low, latestPt.ma10Low)
                    : Math.min(latestPt.ma5High, latestPt.ma10High);
                  const maZoneHigh = isBuy
                    ? Math.max(latestPt.ma5Low, latestPt.ma10Low)
                    : Math.max(latestPt.ma5High, latestPt.ma10High);
                  const bjRange = Math.max(1e-8, bj.high - bj.low);
                  const bjBullRej = bj.close > bj.open || (bj.close - bj.low) / bjRange >= 0.5;
                  const bjBearRej = bj.close < bj.open || (bj.high - bj.close) / bjRange >= 0.5;
                  const hitHtfMa = isBuy
                    ? bj.low <= maZoneHigh + atrVal * 0.12 &&
                      bj.close >= maZoneLow - atrVal * 0.1 &&
                      bj.close >= latestPt.lowBb - atrVal * 0.05 &&
                      bjBullRej
                    : bj.high >= maZoneLow - atrVal * 0.12 &&
                      bj.close <= maZoneHigh + atrVal * 0.1 &&
                      bj.close <= latestPt.topBb + atrVal * 0.05 &&
                      bjBearRej;
                  if (hitHtfMa) {
                    matchedPt = latestPt;
                    isMtfReentryTap = true;
                  }
                }
              }

              if (!matchedPt) continue;

              // Hukum Asas MTF Oma Ally: blokir entry yang melawan CSM/CSAK aktif pada HTF
              let mtfReasonSuffix = '';
              if (bbmaRequireMtf && htfBbmaSeries.length > 0 && immediateHtfSec !== null) {
                const hItem = htfBbmaSeries[0];
                const hPts = hItem.points;
                if (hPts && hPts.length >= 2) {
                  let hLo = 0;
                  let hHi = hPts.length - 1;
                  let hIdx = -1;
                  while (hLo <= hHi) {
                    const hMid = (hLo + hHi) >> 1;
                    if (hPts[hMid].time + immediateHtfSec <= bjCloseTime) {
                      hIdx = hMid;
                      hLo = hMid + 1;
                    } else {
                      hHi = hMid - 1;
                    }
                  }
                  if (hIdx >= 0) {
                    const hLatest = hPts[hIdx];
                    let opposedByHtfMomentum = false;
                    let alignedWithHtf = false;
                    for (let hk = hIdx; hk >= Math.max(0, hIdx - 3); hk--) {
                      const hp = hPts[hk];
                      if (!hp.signal) continue;
                      const isStrongHtf =
                        hp.signal === 'CSM_BUY' ||
                        hp.signal === 'CSM_SELL' ||
                        hp.signal === 'CSAK_BUY' ||
                        hp.signal === 'CSAK_SELL';
                      if (isStrongHtf) {
                        const hpOppDir: 'bullish' | 'bearish' = isBuy ? 'bearish' : 'bullish';
                        if (
                          hp.signalDirection === hpOppDir &&
                          (isBuy ? bj.close < hLatest.midBb : bj.close > hLatest.midBb)
                        ) {
                          opposedByHtfMomentum = true;
                          break;
                        }
                        if (hp.signalDirection === expectedDir) {
                          alignedWithHtf = true;
                          break;
                        }
                      } else if (hp.signalDirection === expectedDir && hp.signal.startsWith('RE_')) {
                        alignedWithHtf = true;
                      }
                    }
                    if (opposedByHtfMomentum) continue;
                    if (alignedWithHtf) {
                      mtfReasonSuffix = ` · MTF ${hItem.timeframeStr} Searah`;
                    }
                  }
                }
              }

              const sigKind = isMtfReentryTap
                ? isBuy
                  ? 'RE_BUY'
                  : 'RE_SELL'
                : matchedPt.signal!;
              const sigLabel = isMtfReentryTap ? 'RE' : matchedPt.signalLabel || 'BBMA';
              const maxSlDist = atrVal * 4.5;
              const rawMaLow = Math.min(matchedPt.ma5Low, matchedPt.ma10Low);
              const rawMaHigh = Math.max(matchedPt.ma5High, matchedPt.ma10High);
              const halfBand = atrVal * 0.08;

              let rawBottom: number;
              let rawTop: number;
              if (isBuy) {
                const safeFloor = Math.max(
                  Math.min(rawMaLow, bj.low),
                  bar.close - maxSlDist
                );
                rawBottom = safeFloor - halfBand;
                rawTop = Math.max(rawMaLow + halfBand, bj.low);
              } else {
                const safeCeil = Math.min(
                  Math.max(rawMaHigh, bj.high),
                  bar.close + maxSlDist
                );
                rawBottom = Math.min(rawMaHigh - halfBand, bj.high);
                rawTop = safeCeil + halfBand;
              }

              const zoneTfLabel = formatZoneTfDisplayLabel(bSeries.timeframeStr, timeframeLabel);
              const kindDesc =
                sigLabel === 'EXT★'
                  ? 'Extreme Magic'
                  : sigLabel === 'EXT'
                    ? 'Extreme'
                    : sigLabel === 'MHV'
                      ? 'MHV'
                      : sigLabel === 'CSAK'
                        ? 'CSAK'
                        : sigLabel === 'CSK'
                          ? 'CSK'
                          : sigLabel === 'CSM'
                            ? 'Momentum'
                            : 'Reentry';
              const zlSuffix = matchedPt.isZeroLoss ? ' · Zero Loss EMA50' : '';
              const tpWajibSuffix =
                (sigLabel === 'EXT' || sigLabel === 'EXT★' || sigLabel === 'MHV') &&
                typeof matchedPt.tpWajibLevel === 'number' &&
                Number.isFinite(matchedPt.tpWajibLevel)
                  ? ` · TP Wajib ${roundPriceToDecimals(matchedPt.tpWajibLevel, symbol.decimals)}`
                  : '';

              matchedZones.push({
                indicator: 'bbma',
                label: `BBMA ${sigLabel} ${isBuy ? 'Bullish' : 'Bearish'} ${zoneTfLabel}`,
                timeframeStr: bSeries.timeframeStr,
                top: Math.max(rawTop, rawBottom),
                bottom: Math.min(rawTop, rawBottom),
                formedAtSec: Math.min(matchedPt.time, bj.time),
                bbmaSignalKind: sigKind,
                bbmaSignalLabel: sigLabel,
              });
              reasons.push(
                `Sinyal BBMA ${kindDesc} ${isBuy ? 'Bullish' : 'Bearish'} (${zoneTfLabel})${zlSuffix}${mtfReasonSuffix}${tpWajibSuffix}`
              );
              break;
            }
          }

          if (matchedZones.length === 0) continue;

          if (j > bestTouchBarIdx) {
            bestTouchBarIdx = j;
            bestZones = matchedZones;
            bestReasons = reasons;
          }
        }

        if (bestTouchBarIdx === -1 || bestZones.length === 0) return;

        // Build Entry (real OHLC close), SL (outside zone + ATR buffer), and TP1/TP2/TP3
        const entryPrice = roundPriceToDecimals(bar.close, symbol.decimals);
        const touchBar = closedCandles[bestTouchBarIdx];

        let zoneTop = -Infinity;
        let zoneBottom = Infinity;
        let slZoneTop = -Infinity;
        let slZoneBottom = Infinity;
        for (const z of bestZones) {
          if (z.top > zoneTop) zoneTop = z.top;
          if (z.bottom < zoneBottom) zoneBottom = z.bottom;
          if (z.top > slZoneTop) slZoneTop = z.top;
          if (z.bottom < slZoneBottom) slZoneBottom = z.bottom;
        }
        if (
          !Number.isFinite(zoneTop) ||
          !Number.isFinite(zoneBottom) ||
          !Number.isFinite(slZoneTop) ||
          !Number.isFinite(slZoneBottom)
        ) {
          return;
        }

        const indSlTp = getEffectiveSlTpForInd(indKey);
        const usesAutoSl =
          indSlTp.slEnabled !== false && !(typeof indSlTp.slPips === 'number' && indSlTp.slPips > 0);
        const atrBuffer = atrVal * 0.35;
        let autoSlPrice: number;
        if (isBuy) {
          const swingFloor = Math.min(slZoneBottom, touchBar.low, bar.low);
          autoSlPrice = roundPriceToDecimals(swingFloor - atrBuffer, symbol.decimals);
          if (usesAutoSl && (entryPrice - autoSlPrice < atrVal * 0.35 || entryPrice - autoSlPrice > atrVal * 6.0)) return;
          if (!usesAutoSl && autoSlPrice >= entryPrice) {
            autoSlPrice = roundPriceToDecimals(entryPrice - atrVal, symbol.decimals);
          }
        } else {
          const swingCeil = Math.max(slZoneTop, touchBar.high, bar.high);
          autoSlPrice = roundPriceToDecimals(swingCeil + atrBuffer, symbol.decimals);
          if (usesAutoSl && (autoSlPrice - entryPrice < atrVal * 0.35 || autoSlPrice - entryPrice > atrVal * 6.0)) return;
          if (!usesAutoSl && autoSlPrice <= entryPrice) {
            autoSlPrice = roundPriceToDecimals(entryPrice + atrVal, symbol.decimals);
          }
        }

        const autoTpPrice = undefined;

        const {
          slPrice,
          tp1Price,
          tp2Price,
          tp3Price,
          slEnabled,
          tp1Enabled,
          tp2Enabled,
          tp3Enabled,
          appliedSlPips,
          appliedTp1Pips,
          appliedTp2Pips,
          appliedTp3Pips,
          beEnabled,
          beTriggerMode,
          beTriggerPrice,
          beLockPrice,
          beOffsetPips,
          beTriggerRuleLabel,
        } = resolveSignalSlTpPrices({
          side,
          entryPrice,
          autoSlPrice,
          autoTpPrice,
          symbolCode: symbol.code,
          decimals: symbol.decimals,
          pipSize: symbol.pipSize,
          slTpConfig: getEffectiveSlTpForInd(indKey),
        });

        const candCreatedAtSec = bar.time + tfSec;
        const candId = `autosig_${symbol.code}_${tfSec}_${indKey}_${bar.time}_${side}`;
        if (
          isProtectionBlockingSignal({
            barIdx: i,
            createdAtSec: candCreatedAtSec,
            candId,
            indKey,
            side,
            entryPrice,
            stopLoss: slEnabled ? slPrice : null,
          })
        ) {
          return;
        }

        const finalReasons = [
          ...bestReasons,
          `Eksekusi Langsung Candle Close (${timeframeLabel})`,
        ];

        const baseSignal: AutoSignalItem = {
          id: candId,
          symbolId: symbol.id,
          symbolCode: symbol.code,
          symbolName: symbol.name,
          decimals: symbol.decimals,
          pipSize: symbol.pipSize,
          timeframeSec: tfSec,
          timeframeLabel,
          side,
          zoneTouchTime: touchBar.time,
          confirmCandleTime: bar.time,
          createdAtSec: bar.time + tfSec,
          entryPrice,
          slPrice,
          autoSlPrice,
          ...(autoTpPrice !== undefined ? { autoTpPrice } : {}),
          slEnabled,
          tp1Enabled,
          tp2Enabled,
          tp3Enabled,
          customSlPips: appliedSlPips,
          customTp1Pips: appliedTp1Pips,
          customTp2Pips: appliedTp2Pips,
          customTp3Pips: appliedTp3Pips,
          customTpPips: null,
          beEnabled,
          beTriggerMode,
          beTriggerPrice,
          beLockPrice,
          beOffsetPips,
          beTriggerRuleLabel,
          atrValue: atrVal,
          rrRatio: 3,
          tp1Price,
          tp2Price,
          tp3Price,
          zoneTop: roundPriceToDecimals(zoneTop, symbol.decimals),
          zoneBottom: roundPriceToDecimals(zoneBottom, symbol.decimals),
          primaryIndicator: indKey,
          indicators: [indKey],
          zonesUsed: bestZones,
          reasons: finalReasons,
          status: 'PENDING',
          isClosed: false,
          resultPips: 0,
          resultR: 0,
          verificationMethod: 'tf_candles',
          isHistoricalReconstruction: true,
          lastEvaluatedAtSec: maxAllowedCloseTime,
          configSnapshot: {
            ...getSnapshotTemplateForInd(indKey),
            capturedAtSec: bar.time + tfSec,
          },
        };

        let evaluated = evaluateHistoricalSignalFromCandles(
          baseSignal,
          closedCandles,
          closedLowerTfCandles,
          maxAllowedCloseTime
        );
        const activatedByClosedBar =
          baseSignal.status === 'PENDING' && evaluated.status !== 'PENDING';
        let activatedByLivePrice = false;
        if (
          !isHistoricalMode &&
          !evaluated.isClosed &&
          typeof livePrice === 'number' &&
          Number.isFinite(livePrice) &&
          livePrice > 0
        ) {
          const prevStatus = evaluated.status;
          evaluated = evaluateLiveSignalUpdate(evaluated, livePrice, effectiveEvalSec);
          if (prevStatus === 'PENDING' && evaluated.status !== 'PENDING') {
            activatedByLivePrice = true;
          }
        }
        const activatedInLiveWindow =
          !isHistoricalMode &&
          !protectionBypassed &&
          !protectedSignalIdSet?.has(candId) &&
          baseSignal.status === 'PENDING' &&
          evaluated.status !== 'PENDING' &&
          !evaluated.isClosed &&
          (activatedByLivePrice ||
            (activatedByClosedBar &&
              isBarInLiveCreationWindow(evaluated.activatedAtSec ?? candCreatedAtSec)));
        if (activatedInLiveWindow) {
          const actRules = getBotRulesForInd(indKey);
          if (
            actRules.newsFilterEnabled ||
            actRules.hmrFilterEnabled ||
            actRules.spreadFilterEnabled
          ) {
            const liveGuard = input.liveGuard;
            const actGuardRes = evaluateInstitutionalEntryGuard({
              symbolCode: symbol.code,
              brokerSymbol: liveGuard?.brokerSymbol,
              decimals: guardDecimals,
              pipSize: guardPipSize,
              timeframeLabel,
              entryPrice:
                typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
                  ? livePrice
                  : evaluated.entryPrice,
              stopLoss: slEnabled ? slPrice : null,
              bid: liveGuard?.bid ?? null,
              ask: liveGuard?.ask ?? null,
              spreadPrice: liveGuard?.spreadPrice ?? null,
              spreadPoints: liveGuard?.spreadPoints ?? null,
              session: liveGuard?.session ?? null,
              summary: liveGuard?.summary ?? null,
              openTrades: liveGuard?.openTrades,
              economicEvents: economicEventsList,
              rules: actRules,
              nowSec: effectiveEvalSec,
            });
            if (!actGuardRes.allowed) {
              input.onProtectionBlocked?.({
                candId,
                indKey,
                side,
                timeframeLabel,
                reasonCode: actGuardRes.reasonCode || 'protected',
                reason: actGuardRes.reason || actGuardRes.reasonCode || 'Tertahan filter proteksi',
                isTransient: true,
              });
              return;
            }
          }
        }
        const isExpiredPending =
          evaluated.status === 'PENDING' &&
          !evaluated.isClosed &&
          (isHistoricalMode
            ? lastClosedBar.time > evaluated.confirmCandleTime + tfSec * 2
            : isStaleUnfilledPendingSignal(evaluated, livePrice, effectiveEvalSec, lastClosedBar.time));
        if (!isExpiredPending) {
          generatedSignals.push(evaluated);
        }

        if (isBuy) lastBuyBarByInd[indKey] = i;
        else lastSellBarByInd[indKey] = i;
      };

      for (const indKey of activeIndicatorsOnTf) {
        evaluateIndicatorDirection(indKey, 'BUY');
        evaluateIndicatorDirection(indKey, 'SELL');
      }
    }
  }

  // 3. Causal Grid Trading Bot ladder state machine (matching video: Neutral/Long/Short symmetric Buy/Sell ladder + instant flip)
  if (gridActiveOnTf && closedCandles.length >= 35) {
    const gCfg: AutoSignalGridConfig = effectiveIndicatorConfig.grid;
    const lookback = Math.max(12, Math.min(300, Math.round(gCfg.gridLookbackBars)));
    const gridCount = Math.max(4, Math.min(40, Math.round(gCfg.gridCount)));
    const atrMult = Math.max(0, Math.min(3, gCfg.gridRangeAtrMult));
    const cooldownBars = Math.max(0, Math.min(10, Math.round(gCfg.gridCooldownBars)));
    const feeRate = Math.max(0, Math.min(1, gCfg.gridFeePct)) / 100;
    const feeFactor = (1 - feeRate) * (1 - feeRate);
    const minNetProfitPct = Math.max(0, gCfg.gridMinProfitPct);
    const initBarIdx = 30;

    let gridLower = 0;
    let gridUpper = 0;
    let gridLevels: number[] = [];
    let gridStepValue = 0;
    let gridSides: Array<'BUY' | 'SELL' | 'IDLE'> = [];
    let outOfRangeStreak = 0;
    let lastGridFillBar = -100;
    let gridAnchored = false;

    const anchorGridCausally = (upToClosedIdxInclusive: number, refPrice: number): boolean => {
      if (gCfg.gridRangeMode === 'manual') {
        if (
          typeof gCfg.gridManualUpper !== 'number' ||
          typeof gCfg.gridManualLower !== 'number' ||
          gCfg.gridManualLower <= 0 ||
          gCfg.gridManualUpper <= gCfg.gridManualLower
        ) {
          return false;
        }
        gridLower = roundPriceToDecimals(gCfg.gridManualLower, symbol.decimals);
        gridUpper = roundPriceToDecimals(gCfg.gridManualUpper, symbol.decimals);
      } else {
        const start = Math.max(0, upToClosedIdxInclusive - lookback + 1);
        let lo = Infinity;
        let hi = -Infinity;
        for (let m = start; m <= upToClosedIdxInclusive; m++) {
          if (closedCandles[m].low < lo) lo = closedCandles[m].low;
          if (closedCandles[m].high > hi) hi = closedCandles[m].high;
        }
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo <= 0 || hi <= lo) {
          return false;
        }
        const atrPad = (atrs[upToClosedIdxInclusive] > 0 ? atrs[upToClosedIdxInclusive] : (hi - lo) * 0.05) * atrMult;
        gridLower = roundPriceToDecimals(Math.max(lo * 0.5, lo - atrPad), symbol.decimals);
        gridUpper = roundPriceToDecimals(hi + atrPad, symbol.decimals);
      }
      if (gridUpper <= gridLower || gridLower <= 0) return false;
      const built = buildGridLevels({
        lower: gridLower,
        upper: gridUpper,
        gridCount,
        spacing: gCfg.gridSpacing,
      });
      if (built.levels.length < 3) return false;
      gridLevels = built.levels.map((p) => roundPriceToDecimals(p, symbol.decimals));
      gridStepValue = built.stepValue;
      gridSides = initializeGridOrderSides(gridLevels, refPrice, gCfg.gridDirection);
      outOfRangeStreak = 0;
      gridAnchored = true;
      return true;
    };

    const emitGridSignal = (params: {
      barIdx: number;
      levelIdx: number;
      side: 'BUY' | 'SELL';
    }): boolean => {
      const { barIdx, levelIdx, side } = params;
      const bar = closedCandles[barIdx];
      const atrVal = atrs[barIdx] > 0 ? atrs[barIdx] : Math.max(1e-6, bar.close * 0.002);
      const isBuy = side === 'BUY';
      const levelPrice = gridLevels[levelIdx];
      const pairedIdx = isBuy ? levelIdx + 1 : levelIdx - 1;
      if (pairedIdx < 0 || pairedIdx >= gridLevels.length) return false;
      const pairedTpPrice = gridLevels[pairedIdx];

      const loPrice = Math.min(levelPrice, pairedTpPrice);
      const hiPrice = Math.max(levelPrice, pairedTpPrice);
      const netProfitPct = loPrice > 0 ? ((hiPrice / loPrice) * feeFactor - 1) * 100 : 0;
      if (netProfitPct < minNetProfitPct) {
        if (!isHistoricalMode && barIdx >= closedCandles.length - 2) {
          input.onGridStepFiltered?.({
            timeframeLabel,
            netProfitPct,
            minNetProfitPct,
            feePct: gCfg.gridFeePct,
            stepAbs: Math.max(0, hiPrice - loPrice),
          });
        }
        return false;
      }

      const entryPrice = roundPriceToDecimals(bar.close, symbol.decimals);
      const gridStepAbs = Math.max(1e-6, hiPrice - loPrice);
      const minSafeTpDist = Math.pow(10, -Math.max(0, Math.min(8, symbol.decimals)));
      const autoTpPrice =
        (isBuy ? pairedTpPrice - entryPrice : entryPrice - pairedTpPrice) > minSafeTpDist
          ? pairedTpPrice
          : roundPriceToDecimals(entryPrice + (isBuy ? 1 : -1) * gridStepAbs, symbol.decimals);

      const gridSlTp = getEffectiveSlTpForInd('grid');
      const gridUsesAutoSl =
        gridSlTp.slEnabled !== false && !(typeof gridSlTp.slPips === 'number' && gridSlTp.slPips > 0);
      let autoSlPrice: number;
      const slBuffer = Math.max(atrVal * 0.45, gridStepAbs * 0.5);
      if (isBuy) {
        const rawRangeSl = Math.min(gridLower - slBuffer, entryPrice - gridStepAbs * 1.25);
        autoSlPrice = roundPriceToDecimals(
          Math.max(rawRangeSl, entryPrice - Math.max(atrVal * 8, gridStepAbs * 5)),
          symbol.decimals
        );
        if (gridUsesAutoSl && entryPrice - autoSlPrice < Math.max(minSafeTpDist * 2, atrVal * 0.25)) return false;
        if (!gridUsesAutoSl && autoSlPrice >= entryPrice) {
          autoSlPrice = roundPriceToDecimals(entryPrice - Math.max(gridStepAbs, atrVal * 0.5), symbol.decimals);
        }
      } else {
        const rawRangeSl = Math.max(gridUpper + slBuffer, entryPrice + gridStepAbs * 1.25);
        autoSlPrice = roundPriceToDecimals(
          Math.min(rawRangeSl, entryPrice + Math.max(atrVal * 8, gridStepAbs * 5)),
          symbol.decimals
        );
        if (gridUsesAutoSl && autoSlPrice - entryPrice < Math.max(minSafeTpDist * 2, atrVal * 0.25)) return false;
        if (!gridUsesAutoSl && autoSlPrice <= entryPrice) {
          autoSlPrice = roundPriceToDecimals(entryPrice + Math.max(gridStepAbs, atrVal * 0.5), symbol.decimals);
        }
      }

      const candCreatedAtSec = bar.time + tfSec;
      const candId = `autosig_${symbol.code}_${tfSec}_grid_${bar.time}_${side}`;
      const {
        slPrice,
        tp1Price,
        tp2Price,
        tp3Price,
        slEnabled,
        tp1Enabled,
        tp2Enabled,
        tp3Enabled,
        appliedSlPips,
        appliedTp1Pips,
        appliedTp2Pips,
        appliedTp3Pips,
        beEnabled,
        beTriggerMode,
        beTriggerPrice,
        beLockPrice,
        beOffsetPips,
        beTriggerRuleLabel,
      } = resolveSignalSlTpPrices({
        side,
        entryPrice,
        autoSlPrice,
        autoTpPrice,
        symbolCode: symbol.code,
        decimals: symbol.decimals,
        pipSize: symbol.pipSize,
        slTpConfig: getEffectiveSlTpForInd('grid'),
      });

      if (
        isProtectionBlockingSignal({
          barIdx,
          createdAtSec: candCreatedAtSec,
          candId,
          indKey: 'grid',
          side,
          entryPrice,
          stopLoss: slEnabled ? slPrice : null,
        })
      ) {
        return false;
      }

      // Flip level strictly matching video mechanics: Buy fill -> Sell 1 step above; Sell fill -> Buy 1 step below
      if (gCfg.gridAutoFlipEnabled) {
        gridSides[levelIdx] = 'IDLE';
        gridSides[pairedIdx] = isBuy ? 'SELL' : 'BUY';
      } else {
        gridSides[levelIdx] = 'IDLE';
      }

      const levelsSnapshot: AutoSignalGridLevelSnapshot[] = gridLevels.map((price, idx) => ({
        index: idx,
        price,
        side: gridSides[idx] ?? 'IDLE',
        isFilled: idx === levelIdx,
      }));
      const gridSnapshot: AutoSignalGridSnapshot = {
        spacing: gCfg.gridSpacing,
        direction: gCfg.gridDirection,
        rangeMode: gCfg.gridRangeMode,
        lower: gridLower,
        upper: gridUpper,
        gridCount,
        stepValue: gCfg.gridSpacing === 'geometric'
          ? Math.round(gridStepValue * 1000) / 1000
          : roundPriceToDecimals(gridStepValue, symbol.decimals),
        profitPerGridPct: Math.round(netProfitPct * 1000) / 1000,
        filledLevelIndex: levelIdx,
        filledLevelPrice: levelPrice,
        pairedTpPrice: autoTpPrice,
        levels: levelsSnapshot,
      };

      const spacingLabel = gCfg.gridSpacing === 'geometric' ? 'Geometric' : 'Arithmetic';
      const dirLabel =
        gCfg.gridDirection === 'long'
          ? 'Long'
          : gCfg.gridDirection === 'short'
            ? 'Short'
            : 'Neutral';
      const flipText = gCfg.gridAutoFlipEnabled
        ? ` · Pasang ${isBuy ? 'Sell Order' : 'Buy Order'} L${pairedIdx + 1} (${pairedTpPrice.toFixed(symbol.decimals)})`
        : '';

      const baseSignal: AutoSignalItem = {
        id: candId,
        symbolId: symbol.id,
        symbolCode: symbol.code,
        symbolName: symbol.name,
        decimals: symbol.decimals,
        pipSize: symbol.pipSize,
        timeframeSec: tfSec,
        timeframeLabel,
        side,
        zoneTouchTime: bar.time,
        confirmCandleTime: bar.time,
        createdAtSec: candCreatedAtSec,
        entryPrice,
        slPrice,
        autoSlPrice,
        autoTpPrice,
        slEnabled,
        tp1Enabled,
        tp2Enabled,
        tp3Enabled,
        customSlPips: appliedSlPips,
        customTp1Pips: appliedTp1Pips,
        customTp2Pips: appliedTp2Pips,
        customTp3Pips: appliedTp3Pips,
        customTpPips: null,
        beEnabled,
        beTriggerMode,
        beTriggerPrice,
        beLockPrice,
        beOffsetPips,
        beTriggerRuleLabel,
        atrValue: atrVal,
        rrRatio: 3,
        tp1Price,
        tp2Price,
        tp3Price,
        zoneTop: hiPrice,
        zoneBottom: loPrice,
        primaryIndicator: 'grid',
        indicators: ['grid'],
        zonesUsed: [
          {
            indicator: 'grid',
            label: `Grid ${isBuy ? 'Buy Order' : 'Sell Order'} L${levelIdx + 1}/${gridLevels.length} ${timeframeLabel}`,
            timeframeStr: secondsToMtfParam(tfSec),
            top: hiPrice,
            bottom: loPrice,
            formedAtSec: bar.time,
          },
        ],
        reasons: [
          `Grid Bot ${dirLabel} (${spacingLabel}) · ${isBuy ? 'Buy Order' : 'Sell Order'} L${levelIdx + 1} @ ${levelPrice.toFixed(symbol.decimals)}${flipText}`,
          `Rentang ${gridLower.toFixed(symbol.decimals)}–${gridUpper.toFixed(symbol.decimals)} · Net Profit/Grid ≈ +${netProfitPct.toFixed(2)}% (Fee ${gCfg.gridFeePct}%)`,
          `Eksekusi Langsung Candle Close (${timeframeLabel})`,
        ],
        status: 'PENDING',
        isClosed: false,
        resultPips: 0,
        resultR: 0,
        verificationMethod: 'tf_candles',
        isHistoricalReconstruction: true,
        lastEvaluatedAtSec: maxAllowedCloseTime,
        configSnapshot: {
          ...getSnapshotTemplateForInd('grid'),
          capturedAtSec: candCreatedAtSec,
        },
        gridSnapshot,
      };

      let evaluated = evaluateHistoricalSignalFromCandles(
        baseSignal,
        closedCandles,
        closedLowerTfCandles,
        maxAllowedCloseTime
      );
      const activatedByClosedBar =
        baseSignal.status === 'PENDING' && evaluated.status !== 'PENDING';
      let activatedByLivePrice = false;
      if (
        !isHistoricalMode &&
        !evaluated.isClosed &&
        typeof livePrice === 'number' &&
        Number.isFinite(livePrice) &&
        livePrice > 0
      ) {
        const prevStatus = evaluated.status;
        evaluated = evaluateLiveSignalUpdate(evaluated, livePrice, effectiveEvalSec);
        if (prevStatus === 'PENDING' && evaluated.status !== 'PENDING') {
          activatedByLivePrice = true;
        }
      }
      const activatedInLiveWindow =
        !isHistoricalMode &&
        !protectionBypassed &&
        !protectedSignalIdSet?.has(candId) &&
        baseSignal.status === 'PENDING' &&
        evaluated.status !== 'PENDING' &&
        !evaluated.isClosed &&
        (activatedByLivePrice ||
          (activatedByClosedBar &&
            isBarInLiveCreationWindow(evaluated.activatedAtSec ?? candCreatedAtSec)));
      if (activatedInLiveWindow) {
        const actRules = getBotRulesForInd('grid');
        if (
          actRules.newsFilterEnabled ||
          actRules.hmrFilterEnabled ||
          actRules.spreadFilterEnabled
        ) {
          const liveGuard = input.liveGuard;
          const actGuardRes = evaluateInstitutionalEntryGuard({
            symbolCode: symbol.code,
            brokerSymbol: liveGuard?.brokerSymbol,
            decimals: guardDecimals,
            pipSize: guardPipSize,
            timeframeLabel,
            entryPrice:
              typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
                ? livePrice
                : evaluated.entryPrice,
            stopLoss: slEnabled ? slPrice : null,
            bid: liveGuard?.bid ?? null,
            ask: liveGuard?.ask ?? null,
            spreadPrice: liveGuard?.spreadPrice ?? null,
            spreadPoints: liveGuard?.spreadPoints ?? null,
            session: liveGuard?.session ?? null,
            summary: liveGuard?.summary ?? null,
            openTrades: liveGuard?.openTrades,
            economicEvents: economicEventsList,
            rules: actRules,
            nowSec: effectiveEvalSec,
          });
          if (!actGuardRes.allowed) {
            input.onProtectionBlocked?.({
              candId,
              indKey: 'grid',
              side,
              timeframeLabel,
              reasonCode: actGuardRes.reasonCode || 'protected',
              reason: actGuardRes.reason || actGuardRes.reasonCode || 'Tertahan filter proteksi',
              isTransient: true,
            });
            return false;
          }
        }
      }
      const isExpiredPending =
        evaluated.status === 'PENDING' &&
        !evaluated.isClosed &&
        (isHistoricalMode
          ? lastClosedBar.time > evaluated.confirmCandleTime + tfSec * 2
          : isStaleUnfilledPendingSignal(evaluated, livePrice, effectiveEvalSec, lastClosedBar.time));
      if (!isExpiredPending) {
        generatedSignals.push(evaluated);
      }
      lastGridFillBar = barIdx;
      return true;
    };

    for (let i = initBarIdx; i < closedCandles.length; i++) {
      const bar = closedCandles[i];
      const prevBar = closedCandles[i - 1];

      if (!gridAnchored) {
        if (!anchorGridCausally(i - 1, prevBar.close)) continue;
      }

      const isBelowLower = bar.close < gridLower;
      const isAboveUpper = bar.close > gridUpper;
      if (isBelowLower || isAboveUpper) {
        outOfRangeStreak++;
        if (gCfg.gridTrailEnabled && gCfg.gridRangeMode === 'auto' && outOfRangeStreak >= 2) {
          anchorGridCausally(i, bar.close);
          continue;
        }
      } else {
        outOfRangeStreak = 0;
      }

      if (i - lastGridFillBar < cooldownBars) continue;

      const allowBuy = !(gCfg.gridStopBelowLower && isBelowLower);
      const allowSell = !(gCfg.gridStopAboveUpper && isAboveUpper);
      const isBullBar = bar.close >= bar.open;

      const tryBuyCross = (): boolean => {
        if (!allowBuy) return false;
        // Downward cross through active BUY level (closest from top to bottom)
        for (let k = gridLevels.length - 2; k >= 0; k--) {
          if (gridSides[k] !== 'BUY') continue;
          const lvl = gridLevels[k];
          const touchedFromAbove =
            bar.low <= lvl && (prevBar.close >= lvl || bar.open >= lvl || bar.high >= lvl);
          if (touchedFromAbove) {
            if (emitGridSignal({ barIdx: i, levelIdx: k, side: 'BUY' })) return true;
          }
        }
        return false;
      };

      const trySellCross = (): boolean => {
        if (!allowSell) return false;
        // Upward cross through active SELL level (closest from bottom to top)
        for (let k = 1; k < gridLevels.length; k++) {
          if (gridSides[k] !== 'SELL') continue;
          const lvl = gridLevels[k];
          const touchedFromBelow =
            bar.high >= lvl && (prevBar.close <= lvl || bar.open <= lvl || bar.low <= lvl);
          if (touchedFromBelow) {
            if (emitGridSignal({ barIdx: i, levelIdx: k, side: 'SELL' })) return true;
          }
        }
        return false;
      };

      if (isBullBar) {
        if (!tryBuyCross()) trySellCross();
      } else {
        if (!trySellCross()) tryBuyCross();
      }
    }
  }

  // 4. Causal Moving Average (MTF + customizable above/below ordering + candle cross & close)
  if (maActiveOnTf && closedCandles.length >= 10) {
    const maCfg: AutoSignalMaConfig = effectiveIndicatorConfig.ma;
    const lineMetaById = new Map<
      string,
      {
        config: AutoSignalMaLineConfig;
        effectiveTfSec: number;
        label: string;
        aligned: Float64Array;
      }
    >();

    for (const line of maCfg.maLines) {
      const effTfSec = pickMaLineTimeframeForScan(line, tfSec);
      const srcCandles = effTfSec === tfSec ? closedCandles : causalMaHtfCaches[effTfSec];
      if (!srcCandles || srcCandles.length < Math.max(2, line.period)) continue;

      const rawVals = computeMovingAverageValues(srcCandles, line.type, line.period, line.source);
      let aligned: Float64Array;
      if (effTfSec === tfSec) {
        aligned = rawVals;
      } else {
        aligned = new Float64Array(closedCandles.length);
        aligned.fill(NaN);
        let mIdx = -1;
        for (let i = 0; i < closedCandles.length; i++) {
          const chartClose = closedCandles[i].time + tfSec;
          while (
            mIdx + 1 < srcCandles.length &&
            srcCandles[mIdx + 1].time + effTfSec <= chartClose
          ) {
            mIdx++;
          }
          if (mIdx >= 0 && Number.isFinite(rawVals[mIdx])) {
            aligned[i] = rawVals[mIdx];
          }
        }
      }

      lineMetaById.set(line.id, {
        config: line,
        effectiveTfSec: effTfSec,
        label: formatMaLineLabel(line, tfSec),
        aligned,
      });
    }

    const buyRules = maCfg.maBuyRules;
    const sellRules: AutoSignalMaRuleConfig[] = maCfg.maAutoMirrorSell
      ? buyRules.map((r) => ({
          ...r,
          operator: r.operator === 'above' ? 'below' : 'above',
        }))
      : maCfg.maSellRules;

    const triggerLineMeta =
      (maCfg.maTriggerLineId ? lineMetaById.get(maCfg.maTriggerLineId) : undefined) ||
      (maCfg.maLines.length > 0 ? lineMetaById.get(maCfg.maLines[0].id) : undefined);

    const evaluateMaRulesAt = (rules: AutoSignalMaRuleConfig[], barIdx: number): boolean => {
      if (rules.length === 0) return false;
      for (let r = 0; r < rules.length; r++) {
        const rule = rules[r];
        const left = lineMetaById.get(rule.leftLineId);
        const right = lineMetaById.get(rule.rightLineId);
        if (!left || !right) return false;
        const lv = left.aligned[barIdx];
        const rv = right.aligned[barIdx];
        if (!Number.isFinite(lv) || !Number.isFinite(rv)) return false;
        if (rule.operator === 'above' ? !(lv > rv) : !(lv < rv)) {
          return false;
        }
      }
      return true;
    };

    const maCooldown = Math.max(0, Math.min(50, Math.round(maCfg.maCooldownBars ?? 1)));
    let lastMaBuyBar = -100;
    let lastMaSellBar = -100;

    const emitMaSignal = (
      barIdx: number,
      side: 'BUY' | 'SELL',
      matchedRules: AutoSignalMaRuleConfig[],
      triggerReason: 'candle_cross' | 'ma_cross'
    ) => {
      const isBuy = side === 'BUY';
      const lastBar = isBuy ? lastMaBuyBar : lastMaSellBar;
      if (barIdx - lastBar < maCooldown) return;

      const bar = closedCandles[barIdx];
      const atrVal = atrs[barIdx] > 0 ? atrs[barIdx] : Math.max(1e-6, bar.close * 0.002);
      const entryPrice = roundPriceToDecimals(bar.close, symbol.decimals);

      let swingRef = isBuy ? bar.low : bar.high;
      const swingStart = Math.max(0, barIdx - 4);
      for (let m = swingStart; m <= barIdx; m++) {
        if (isBuy && closedCandles[m].low < swingRef) swingRef = closedCandles[m].low;
        if (!isBuy && closedCandles[m].high > swingRef) swingRef = closedCandles[m].high;
      }
      const rawSlDist = isBuy
        ? entryPrice - (swingRef - atrVal * 0.45)
        : swingRef + atrVal * 0.45 - entryPrice;
      const clampedSlDist = Math.max(atrVal * 0.4, Math.min(atrVal * 5.0, rawSlDist));
      const autoSlPrice = roundPriceToDecimals(
        isBuy ? entryPrice - clampedSlDist : entryPrice + clampedSlDist,
        symbol.decimals
      );

      const candId = `autosig_${symbol.code}_${tfSec}_ma_${bar.time}_${side}`;
      if (blockedSignalIdSet?.has(candId)) return;
      const candCreatedAtSec = bar.time + tfSec;
      const maRules = getBotRulesForInd('ma');
      const protectionBypassed = existingSignalIdSet?.has(candId) ?? false;

      const {
        slPrice,
        tp1Price,
        tp2Price,
        tp3Price,
        slEnabled,
        tp1Enabled,
        tp2Enabled,
        tp3Enabled,
        appliedSlPips,
        appliedTp1Pips,
        appliedTp2Pips,
        appliedTp3Pips,
        beEnabled,
        beTriggerMode,
        beTriggerPrice,
        beLockPrice,
        beOffsetPips,
        beTriggerRuleLabel,
      } = resolveSignalSlTpPrices({
        side,
        entryPrice,
        autoSlPrice,
        autoTpPrice: undefined,
        symbolCode: symbol.code,
        decimals: symbol.decimals,
        pipSize: symbol.pipSize,
        slTpConfig: getEffectiveSlTpForInd('ma'),
      });

      if (
        !isHistoricalMode &&
        !protectionBypassed &&
        !protectedSignalIdSet?.has(candId) &&
        isBarInLiveCreationWindow(candCreatedAtSec) &&
        (maRules.newsFilterEnabled || maRules.hmrFilterEnabled || maRules.spreadFilterEnabled)
      ) {
        const liveGuard = input.liveGuard;
        const guardRes = evaluateInstitutionalEntryGuard({
          symbolCode: symbol.code,
          brokerSymbol: liveGuard?.brokerSymbol,
          decimals: guardDecimals,
          pipSize: guardPipSize,
          timeframeLabel,
          entryPrice:
            typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
              ? livePrice
              : entryPrice,
          stopLoss: slEnabled ? slPrice : null,
          bid: liveGuard?.bid ?? null,
          ask: liveGuard?.ask ?? null,
          spreadPrice: liveGuard?.spreadPrice ?? null,
          spreadPoints: liveGuard?.spreadPoints ?? null,
          session: liveGuard?.session ?? null,
          summary: liveGuard?.summary ?? null,
          openTrades: liveGuard?.openTrades,
          economicEvents: economicEventsList,
          rules: maRules,
          nowSec: effectiveEvalSec,
        });
        if (!guardRes.allowed) {
          input.onProtectionBlocked?.({
            candId,
            indKey: 'ma',
            side,
            timeframeLabel,
            reasonCode: guardRes.reasonCode || 'protected',
            reason: guardRes.reason || guardRes.reasonCode || 'Tertahan filter proteksi',
            isTransient: true,
          });
          return;
        }
      }

      const snapshotLines: AutoSignalMaSnapshotLine[] = [];
      let zoneTop = bar.high;
      let zoneBottom = bar.low;
      for (const line of maCfg.maLines) {
        const meta = lineMetaById.get(line.id);
        if (!meta) continue;
        const val = meta.aligned[barIdx];
        if (!Number.isFinite(val)) continue;
        const rounded = roundPriceToDecimals(val, symbol.decimals);
        snapshotLines.push({
          id: line.id,
          label: meta.label,
          type: line.type,
          period: line.period,
          timeframeSec: meta.effectiveTfSec,
          value: rounded,
        });
        if (val > zoneTop) zoneTop = val;
        if (val < zoneBottom) zoneBottom = val;
      }

      const ruleTexts = matchedRules.map((r) => {
        const lLabel = lineMetaById.get(r.leftLineId)?.label || r.leftLineId;
        const rLabel = lineMetaById.get(r.rightLineId)?.label || r.rightLineId;
        return `${lLabel} ${r.operator === 'above' ? '>' : '<'} ${rLabel}`;
      });
      const triggerLabel = triggerLineMeta?.label || 'MA';
      const maSnapshot: AutoSignalMaSnapshot = {
        triggerMode: maCfg.maTriggerMode,
        triggerLineId: triggerLineMeta?.config.id ?? null,
        triggerLineLabel: triggerLabel,
        triggerReason,
        lines: snapshotLines,
        matchedRules: ruleTexts,
      };

      const reasons: string[] = [
        triggerReason === 'candle_cross'
          ? `Candle cross & close ${isBuy ? 'di atas' : 'di bawah'} ${triggerLabel}`
          : `Susunan/cross Moving Average ${isBuy ? 'BUY' : 'SELL'} terkonfirmasi saat close`,
      ];
      if (ruleTexts.length > 0) {
        reasons.push(`Urutan MA: ${ruleTexts.join(', ')}`);
      }
      if (beTriggerRuleLabel) reasons.push(beTriggerRuleLabel);

      const zoneSummary: AutoSignalZoneSummary = {
        indicator: 'ma',
        label: `MA ${side} ${triggerLabel}`,
        timeframeStr: secondsToMtfParam(tfSec),
        top: roundPriceToDecimals(zoneTop, symbol.decimals),
        bottom: roundPriceToDecimals(zoneBottom, symbol.decimals),
        formedAtSec: bar.time,
      };

      const baseSignal: AutoSignalItem = {
        id: candId,
        symbolId: symbol.id,
        symbolCode: symbol.code,
        symbolName: symbol.name,
        decimals: symbol.decimals,
        pipSize: symbol.pipSize,
        timeframeSec: tfSec,
        timeframeLabel,
        side,
        zoneTouchTime: bar.time,
        confirmCandleTime: bar.time,
        createdAtSec: candCreatedAtSec,
        entryPrice,
        slPrice,
        autoSlPrice,
        slEnabled,
        tp1Enabled,
        tp2Enabled,
        tp3Enabled,
        customSlPips: appliedSlPips,
        customTp1Pips: appliedTp1Pips,
        customTp2Pips: appliedTp2Pips,
        customTp3Pips: appliedTp3Pips,
        customTpPips: null,
        beEnabled,
        beTriggerMode,
        beTriggerPrice,
        beLockPrice,
        beOffsetPips,
        beTriggerRuleLabel,
        atrValue: atrVal,
        rrRatio: 3,
        tp1Price,
        tp2Price,
        tp3Price,
        zoneTop: roundPriceToDecimals(zoneTop, symbol.decimals),
        zoneBottom: roundPriceToDecimals(zoneBottom, symbol.decimals),
        primaryIndicator: 'ma',
        indicators: ['ma'],
        zonesUsed: [zoneSummary],
        reasons,
        status: 'PENDING',
        isClosed: false,
        resultPips: 0,
        resultR: 0,
        verificationMethod: 'tf_candles',
        isHistoricalReconstruction: true,
        lastEvaluatedAtSec: maxAllowedCloseTime,
        configSnapshot: {
          ...getSnapshotTemplateForInd('ma'),
          capturedAtSec: candCreatedAtSec,
        },
        maSnapshot,
      };

      let evaluated = evaluateHistoricalSignalFromCandles(
        baseSignal,
        closedCandles,
        closedLowerTfCandles,
        maxAllowedCloseTime
      );
      const activatedByClosedBar =
        baseSignal.status === 'PENDING' && evaluated.status !== 'PENDING';
      let activatedByLivePrice = false;
      if (
        !isHistoricalMode &&
        !evaluated.isClosed &&
        typeof livePrice === 'number' &&
        Number.isFinite(livePrice) &&
        livePrice > 0
      ) {
        const prevStatus = evaluated.status;
        evaluated = evaluateLiveSignalUpdate(evaluated, livePrice, effectiveEvalSec);
        if (prevStatus === 'PENDING' && evaluated.status !== 'PENDING') {
          activatedByLivePrice = true;
        }
      }
      const activatedInLiveWindow =
        !isHistoricalMode &&
        !protectionBypassed &&
        !protectedSignalIdSet?.has(candId) &&
        baseSignal.status === 'PENDING' &&
        evaluated.status !== 'PENDING' &&
        !evaluated.isClosed &&
        (activatedByLivePrice ||
          (activatedByClosedBar &&
            isBarInLiveCreationWindow(evaluated.activatedAtSec ?? candCreatedAtSec)));
      if (
        activatedInLiveWindow &&
        (maRules.newsFilterEnabled || maRules.hmrFilterEnabled || maRules.spreadFilterEnabled)
      ) {
        const liveGuard = input.liveGuard;
        const actGuardRes = evaluateInstitutionalEntryGuard({
          symbolCode: symbol.code,
          brokerSymbol: liveGuard?.brokerSymbol,
          decimals: guardDecimals,
          pipSize: guardPipSize,
          timeframeLabel,
          entryPrice:
            typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
              ? livePrice
              : evaluated.entryPrice,
          stopLoss: slEnabled ? slPrice : null,
          bid: liveGuard?.bid ?? null,
          ask: liveGuard?.ask ?? null,
          spreadPrice: liveGuard?.spreadPrice ?? null,
          spreadPoints: liveGuard?.spreadPoints ?? null,
          session: liveGuard?.session ?? null,
          summary: liveGuard?.summary ?? null,
          openTrades: liveGuard?.openTrades,
          economicEvents: economicEventsList,
          rules: maRules,
          nowSec: effectiveEvalSec,
        });
        if (!actGuardRes.allowed) {
          input.onProtectionBlocked?.({
            candId,
            indKey: 'ma',
            side,
            timeframeLabel,
            reasonCode: actGuardRes.reasonCode || 'protected',
            reason: actGuardRes.reason || actGuardRes.reasonCode || 'Tertahan filter proteksi',
            isTransient: true,
          });
          return;
        }
      }
      const isExpiredPending =
        evaluated.status === 'PENDING' &&
        !evaluated.isClosed &&
        (isHistoricalMode
          ? lastClosedBar.time > evaluated.confirmCandleTime + tfSec * 2
          : isStaleUnfilledPendingSignal(evaluated, livePrice, effectiveEvalSec, lastClosedBar.time));
      if (!isExpiredPending) {
        generatedSignals.push(evaluated);
      }

      if (isBuy) lastMaBuyBar = barIdx;
      else lastMaSellBar = barIdx;
    };

    const mode = maCfg.maTriggerMode || 'candle_cross';
    for (let i = 1; i < closedCandles.length; i++) {
      const bar = closedCandles[i];
      const prevBar = closedCandles[i - 1];
      const trigNow = triggerLineMeta ? triggerLineMeta.aligned[i] : NaN;
      const trigPrev = triggerLineMeta ? triggerLineMeta.aligned[i - 1] : NaN;

      const buyAlignedNow = evaluateMaRulesAt(buyRules, i);
      const buyAlignedPrev = evaluateMaRulesAt(buyRules, i - 1);
      const sellAlignedNow = evaluateMaRulesAt(sellRules, i);
      const sellAlignedPrev = evaluateMaRulesAt(sellRules, i - 1);

      const buyCandleCross =
        Number.isFinite(trigNow) &&
        bar.close > trigNow &&
        (bar.open <= trigNow || (Number.isFinite(trigPrev) && prevBar.close <= trigPrev));
      const sellCandleCross =
        Number.isFinite(trigNow) &&
        bar.close < trigNow &&
        (bar.open >= trigNow || (Number.isFinite(trigPrev) && prevBar.close >= trigPrev));

      const buyMaCross = buyAlignedNow && !buyAlignedPrev;
      const sellMaCross = sellAlignedNow && !sellAlignedPrev;

      let buyReason: 'candle_cross' | 'ma_cross' | null = null;
      if (mode === 'candle_cross') {
        if (buyAlignedNow && buyCandleCross) buyReason = 'candle_cross';
      } else if (mode === 'ma_cross') {
        if (buyMaCross) buyReason = 'ma_cross';
      } else {
        if (buyAlignedNow && buyCandleCross) buyReason = 'candle_cross';
        else if (buyMaCross) buyReason = 'ma_cross';
      }

      let sellReason: 'candle_cross' | 'ma_cross' | null = null;
      if (mode === 'candle_cross') {
        if (sellAlignedNow && sellCandleCross) sellReason = 'candle_cross';
      } else if (mode === 'ma_cross') {
        if (sellMaCross) sellReason = 'ma_cross';
      } else {
        if (sellAlignedNow && sellCandleCross) sellReason = 'candle_cross';
        else if (sellMaCross) sellReason = 'ma_cross';
      }

      if (buyReason && sellReason) {
        if (bar.close >= bar.open) emitMaSignal(i, 'BUY', buyRules, buyReason);
        else emitMaSignal(i, 'SELL', sellRules, sellReason);
      } else if (buyReason) {
        emitMaSignal(i, 'BUY', buyRules, buyReason);
      } else if (sellReason) {
        emitMaSignal(i, 'SELL', sellRules, sellReason);
      }
    }
  }

  // Apply causal opposite-signal auto-close within this symbol+timeframe (respecting botRules.autoCloseOnOppositeSignal)
  const resolvedSignals = applyCausalOppositeSignalAutoClose(
    generatedSignals,
    closedCandles,
    closedLowerTfCandles,
    effectiveIndicatorConfig
  );

  // Mark signals created on the most recent closed bar cleanly if live
  const latestClosedTime = closedCandles[closedCandles.length - 1]?.time ?? 0;
  return resolvedSignals
    .map((sig) => ({
      ...sig,
      isHistoricalReconstruction: sig.confirmCandleTime < latestClosedTime,
    }))
    .sort((a, b) => b.createdAtSec - a.createdAtSec);
}

export function computeAutoSignalStats(signals: AutoSignalItem[]): AutoSignalStats {
  let pending = 0;
  let running = 0;
  let tp1Count = 0;
  let tp2Count = 0;
  let tp3Count = 0;
  let closedProfitCount = 0;
  let beCount = 0;
  let slCount = 0;
  let winCount = 0;
  let lossCount = 0;
  let netPips = 0;
  let netR = 0;
  let grossWinR = 0;
  let grossLossR = 0;

  for (const s of signals) {
    if (s.status === 'PENDING' && !s.isClosed) pending++;
    else if (s.status === 'RUNNING' && !s.isClosed) running++;
    else if (s.status === 'TP1') tp1Count++;
    else if (s.status === 'TP2') tp2Count++;
    else if (s.status === 'TP3') tp3Count++;
    else if (s.status === 'SL') slCount++;

    if (s.closedReason === 'be') {
      beCount++;
    }

    if (s.status === 'TP1' || s.status === 'TP2' || s.status === 'TP3') {
      winCount++;
    } else if (s.status === 'SL') {
      lossCount++;
    } else if (s.isClosed && s.status === 'RUNNING') {
      const pips = s.resultPips ?? 0;
      if (pips > 0) {
        winCount++;
        closedProfitCount++;
      } else if (pips < 0 && s.closedReason !== 'be') {
        lossCount++;
        slCount++;
      }
    }

    netPips += s.resultPips || 0;
    netR += s.resultR || 0;
    if ((s.resultR || 0) > 0) grossWinR += s.resultR;
    else if ((s.resultR || 0) < 0) grossLossR += Math.abs(s.resultR);
  }

  const tpTotalCount = tp1Count + tp2Count + tp3Count + closedProfitCount;
  const resolvedCount = winCount + lossCount;
  const winRate = resolvedCount > 0 ? Number(((winCount / resolvedCount) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLossR > 0
      ? Number((grossWinR / grossLossR).toFixed(2))
      : grossWinR > 0
        ? 99.9
        : 0;

  return {
    total: signals.length,
    pending,
    running,
    tp1Count,
    tp2Count,
    tp3Count,
    tpTotalCount,
    beCount,
    slCount,
    closedCount: signals.filter((s) => s.isClosed).length,
    winRate,
    netPips: Number(netPips.toFixed(1)),
    netR: Number(netR.toFixed(2)),
    profitFactor,
  };
}

/**
 * Retains up to `maxTotal` signals fairly across every (symbolId, primaryIndicator, timeframeSec)
 * so high-frequency timeframes/strategies (e.g. M1) never evict history from other active strategies.
 */
export function trimSignalsBalanced(
  signals: AutoSignalItem[],
  maxTotal = 1200
): AutoSignalItem[] {
  const sortedAll = [...signals].sort((a, b) => b.createdAtSec - a.createdAtSec);
  if (maxTotal <= 0) return [];
  if (sortedAll.length <= maxTotal) return sortedAll;

  const selectedIds = new Set<string>();
  const kept: AutoSignalItem[] = [];

  // 1. Always preserve open/active signals first
  for (const s of sortedAll) {
    if (!s.isClosed && kept.length < maxTotal) {
      selectedIds.add(s.id);
      kept.push(s);
    }
  }

  if (kept.length >= maxTotal) {
    return kept.sort((a, b) => b.createdAtSec - a.createdAtSec);
  }

  // 2. Guarantee balanced per-(symbol, strategy, timeframe) history floor
  const groups = new Map<string, AutoSignalItem[]>();
  for (const s of sortedAll) {
    const indKey = s.primaryIndicator || s.indicators?.[0] || 'unknown';
    const gKey = `${s.symbolId}__${indKey}__${s.timeframeSec}`;
    let arr = groups.get(gKey);
    if (!arr) {
      arr = [];
      groups.set(gKey, arr);
    }
    arr.push(s);
  }

  const remainingBudget = maxTotal - kept.length;
  const perGroupFloor = Math.max(
    15,
    Math.floor(remainingBudget / Math.max(1, groups.size))
  );

  for (const arr of groups.values()) {
    let groupTaken = 0;
    for (const s of arr) {
      if (selectedIds.has(s.id)) {
        groupTaken++;
        continue;
      }
      if (groupTaken >= perGroupFloor || kept.length >= maxTotal) break;
      selectedIds.add(s.id);
      kept.push(s);
      groupTaken++;
    }
  }

  // 3. Fill any remaining capacity globally by newest timestamp
  if (kept.length < maxTotal) {
    for (const s of sortedAll) {
      if (kept.length >= maxTotal) break;
      if (!selectedIds.has(s.id)) {
        selectedIds.add(s.id);
        kept.push(s);
      }
    }
  }

  return kept.sort((a, b) => b.createdAtSec - a.createdAtSec);
}

