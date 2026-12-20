import {
  AutoSignalBotExecutionRules,
  BrokerHmrStatus,
  BrokerSpreadInfo,
  Candle,
  EconomicEvent,
  InstitutionalSidewaysSensitivity,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  SymbolInfo,
} from '../types';
import { findAnySymbol } from '../constants/symbols';
import { getSymbolPipInfo } from '../utils/formatters';
import { getPairCountryMapping } from './economicCalendarService';
import { evaluateBrokerHmrStatus, formatHmrCountdown } from './brokerHmrService';
import { calculateOrderRequiredMargin, normalizeBacktestCurrency } from '../utils/marginMath';

export type InstitutionalGuardBlockCode =
  | 'ok'
  | 'news_window'
  | 'hmr_active'
  | 'hmr_imminent'
  | 'hmr_margin_low'
  | 'wide_spread'
  | 'spread_sl_ratio'
  | 'market_sideways';

export interface InstitutionalSpreadCheckResult {
  checked: boolean;
  blocked: boolean;
  reasonCode: 'ok' | 'wide_spread' | 'spread_sl_ratio';
  reason?: string;
  spreadPips: number;
  spreadPrice: number;
  normalSpreadPips: number;
  maxAllowedSpreadPips: number;
  slRatioPct: number | null;
}

export interface InstitutionalNewsCheckResult {
  checked: boolean;
  blocked: boolean;
  reason?: string;
  matchedEvent: EconomicEvent | null;
  minutesToEvent: number | null;
}

export interface InstitutionalHmrCheckResult {
  checked: boolean;
  blocked: boolean;
  reasonCode: 'ok' | 'hmr_active' | 'hmr_imminent' | 'hmr_margin_low';
  reason?: string;
  hmrStatus: BrokerHmrStatus | null;
  requiredMargin: number | null;
  freeMargin: number | null;
}

export interface InstitutionalSidewaysCheckResult {
  checked: boolean;
  blocked: boolean;
  reasonCode: 'ok' | 'market_sideways';
  reason?: string;
  regime: 'trending' | 'transitional' | 'sideways' | 'insufficient';
  sensitivity: InstitutionalSidewaysSensitivity;
  score: number;
  threshold: number;
  adx: number;
  plusDi: number;
  minusDi: number;
  choppiness: number;
  efficiencyRatio: number;
  bbwRatio: number;
  emaSpreadAtr: number;
  emaSlopeAtr: number;
  breakoutExpansion: boolean;
  trendOverride: boolean;
}

export interface InstitutionalEntryGuardResult {
  allowed: boolean;
  reasonCode: InstitutionalGuardBlockCode;
  reason?: string;
  news: InstitutionalNewsCheckResult;
  hmr: InstitutionalHmrCheckResult;
  spread: InstitutionalSpreadCheckResult;
  sideways: InstitutionalSidewaysCheckResult;
}

const MAJOR_FOREX_CODES = new Set([
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'USDCHF',
  'USDCAD',
  'AUDUSD',
  'NZDUSD',
]);

