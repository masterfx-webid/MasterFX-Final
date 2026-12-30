import {
  AutoSignalBotExecutionRules,
  BrokerHmrStatus,
  BrokerSpreadInfo,
  DEFAULT_TRADING_SESSION_WINDOWS,
  EconomicEvent,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  SymbolInfo,
  TradingSessionKey,
  TradingSessionWindowsConfig,
} from '../types';
import { findAnySymbol } from '../constants/symbols';
import { getSymbolPipInfo } from '../utils/formatters';
import { getPairCountryMapping } from './economicCalendarService';
import { evaluateBrokerHmrStatus, formatHmrCountdown } from './brokerHmrService';
import { calculateOrderRequiredMargin, normalizeBacktestCurrency } from '../utils/marginMath';

export type InstitutionalGuardBlockCode =
  | 'ok'
  | 'outside_session'
  | 'news_window'
  | 'hmr_active'
  | 'hmr_imminent'
  | 'hmr_margin_low'
  | 'wide_spread'
  | 'spread_sl_ratio';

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

export interface InstitutionalSessionTimeCheckResult {
  checked: boolean;
  blocked: boolean;
  reason?: string;
  currentWibTime: string;
  currentWibMinutes: number;
  activeSessions: TradingSessionKey[];
  enabledSessions: TradingSessionKey[];
}

export interface InstitutionalEntryGuardResult {
  allowed: boolean;
  reasonCode: InstitutionalGuardBlockCode;
  reason?: string;
  sessionTime: InstitutionalSessionTimeCheckResult;
  news: InstitutionalNewsCheckResult;
  hmr: InstitutionalHmrCheckResult;
  spread: InstitutionalSpreadCheckResult;
}

export const TRADING_SESSION_META: ReadonlyArray<{
  key: TradingSessionKey;
  label: string;
  shortLabel: string;
}> = [
  { key: 'asia', label: 'Asia', shortLabel: 'Asia' },
  { key: 'london', label: 'London', shortLabel: 'LDN' },
  { key: 'new_york', label: 'New York', shortLabel: 'NY' },
];

export const WIB_OFFSET_SECONDS = 7 * 3600;

export function parseSessionTimeToMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

export function normalizeSessionTimeString(value: unknown, fallback: string): string {
  const parsed = parseSessionTimeToMinutes(value);
  if (parsed === null) return fallback;
  const hh = Math.floor(parsed / 60);
  const mm = parsed % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getWibMinutesOfDay(nowSec: number): number {
  const shifted = (Math.floor(nowSec) + WIB_OFFSET_SECONDS) % 86400;
  const wrapped = shifted < 0 ? shifted + 86400 : shifted;
  return Math.floor(wrapped / 60);
}

export function formatMinutesAsHHMM(totalMinutes: number): string {
  const wrapped = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function isMinuteWithinSessionWindow(
  currentMin: number,
  startStr: string,
  endStr: string
): boolean {
  const startMin = parseSessionTimeToMinutes(startStr);
  const endMin = parseSessionTimeToMinutes(endStr);
  if (startMin === null || endMin === null) return false;
  if (startMin === endMin) return true; // 24 jam penuh
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Lintas hari (overnight wrap), mis. 19:00 - 04:00 WIB
  return currentMin >= startMin || currentMin < endMin;
}

export function areSessionWindowsEqual(
  a?: TradingSessionWindowsConfig | null,
  b?: TradingSessionWindowsConfig | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  for (const key of ['asia', 'london', 'new_york'] as const) {
    const wa = a[key] || DEFAULT_TRADING_SESSION_WINDOWS[key];
    const wb = b[key] || DEFAULT_TRADING_SESSION_WINDOWS[key];
    if (
      Boolean(wa.enabled) !== Boolean(wb.enabled) ||
      wa.start !== wb.start ||
      wa.end !== wb.end
    ) {
      return false;
    }
  }
  return true;
}

export function evaluateInstitutionalSessionTimeFilter(params: {
  rules: Pick<AutoSignalBotExecutionRules, 'sessionFilterEnabled' | 'sessionWindows'>;
  nowSec?: number;
}): InstitutionalSessionTimeCheckResult {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const currentWibMinutes = getWibMinutesOfDay(nowSec);
  const currentWibTime = formatMinutesAsHHMM(currentWibMinutes);
  const windows = params.rules.sessionWindows || DEFAULT_TRADING_SESSION_WINDOWS;

  const enabledSessions: TradingSessionKey[] = [];
  const activeSessions: TradingSessionKey[] = [];
  for (const meta of TRADING_SESSION_META) {
    const win = windows[meta.key] || DEFAULT_TRADING_SESSION_WINDOWS[meta.key];
    if (!win?.enabled) continue;
    enabledSessions.push(meta.key);
    if (isMinuteWithinSessionWindow(currentWibMinutes, win.start, win.end)) {
      activeSessions.push(meta.key);
    }
  }

  if (!params.rules.sessionFilterEnabled) {
    return {
      checked: false,
      blocked: false,
      currentWibTime,
      currentWibMinutes,
      activeSessions,
      enabledSessions,
    };
  }

  if (enabledSessions.length === 0) {
    return {
      checked: true,
      blocked: true,
      reason: `[Filter Institusi] Tidak ada sesi trading yang aktif (${currentWibTime} WIB) — robot menahan order`,
      currentWibTime,
      currentWibMinutes,
      activeSessions,
      enabledSessions,
    };
  }

  if (activeSessions.length === 0) {
    const scheduleSummary = enabledSessions
      .map((k) => {
        const meta = TRADING_SESSION_META.find((m) => m.key === k);
        const w = windows[k] || DEFAULT_TRADING_SESSION_WINDOWS[k];
        return `${meta?.label || k} ${w.start}-${w.end}`;
      })
      .join(', ');
    return {
      checked: true,
      blocked: true,
      reason: `[Filter Institusi] Di luar sesi trading (${currentWibTime} WIB · Sesi aktif: ${scheduleSummary} WIB)`,
      currentWibTime,
      currentWibMinutes,
      activeSessions,
      enabledSessions,
    };
  }

  return {
    checked: true,
    blocked: false,
    currentWibTime,
    currentWibMinutes,
    activeSessions,
    enabledSessions,
  };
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

export function evaluateInstitutionalEntryGuard(params: {
  symbolCode: string;
  brokerSymbol?: string;
  decimals?: number;
  pipSize?: number;
  timeframeLabel?: string;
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

  const sessionTime = evaluateInstitutionalSessionTimeFilter({
    rules: params.rules,
    nowSec,
  });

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

  if (sessionTime.blocked) {
    return {
      allowed: false,
      reasonCode: 'outside_session',
      reason: sessionTime.reason,
      sessionTime,
      news,
      hmr,
      spread,
    };
  }

  if (news.blocked) {
    return {
      allowed: false,
      reasonCode: 'news_window',
      reason: news.reason,
      sessionTime,
      news,
      hmr,
      spread,
    };
  }

  if (hmr.blocked) {
    return {
      allowed: false,
      reasonCode: hmr.reasonCode,
      reason: hmr.reason,
      sessionTime,
      news,
      hmr,
      spread,
    };
  }

  if (spread.blocked) {
    return {
      allowed: false,
      reasonCode: spread.reasonCode,
      reason: spread.reason,
      sessionTime,
      news,
      hmr,
      spread,
    };
  }

  return {
    allowed: true,
    reasonCode: 'ok',
    sessionTime,
    news,
    hmr,
    spread,
  };
}