function extractCleanSymbolCode(symbolCode: string): string {
  return (symbolCode || '')
    .toUpperCase()
    .replace(/^FX_IDC:|^OANDA:|^BINANCE:|^FOREX:|^TVC:|^FX:|^ICEUS:|^CAPITALCOM:/, '')
    .replace(/[._#+-](PRO|RAW|ECN|STD|CENT|MINI|MICRO|FX|CASH|SPOT|CFD|M|C|I|R|P)$/i, '')
    .replace(/^([A-Z]{6})(?:C|M|I|R|P|ECN|PRO|RAW|CENT|STD)$/i, '$1')
    .replace(/[^A-Z0-9]/g, '');
}

export function classifyInstitutionalAssetClass(
  symbolCode: string,
  category?: string
): 'forex_major' | 'forex_cross' | 'gold' | 'silver' | 'energy' | 'index' | 'crypto' {
  const clean = extractCleanSymbolCode(symbolCode);
  const cat = (category || '').toLowerCase();

  if (
    cat === 'crypto' ||
    /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|LTC|AVAX|DOT|MATIC|TON|LINK|SUI|TRX)/.test(clean)
  ) {
    return 'crypto';
  }
  if (clean.includes('XAU') || clean.includes('GOLD')) {
    return 'gold';
  }
  if (clean.includes('XAG') || clean.includes('SILVER')) {
    return 'silver';
  }
  if (
    clean.includes('USOIL') ||
    clean.includes('WTI') ||
    clean.includes('BRENT') ||
    clean.includes('XTI') ||
    clean.includes('XBR')
  ) {
    return 'energy';
  }
  if (
    cat === 'index' ||
    /^(US30|US100|NAS100|USTEC|USTECH|NDX|SPX500|US500|US2000|GER40|GER30|DE40|DAX|UK100|FTSE|JP225|NIKKEI|AUS200|HK50|EU50|FRA40)/.test(
      clean
    )
  ) {
    return 'index';
  }
  if (MAJOR_FOREX_CODES.has(clean.slice(0, 6))) {
    return 'forex_major';
  }
  return 'forex_cross';
}

export function getInstitutionalSpreadBaseline(
  symbolCode: string,
  category?: string
): { normalPips: number; autoMaxPips: number } {
  const cls = classifyInstitutionalAssetClass(symbolCode, category);
  switch (cls) {
    case 'forex_major':
      return { normalPips: 1.5, autoMaxPips: 3.2 };
    case 'forex_cross':
      return { normalPips: 2.6, autoMaxPips: 5.5 };
    case 'gold':
      return { normalPips: 3.2, autoMaxPips: 6.5 };
    case 'silver':
      return { normalPips: 3.5, autoMaxPips: 7.0 };
    case 'energy':
      return { normalPips: 4.5, autoMaxPips: 9.0 };
    case 'index':
      return { normalPips: 4.0, autoMaxPips: 10.0 };
    case 'crypto':
      return { normalPips: 18.0, autoMaxPips: 45.0 };
  }
}

export function evaluateInstitutionalSpread(params: {
  symbolCode: string;
  category?: string;
  decimals?: number;
  pipSize?: number;
  bid?: number | null;
  ask?: number | null;
  spreadPrice?: number | null;
  spreadPoints?: number | null;
  referencePrice?: number | null;
  entryPrice?: number | null;
  stopLoss?: number | null;
  rules: AutoSignalBotExecutionRules;
  wideSpreadFromHmr?: boolean;
}): InstitutionalSpreadCheckResult {
  const { normalPips, autoMaxPips } = getInstitutionalSpreadBaseline(
    params.symbolCode,
    params.category
  );
  const maxAllowedSpreadPips =
    params.rules.maxSpreadPips !== null &&
    typeof params.rules.maxSpreadPips === 'number' &&
    Number.isFinite(params.rules.maxSpreadPips) &&
    params.rules.maxSpreadPips > 0
      ? params.rules.maxSpreadPips
      : autoMaxPips;

  if (!params.rules.spreadFilterEnabled) {
    return {
      checked: false,
      blocked: false,
      reasonCode: 'ok',
      spreadPips: 0,
      spreadPrice: 0,
      normalSpreadPips: normalPips,
      maxAllowedSpreadPips,
      slRatioPct: null,
    };
  }

  const safeDigits =
    typeof params.decimals === 'number' && Number.isFinite(params.decimals)
      ? Math.max(0, Math.min(8, Math.round(params.decimals)))
      : 5;
  const bid = typeof params.bid === 'number' && Number.isFinite(params.bid) && params.bid > 0 ? params.bid : 0;
  const ask = typeof params.ask === 'number' && Number.isFinite(params.ask) && params.ask > 0 ? params.ask : 0;
  const refPx =
    bid > 0
      ? bid
      : ask > 0
        ? ask
        : typeof params.referencePrice === 'number' && params.referencePrice > 0
          ? params.referencePrice
          : typeof params.entryPrice === 'number' && params.entryPrice > 0
            ? params.entryPrice
            : undefined;

  const pipInfo = getSymbolPipInfo(safeDigits, params.symbolCode, params.category, refPx);
  let spreadPrice = 0;
  if (ask > 0 && bid > 0 && ask >= bid) {
    spreadPrice = ask - bid;
  } else if (
    typeof params.spreadPrice === 'number' &&
    Number.isFinite(params.spreadPrice) &&
    params.spreadPrice > 0
  ) {
    spreadPrice = params.spreadPrice;
  } else if (
    typeof params.spreadPoints === 'number' &&
    Number.isFinite(params.spreadPoints) &&
    params.spreadPoints > 0
  ) {
    spreadPrice = params.spreadPoints * Math.pow(10, -safeDigits);
  }

  if (spreadPrice <= 0 || pipInfo.pipSize <= 0) {
    return {
      checked: false,
      blocked: false,
      reasonCode: 'ok',
      spreadPips: 0,
      spreadPrice: 0,
      normalSpreadPips: normalPips,
      maxAllowedSpreadPips,
      slRatioPct: null,
    };
  }

  const spreadPips = Math.round((spreadPrice / pipInfo.pipSize) * 100) / 100;
  const slDist =
    params.rules.slEnabled &&
    typeof params.stopLoss === 'number' &&
    params.stopLoss > 0 &&
    typeof params.entryPrice === 'number' &&
    params.entryPrice > 0
      ? Math.abs(params.entryPrice - params.stopLoss)
      : 0;
  const slRatioPct = slDist > 0 ? Math.round((spreadPrice / slDist) * 1000) / 10 : null;

  // 1. Absolute max spread guard (respecting custom cap or institutional auto cap)
  if (spreadPips > maxAllowedSpreadPips || (params.rules.maxSpreadPips === null && params.wideSpreadFromHmr)) {
    const labelMode = params.rules.maxSpreadPips !== null ? 'batas' : 'batas institusi';
    return {
      checked: true,
      blocked: true,
      reasonCode: 'wide_spread',
      reason: `[Filter Institusi] Spread lebar ${spreadPips.toFixed(1)} pips pada ${params.symbolCode} melebihi ${labelMode} ${maxAllowedSpreadPips.toFixed(1)} pips`,
      spreadPips,
      spreadPrice,
      normalSpreadPips: normalPips,
      maxAllowedSpreadPips,
      slRatioPct,
    };
  }

  // 2. Institutional SL-to-Spread sanity check (prevent instant stop-out when spread consumes >= 45% of SL)
  if (slDist > 0 && spreadPrice >= slDist * 0.45) {
    const slPips = Math.round((slDist / pipInfo.pipSize) * 10) / 10;
    return {
      checked: true,
      blocked: true,
      reasonCode: 'spread_sl_ratio',
      reason: `[Filter Institusi] Spread ${spreadPips.toFixed(1)} pips terlalu besar terhadap jarak SL (${slPips.toFixed(1)} pips · ${slRatioPct?.toFixed(0)}%)`,
      spreadPips,
      spreadPrice,
      normalSpreadPips: normalPips,
      maxAllowedSpreadPips,
      slRatioPct,
    };
  }

  return {
    checked: true,
    blocked: false,
    reasonCode: 'ok',
    spreadPips,
    spreadPrice,
    normalSpreadPips: normalPips,
    maxAllowedSpreadPips,
    slRatioPct,
  };
}

export function evaluateInstitutionalNewsFilter(params: {
  symbolCode: string;
  economicEvents: EconomicEvent[];
  rules: AutoSignalBotExecutionRules;
  nowSec?: number;
}): InstitutionalNewsCheckResult {
  if (!params.rules.newsFilterEnabled) {
    return {
      checked: false,
      blocked: false,
      matchedEvent: null,
      minutesToEvent: null,
    };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const events = Array.isArray(params.economicEvents) ? params.economicEvents : [];
  if (events.length === 0) {
    return {
      checked: true,
      blocked: false,
      matchedEvent: null,
      minutesToEvent: null,
    };
  }

  const pairMapping = getPairCountryMapping(params.symbolCode);
  const pairCountries = new Set(pairMapping.countries.map((c) => c.toUpperCase()));
  const pairCurrencies = new Set(pairMapping.currencies.map((c) => c.toUpperCase()));
  const beforeSec = Math.max(5, params.rules.newsBeforeMinutes) * 60;
  const afterSec = Math.max(5, params.rules.newsAfterMinutes) * 60;
  const allowMedium = params.rules.newsImpactScope === 'medium_high';

  let bestEvent: EconomicEvent | null = null;
  let bestScore = -1;

  for (const ev of events) {
    if (!ev || typeof ev.timestamp !== 'number' || !Number.isFinite(ev.timestamp)) continue;

    const isHigh = ev.importance >= 1 || ev.impactLevel === 'high';
    const isMedium = ev.importance === 0 || ev.impactLevel === 'medium';
    if (!isHigh && !(allowMedium && isMedium)) continue;

    const evCountry = (ev.country || '').toUpperCase();
    const evCurrency = (ev.currency || '').toUpperCase();
    const evTitleUpper = (ev.title || '').toUpperCase();
    const matchesCountryOrCurrency =
      pairCountries.has(evCountry) ||
      pairCurrencies.has(evCurrency) ||
      Array.from(pairCurrencies).some((curr) => new RegExp(`\\b${curr}\\b`).test(evTitleUpper));
    if (!matchesCountryOrCurrency) continue;

    const winStart = ev.timestamp - beforeSec;
    const winEnd = ev.timestamp + afterSec;
    if (nowSec < winStart || nowSec > winEnd) continue;

    const distMin = Math.abs(ev.timestamp - nowSec) / 60;
    const score = (isHigh ? 1000 : 500) - distMin;
    if (score > bestScore) {
      bestScore = score;
      bestEvent = ev;
    }
  }

  if (!bestEvent) {
    return {
      checked: true,
      blocked: false,
      matchedEvent: null,
      minutesToEvent: null,
    };
  }

  const diffSec = bestEvent.timestamp - nowSec;
  const minutesToEvent = Math.round(diffSec / 60);
  const impactLabel =
    bestEvent.importance >= 1 || bestEvent.impactLevel === 'high' ? 'High-Impact' : 'Medium-Impact';
  const currencyLabel = bestEvent.currency || bestEvent.country || '';
  const timingText =
    Math.abs(diffSec) < 60
      ? 'sedang rilis'
      : diffSec > 0
        ? `${Math.ceil(diffSec / 60)}m lagi`
        : `${Math.floor(-diffSec / 60)}m lalu`;

  return {
    checked: true,
    blocked: true,
    reason: `[Filter Institusi] News ${impactLabel} ${currencyLabel}: ${bestEvent.title} (${timingText}, jendela -${params.rules.newsBeforeMinutes}m/+${params.rules.newsAfterMinutes}m)`,
    matchedEvent: bestEvent,
    minutesToEvent,
  };
}

export function evaluateInstitutionalHmrGuard(params: {
  session: JournalAccountSession | null;
  summary: JournalAccountSummary | null;
  openTrades?: JournalTrade[];
  symbolInfo: SymbolInfo;
  economicEvents: EconomicEvent[];
  brokerSpread?: BrokerSpreadInfo | null;
  lotSize: number;
  entryPrice?: number | null;
  rules: AutoSignalBotExecutionRules;
  nowSec?: number;
}): InstitutionalHmrCheckResult {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const hmrStatus = params.session
    ? evaluateBrokerHmrStatus({
        session: params.session,
        summary: params.summary,
        openTrades: params.openTrades || [],
        currentSymbol: params.symbolInfo,
        economicEvents: params.economicEvents,
        brokerSpread: params.brokerSpread || null,
        nowSec,
      })
    : null;

  if (!params.rules.hmrFilterEnabled || !hmrStatus) {
    return {
      checked: false,
      blocked: false,
      reasonCode: 'ok',
      hmrStatus,
      requiredMargin: null,
      freeMargin: params.summary?.freeMargin ?? null,
    };
  }

  const safePrice =
    typeof params.entryPrice === 'number' && Number.isFinite(params.entryPrice) && params.entryPrice > 0
      ? params.entryPrice
      : params.brokerSpread?.ask || params.brokerSpread?.bid || params.symbolInfo.defaultPrice || 100;
  const currency = normalizeBacktestCurrency(params.summary?.currency);
  const effectiveLev = Math.max(1, hmrStatus.effectiveLeverage || params.summary?.leverage || 100);
  const requiredMargin = calculateOrderRequiredMargin(
    params.symbolInfo.brokerSymbol || params.symbolInfo.code,
    params.lotSize,
    safePrice,
    effectiveLev,
    currency
  );
  const freeMargin =
    params.summary && typeof params.summary.freeMargin === 'number' && Number.isFinite(params.summary.freeMargin)
      ? params.summary.freeMargin
      : null;

  if (hmrStatus.severity === 'active') {
    const activeLabel = hmrStatus.activeWindow?.label || 'HMR Broker Aktif';
    return {
      checked: true,
      blocked: true,
      reasonCode: 'hmr_active',
      reason: `[Filter Institusi] ${activeLabel} (${hmrStatus.profile.displayName} maks 1:${hmrStatus.effectiveLeverage}, margin ${hmrStatus.marginMultiplier}×)`,
      hmrStatus,
      requiredMargin,
      freeMargin,
    };
  }

  if (
    params.rules.hmrGuardMode === 'active_and_imminent' &&
    hmrStatus.severity === 'imminent' &&
    hmrStatus.countdownSec !== null &&
    hmrStatus.countdownSec <= 15 * 60
  ) {
    const nextLabel = hmrStatus.nextWindow?.label || 'HMR Segera Berlaku';
    return {
      checked: true,
      blocked: true,
      reasonCode: 'hmr_imminent',
      reason: `[Filter Institusi] ${nextLabel} dalam ${formatHmrCountdown(hmrStatus.countdownSec)} (${hmrStatus.profile.displayName} maks 1:${hmrStatus.hmrCapLeverage})`,
      hmrStatus,
      requiredMargin,
      freeMargin,
    };
  }

  if (freeMargin !== null && freeMargin >= 0 && requiredMargin > 0 && freeMargin < requiredMargin * 1.05) {
    return {
      checked: true,
      blocked: true,
      reasonCode: 'hmr_margin_low',
      reason: `[Filter Institusi] Free margin (${freeMargin.toFixed(2)} ${currency}) tidak cukup untuk margin order (${requiredMargin.toFixed(2)} ${currency} pada 1:${effectiveLev})`,
      hmrStatus,
      requiredMargin,
      freeMargin,
    };
  }

  return {
    checked: true,
    blocked: false,
    reasonCode: 'ok',
    hmrStatus,
    requiredMargin,
    freeMargin,
  };
}

export function resolveSymbolInfoForGuard(
  symbolCode: string,
  decimals?: number,
  pipSize?: number
): SymbolInfo {
  const matched = findAnySymbol(symbolCode);
  if (matched) {
    return {
      ...matched,
      brokerSymbol: symbolCode || matched.brokerSymbol || matched.code,
      decimals:
        typeof decimals === 'number' && Number.isFinite(decimals) ? Math.round(decimals) : matched.decimals,
      pipSize:
        typeof pipSize === 'number' && Number.isFinite(pipSize) && pipSize > 0 ? pipSize : matched.pipSize,
    };
  }
  return {
    id: `bq_${symbolCode}`,
    code: symbolCode || 'XAUUSD',
    brokerSymbol: symbolCode || 'XAUUSD',
    name: symbolCode || 'Instrument',
    nameId: symbolCode || 'Instrumen',
    category: 'Forex',
    decimals: typeof decimals === 'number' && Number.isFinite(decimals) ? Math.round(decimals) : 5,
    pipSize: typeof pipSize === 'number' && Number.isFinite(pipSize) && pipSize > 0 ? pipSize : undefined,
  };
}

function getSidewaysThreshold(sensitivity: InstitutionalSidewaysSensitivity): number {
  switch (sensitivity) {
    case 'relaxed':
      return 72;
    case 'strict':
      return 46;
    case 'balanced':
    default:
      return 58;
  }
}

export function evaluateInstitutionalSidewaysGuard(params: {
  symbolCode: string;
  timeframeLabel?: string;
  candles?: Candle[] | null;
  rules: Pick<AutoSignalBotExecutionRules, 'sidewaysFilterEnabled' | 'sidewaysSensitivity'>;
  ignoreDisabled?: boolean;
}): InstitutionalSidewaysCheckResult {
  const sensitivity: InstitutionalSidewaysSensitivity =
    params.rules.sidewaysSensitivity === 'relaxed' ||
    params.rules.sidewaysSensitivity === 'strict'
      ? params.rules.sidewaysSensitivity
      : 'balanced';
  const threshold = getSidewaysThreshold(sensitivity);

  if (!params.ignoreDisabled && !params.rules.sidewaysFilterEnabled) {
    return {
      checked: false,
      blocked: false,
      reasonCode: 'ok',
      regime: 'insufficient',
      sensitivity,
      score: 0,
      threshold,
      adx: 0,
      plusDi: 0,
      minusDi: 0,
      choppiness: 0,
      efficiencyRatio: 0,
      bbwRatio: 1,
      emaSpreadAtr: 0,
      emaSlopeAtr: 0,
      breakoutExpansion: false,
      trendOverride: false,
    };
  }

  const rawCandles = Array.isArray(params.candles) ? params.candles : [];
  const validCandles = rawCandles.filter(
    (c) =>
      c &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.close > 0 &&
      c.high >= c.low
  );
  const bars = validCandles.slice(-120);
  const n = bars.length;

  if (n < 30) {
    return {
      checked: false,
      blocked: false,
      reasonCode: 'ok',
      regime: 'insufficient',
      sensitivity,
      score: 0,
      threshold,
      adx: 0,
      plusDi: 0,
      minusDi: 0,
      choppiness: 0,
      efficiencyRatio: 0,
      bbwRatio: 1,
      emaSpreadAtr: 0,
      emaSlopeAtr: 0,
      breakoutExpansion: false,
      trendOverride: false,
    };
  }

  // 1. Wilder ADX(14), +DI(14), -DI(14) & ATR(14)
  const period = 14;
  const tr = new Array<number>(n).fill(0);
  const plusDm = new Array<number>(n).fill(0);
  const minusDm = new Array<number>(n).fill(0);

  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
  }

  let smTr = 0;
  let smPlusDm = 0;
  let smMinusDm = 0;
  for (let i = 1; i <= period; i++) {
    smTr += tr[i];
    smPlusDm += plusDm[i];
    smMinusDm += minusDm[i];
  }

  let plusDi = 0;
  let minusDi = 0;
  const dxList: number[] = [];
  for (let i = period; i < n; i++) {
    if (i > period) {
      smTr = smTr - smTr / period + tr[i];
      smPlusDm = smPlusDm - smPlusDm / period + plusDm[i];
      smMinusDm = smMinusDm - smMinusDm / period + minusDm[i];
    }
    plusDi = smTr > 0 ? (100 * smPlusDm) / smTr : 0;
    minusDi = smTr > 0 ? (100 * smMinusDm) / smTr : 0;
    const diSum = plusDi + minusDi;
    const dx = diSum > 0 ? (100 * Math.abs(plusDi - minusDi)) / diSum : 0;
    dxList.push(dx);
  }

  let adx = 0;
  const adxSeries: number[] = [];
  if (dxList.length >= period) {
    let sumDx = 0;
    for (let i = 0; i < period; i++) sumDx += dxList[i];
    adx = sumDx / period;
    adxSeries.push(adx);
    for (let i = period; i < dxList.length; i++) {
      adx = (adx * (period - 1) + dxList[i]) / period;
      adxSeries.push(adx);
    }
  } else if (dxList.length > 0) {
    adx = dxList.reduce((acc, v) => acc + v, 0) / dxList.length;
    adxSeries.push(adx);
  }
  const adxPrev3 =
    adxSeries.length >= 4
      ? adxSeries[adxSeries.length - 4]
      : adxSeries.length >= 2
        ? adxSeries[0]
        : adx;
  const adxFalling = adxSeries.length >= 2 && adx <= adxPrev3 - 0.35;

  const atr14 = smTr / period;
  if (atr14 <= 1e-12) {
    const tfSuffix = params.timeframeLabel ? ` (${params.timeframeLabel})` : '';
    return {
      checked: true,
      blocked: true,
      reasonCode: 'market_sideways',
      reason: `[Filter Institusi] Market Sideways${tfSuffix} pada ${params.symbolCode}: volatilitas flat total (Skor 100/100 ≥ ${threshold})`,
      regime: 'sideways',
      sensitivity,
      score: 100,
      threshold,
      adx: 0,
      plusDi: 0,
      minusDi: 0,
      choppiness: 100,
      efficiencyRatio: 0,
      bbwRatio: 0,
      emaSpreadAtr: 0,
      emaSlopeAtr: 0,
      breakoutExpansion: false,
      trendOverride: false,
    };
  }

  // 2. Choppiness Index (14)
  let sumTr14 = 0;
  let hh14 = -Infinity;
  let ll14 = Infinity;
  for (let i = n - period; i < n; i++) {
    sumTr14 += tr[i];
    if (bars[i].high > hh14) hh14 = bars[i].high;
    if (bars[i].low < ll14) ll14 = bars[i].low;
  }
  const range14 = hh14 - ll14;
  const chop =
    range14 > 1e-12 && sumTr14 > 0
      ? Math.max(0, Math.min(100, (100 * Math.log10(sumTr14 / range14)) / Math.log10(period)))
      : 100;

  // 3. Kaufman Efficiency Ratio (14)
  const netChange = Math.abs(bars[n - 1].close - bars[n - 1 - period].close);
  let pathSum = 0;
  for (let i = n - period; i < n; i++) {
    pathSum += Math.abs(bars[i].close - bars[i - 1].close);
  }
  const efficiencyRatio = pathSum > 1e-12 ? Math.max(0, Math.min(1, netChange / pathSum)) : 0;

  // 4. EMA(20) & EMA(50) structure + straddle crossings
  const ema20InitCount = Math.min(20, n);
  let ema20 =
    bars.slice(0, ema20InitCount).reduce((sum, b) => sum + b.close, 0) / ema20InitCount;
  const ema20Series = new Array<number>(n).fill(ema20);
  const k20 = 2 / 21;
  for (let i = 0; i < n; i++) {
    if (i < ema20InitCount) {
      ema20Series[i] = ema20;
    } else {
      ema20 = bars[i].close * k20 + ema20 * (1 - k20);
      ema20Series[i] = ema20;
    }
  }

  const ema50InitCount = Math.min(50, n);
  let ema50 =
    bars.slice(0, ema50InitCount).reduce((sum, b) => sum + b.close, 0) / ema50InitCount;
  const k50 = 2 / 51;
  for (let i = ema50InitCount; i < n; i++) {
    ema50 = bars[i].close * k50 + ema50 * (1 - k50);
  }

  const slopeLookbackIdx = Math.max(0, n - 9);
  const emaSlopeAtr = Math.abs(ema20Series[n - 1] - ema20Series[slopeLookbackIdx]) / atr14;
  const emaSpreadAtr = Math.abs(ema20Series[n - 1] - ema50) / atr14;

  const straddleWindow = Math.min(16, n);
  let straddleCount = 0;
  for (let i = n - straddleWindow; i < n; i++) {
    if (bars[i].low <= ema20Series[i] && bars[i].high >= ema20Series[i]) {
      straddleCount++;
    }
  }
  const emaCrossRatio = straddleCount / straddleWindow;

  // 5. Bollinger Bandwidth (20, 2) squeeze + 20-bar box compression
  const bbwSeries: number[] = [];
  const bbwStart = Math.max(19, n - 50);
  for (let end = bbwStart; end < n; end++) {
    let sumClose = 0;
    for (let j = end - 19; j <= end; j++) sumClose += bars[j].close;
    const mean = sumClose / 20;
    let variance = 0;
    for (let j = end - 19; j <= end; j++) {
      const diff = bars[j].close - mean;
      variance += diff * diff;
    }
    const stdDev = Math.sqrt(variance / 20);
    const bbw = mean > 0 ? (4 * stdDev) / mean : 0;
    bbwSeries.push(bbw);
  }
  const currentBbw = bbwSeries.length > 0 ? bbwSeries[bbwSeries.length - 1] : 0;
  const sortedBbw = [...bbwSeries].sort((a, b) => a - b);
  const midIdx = Math.floor(sortedBbw.length / 2);
  const medianBbw =
    sortedBbw.length === 0
      ? 0
      : sortedBbw.length % 2 === 1
        ? sortedBbw[midIdx]
        : (sortedBbw[midIdx - 1] + sortedBbw[midIdx]) / 2;
  const bbwRatio = medianBbw > 1e-12 ? currentBbw / medianBbw : 1;

  let hh20 = -Infinity;
  let ll20 = Infinity;
  for (let i = Math.max(0, n - 20); i < n; i++) {
    if (bars[i].high > hh20) hh20 = bars[i].high;
    if (bars[i].low < ll20) ll20 = bars[i].low;
  }
  const range20Atr = (hh20 - ll20) / atr14;

  // Multi-factor Sideways Score (0..100)
  let rawScore = 0;
  if (adx < 15) rawScore += 30;
  else if (adx < 20) rawScore += 22;
  else if (adx < 24) rawScore += 12;
  else if (adxFalling && efficiencyRatio <= 0.22) rawScore += 14;

  const diDiff = Math.abs(plusDi - minusDi);
  if (diDiff < 6) rawScore += 6;
  else if (diDiff < 10 && efficiencyRatio <= 0.16) rawScore += 4;

  if (chop >= 61.8) rawScore += 28;
  else if (chop >= 56.0) rawScore += 20;
  else if (chop >= 50.0) rawScore += 10;

  if (efficiencyRatio <= 0.08) rawScore += 32;
  else if (efficiencyRatio <= 0.14) rawScore += 24;
  else if (efficiencyRatio <= 0.22) rawScore += 15;
  else if (efficiencyRatio <= 0.30) rawScore += 7;

  // Confluence bonus: prevents Wilder ADX smoothing lag from masking flat/whipsaw consolidation
  if (efficiencyRatio <= 0.10 && chop >= 50.0) rawScore += 16;
  else if (efficiencyRatio <= 0.15 && chop >= 54.0) rawScore += 10;

  if (emaSlopeAtr < 0.35) rawScore += 8;
  else if (emaSlopeAtr < 0.65) rawScore += 4;

  if (emaSpreadAtr < 0.45) rawScore += 6;
  else if (emaSpreadAtr < 0.85) rawScore += 3;

  if (emaCrossRatio >= 0.45) rawScore += 6;
  else if (emaCrossRatio >= 0.30) rawScore += 3;

  if (bbwRatio < 0.72) rawScore += 7;
  if (range20Atr < 3.0) rawScore += 5;

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  // Institutional trend & genuine breakout expansion overrides
  const trendOverride =
    adx >= 26 &&
    (!adxFalling || adx >= 34) &&
    diDiff >= 8 &&
    efficiencyRatio >= 0.32 &&
    emaSlopeAtr >= 0.75 &&
    chop < 55;

  let priorHigh14 = -Infinity;
  let priorLow14 = Infinity;
  const priorStart = Math.max(0, n - 15);
  for (let i = priorStart; i < n - 1; i++) {
    if (bars[i].high > priorHigh14) priorHigh14 = bars[i].high;
    if (bars[i].low < priorLow14) priorLow14 = bars[i].low;
  }
  const lastBar = bars[n - 1];
  const breakoutExpansion =
    Math.abs(lastBar.close - lastBar.open) >= 1.15 * atr14 &&
    (lastBar.close > priorHigh14 || lastBar.close < priorLow14) &&
    efficiencyRatio >= 0.28;

  const blocked =
    sensitivity === 'strict'
      ? !trendOverride && score >= threshold
      : !trendOverride && !breakoutExpansion && score >= threshold;

  const regime: InstitutionalSidewaysCheckResult['regime'] = blocked
    ? 'sideways'
    : !trendOverride && score >= threshold - 12
      ? 'transitional'
      : 'trending';

  const tfSuffix = params.timeframeLabel ? ` (${params.timeframeLabel})` : '';
  const reason = blocked
    ? `[Filter Institusi] Market Sideways${tfSuffix} pada ${params.symbolCode}: ADX ${adx.toFixed(1)}, CHOP ${chop.toFixed(1)}, ER ${efficiencyRatio.toFixed(2)} (Skor ${score}/100 ≥ ${threshold})`
    : undefined;

  return {
    checked: true,
    blocked,
    reasonCode: blocked ? 'market_sideways' : 'ok',
    reason,
    regime,
    sensitivity,
    score,
    threshold,
    adx: Number(adx.toFixed(1)),
    plusDi: Number(plusDi.toFixed(1)),
    minusDi: Number(minusDi.toFixed(1)),
    choppiness: Number(chop.toFixed(1)),
    efficiencyRatio: Number(efficiencyRatio.toFixed(2)),
    bbwRatio: Number(bbwRatio.toFixed(2)),
    emaSpreadAtr: Number(emaSpreadAtr.toFixed(2)),
    emaSlopeAtr: Number(emaSlopeAtr.toFixed(2)),
    breakoutExpansion,
    trendOverride,
  };
}

export function evaluateInstitutionalEntryGuard(params: {
  symbolCode: string;
  brokerSymbol?: string;
  decimals?: number;
  pipSize?: number;
  timeframeLabel?: string;
  candles?: Candle[] | null;
  entryPrice?: number | null;
  stopLoss?: number | null;
  bid?: number | null;
  ask?: number | null;
  spreadPrice?: number | null;
  spreadPoints?: number | null;
  session: JournalAccountSession | null;
  summary: JournalAccountSummary | null;
  openTrades?: JournalTrade[];
  economicEvents: EconomicEvent[];
  rules: AutoSignalBotExecutionRules;
  nowSec?: number;
}): InstitutionalEntryGuardResult {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const symbolInfo = resolveSymbolInfoForGuard(
    params.brokerSymbol || params.symbolCode,
    params.decimals,
    params.pipSize
  );
  const digits = symbolInfo.decimals ?? 5;
  const bid = typeof params.bid === 'number' && Number.isFinite(params.bid) && params.bid > 0 ? params.bid : 0;
  const ask = typeof params.ask === 'number' && Number.isFinite(params.ask) && params.ask > 0 ? params.ask : 0;
  const spreadPrice =
    ask > 0 && bid > 0 && ask >= bid
      ? ask - bid
      : typeof params.spreadPrice === 'number' && params.spreadPrice > 0
        ? params.spreadPrice
        : 0;
  const pointSize = Math.pow(10, -digits);
  const spreadPoints =
    typeof params.spreadPoints === 'number' && params.spreadPoints > 0
      ? Math.round(params.spreadPoints)
      : spreadPrice > 0
        ? Math.round(spreadPrice * Math.pow(10, digits))
        : 0;
  const pipInfo = getSymbolPipInfo(
    digits,
    symbolInfo.code || params.symbolCode,
    symbolInfo.category,
    bid > 0 ? bid : ask > 0 ? ask : params.entryPrice ?? undefined
  );
  const spreadValue =
    spreadPrice > 0 && pipInfo.pipSize > 0 ? Number((spreadPrice / pipInfo.pipSize).toFixed(2)) : 0;
  const brokerSpread: BrokerSpreadInfo | null =
    bid > 0 || ask > 0 || spreadPrice > 0 || spreadPoints > 0
      ? {
          brokerSymbol: symbolInfo.brokerSymbol || symbolInfo.code,
          bid,
          ask,
          spreadPrice,
          spreadPoints,
          spreadValue,
          spreadUnit: 'pips',
          spreadFormatted: `${spreadValue.toFixed(1)} pips`,
          digits,
          pointSize,
          updatedAtMs: nowSec * 1000,
        }
      : null;

  const news = evaluateInstitutionalNewsFilter({
    symbolCode: symbolInfo.code || params.symbolCode,
    economicEvents: params.economicEvents,
    rules: params.rules,
    nowSec,
  });

  const hmr = evaluateInstitutionalHmrGuard({
    session: params.session,
    summary: params.summary,
    openTrades: params.openTrades,
    symbolInfo,
    economicEvents: params.economicEvents,
    brokerSpread,
    lotSize: params.rules.lotSize,
    entryPrice: params.entryPrice,
    rules: params.rules,
    nowSec,
  });

  const spread = evaluateInstitutionalSpread({
    symbolCode: symbolInfo.code || params.symbolCode,
    category: symbolInfo.category,
    decimals: digits,
    pipSize: symbolInfo.pipSize,
    bid,
    ask,
    spreadPrice,
    spreadPoints,
    referencePrice: params.entryPrice,
    entryPrice: params.entryPrice,
    stopLoss: params.stopLoss,
    rules: params.rules,
    wideSpreadFromHmr: hmr.hmrStatus?.wideSpreadDetected ?? false,
  });

  const sideways = evaluateInstitutionalSidewaysGuard({
    symbolCode: symbolInfo.code || params.symbolCode,
    timeframeLabel: params.timeframeLabel,
    candles: params.candles,
    rules: params.rules,
  });

  if (news.blocked) {
    return {
      allowed: false,
      reasonCode: 'news_window',
      reason: news.reason,
      news,
      hmr,
      spread,
      sideways,
    };
  }

  if (hmr.blocked) {
    return {
      allowed: false,
      reasonCode: hmr.reasonCode,
      reason: hmr.reason,
      news,
      hmr,
      spread,
      sideways,
    };
  }

  if (spread.blocked) {
    return {
      allowed: false,
      reasonCode: spread.reasonCode,
      reason: spread.reason,
      news,
      hmr,
      spread,
      sideways,
    };
  }

  if (sideways.blocked) {
    return {
      allowed: false,
      reasonCode: sideways.reasonCode,
      reason: sideways.reason,
      news,
      hmr,
      spread,
      sideways,
    };
  }

  return {
    allowed: true,
    reasonCode: 'ok',
    news,
    hmr,
    spread,
    sideways,
  };
}
