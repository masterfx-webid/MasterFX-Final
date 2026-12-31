import {
  Candle,
  SymbolInfo,
  EconomicEvent,
  NewsArticleSummary,
  NewsArticleDetail,
  SmcCalculatedOutput,
  SmcMtfSettings,
  SmcFvgItem,
  SmcOrderBlockItem,
  SmcLiquidityLevelItem,
  SmcSupportResistanceZoneItem,
  DEFAULT_SMC_MTF_SETTINGS,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  JournalPerformanceStats,
} from '../types';
import { TIMEFRAMES } from '../constants/symbols';
import { newsPreloader } from './newsPreloader';
import { articleDetailsCache, getInitialNews, headlinesCache, sanitizeArticleSummary } from './newsService';
import { getRelevantAppMenuGuide, isAppMenuHelpQuery } from '../data/appMenuGuide';
import {
  getInitialEconomicEvents,
  getBaselineEconomicEvents,
  isEventToday,
  matchesPair,
  formatEventTime,
  formatEventFullDate,
  formatEventCountdown,
  isTopMonthlyImpactEvent,
  isEventUpcoming,
  isEventPast,
} from './economicCalendarService';
import { calculateSmcMtf, calculateRallySmcOnly } from './smcMtfEngine';
import { getSymbolPipInfo } from '../utils/formatters';
import { aggregateCandlesToTimeframe, loadCandlesCache } from '../utils/cache';
import {
  aiConfigService,
  DeatcodeBalanceInfo,
  XemaruxAccountInfo,
} from './aiConfigService';
import {
  buildAiCanvasBoundsSummary,
  buildAiChartDrawPromptInstruction,
  buildChartLayoutContextSummary,
  buildExistingDrawingsContextSummary,
  diagnoseExistingDrawingsQuality,
  extractAndStripAiChartDrawBlocks,
  isCustomSandboxDrawRequest,
  isExplicitChartDrawRequest,
  isExplicitChartEditRequest,
  stripAiChartDrawBlocks,
  type RawAiChartDrawingCommand,
} from '../utils/aiChartDrawingEngine';
import type { PenStroke } from '../components/MasterFxChart';
import type { AiTraceCallback } from '../types/aiTrace';

function createAbortError(message = 'Permintaan AI dibatalkan.'): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export interface AiSendOptions {
  onTrace?: AiTraceCallback;
  skipCache?: boolean;
}

/**
 * Robust formatter to convert any timeframe representation into precise human-readable Indonesian label.
 * Correctly distinguishes minutes, hours, days, and weeks (e.g. '15 Min' -> '15 Menit', '1 Hour' -> '1 Jam').
 * Seamlessly handles combined multi-timeframe strings such as '15 Min & 1 Hour' -> '15 Menit & 1 Jam'.
 */
export function humanTf(tfStr?: string, defaultGranularity?: number): string {
  if (!tfStr || tfStr.trim() === '') {
    if (defaultGranularity) {
      if (defaultGranularity >= 604800) return '1 Minggu (Weekly)';
      if (defaultGranularity >= 86400) return '1 Hari (Daily)';
      if (defaultGranularity >= 3600) return `${Math.round(defaultGranularity / 3600)} Jam`;
      if (defaultGranularity >= 60) return `${Math.round(defaultGranularity / 60)} Menit`;
      return `${defaultGranularity} Detik`;
    }
    return 'Chart TF';
  }

  // Handle compound timeframe strings: e.g. "15 Min & 1 Hour" or "5m, 15m"
  if (tfStr.includes('&')) {
    return tfStr
      .split('&')
      .map((part) => humanTf(part.trim(), defaultGranularity))
      .join(' & ');
  }
  if (tfStr.includes(',')) {
    return tfStr
      .split(',')
      .map((part) => humanTf(part.trim(), defaultGranularity))
      .join(', ');
  }

  const s = tfStr.trim().toLowerCase();

  // 1. Explicit Exact Matches & Prefix Notation (m5, h1, h4, d1, w1)
  const prefixMatch = s.match(/^([mhdws])(\d+)$/);
  if (prefixMatch) {
    const unit = prefixMatch[1];
    const num = parseInt(prefixMatch[2], 10);
    if (unit === 's') return `${num} Detik`;
    if (unit === 'm') return `${num} Menit`;
    if (unit === 'h') return `${num} Jam`;
    if (unit === 'd') return num === 1 ? '1 Hari (Daily)' : `${num} Hari`;
    if (unit === 'w') return num === 1 ? '1 Minggu (Weekly)' : `${num} Minggu`;
  }

  if (s.includes('sec') || s.includes('detik') || /^\d+s$/.test(s)) {
    const num = parseInt(s, 10);
    return !isNaN(num) && num > 0 ? `${num} Detik` : 'Detik';
  }

  if (s === '1' || s === '1m' || s === '1 min' || s === '1 menit') return '1 Menit';
  if (s === '2' || s === '2m' || s === '2 min' || s === '2 menit') return '2 Menit';
  if (s === '3' || s === '3m' || s === '3 min' || s === '3 menit') return '3 Menit';
  if (s === '5' || s === '5m' || s === '5 min' || s === '5 menit') return '5 Menit';
  if (s === '10' || s === '10m' || s === '10 min' || s === '10 menit') return '10 Menit';
  if (s === '15' || s === '15m' || s === '15 min' || s === '15 menit') return '15 Menit';
  if (s === '30' || s === '30m' || s === '30 min' || s === '30 menit') return '30 Menit';
  if (s === '45' || s === '45m' || s === '45 min' || s === '45 menit') return '45 Menit';
  if (s === '60' || s === '1h' || s === '1 hour' || s === '1 jam' || s === 'h') return '1 Jam';
  if (s === '120' || s === '2h' || s === '2 hours' || s === '2 jam') return '2 Jam';
  if (s === '180' || s === '3h' || s === '3 hours' || s === '3 jam') return '3 Jam';
  if (s === '240' || s === '4h' || s === '4 hours' || s === '4 jam') return '4 Jam';
  if (s === '480' || s === '8h' || s === '8 hours' || s === '8 jam') return '8 Jam';
  if (s === 'd' || s === '1d' || s === '1440' || s === 'daily' || s === '1 day' || s === '1 hari') return '1 Hari (Daily)';
  if (s === 'w' || s === '1w' || s === '10080' || s === 'weekly' || s === '1 week' || s === '1 minggu') return '1 Minggu (Weekly)';

  // 2. Minute check MUST precede hour check to eliminate false-positive substring matches
  if (s.includes('min') || s.includes('menit') || (s.endsWith('m') && !s.endsWith('mon') && !s.includes('h'))) {
    const num = parseInt(s, 10);
    return !isNaN(num) && num > 0 ? `${num} Menit` : 'Menit';
  }

  // 3. Contains Hour / Jam
  if (s.includes('hour') || s.includes('jam') || s.endsWith('h')) {
    const num = parseInt(s, 10);
    return !isNaN(num) && num > 0 ? `${num} Jam` : '1 Jam';
  }

  // 4. Contains Day / Hari
  if (s.includes('day') || s.includes('hari') || s.endsWith('d')) {
    const num = parseInt(s, 10);
    return !isNaN(num) && num > 0 ? `${num} Hari (Daily)` : '1 Hari (Daily)';
  }

  // 5. Contains Week / Minggu
  if (s.includes('week') || s.includes('minggu') || s.endsWith('w')) {
    const num = parseInt(s, 10);
    return !isNaN(num) && num > 0 ? `${num} Minggu (Weekly)` : '1 Minggu (Weekly)';
  }

  // 6. Numeric string representing minutes or seconds (Pine Script convention)
  const n = parseInt(s, 10);
  if (!isNaN(n)) {
    if (n === 60) return '1 Jam';
    if (n === 120) return '2 Jam';
    if (n === 180) return '3 Jam';
    if (n === 240) return '4 Jam';
    if (n === 480) return '8 Jam';
    if (n === 1440) return '1 Hari (Daily)';
    if (n < 60) return `${n} Menit`;
    if (n < 1440) return `${Math.round(n / 60)} Jam`;
    return `${Math.round(n / 1440)} Hari`;
  }

  return tfStr;
}

export interface AiChatResponse {
  status: boolean;
  engine?: 'deatcode' | 'xemarux';
  provider: string;
  service?: string;
  model?: string;
  modelName?: string;
  response: string;
  timestamp: string;
  error?: string;
  latencyMs?: number;
  promptChars?: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
  fallbackFrom?: string;
  fromCache?: boolean;
  deatcodeBalance?: DeatcodeBalanceInfo | null;
  xemaruxAccount?: XemaruxAccountInfo | null;
  chartDrawings?: RawAiChartDrawingCommand[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  displayedContent?: string;
  isTyping?: boolean;
  timestamp: Date;
  service?: string;
  model?: string;
  chartDrawCount?: number;
  chartDrawLabels?: string[];
}

export interface JournalMarketContextData {
  session: JournalAccountSession | null;
  summary: JournalAccountSummary | null;
  openTrades: JournalTrade[];
  closedTrades: JournalTrade[];
  stats: JournalPerformanceStats | null;
  dailyCalendar?: Array<{
    dateStr: string;
    tradeCount: number;
    netPnl: number;
    winCount: number;
    lossCount: number;
  }>;
}

export interface AppMarketContext {
  currentSymbol: SymbolInfo;
  livePrice: number;
  dayOpenPrice?: number | null;
  granularity: number;
  candles?: Candle[];
  smcData?: SmcCalculatedOutput;
  smcSettings?: SmcMtfSettings;
  newsHeadlines?: NewsArticleSummary[];
  upcomingEvents?: EconomicEvent[];
  journalData?: JournalMarketContextData;
  activeTab?: string;
  userName?: string;
  userFullName?: string;
  existingDrawings?: PenStroke[];
  selectedDrawingId?: string | null;
}

const aiResponseCache = new Map<string, { data: AiChatResponse; time: number }>();
const CACHE_TTL_MS = 15 * 1000; // 15 seconds short debounce

interface ActiveIndicatorInventory {
  isObActive: boolean;
  isLiqActive: boolean;
  isFvgActive: boolean;
  isFibActive: boolean;
  isTlActive: boolean;
  isSrActive: boolean;
  isOclActive: boolean;
  isDailyBiasActive: boolean;
  isKramatActive: boolean;
  isVpActive: boolean;
  isObOsActive: boolean;
  isButterflyActive: boolean;
  isBbmaActive: boolean;
  isMaActive: boolean;
  isRallySmcActive: boolean;
  isSessionActive: boolean;
  activeList: string[];
  inactiveList: string[];
  signature: string;
}

function getActiveIndicatorsInventory(
  settings: SmcMtfSettings | undefined,
  granularity: number
): ActiveIndicatorInventory {
  const s = settings || DEFAULT_SMC_MTF_SETTINGS;
  const masterOn = s.enabled !== false;

  const isObActive = Boolean(masterOn && (s.showOBs || s.showBBs));
  const isLiqActive = Boolean(masterOn && s.showLiquidity && (s.currentTF || s.secondTFEnabled));
  const isFvgActive = Boolean(masterOn && (s.show_fvg || s.show_fvg2));
  const isFibActive = Boolean(masterOn && (s.showFibInput || s.showFib2Input));
  const isTlActive = Boolean(masterOn && s.showTrendlines);
  const isSrActive = Boolean(
    masterOn &&
    s.showSR &&
    (s.srTF1Enabled !== false || s.srTF2Enabled !== false)
  );
  const isOclActive = Boolean(
    masterOn &&
    s.showOcl &&
    (s.oclTF1Enabled !== false || Boolean(s.oclTF2Enabled))
  );
  const isDailyBiasActive = Boolean(
    masterOn &&
    s.showDailyBias &&
    (s.dailyBiasTF1Enabled !== false || Boolean(s.dailyBiasTF2Enabled))
  );
  const isKramatActive = Boolean(
    masterOn &&
    s.showKramat &&
    (s.kramatTF1Enabled !== false || s.kramatTF2Enabled !== false)
  );
  const isVpActive = Boolean(
    masterOn &&
    s.showVolumeProfile &&
    (s.vpTF1Enabled !== false || Boolean(s.vpTF2Enabled))
  );
  const isObOsActive = Boolean(
    masterOn &&
    s.showObOs &&
    (s.obOsTF1Enabled !== false || Boolean(s.obOsTF2Enabled))
  );
  const isButterflyActive = Boolean(
    masterOn &&
    s.showButterfly &&
    (s.butterflyTF1Enabled !== false || Boolean(s.butterflyTF2Enabled))
  );
  const isBbmaActive = Boolean(
    masterOn &&
    s.showBbma &&
    (Array.isArray(s.bbmaTimeframes)
      ? s.bbmaTimeframes.length > 0
      : s.bbmaTF1Enabled !== false || Boolean(s.bbmaTF2Enabled))
  );
  const maItems = Array.isArray(s.maPeriodList) ? s.maPeriodList : [];
  const isMaActive = Boolean(
    masterOn &&
    s.showMovingAverages &&
    (maItems.length > 0
      ? maItems.some((item) => item.enabled !== false && (item.timeframes?.length ?? 0) > 0)
      : Array.isArray(s.maTimeframes)
        ? s.maTimeframes.length > 0
        : s.maTF1Enabled !== false || Boolean(s.maTF2Enabled))
  );
  const isRallySmcActive = Boolean(masterOn && s.showRallySmc);
  const isSessionActive = Boolean(masterOn && s.showSessions);

  const activeList: string[] = [];
  const inactiveList: string[] = [];

  if (isRallySmcActive) {
    activeList.push(`Rally SMC Pro (${humanTf('', granularity)})`);
  } else {
    inactiveList.push('Rally SMC Pro');
  }

  if (isSrActive) {
    const srTfs: string[] = [];
    if (s.srTF1Enabled !== false) srTfs.push(humanTf(s.srTF1 || '5', granularity));
    if (s.srTF2Enabled !== false) srTfs.push(humanTf(s.srTF2 || '60', granularity));
    activeList.push(`Support & Resistance (${srTfs.join(', ')})`);
  } else {
    inactiveList.push('Support & Resistance');
  }

  if (isOclActive) {
    const oclTfs: string[] = [];
    if (s.oclTF1Enabled !== false) oclTfs.push(humanTf(s.oclTF1 || '60', granularity));
    if (s.oclTF2Enabled) oclTfs.push(humanTf(s.oclTF2 || '240', granularity));
    activeList.push(`OCL Open-Close (${oclTfs.join(', ')})`);
  } else {
    inactiveList.push('OCL (Open Close Level)');
  }

  if (isDailyBiasActive) {
    const dbTfs: string[] = [];
    if (s.dailyBiasTF1Enabled !== false) dbTfs.push(humanTf(s.dailyBiasTF1 || 'D', granularity));
    if (s.dailyBiasTF2Enabled) dbTfs.push(humanTf(s.dailyBiasTF2 || 'W', granularity));
    activeList.push(`Daily Bias (${dbTfs.join(', ')})`);
  } else {
    inactiveList.push('Daily Bias');
  }

  if (isKramatActive) {
    const krTfs: string[] = [];
    if (s.kramatTF1Enabled !== false) krTfs.push(humanTf(s.kramatTF1 || '15', granularity));
    if (s.kramatTF2Enabled !== false) krTfs.push(humanTf(s.kramatTF2 || '15', granularity));
    activeList.push(`Arus Trend (${krTfs.join(', ')})`);
  } else {
    inactiveList.push('Arus Trend');
  }

  if (isVpActive) {
    const vpTfs: string[] = [];
    if (s.vpTF1Enabled !== false) vpTfs.push(humanTf(s.vpTF1 || '15', granularity));
    if (s.vpTF2Enabled) vpTfs.push(humanTf(s.vpTF2 || '60', granularity));
    activeList.push(`Volume Transaksi (${vpTfs.join(', ')})`);
  } else {
    inactiveList.push('Volume Transaksi');
  }

  if (isObOsActive) {
    const obOsTfs: string[] = [];
    if (s.obOsTF1Enabled !== false) obOsTfs.push(humanTf(s.obOsTF1 || '15', granularity));
    if (s.obOsTF2Enabled) obOsTfs.push(humanTf(s.obOsTF2 || '60', granularity));
    activeList.push(`Overbought / Oversold Engine (${obOsTfs.join(', ')})`);
  } else {
    inactiveList.push('Overbought / Oversold Engine');
  }

  if (isButterflyActive) {
    const btfTfs: string[] = [];
    if (s.butterflyTF1Enabled !== false) btfTfs.push(humanTf(s.butterflyTF1 || '15', granularity));
    if (s.butterflyTF2Enabled) btfTfs.push(humanTf(s.butterflyTF2 || '60', granularity));
    activeList.push(`Patterns (${btfTfs.join(', ')})`);
  } else {
    inactiveList.push('Patterns');
  }

  if (isBbmaActive) {
    const bbmaTfs = (Array.isArray(s.bbmaTimeframes) ? s.bbmaTimeframes : ['15', '60']).map((tf) =>
      humanTf(tf, granularity)
    );
    activeList.push(`BBMA Oma Ally (${bbmaTfs.join(', ')})`);
  } else {
    inactiveList.push('BBMA Oma Ally');
  }

  if (isMaActive) {
    const activeMaSummaries =
      maItems.length > 0
        ? maItems
            .filter((item) => item.enabled !== false && (item.timeframes?.length ?? 0) > 0)
            .map(
              (item) =>
                `${item.type === 'MCGINLEY' ? 'MD' : item.type} ${item.period} (${(item.timeframes || []).map((tf) => humanTf(tf, granularity)).join(', ')})`
            )
        : (Array.isArray(s.maTimeframes) ? s.maTimeframes : ['15', '60']).map((tf) =>
            humanTf(tf, granularity)
          );
    activeList.push(`Moving Average (${activeMaSummaries.join('; ')})`);
  } else {
    inactiveList.push('Moving Average');
  }

  if (isSessionActive) {
    const kzNames: string[] = [];
    if (s.kz1_enabled !== false) kzNames.push(s.kz1_txt || 'Asia');
    if (s.kz2_enabled !== false) kzNames.push(s.kz2_txt || 'London');
    if (s.kz3_enabled !== false) kzNames.push(s.kz3_txt || 'NY AM');
    if (s.kz4_enabled !== false) kzNames.push(s.kz4_txt || 'NY PM');
    activeList.push(`Sesi Killzone (${kzNames.length > 0 ? kzNames.join(', ') : 'Aktif'})`);
  } else {
    inactiveList.push('Sesi Killzone');
  }

  if (isObActive) {
    const obTfs: string[] = [];
    if (s.timeframe1Enabled !== false) obTfs.push(humanTf(s.timeframe1 || '5', granularity));
    if (s.timeframe2Enabled) obTfs.push(humanTf(s.timeframe2 || '15', granularity));
    activeList.push(`Order Block${s.showBBs ? ' & Breaker Block' : ''} (${obTfs.join(', ') || humanTf('', granularity)})`);
  } else {
    inactiveList.push('Order Block');
  }

  if (isLiqActive) {
    const liqTfs: string[] = [];
    if (s.currentTF) liqTfs.push(humanTf(s.htfTF || '5', granularity));
    if (s.secondTFEnabled) liqTfs.push(humanTf(s.secondHTF || '15', granularity));
    activeList.push(`Likuiditas BSL/SSL (${liqTfs.join(', ')})`);
  } else {
    inactiveList.push('Likuiditas (BSL/SSL)');
  }

  if (isFvgActive) {
    const fvgTfs: string[] = [];
    if (s.show_fvg) fvgTfs.push(humanTf(s.i_tf || '5', granularity));
    if (s.show_fvg2) fvgTfs.push(humanTf(s.second_fvg_tf || '15', granularity));
    activeList.push(`Fair Value Gap / FVG (${fvgTfs.join(', ')})`);
  } else {
    inactiveList.push('Fair Value Gap (FVG)');
  }

  if (isFibActive) {
    const fibTfs: string[] = [];
    if (s.showFibInput) fibTfs.push(humanTf(s.fibTFInput || '15', granularity));
    if (s.showFib2Input) fibTfs.push(humanTf(s.fibTF2Input || '60', granularity));
    activeList.push(`Fibonacci OTE (${fibTfs.join(', ')})`);
  } else {
    inactiveList.push('Fibonacci OTE');
  }

  if (isTlActive) {
    const tlTfs: string[] = [];
    if (s.tlTF1Enabled !== false) tlTfs.push(humanTf(s.tlTF || '15', granularity));
    if (s.tlTF2Enabled !== false) tlTfs.push(humanTf(s.tlTF2 || '60', granularity));
    activeList.push(`Garis Tren (${tlTfs.join(', ') || humanTf('', granularity)})`);
  } else {
    inactiveList.push('Garis Tren');
  }

  const signature = [
    isRallySmcActive ? 'rally:1' : 'rally:0',
    isSrActive ? `sr:${s.srTF1Enabled !== false ? s.srTF1 : '-'}/${s.srTF2Enabled !== false ? s.srTF2 : '-'}` : 'sr:0',
    isOclActive ? `ocl:${s.oclTF1Enabled !== false ? s.oclTF1 : '-'}/${s.oclTF2Enabled ? s.oclTF2 : '-'}` : 'ocl:0',
    isDailyBiasActive ? `db:${s.dailyBiasTF1Enabled !== false ? s.dailyBiasTF1 : '-'}/${s.dailyBiasTF2Enabled ? s.dailyBiasTF2 : '-'}` : 'db:0',
    isKramatActive ? `kr:${s.kramatTF1Enabled !== false ? s.kramatTF1 : '-'}/${s.kramatTF2Enabled !== false ? s.kramatTF2 : '-'}` : 'kr:0',
    isVpActive ? `vp:${s.vpTF1Enabled !== false ? s.vpTF1 : '-'}/${s.vpTF2Enabled ? s.vpTF2 : '-'}` : 'vp:0',
    isObOsActive ? `obos:${s.obOsTF1Enabled !== false ? s.obOsTF1 : '-'}/${s.obOsTF2Enabled ? s.obOsTF2 : '-'}` : 'obos:0',
    isButterflyActive ? `btf:${s.butterflyTF1Enabled !== false ? s.butterflyTF1 : '-'}/${s.butterflyTF2Enabled ? s.butterflyTF2 : '-'}` : 'btf:0',
    isBbmaActive ? `bbma:${(s.bbmaTimeframes || ['15', '60']).join(',')}` : 'bbma:0',
    isMaActive ? 'ma:1' : 'ma:0',
    isSessionActive ? 'kz:1' : 'kz:0',
    isObActive ? `ob:${s.timeframe1}/${s.timeframe2}` : 'ob:0',
    isLiqActive ? 'liq:1' : 'liq:0',
    isFvgActive ? 'fvg:1' : 'fvg:0',
    isFibActive ? 'fib:1' : 'fib:0',
    isTlActive ? 'tl:1' : 'tl:0',
  ].join('|');

  return {
    isObActive,
    isLiqActive,
    isFvgActive,
    isFibActive,
    isTlActive,
    isSrActive,
    isOclActive,
    isDailyBiasActive,
    isKramatActive,
    isVpActive,
    isObOsActive,
    isButterflyActive,
    isBbmaActive,
    isMaActive,
    isRallySmcActive,
    isSessionActive,
    activeList,
    inactiveList,
    signature,
  };
}

interface UsdCorrelationMeta {
  relation: 'inverse' | 'direct' | 'us_equity' | 'cross';
  summary: string;
}

function getUsdPairCorrelationMeta(symbolCode: string): UsdCorrelationMeta {
  const clean = (symbolCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (
    clean.includes('USTECH') ||
    clean.includes('NDX') ||
    clean.includes('NAS') ||
    clean.includes('US100') ||
    clean.includes('US30') ||
    clean.includes('DJ30') ||
    clean.includes('SPX') ||
    clean.includes('US500')
  ) {
    return {
      relation: 'us_equity',
      summary: 'Indeks Saham AS: Inflasi/Suku Bunga Hawkish menekan indeks (SELL), sedangkan inflasi melandai / dovish Fed & pertumbuhan stabil menopang indeks (BUY).',
    };
  }
  if (clean.startsWith('USD')) {
    return {
      relation: 'direct',
      summary: `Korelasi SEARAH dengan USD (USD base): Data AS kuat / USD menguat → cenderung BUY ${symbolCode}; Data AS lemah / USD melemah → cenderung SELL ${symbolCode}.`,
    };
  }
  if (
    clean.includes('XAU') ||
    clean.includes('GOLD') ||
    clean.includes('XAG') ||
    clean.includes('SILVER') ||
    clean.includes('XPT') ||
    clean.endsWith('USD') ||
    clean.endsWith('USDT')
  ) {
    return {
      relation: 'inverse',
      summary: `Korelasi BERLAWANAN dengan USD (USD quote / Safe-Haven): Data AS lemah / pengangguran naik / The Fed dovish (USD melemah) → cenderung BUY ${symbolCode}; Data AS kuat / hawkish (USD menguat) → cenderung SELL ${symbolCode}.`,
    };
  }
  return {
    relation: 'cross',
    summary: `Pasangan Cross Non-USD: Dipengaruhi sentimen risk-on/off global, imbal hasil Treasury AS, dan rilis data kedua mata uang pasangan.`,
  };
}

function parseNumericMetric(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function evaluateEventUsdSignal(ev: EconomicEvent): {
  usdBias: 'usd_bullish' | 'usd_bearish' | 'usd_neutral' | 'pending';
  reason: string;
} {
  const sent = ev.marketImpact?.sentiment;
  if (sent === 'bullish') {
    return { usdBias: 'usd_bullish', reason: 'Aktual di atas konsensus (Menguatkan USD)' };
  }
  if (sent === 'bearish') {
    return { usdBias: 'usd_bearish', reason: 'Aktual di bawah konsensus (Melemahkan USD)' };
  }
  if (sent === 'neutral') {
    return { usdBias: 'usd_neutral', reason: 'Sesuai konsensus (Netral USD)' };
  }

  // Fallback compare actual vs previous when forecast wasn't populated
  const act = parseNumericMetric(ev.actual);
  const prev = parseNumericMetric(ev.previous);
  if (act !== null && prev !== null) {
    const t = `${ev.title} ${ev.indicator || ''}`.toLowerCase();
    const isUnemployment = t.includes('unemployment') || t.includes('jobless');
    const diff = act - prev;
    if (Math.abs(diff) < 0.001) {
      return { usdBias: 'usd_neutral', reason: 'Aktual stagnan terhadap periode sebelumnya' };
    }
    if (isUnemployment) {
      return diff > 0
        ? { usdBias: 'usd_bearish', reason: 'Pengangguran/klaim naik vs sebelumnya (Melemahkan USD)' }
        : { usdBias: 'usd_bullish', reason: 'Pengangguran/klaim turun vs sebelumnya (Menguatkan USD)' };
    }
    return diff > 0
      ? { usdBias: 'usd_bullish', reason: 'Aktual naik vs periode sebelumnya (Menguatkan USD)' }
      : { usdBias: 'usd_bearish', reason: 'Aktual turun vs periode sebelumnya (Melemahkan USD)' };
  }

  return { usdBias: 'pending', reason: 'Belum dirilis / menunggu rilis' };
}

function translateUsdBiasToPair(
  usdBias: 'usd_bullish' | 'usd_bearish' | 'usd_neutral' | 'pending',
  relation: UsdCorrelationMeta['relation']
): 'buy' | 'sell' | 'neutral' {
  if (usdBias === 'usd_neutral' || usdBias === 'pending') return 'neutral';
  if (relation === 'direct') {
    return usdBias === 'usd_bullish' ? 'buy' : 'sell';
  }
  // inverse & us_equity: dovish/weak USD or cooling data generally supports XAUUSD / XXXUSD / risk assets
  return usdBias === 'usd_bearish' ? 'buy' : 'sell';
}

function formatShortIdDateTime(epochSec: number): string {
  if (!epochSec || !Number.isFinite(epochSec)) return '-';
  const d = new Date(epochSec * 1000);
  const datePart = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
  const timePart = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  return `${datePart} ${timePart}`;
}

interface FullHistoryDigest {
  candleCount: number;
  rangeText: string;
  sessionExtremes: string;
  fullHistoryReport: string;
  detectedObSection: string;
  candleSummary: string;
  hasSufficientHistory: boolean;
}

interface DetectedIfvg {
  kind: 'Bull IFVG' | 'Bear IFVG'; // Bull IFVG = flipped support (was Bear FVG); Bear IFVG = flipped resistance (was Bull FVG)
  bottom: number;
  top: number;
  gapSize: number;
  gapAtrRatio: number;
  formIdx: number;
  formTime: number;
  c0Time: number;
  c2Time: number;
  flipIdx: number;
  flipTime: number;
  flipClose: number;
  retested: boolean;
  onVisibleChart: boolean;
  distance: number;
}

function scanActiveIfvgs(
  candles: Candle[],
  avgRange: number,
  effectiveLivePrice: number,
  maxLookback: number = 400
): DetectedIfvg[] {
  const n = candles.length;
  if (n < 6) return [];
  const localAvgRange = Math.max(1e-9, avgRange);
  const start = Math.max(2, n - maxLookback);
  const visibleStartIdx = Math.max(0, n - 75);
  let visMin = Infinity;
  let visMax = -Infinity;
  for (let i = visibleStartIdx; i < n; i++) {
    const c = candles[i];
    if (Number.isFinite(c.low) && c.low < visMin) visMin = c.low;
    if (Number.isFinite(c.high) && c.high > visMax) visMax = c.high;
  }
  const results: DetectedIfvg[] = [];
  const minGap = localAvgRange * 0.25; // Reject invisible micro-slivers

  for (let i = start; i < n - 1; i++) {
    const c0 = candles[i - 2];
    const midBar = candles[i - 1];
    const c2 = candles[i];
    if (
      !c0 ||
      !midBar ||
      !c2 ||
      !Number.isFinite(c0.high) ||
      !Number.isFinite(c0.low) ||
      !Number.isFinite(c2.high) ||
      !Number.isFinite(c2.low) ||
      c0.low <= 0 ||
      c2.low <= 0
    ) {
      continue;
    }

    // 1. Bullish FVG (c2.low > c0.high) -> clean close below bottom => Bearish IFVG (Resistance)
    const bullGap = c2.low - c0.high;
    if (bullGap >= minGap) {
      const bot = c0.high;
      const top = c2.low;
      const midBodyOk = Math.abs(midBar.close - midBar.open) >= localAvgRange * 0.25;
      if (!midBodyOk) continue;
      let flipIdx = -1;
      for (let j = i + 1; j < n; j++) {
        if (candles[j].close < bot) {
          flipIdx = j;
          break;
        }
      }
      if (flipIdx !== -1) {
        let invalidated = false;
        let retested = false;
        for (let k = flipIdx + 1; k < n; k++) {
          if (candles[k].close > top) {
            invalidated = true;
            break;
          }
          if (candles[k].high >= bot) {
            retested = true;
          }
        }
        if (!invalidated) {
          const overlapsVisPrice =
            Number.isFinite(visMin) && Number.isFinite(visMax) && top >= visMin && bot <= visMax;
          const onVisibleChart = (i - 1 >= visibleStartIdx || flipIdx >= visibleStartIdx) && overlapsVisPrice;
          results.push({
            kind: 'Bear IFVG',
            bottom: bot,
            top,
            gapSize: bullGap,
            gapAtrRatio: bullGap / localAvgRange,
            formIdx: i - 1,
            formTime: midBar.time,
            c0Time: c0.time,
            c2Time: c2.time,
            flipIdx,
            flipTime: candles[flipIdx].time,
            flipClose: candles[flipIdx].close,
            retested,
            onVisibleChart,
            distance: Math.abs(effectiveLivePrice - (bot + top) / 2),
          });
        }
      }
    }

    // 2. Bearish FVG (c2.high < c0.low) -> clean close above top => Bullish IFVG (Support)
    const bearGap = c0.low - c2.high;
    if (bearGap >= minGap) {
      const bot = c2.high;
      const top = c0.low;
      const midBodyOk = Math.abs(midBar.close - midBar.open) >= localAvgRange * 0.25;
      if (!midBodyOk) continue;
      let flipIdx = -1;
      for (let j = i + 1; j < n; j++) {
        if (candles[j].close > top) {
          flipIdx = j;
          break;
        }
      }
      if (flipIdx !== -1) {
        let invalidated = false;
        let retested = false;
        for (let k = flipIdx + 1; k < n; k++) {
          if (candles[k].close < bot) {
            invalidated = true;
            break;
          }
          if (candles[k].low <= top) {
            retested = true;
          }
        }
        if (!invalidated) {
          const overlapsVisPrice =
            Number.isFinite(visMin) && Number.isFinite(visMax) && top >= visMin && bot <= visMax;
          const onVisibleChart = (i - 1 >= visibleStartIdx || flipIdx >= visibleStartIdx) && overlapsVisPrice;
          results.push({
            kind: 'Bull IFVG',
            bottom: bot,
            top,
            gapSize: bearGap,
            gapAtrRatio: bearGap / localAvgRange,
            formIdx: i - 1,
            formTime: midBar.time,
            c0Time: c0.time,
            c2Time: c2.time,
            flipIdx,
            flipTime: candles[flipIdx].time,
            flipClose: candles[flipIdx].close,
            retested,
            onVisibleChart,
            distance: Math.abs(effectiveLivePrice - (bot + top) / 2),
          });
        }
      }
    }
  }

  return results;
}

function calcSimpleEma(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) ema += values[i];
  ema /= period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

const MTF_CANDIDATES: Array<{ gran: number; label: string }> = [
  { gran: 60, label: '1m' },
  { gran: 180, label: '3m' },
  { gran: 300, label: '5m' },
  { gran: 900, label: '15m' },
  { gran: 1800, label: '30m' },
  { gran: 3600, label: '1h' },
  { gran: 14400, label: '4h' },
  { gran: 86400, label: '1d' },
  { gran: 604800, label: '1w' },
];

/**
 * Synchronous 0ms Multi-Timeframe (MTF) analyzer.
 * Reads cached candles across timeframes and derives missing higher timeframes instantly
 * via aggregateCandlesToTimeframe — ZERO network requests, ZERO latency overhead.
 */
function buildMultiTimeframeDigest(
  symbolId: string,
  activeGranularity: number,
  activeCandles: Candle[],
  dec: number,
  effectiveLivePrice: number
): string {
  const lastActiveTime = activeCandles.length > 0 ? activeCandles[activeCandles.length - 1].time : 0;
  const availableBases: Array<{ gran: number; candles: Candle[] }> = [];

  if (activeCandles.length >= 12) {
    availableBases.push({ gran: activeGranularity, candles: activeCandles });
  }

  const cachedByGran = new Map<number, Candle[]>();
  for (const tf of MTF_CANDIDATES) {
    if (tf.gran === activeGranularity) {
      if (activeCandles.length > 0) cachedByGran.set(tf.gran, activeCandles);
      continue;
    }
    try {
      const c = loadCandlesCache(symbolId, tf.gran);
      if (c && c.length >= 6) {
        // Guard against leaking future candles when user is in replay mode
        const lastC = c[c.length - 1]?.time || 0;
        if (lastActiveTime === 0 || lastC <= lastActiveTime + Math.max(tf.gran, activeGranularity * 2)) {
          cachedByGran.set(tf.gran, c);
          availableBases.push({ gran: tf.gran, candles: c });
        }
      }
    } catch {
      // ignore cache errors
    }
  }

  // Prioritize key institutional timeframes (excluding active TF), ordered HTF -> LTF for clarity
  const priorityOrder = [604800, 86400, 14400, 3600, 1800, 900, 300, 180, 60];
  const lines: string[] = [];
  let bullTfCount = 0;
  let bearTfCount = 0;
  const htfBiases: string[] = [];

  for (const gran of priorityOrder) {
    if (lines.length >= 7) break;
    if (gran === activeGranularity) continue;
    const meta = MTF_CANDIDATES.find((t) => t.gran === gran);
    if (!meta) continue;

    let bars = cachedByGran.get(gran) || null;
    let sourceTag = 'cache';

    if (!bars || bars.length < 10) {
      // Attempt instant synchronous aggregation from the finest available lower-TF base
      const lowerBases = availableBases
        .filter((b) => b.gran < gran && gran % b.gran === 0 && b.candles.length >= 12)
        .sort((a, b) => a.gran - b.gran);
      for (const lb of lowerBases) {
        const agg = aggregateCandlesToTimeframe(lb.candles, gran);
        if (agg.length >= 6) {
          if (!bars || agg.length > bars.length) {
            bars = agg;
            sourceTag = `agg`;
          }
          break;
        }
      }
    }

    if (!bars || bars.length < 6) continue;

    const bn = bars.length;
    const bOff = (idx: number) => idx - (bn - 1);
    let sumRange = 0;
    let sumBody = 0;
    let gH = -Infinity;
    let gL = Infinity;
    const closes: number[] = new Array(bn);
    for (let i = 0; i < bn; i++) {
      const bar = bars[i];
      if (bar.high > gH) gH = bar.high;
      if (bar.low < gL) gL = bar.low;
      sumRange += Math.max(0, bar.high - bar.low);
      sumBody += Math.abs(bar.close - bar.open);
      closes[i] = bar.close;
    }
    const avgR = Math.max(1e-9, sumRange / bn);
    const avgB = Math.max(1e-9, sumBody / bn);
    const span = Math.max(1e-9, gH - gL);
    const posPct = Math.round(Math.min(100, Math.max(0, ((effectiveLivePrice - gL) / span) * 100)));
    const zoneTag = posPct >= 62 ? 'Prem' : posPct <= 38 ? 'Disc' : 'Eq';
    const lastC = closes[bn - 1];
    const ema20 = calcSimpleEma(closes, Math.min(20, Math.max(5, Math.floor(bn / 2))));
    const ema50 = bn >= 30 ? calcSimpleEma(closes, Math.min(50, Math.floor(bn * 0.7))) : null;
    const bias =
      ema20 !== null && ema50 !== null
        ? ema20 > ema50 && lastC >= ema20
          ? 'BULL'
          : ema20 < ema50 && lastC <= ema20
            ? 'BEAR'
            : lastC >= ema20
              ? 'BULL-PULL'
              : 'BEAR-PULL'
        : ema20 !== null
          ? lastC >= ema20
            ? 'BULL'
            : 'BEAR'
          : lastC >= bars[0].open
            ? 'BULL'
            : 'BEAR';

    if (bias.startsWith('BULL')) bullTfCount++;
    else bearTfCount++;
    if (gran >= 3600) htfBiases.push(`${meta.label}:${bias.startsWith('BULL') ? 'B' : 'S'}`);

    // Swings + last BOS/CHoCH on this TF
    const pLen = bn >= 120 ? 4 : bn >= 40 ? 3 : 2;
    const swH: Array<{ idx: number; price: number; time: number }> = [];
    const swL: Array<{ idx: number; price: number; time: number }> = [];
    const allSwings: Array<{ idx: number; price: number; time: number; kind: 'H' | 'L' }> = [];
    for (let i = pLen; i < bn - pLen; i++) {
      let isH = true;
      let isL = true;
      for (let j = i - pLen; j <= i + pLen; j++) {
        if (j === i) continue;
        if (bars[j].high >= bars[i].high) isH = false;
        if (bars[j].low <= bars[i].low) isL = false;
        if (!isH && !isL) break;
      }
      if (isH) {
        swH.push({ idx: i, price: bars[i].high, time: bars[i].time });
        allSwings.push({ idx: i, price: bars[i].high, time: bars[i].time, kind: 'H' });
      } else if (isL) {
        swL.push({ idx: i, price: bars[i].low, time: bars[i].time });
        allSwings.push({ idx: i, price: bars[i].low, time: bars[i].time, kind: 'L' });
      }
    }
    let struct = 'RNG';
    if (swH.length >= 2 && swL.length >= 2) {
      const hUp = swH[swH.length - 1].price > swH[swH.length - 2].price;
      const lUp = swL[swL.length - 1].price > swL[swL.length - 2].price;
      struct = hUp && lUp ? 'HH/HL' : !hUp && !lUp ? 'LH/LL' : hUp ? 'HH/LL' : 'LH/HL';
    }

    let brkTag = '';
    if (allSwings.length >= 3) {
      let lt: 'b' | 's' | null = null;
      let aH: { idx: number; price: number } | null = null;
      let aL: { idx: number; price: number } | null = null;
      let sp = 0;
      for (let i = 0; i < bn; i++) {
        while (sp < allSwings.length && allSwings[sp].idx < i) {
          if (allSwings[sp].kind === 'H') aH = allSwings[sp];
          else aL = allSwings[sp];
          sp++;
        }
        if (aH && bars[i].close > aH.price) {
          brkTag = ` | ${lt === 's' ? 'CHoCH-B' : 'BOS-B'}@${aH.price.toFixed(dec)}(b${bOff(i)})`;
          lt = 'b';
          aH = null;
        } else if (aL && bars[i].close < aL.price) {
          brkTag = ` | ${lt === 'b' ? 'CHoCH-S' : 'BOS-S'}@${aL.price.toFixed(dec)}(b${bOff(i)})`;
          lt = 's';
          aL = null;
        }
      }
    }

    const latestH = swH.length > 0 ? swH[swH.length - 1] : { price: gH, idx: bn - 1, time: bars[bn - 1].time };
    const latestL = swL.length > 0 ? swL[swL.length - 1] : { price: gL, idx: bn - 1, time: bars[bn - 1].time };

    // Key verified zones on this TF: nearest fresh OB + nearest fresh FVG + verified IFVG
    const zoneParts: string[] = [];
    // Nearest fresh OB (displacement-backed, unmitigated)
    for (let i = bn - 4; i >= Math.max(1, bn - 100); i--) {
      const ob = bars[i];
      const imp1 = bars[i + 1];
      const imp2 = bars[i + 2];
      if (!imp1 || !imp2) continue;
      const body1 = imp1.close - imp1.open;
      const isStrong = Math.abs(body1) >= Math.max(avgB * 1.45, avgR * 0.78);
      if (isStrong && body1 > 0 && ob.close < ob.open && imp2.close > ob.high) {
        let broken = false;
        for (let j = i + 3; j < bn; j++) {
          if (bars[j].close < ob.low) { broken = true; break; }
        }
        if (!broken) {
          zoneParts.push(`OB-B[${ob.low.toFixed(dec)}-${ob.high.toFixed(dec)}](b${bOff(i)},t=${ob.time})`);
          break;
        }
      } else if (isStrong && body1 < 0 && ob.close > ob.open && imp2.close < ob.low) {
        let broken = false;
        for (let j = i + 3; j < bn; j++) {
          if (bars[j].close > ob.high) { broken = true; break; }
        }
        if (!broken) {
          zoneParts.push(`OB-S[${ob.low.toFixed(dec)}-${ob.high.toFixed(dec)}](b${bOff(i)},t=${ob.time})`);
          break;
        }
      }
    }

    // Nearest fresh FVG on this TF
    for (let i = bn - 2; i >= Math.max(2, bn - 80); i--) {
      const c0 = bars[i - 2];
      const c2 = bars[i];
      if (c2.low > c0.high && c2.low - c0.high >= avgR * 0.28) {
        let filled = false;
        for (let j = i + 1; j < bn; j++) {
          if (bars[j].low <= c0.high) { filled = true; break; }
        }
        if (!filled) {
          zoneParts.push(`FVG-B[${c0.high.toFixed(dec)}-${c2.low.toFixed(dec)}](b${bOff(i - 1)})`);
          break;
        }
      }
      if (c2.high < c0.low && c0.low - c2.high >= avgR * 0.28) {
        let filled = false;
        for (let j = i + 1; j < bn; j++) {
          if (bars[j].high >= c0.low) { filled = true; break; }
        }
        if (!filled) {
          zoneParts.push(`FVG-S[${c2.high.toFixed(dec)}-${c0.low.toFixed(dec)}](b${bOff(i - 1)})`);
          break;
        }
      }
    }

    // Verified active IFVG on this TF (only strict gap >= 0.25 ATR)
    const tfIfvgs = scanActiveIfvgs(bars, avgR, effectiveLivePrice, 120);
    if (tfIfvgs.length > 0) {
      tfIfvgs.sort((a, b) => a.distance - b.distance);
      const topIfvg = tfIfvgs[0];
      zoneParts.push(
        `${topIfvg.kind}[${topIfvg.bottom.toFixed(dec)}-${topIfvg.top.toFixed(dec)}](b${bOff(topIfvg.formIdx)}→${bOff(topIfvg.flipIdx)},${topIfvg.retested ? 'R' : 'F'})`
      );
    }

    const keyZones = zoneParts.length > 0 ? ` | ${zoneParts.join(' ')}` : '';
    lines.push(
      `• [${meta.label}·${bn}b/${sourceTag}] ${bias} ${struct} ${zoneTag}${posPct}% | SwH=${latestH.price.toFixed(dec)}(b${bOff(latestH.idx)}) SwL=${latestL.price.toFixed(dec)}(b${bOff(latestL.idx)})${brkTag}${keyZones}`
    );
  }

  if (lines.length === 0) {
    return '• Hanya timeframe aktif yang saat ini tersimpan di cache (analisis penuh dilakukan di TF aktif).';
  }

  const consensus =
    bullTfCount > bearTfCount
      ? `Dominan BULLISH (${bullTfCount}B-${bearTfCount}S)`
      : bearTfCount > bullTfCount
        ? `Dominan BEARISH (${bullTfCount}B-${bearTfCount}S)`
        : `CAMPURAN/KONFLIK (${bullTfCount}B-${bearTfCount}S)`;
  const htfSummary = htfBiases.length > 0 ? ` | HTF: ${htfBiases.join(', ')}` : '';
  return `• Konsensus Lintas-TF: ${consensus}${htfSummary}\n${lines.join('\n')}`;
}

/**
 * Deterministically scans the ENTIRE loaded candle history (thousands of bars in <2ms)
 * to extract multi-phase trajectory, swing highs/lows, BOS/CHoCH structure, displacement legs,
 * unmitigated Order Blocks, and fresh FVGs so the AI analyzes ALL chart history — not just 6 bars.
 */
function analyzeFullCandleHistory(
  candles: Candle[],
  dec: number,
  effectiveLivePrice: number
): FullHistoryDigest {
  const n = candles.length;
  if (n === 0) {
    return {
      candleCount: 0,
      rangeText: 'Belum ada candle tersimpan',
      sessionExtremes: 'Rentang harga sedang disinkronkan.',
      fullHistoryReport: 'Belum ada riwayat candle yang termuat di chart.',
      detectedObSection: '',
      candleSummary: 'Data candle sedang sinkronisasi.',
      hasSufficientHistory: false,
    };
  }

  const first = candles[0];
  const last = candles[n - 1];
  const spanSec = Math.max(0, last.time - first.time);
  const spanDays = spanSec / 86400;
  const spanLabel =
    spanDays >= 1
      ? `${spanDays >= 10 ? Math.round(spanDays) : spanDays.toFixed(1)} hari`
      : `${Math.max(1, Math.round(spanSec / 3600))} jam`;
  const rangeText = `${formatShortIdDateTime(first.time)} – ${formatShortIdDateTime(last.time)} (${spanLabel})`;

  // Global high/low across ALL candles + average bar range (ATR proxy)
  let globalHigh = -Infinity;
  let globalLow = Infinity;
  let globalHighIdx = 0;
  let globalLowIdx = 0;
  let globalHighTime = first.time;
  let globalLowTime = first.time;
  let sumRange = 0;
  let sumBody = 0;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (c.high > globalHigh) {
      globalHigh = c.high;
      globalHighIdx = i;
      globalHighTime = c.time;
    }
    if (c.low < globalLow) {
      globalLow = c.low;
      globalLowIdx = i;
      globalLowTime = c.time;
    }
    sumRange += Math.max(0, c.high - c.low);
    sumBody += Math.abs(c.close - c.open);
  }
  const barOff = (idx: number) => idx - (n - 1); // 0 = live, -N = past
  const avgRange = Math.max(1e-9, sumRange / n);
  const avgBody = Math.max(1e-9, sumBody / n);
  const globalSpan = Math.max(1e-9, globalHigh - globalLow);
  const posPct = Math.min(100, Math.max(0, ((effectiveLivePrice - globalLow) / globalSpan) * 100));
  const zoneLabel = posPct >= 62 ? 'PREMIUM (Area Tinggi)' : posPct <= 38 ? 'DISCOUNT (Area Bawah)' : 'EQUILIBRIUM (Tengah)';
  const sessionExtremes = `All-Time Chart High=${globalHigh.toFixed(dec)} (bar=${barOff(globalHighIdx)}, t=${globalHighTime}, ${formatShortIdDateTime(globalHighTime)}) | Low=${globalLow.toFixed(dec)} (bar=${barOff(globalLowIdx)}, t=${globalLowTime}, ${formatShortIdDateTime(globalLowTime)}) | Range=${globalSpan.toFixed(dec)} | Posisi Harga=${posPct.toFixed(0)}% [${zoneLabel}]`;

  // 4 chronological phases covering 100% of loaded history (with exact H/L origin bar & time)
  const phaseLines: string[] = [];
  if (n >= 16) {
    const phaseCount = Math.min(4, Math.floor(n / 4));
    const phaseSize = Math.floor(n / phaseCount);
    for (let p = 0; p < phaseCount; p++) {
      const sIdx = p * phaseSize;
      const eIdx = p === phaseCount - 1 ? n - 1 : (p + 1) * phaseSize - 1;
      const pOpen = candles[sIdx].open;
      const pClose = candles[eIdx].close;
      let pH = -Infinity;
      let pL = Infinity;
      let pHIdx = sIdx;
      let pLIdx = sIdx;
      for (let i = sIdx; i <= eIdx; i++) {
        if (candles[i].high > pH) {
          pH = candles[i].high;
          pHIdx = i;
        }
        if (candles[i].low < pL) {
          pL = candles[i].low;
          pLIdx = i;
        }
      }
      const chgPct = pOpen > 0 ? (((pClose - pOpen) / pOpen) * 100).toFixed(2) : '0.00';
      const dir = pClose >= pOpen ? 'NAIK' : 'TURUN';
      phaseLines.push(
        `  - Fase ${p + 1} (${formatShortIdDateTime(candles[sIdx].time)}–${formatShortIdDateTime(candles[eIdx].time)}, ${eIdx - sIdx + 1} bar): ${dir} ${chgPct}% | H=${pH.toFixed(dec)}(bar=${barOff(pHIdx)},t=${candles[pHIdx].time}) L=${pL.toFixed(dec)}(bar=${barOff(pLIdx)},t=${candles[pLIdx].time})`
      );
    }
  }

  // Recent multi-window summaries (24 / 72 / 200 bars)
  const windowStats: string[] = [];
  for (const w of [24, 72, 200]) {
    if (n >= w) {
      const start = n - w;
      let wH = -Infinity;
      let wL = Infinity;
      for (let i = start; i < n; i++) {
        if (candles[i].high > wH) wH = candles[i].high;
        if (candles[i].low < wL) wL = candles[i].low;
      }
      const wChg = candles[start].open > 0 ? (((last.close - candles[start].open) / candles[start].open) * 100).toFixed(2) : '0.00';
      windowStats.push(`${w} bar: H=${wH.toFixed(dec)} L=${wL.toFixed(dec)} (${Number(wChg) >= 0 ? '+' : ''}${wChg}%)`);
    }
  }

  // Adaptive swing highs & swing lows across ENTIRE history
  const pivotLen = n >= 400 ? 5 : n >= 120 ? 4 : 3;
  interface SwingPt {
    idx: number;
    time: number;
    price: number;
    kind: 'H' | 'L';
  }
  const swings: SwingPt[] = [];
  for (let i = pivotLen; i < n - pivotLen; i++) {
    const c = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - pivotLen; j <= i + pivotLen; j++) {
      if (j === i) continue;
      if (candles[j].high >= c.high) isHigh = false;
      if (candles[j].low <= c.low) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) swings.push({ idx: i, time: c.time, price: c.high, kind: 'H' });
    else if (isLow) swings.push({ idx: i, time: c.time, price: c.low, kind: 'L' });
  }

  const recentHighs = swings.filter((s) => s.kind === 'H').slice(-6);
  const recentLows = swings.filter((s) => s.kind === 'L').slice(-6);

  // Determine structural trend & last BOS/CHoCH
  let structureState = 'TRANSISI / RANGING';
  if (recentHighs.length >= 2 && recentLows.length >= 2) {
    const hPrev = recentHighs[recentHighs.length - 2].price;
    const hLast = recentHighs[recentHighs.length - 1].price;
    const lPrev = recentLows[recentLows.length - 2].price;
    const lLast = recentLows[recentLows.length - 1].price;
    if (hLast > hPrev && lLast > lPrev) structureState = 'BULLISH STRUCTURE (HH/HL)';
    else if (hLast < hPrev && lLast < lPrev) structureState = 'BEARISH STRUCTURE (LH/LL)';
    else if (hLast > hPrev && lLast < lPrev) structureState = 'EKSPANSI / SWEEP DUA ARAH (HH/LL)';
    else structureState = 'KONSOLIDASI / KOMPRESI (LH/HL)';
  }

  // Detect recent BOS / CHoCH break across history (with exact bar offset & unix timestamp)
  let lastBreakText = 'Belum ada penembusan swing baru.';
  if (swings.length >= 3) {
    let lastTrend: 'bull' | 'bear' | null = null;
    let activeSwingH: SwingPt | null = null;
    let activeSwingL: SwingPt | null = null;
    let sPtr = 0;
    for (let i = 0; i < n; i++) {
      while (sPtr < swings.length && swings[sPtr].idx < i) {
        if (swings[sPtr].kind === 'H') activeSwingH = swings[sPtr];
        else activeSwingL = swings[sPtr];
        sPtr++;
      }
      const c = candles[i];
      if (activeSwingH && c.close > activeSwingH.price) {
        const label = lastTrend === 'bear' ? 'CHoCH BULLISH' : 'BOS BULLISH';
        lastBreakText = `${label} menembus ${activeSwingH.price.toFixed(dec)} (bar=${barOff(i)}, t=${c.time}, dari swing bar=${barOff(activeSwingH.idx)})`;
        lastTrend = 'bull';
        activeSwingH = null;
      } else if (activeSwingL && c.close < activeSwingL.price) {
        const label = lastTrend === 'bull' ? 'CHoCH BEARISH' : 'BOS BEARISH';
        lastBreakText = `${label} menembus ${activeSwingL.price.toFixed(dec)} (bar=${barOff(i)}, t=${c.time}, dari swing bar=${barOff(activeSwingL.idx)})`;
        lastTrend = 'bear';
        activeSwingL = null;
      }
    }
  }

  // Scan ENTIRE history for displacement-backed Order Blocks (unmitigated & fresh/retested)
  interface DetectedOb {
    type: 'Bull' | 'Bear';
    bottom: number;
    top: number;
    idx: number;
    time: number;
    displacementRatio: number;
    touched: boolean;
    distance: number;
  }
  const bullObs: DetectedOb[] = [];
  const bearObs: DetectedOb[] = [];
  const scanStart = 0; // scan 100% of ALL loaded candles for unmitigated origin Order Blocks
  const localAvgRange = Math.max(1e-9, avgRange);
  for (let i = scanStart + 1; i < n - 3; i++) {
    const obBar = candles[i];
    // Look ahead 1..3 bars for strong displacement impulse in opposite direction
    let maxBullDisp = 0;
    let maxBearDisp = 0;
    for (let k = 1; k <= 3; k++) {
      const imp = candles[i + k];
      const body = imp.close - imp.open;
      const bodySize = Math.abs(body);
      const isStrong = bodySize >= Math.max(avgBody * 1.6, localAvgRange * 0.85);
      if (isStrong && body > 0 && obBar.close < obBar.open) {
        maxBullDisp = Math.max(maxBullDisp, bodySize / localAvgRange);
      } else if (isStrong && body < 0 && obBar.close > obBar.open) {
        maxBearDisp = Math.max(maxBearDisp, bodySize / localAvgRange);
      }
    }

    if (maxBullDisp > 0 && candles[i + 2].close > obBar.high) {
      const bot = obBar.low;
      const top = obBar.high;
      let broken = false;
      let touched = false;
      for (let j = i + 3; j < n; j++) {
        if (candles[j].close < bot) {
          broken = true;
          break;
        }
        if (candles[j].low <= top) touched = true;
      }
      if (!broken) {
        bullObs.push({
          type: 'Bull',
          bottom: bot,
          top,
          idx: i,
          time: obBar.time,
          displacementRatio: maxBullDisp,
          touched,
          distance: Math.abs(effectiveLivePrice - (bot + top) / 2),
        });
      }
    } else if (maxBearDisp > 0 && candles[i + 2].close < obBar.low) {
      const bot = obBar.low;
      const top = obBar.high;
      let broken = false;
      let touched = false;
      for (let j = i + 3; j < n; j++) {
        if (candles[j].close > top) {
          broken = true;
          break;
        }
        if (candles[j].high >= bot) touched = true;
      }
      if (!broken) {
        bearObs.push({
          type: 'Bear',
          bottom: bot,
          top,
          idx: i,
          time: obBar.time,
          displacementRatio: maxBearDisp,
          touched,
          distance: Math.abs(effectiveLivePrice - (bot + top) / 2),
        });
      }
    }
  }

  // Prefer fresh unmitigated OBs closest to livePrice
  const pickTopObs = (list: DetectedOb[]) =>
    list
      .sort((a, b) => {
        if (a.touched !== b.touched) return a.touched ? 1 : -1;
        return a.distance - b.distance;
      })
      .slice(0, 4);

  const topBullObs = pickTopObs(bullObs);
  const topBearObs = pickTopObs(bearObs);
  const formatDetectedOb = (ob: DetectedOb) => {
    const label = ob.type === 'Bull' ? 'Bullish OB (Demand)' : 'Bearish OB (Supply)';
    const status = ob.touched ? 'PERNAH TERSENTUH / BELUM DITEMBUS' : 'FRESH / BELUM TERMITIGASI';
    const rel =
      effectiveLivePrice > ob.top
        ? `${(effectiveLivePrice - ob.top).toFixed(dec)} pts di bawah harga`
        : effectiveLivePrice < ob.bottom
          ? `${(ob.bottom - effectiveLivePrice).toFixed(dec)} pts di atas harga`
          : 'HARGA DI DALAM ZONA';
    return `  • ${label}: [${ob.bottom.toFixed(dec)} - ${ob.top.toFixed(dec)}] (bar=${barOff(ob.idx)}, t=${ob.time}, disp ${ob.displacementRatio.toFixed(1)}x ATR, ${rel}) [${status}]`;
  };

  const detectedObLines = [
    ...topBullObs.map(formatDetectedOb),
    ...topBearObs.map(formatDetectedOb),
  ];
  const detectedObSection =
    detectedObLines.length > 0
      ? `HASIL PINDAI FULL-HISTORY ORDER BLOCK (DARI ${n.toLocaleString('id-ID')} CANDLE, DISPLACEMENT + BELUM TERMITIGASI):\n${detectedObLines.join('\n')}`
      : '';

  // Scan multiple nearest unmitigated FVGs from full history (up to 3 Bullish + 3 Bearish) with visibility flag
  const visStartIdx = Math.max(0, n - 75);
  let visMin = Infinity;
  let visMax = -Infinity;
  for (let i = visStartIdx; i < n; i++) {
    if (candles[i].low < visMin) visMin = candles[i].low;
    if (candles[i].high > visMax) visMax = candles[i].high;
  }
  const visSpan = Math.max(1e-9, visMax - visMin);
  const visPosPct = Math.round(Math.min(100, Math.max(0, ((effectiveLivePrice - visMin) / visSpan) * 100)));
  const visZone = visPosPct >= 62 ? 'PREMIUM' : visPosPct <= 38 ? 'DISCOUNT' : 'EQUILIBRIUM';
  const visibleSummary = `Layar Aktif (~${Math.min(75, n)} bar): L=${visMin.toFixed(dec)} – H=${visMax.toFixed(dec)} | Posisi Harga=${visPosPct}% [${visZone}]`;

  const bullFvgs: string[] = [];
  const bearFvgs: string[] = [];
  for (let i = n - 2; i >= 2; i--) {
    const c0 = candles[i - 2];
    const mid = candles[i - 1];
    const c2 = candles[i];
    const bullGap = c2.low - c0.high;
    if (bullFvgs.length < 3 && bullGap >= localAvgRange * 0.25) {
      let filled = false;
      let partialPct = 0;
      for (let j = i + 1; j < n; j++) {
        if (candles[j].low <= c0.high) {
          filled = true;
          break;
        }
        if (candles[j].low < c2.low) {
          partialPct = Math.max(partialPct, Math.round(((c2.low - candles[j].low) / bullGap) * 100));
        }
      }
      if (!filled) {
        const visTag = i - 1 >= visStartIdx || (c2.low >= visMin && c0.high <= visMax) ? 'DI-LAYAR' : 'HIST';
        const status = partialPct > 0 ? `TERISI ${partialPct}%` : 'FRESH';
        bullFvgs.push(`BullFVG[${c0.high.toFixed(dec)}-${c2.low.toFixed(dec)}](bar=${barOff(i - 1)},t=${mid.time},${(bullGap / localAvgRange).toFixed(1)}ATR,${status},${visTag})`);
      }
    }
    const bearGap = c0.low - c2.high;
    if (bearFvgs.length < 3 && bearGap >= localAvgRange * 0.25) {
      let filled = false;
      let partialPct = 0;
      for (let j = i + 1; j < n; j++) {
        if (candles[j].high >= c0.low) {
          filled = true;
          break;
        }
        if (candles[j].high > c2.high) {
          partialPct = Math.max(partialPct, Math.round(((candles[j].high - c2.high) / bearGap) * 100));
        }
      }
      if (!filled) {
        const visTag = i - 1 >= visStartIdx || (c0.low >= visMin && c2.high <= visMax) ? 'DI-LAYAR' : 'HIST';
        const status = partialPct > 0 ? `TERISI ${partialPct}%` : 'FRESH';
        bearFvgs.push(`BearFVG[${c2.high.toFixed(dec)}-${c0.low.toFixed(dec)}](bar=${barOff(i - 1)},t=${mid.time},${(bearGap / localAvgRange).toFixed(1)}ATR,${status},${visTag})`);
      }
    }
    if (bullFvgs.length >= 3 && bearFvgs.length >= 3) break;
  }

  // Scan EQH / EQL liquidity pools from swing clusters
  const eqTol = localAvgRange * 0.4;
  const detectEqPools = (pts: SwingPt[], kind: 'EQH/BSL' | 'EQL/SSL'): string[] => {
    const out: string[] = [];
    const used = new Set<number>();
    for (let i = pts.length - 1; i >= 0 && out.length < 2; i--) {
      if (used.has(i)) continue;
      const base = pts[i];
      const cluster = [base];
      used.add(i);
      for (let j = i - 1; j >= 0; j--) {
        if (used.has(j)) continue;
        if (Math.abs(pts[j].price - base.price) <= eqTol) {
          cluster.push(pts[j]);
          used.add(j);
        }
      }
      if (cluster.length >= 2) {
        const avgP = cluster.reduce((a, b) => a + b.price, 0) / cluster.length;
        const newestIdx = Math.max(...cluster.map((x) => x.idx));
        let swept = false;
        for (let k = newestIdx + 1; k < n; k++) {
          if (kind === 'EQH/BSL' ? candles[k].high > avgP + eqTol * 0.5 : candles[k].low < avgP - eqTol * 0.5) {
            swept = true;
            break;
          }
        }
        out.push(`${kind}@${avgP.toFixed(dec)}(${cluster.length}x,bar=${barOff(newestIdx)},t=${candles[newestIdx].time},${swept ? 'SWEPT' : 'AKTIF'})`);
      }
    }
    return out;
  };
  const eqPools = [
    ...detectEqPools(swings.filter((s) => s.kind === 'H'), 'EQH/BSL'),
    ...detectEqPools(swings.filter((s) => s.kind === 'L'), 'EQL/SSL'),
  ];

  // Scan active IFVGs across ENTIRE loaded history (strict gap >= 0.25 ATR + visibility flag)
  const allIfvgs = scanActiveIfvgs(candles, localAvgRange, effectiveLivePrice, n);
  const sortIfvg = (a: DetectedIfvg, b: DetectedIfvg) => {
    if (a.onVisibleChart !== b.onVisibleChart) return a.onVisibleChart ? -1 : 1;
    if (a.retested !== b.retested) return a.retested ? 1 : -1;
    return a.distance - b.distance;
  };
  const topBullIfvgs = allIfvgs.filter((x) => x.kind === 'Bull IFVG').sort(sortIfvg).slice(0, 2);
  const topBearIfvgs = allIfvgs.filter((x) => x.kind === 'Bear IFVG').sort(sortIfvg).slice(0, 2);
  const activeIfvgList = [...topBullIfvgs, ...topBearIfvgs].map(
    (x) =>
      `${x.kind} (${x.kind === 'Bull IFVG' ? 'Sup' : 'Res'}) [${x.bottom.toFixed(dec)}-${x.top.toFixed(dec)}] gap=${x.gapSize.toFixed(dec)}(${x.gapAtrRatio.toFixed(1)}ATR) bar=${barOff(x.formIdx)}→flip=${barOff(x.flipIdx)} t=${x.formTime} [${x.retested ? 'RETEST' : 'FRESH'},${x.onVisibleChart ? 'DI-LAYAR' : 'HIST-LUAR-LAYAR'}]`
  );
  const hasVisibleIfvg = [...topBullIfvgs, ...topBearIfvgs].some((x) => x.onVisibleChart);

  const swingHighStr =
    recentHighs.map((s) => `${s.price.toFixed(dec)} (bar=${barOff(s.idx)}, t=${s.time})`).join(', ') || '-';
  const swingLowStr =
    recentLows.map((s) => `${s.price.toFixed(dec)} (bar=${barOff(s.idx)}, t=${s.time})`).join(', ') || '-';

  const reportParts = [
    `• Cakupan Penuh History Chart: ${n.toLocaleString('id-ID')} candle | ${rangeText} | ATR Avg Range=${avgRange.toFixed(dec)}`,
    `• ${visibleSummary}`,
    ...(windowStats.length > 0 ? [`• Ringkasan Rentang: ${windowStats.join(' | ')}`] : []),
    `• Struktur Pasar (${n.toLocaleString('id-ID')} candle): ${structureState} | Event Terakhir: ${lastBreakText}`,
    `• Swing High Utama: ${swingHighStr}`,
    `• Swing Low Utama: ${swingLowStr}`,
    ...(eqPools.length > 0 ? [`• Pool Likuiditas EQH/EQL Terverifikasi: ${eqPools.join(' | ')}`] : []),
    ...((bullFvgs.length > 0 || bearFvgs.length > 0)
      ? [`• FVG Terverifikasi (≥0.25 ATR, belum termitigasi): ${[...bullFvgs, ...bearFvgs].join(' | ')}`]
      : [`• FVG Terverifikasi: Tidak ada FVG aktif ≥0.25 ATR.`]),
    ...(activeIfvgList.length > 0
      ? [`• IFVG Terverifikasi (FVG Flip S/R ≥0.25 ATR)${!hasVisibleIfvg ? ' [PERHATIAN: tidak ada yang di layar 75 bar terbaru]' : ''}: ${activeIfvgList.join(' | ')}`]
      : [`• IFVG Terverifikasi (FVG Flip S/R): KOSONG — TIDAK ADA IFVG valid pada TF ini! DILARANG mengarang/menggambar zona IFVG.`]),
    ...(phaseLines.length > 0 ? [`• Alur Kronologis Seluruh History (${phaseLines.length} Fase):\n${phaseLines.join('\n')}`] : []),
  ];

  // Forensic per-candle anatomy on the last 14 candles (body%, upper/lower wick%, patterns)
  const sliceCount = Math.min(14, n);
  const startIdx = n - sliceCount;
  const candleLines: string[] = [];
  for (let i = startIdx; i < n; i++) {
    const c = candles[i];
    const prev = i > 0 ? candles[i - 1] : null;
    const t = formatShortIdDateTime(c.time);
    const range = Math.max(1e-9, c.high - c.low);
    const body = Math.abs(c.close - c.open);
    const uWick = Math.max(0, c.high - Math.max(c.open, c.close));
    const lWick = Math.max(0, Math.min(c.open, c.close) - c.low);
    const bodyPct = Math.round((body / range) * 100);
    const uPct = Math.round((uWick / range) * 100);
    const lPct = Math.round((lWick / range) * 100);
    const dir = c.close >= c.open ? 'BULL' : 'BEAR';
    const tags: string[] = [];
    if (body >= Math.max(avgBody * 1.6, localAvgRange * 0.85)) tags.push('DISP');
    if (bodyPct <= 14) tags.push('DOJI');
    if (lPct >= 55 && bodyPct <= 35) tags.push('PIN-BULL');
    if (uPct >= 55 && bodyPct <= 35) tags.push('PIN-BEAR');
    if (prev) {
      if (c.high > prev.high && c.close < prev.high && c.close < c.open) tags.push('SWEEP-H');
      if (c.low < prev.low && c.close > prev.low && c.close > c.open) tags.push('SWEEP-L');
      if (c.high <= prev.high && c.low >= prev.low) tags.push('INSIDE');
      if (c.high > prev.high && c.low < prev.low) tags.push('OUTSIDE');
      const prevBody = Math.abs(prev.close - prev.open);
      if (c.close > c.open && prev.close < prev.open && c.close >= prev.open && c.open <= prev.close && body > prevBody * 1.05) tags.push('ENGULF-B');
      if (c.close < c.open && prev.close > prev.open && c.close <= prev.open && c.open >= prev.close && body > prevBody * 1.05) tags.push('ENGULF-S');
    }
    const barOffNum = i - (n - 1);
    const tag = barOffNum === 0 ? '[LIVE]' : `[${barOffNum}]`;
    candleLines.push(
      `  ${tag} ${t}: O=${c.open.toFixed(dec)} H=${c.high.toFixed(dec)} L=${c.low.toFixed(dec)} C=${c.close.toFixed(dec)} | ${dir} b${bodyPct}% uW${uPct}% lW${lPct}%${tags.length ? ` {${tags.join(',')}}` : ''}`
    );
  }

  return {
    candleCount: n,
    rangeText,
    sessionExtremes,
    fullHistoryReport: reportParts.join('\n'),
    detectedObSection,
    candleSummary: candleLines.join('\n'),
    hasSufficientHistory: n >= 25,
  };
}

export class AiChatService {
  /**
   * Helper to format timeframe value to human-readable label
   */
  public formatTimeframe(granularity: number): string {
    const found = TIMEFRAMES.find((t) => t.value === granularity);
    return found ? found.label : humanTf('', granularity);
  }

  /**
   * Build the complete comprehensive market intelligence prompt
   * Covers: Candlestick, SMC/MTF (FVG, OB, Breakers, BSL/SSL, Fibonacci, Trendlines with exact timeframes),
   * Fundamental, Bank Rates, COT, Retail Sentiment, News (including full article text),
   * Economic Calendar, Journal Trading, and Live TV Finansial.
   */
  public buildUniversalMarketPrompt(
    userMessage: string,
    context: AppMarketContext,
    history: ChatMessage[] = []
  ): string {
    const {
      currentSymbol,
      livePrice,
      dayOpenPrice,
      granularity,
      candles: contextCandles,
      smcSettings,
      newsHeadlines,
      upcomingEvents,
      activeTab,
    } = context;

    // Always analyze the deepest continuous candle history available for this symbol/timeframe
    let candles: Candle[] = Array.isArray(contextCandles) ? contextCandles : [];
    try {
      const cachedFull = loadCandlesCache(currentSymbol.id, granularity);
      if (cachedFull && cachedFull.length > candles.length) {
        const lastCtxTime = candles[candles.length - 1]?.time || 0;
        const lastCacheTime = cachedFull[cachedFull.length - 1]?.time || 0;
        // Never leak future bars if user is in replay mode (where lastCtxTime is well behind live cache)
        if (lastCtxTime === 0 || Math.abs(lastCacheTime - lastCtxTime) <= Math.max(granularity * 2, 180)) {
          candles = cachedFull;
        }
      }
    } catch {
      // ignore cache errors and use contextCandles
    }

    // Fast-path compact prompt for pure short greetings so response returns rapidly without heavy context overhead
    const cleanedGreeting = (userMessage || '')
      .trim()
      .toLowerCase()
      .replace(/[!?.,;:]+$/g, '')
      .replace(/\s+/g, ' ');
    const isSimpleGreeting =
      cleanedGreeting.length > 0 &&
      cleanedGreeting.length <= 28 &&
      /^(halo|hallo|hai|hi|hey|yo|p|ping|tes|test|oke|ok|siap|pagi|siang|sore|malam|selamat\s+(?:pagi|siang|sore|malam)|assalamu['’]?alaikum|apa\s+kabar|lagi\s+apa|gimana\s+kabar)$/i.test(
        cleanedGreeting
      );
    if (isSimpleGreeting) {
      const greetingCallName = formatTraderCallName(context.userName || context.userFullName || 'Master');
      const greetCode = currentSymbol.code === 'XAUUSD' ? 'GOLD / XAUUSD' : currentSymbol.code;
      const greetDec = currentSymbol.decimals !== undefined ? currentSymbol.decimals : 4;
      const greetPrice =
        livePrice && livePrice > 0
          ? livePrice
          : candles && candles.length > 0
            ? candles[candles.length - 1].close
            : currentSymbol.defaultPrice || 100;
      return `Anda adalah Mentor Trading MasterFX Indonesia (bukan AI/bot). Balas singkat, hangat, dan ramah untuk "${greetingCallName}" dalam 1-2 kalimat Bahasa Indonesia (tanpa markdown). Jangan buat laporan panjang. Konteks singkat: pair ${greetCode} di harga ${greetPrice.toFixed(greetDec)}.\nPesan trader: "${userMessage}"`;
    }

    const activeTabKey = activeTab || 'chart';
    let activeMenuDescription = 'Menu Utama Grafik & Chart Trading (Trader sedang memantau chart teknikal)';
    if (activeTabKey === 'signals' || activeTabKey === 'robot') {
      activeMenuDescription = 'Menu Robot Trading & Auto Signal (Trader sedang berada di halaman Bot Auto-Trade BBMA Oma Ally, sinyal otomatis, riwayat robot, dan pengaturan VPS/Proteksi Institusi)';
    } else if (activeTabKey === 'account' || activeTabKey === 'akun') {
      activeMenuDescription = 'Menu Akun Trading & Simulasi Backtest (Trader sedang membuka ringkasan akun Demo/Backtest atau koneksi MetaTrader MT4/MT5)';
    } else if (activeTabKey === 'calendar') {
      activeMenuDescription = 'Menu Kalender Ekonomi Makro (Trader sedang membuka dan melihat jadwal rilis data ekonomi)';
    } else if (activeTabKey === 'news') {
      activeMenuDescription = 'Menu Warta Berita Pasar Global (Trader sedang melihat feed artikel berita, kalender ekonomi, atau Live TV)';
    } else if (activeTabKey === 'tv') {
      activeMenuDescription = 'Menu Live TV Finansial (Trader sedang memantau siaran langsung Bloomberg TV & CNBC)';
    } else if (activeTabKey === 'journal' || activeTabKey === 'jurnal') {
      activeMenuDescription = 'Menu Jurnal Trading MetaTrader (MT4/MT5) (Trader sedang memantau performa akun, saldo & ekuitas, riwayat transaksi, posisi floating, kalender harian, dan statistik trading)';
    } else if (activeTabKey === 'messages' || activeTabKey === 'pesan' || activeTabKey === 'community') {
      activeMenuDescription = 'Menu Community & Sinyal Trader (Trader sedang membuka ruang diskusi dan feed sinyal trading real-time)';
    }

    // Ensure SMC Data is present: if missing or Rally SMC not yet computed, compute on-the-fly from candles
    const effectiveSmcSettings = smcSettings || DEFAULT_SMC_MTF_SETTINGS;
    let smcData = context.smcData;
    if (!smcData && candles && candles.length >= 10) {
      try {
        smcData = calculateSmcMtf(
          candles,
          granularity,
          effectiveSmcSettings,
          currentSymbol.id
        );
      } catch {
        // ignore
      }
    }
    if (effectiveSmcSettings.enabled !== false && effectiveSmcSettings.showRallySmc && !smcData?.rallySmc && candles && candles.length >= 10) {
      try {
        const computedRally = calculateRallySmcOnly(candles, granularity, effectiveSmcSettings, currentSymbol.id);
        if (computedRally) {
          smcData = {
            ...(smcData || {
              orderBlocks: [],
              liquidityLevels: [],
              fvgGaps: [],
              trendlines: [],
              fibonacci: null,
            }),
            rallySmc: computedRally,
          };
        }
      } catch {
        // ignore
      }
    }

    const symCode = currentSymbol.code === 'XAUUSD' ? 'GOLD / XAUUSD' : currentSymbol.code;
    const symName = currentSymbol.nameId || currentSymbol.name;
    const tfLabel = humanTf('', granularity);
    const dec = currentSymbol.decimals !== undefined ? currentSymbol.decimals : 4;
    const lastCandleClose = candles && candles.length > 0 ? candles[candles.length - 1].close : 0;
    const effectiveLivePrice = (livePrice && livePrice > 0) ? livePrice : (lastCandleClose > 0 ? lastCandleClose : (currentSymbol.defaultPrice || 100));

    // Calculate daily percentage change and session extremes
    const refOpen = (dayOpenPrice && dayOpenPrice > 0) ? dayOpenPrice : (candles && candles.length > 0 ? candles[0].open : effectiveLivePrice);
    const priceChange = effectiveLivePrice - refOpen;
    const priceChangePct = refOpen > 0 ? ((priceChange / refOpen) * 100).toFixed(2) : '0.00';
    const priceDirection = priceChange >= 0 ? `+${priceChangePct}% (Bullish / Menguat)` : `${priceChangePct}% (Bearish / Melemah)`;

    // Full-history deterministic analysis covering ALL loaded candles (never just the last 6 bars!)
    const historyDigest = analyzeFullCandleHistory(candles || [], dec, effectiveLivePrice);
    const mtfDigest = buildMultiTimeframeDigest(
      currentSymbol.id,
      granularity,
      candles || [],
      dec,
      effectiveLivePrice
    );
    const sessionExtremes = historyDigest.sessionExtremes;
    const candleSummary = historyDigest.candleSummary;

    // 1. ACTIVE INDICATORS INVENTORY & REAL-TIME READINGS (STRICTLY MATCHING USER'S CHART SETTINGS)
    const inv = getActiveIndicatorsInventory(effectiveSmcSettings, granularity);

    const activeHeader = inv.activeList.length > 0
      ? `• INDIKATOR YANG SEDANG AKTIF DIPAKAI TRADER (${inv.activeList.length} Indikator):\n${inv.activeList.map((name, i) => `  ${i + 1}. [AKTIF] ${name}`).join('\n')}`
      : '• INDIKATOR YANG SEDANG AKTIF DIPAKAI TRADER: 0 Indikator Aktif (Trader hanya memantau candlestick & harga).';
    const inactiveHeader = inv.inactiveList.length > 0
      ? `• INDIKATOR YANG SEDANG NONAKTIF / TIDAK DIPAKAI: ${inv.inactiveList.join(', ')}\n  (PENTING: Jangan mengarang atau menganggap indikator yang NONAKTIF sedang tampil di chart!)`
      : '• INDIKATOR NONAKTIF: Tidak ada (semua indikator aktif).';

    const indicatorDetailSections: string[] = [];
    const formatWibTime = (sec?: number) => {
      if (!sec || !Number.isFinite(sec)) return '-';
      return new Date(sec * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
    };

    if (smcData && inv.activeList.length > 0) {
      // A. SUPPORT & RESISTANCE (Sorted by proximity to livePrice)
      if (inv.isSrActive) {
        const srZones: SmcSupportResistanceZoneItem[] = (smcData.supportResistanceZones || []).filter((z) =>
          (z.tfSlot === 1 && effectiveSmcSettings.srTF1Enabled !== false) ||
          (z.tfSlot === 2 && effectiveSmcSettings.srTF2Enabled !== false)
        );
        const insideZones = srZones.filter((z) => livePrice >= z.botLevel && livePrice <= z.topLevel);
        const resistanceAbove = srZones
          .filter((z) => !insideZones.includes(z) && (z.botLevel > livePrice || (!z.isSupport && z.center >= livePrice)))
          .sort((a, b) => Math.abs(a.botLevel - livePrice) - Math.abs(b.botLevel - livePrice))
          .slice(0, 4);
        const supportBelow = srZones
          .filter((z) => !insideZones.includes(z) && (z.topLevel < livePrice || (z.isSupport && z.center < livePrice)))
          .sort((a, b) => Math.abs(livePrice - a.topLevel) - Math.abs(livePrice - b.topLevel))
          .slice(0, 4);

        const formatSr = (z: SmcSupportResistanceZoneItem, extraTag?: string) => {
          const tf = humanTf(z.timeframeStr, granularity);
          const msnrLabel = z.msnrKind ? ` [${z.msnrKind}]` : '';
          const role = z.isSupport
            ? `SUPPORT${msnrLabel} (Demand / V-RBS)`
            : `RESISTANCE${msnrLabel} (Supply / A-SBR)`;
          const dist = livePrice > z.topLevel
            ? `${(livePrice - z.topLevel).toFixed(dec)} poin di bawah harga`
            : livePrice < z.botLevel
            ? `${(z.botLevel - livePrice).toFixed(dec)} poin di atas harga`
            : 'Harga tepat di dalam zona';
          const statusInfo = z.status ? ` | Status: ${z.status.toUpperCase()}` : '';
          const flipInfo = z.strikeCount > 0 ? ` | Flipped (${z.msnrKind || 'S/R'})` : '';
          const keyLine = z.linePrice !== undefined ? `, Seam OCL: ${z.linePrice.toFixed(dec)}` : '';
          const tag = extraTag ? ` ${extraTag}` : '';
          return `  • ${role} [${tf}]: Zona [${z.botLevel.toFixed(dec)} - ${z.topLevel.toFixed(dec)}] (Center: ${z.center.toFixed(dec)}${keyLine}, ${dist}${statusInfo}${flipInfo})${tag}`;
        };

        const orderedSr = [
          ...insideZones.map((z) => formatSr(z, '[HARGA SEDANG MENGUJI ZONA INI]')),
          ...resistanceAbove.map((z) => formatSr(z)),
          ...supportBelow.map((z) => formatSr(z)),
        ];
        const srDesc = orderedSr.length > 0
          ? orderedSr.join('\n')
          : '  • Tidak ada zona Support & Resistance aktif dalam jangkauan data saat ini.';
        indicatorDetailSections.push(`SUPPORT & RESISTANCE (ZONA S/R MTF):\n${srDesc}`);
      }

      // C. ARUS TREND (Flowing Trend Fill)
      if (inv.isKramatActive) {
        const kramatSeries = (smcData.kramatSignals || []).filter((ks) =>
          (ks.tfSlot === 1 && effectiveSmcSettings.kramatTF1Enabled !== false) ||
          (ks.tfSlot === 2 && effectiveSmcSettings.kramatTF2Enabled !== false)
        );
        const kramatLines = kramatSeries.map((ks) => {
          const tf = humanTf(ks.timeframeStr, granularity);
          const lastPt = ks.points[ks.points.length - 1];
          if (!lastPt) return `  • Arus Trend [${tf}]: Data belum cukup.`;
          const trendLabel = lastPt.trend === 1 ? 'ARUS HIJAU / UPTREND (Bias Bullish)' : 'ARUS MERAH / DOWNTREND (Bias Bearish)';
          const distFromFlow = Math.abs(livePrice - lastPt.stopLevel).toFixed(dec);
          const posRel = livePrice >= lastPt.stopLevel ? `${distFromFlow} poin di atas batas arus` : `${distFromFlow} poin di bawah batas arus`;
          return `  • Arus Trend [${tf}]: ${trendLabel} | Batas Arus: ${lastPt.stopLevel.toFixed(dec)} (${posRel})`;
        });
        const kramatDesc = kramatLines.length > 0 ? kramatLines.join('\n') : '  • Data Arus Trend sedang disinkronkan.';
        indicatorDetailSections.push(`ARUS TREND (ALIRAN TREN MTF):\n${kramatDesc}`);
      }

      if (inv.isVpActive) {
        const vpBoxes = smcData.volumeProfileBoxes || [];
        const latestPerSlot: typeof vpBoxes = [];
        const tf1Boxes = vpBoxes.filter((b) => b.tfSlot === 1);
        const tf2Boxes = vpBoxes.filter((b) => b.tfSlot === 2);
        if (tf1Boxes.length > 0) latestPerSlot.push(tf1Boxes[tf1Boxes.length - 1]);
        if (tf2Boxes.length > 0) latestPerSlot.push(tf2Boxes[tf2Boxes.length - 1]);
        const vpLines = latestPerSlot.map((b) => {
          const tf = humanTf(b.timeframeStr, granularity);
          const totalV = Math.max(1e-9, b.totalBuyVol + b.totalSellVol);
          const buyPct = Math.round((b.totalBuyVol / totalV) * 100);
          const sellPct = 100 - buyPct;
          const rel = livePrice >= b.pocPrice
            ? `di atas POC (+${(livePrice - b.pocPrice).toFixed(dec)})`
            : `di bawah POC (-${(b.pocPrice - livePrice).toFixed(dec)})`;
          return `  • Volume Transaksi [${tf}]: Area [${b.lowLevel.toFixed(dec)} - ${b.highLevel.toFixed(dec)}] | POC=${b.pocPrice.toFixed(dec)} (${rel}) | Buy ${buyPct}% vs Sell ${sellPct}%`;
        });
        indicatorDetailSections.push(
          `VOLUME TRANSAKSI (PROFIL BELI/JUAL & POINT OF CONTROL):\n` +
          (vpLines.length > 0 ? vpLines.join('\n') : '  • Profil volume transaksi sedang dihitung pada gelombang berjalan.')
        );
      }

      if (inv.isObOsActive) {
        const obOsSeries = (smcData.obOsSignals || []).filter((os) =>
          (os.tfSlot === 1 && effectiveSmcSettings.obOsTF1Enabled !== false) ||
          (os.tfSlot === 2 && Boolean(effectiveSmcSettings.obOsTF2Enabled))
        );
        const obOsLines = obOsSeries.map((os) => {
          const tf = humanTf(os.timeframeStr, granularity);
          const lastPt = os.points[os.points.length - 1];
          if (!lastPt) return `  • Overbought / Oversold [${tf}]: Data belum cukup.`;
          const zone = livePrice >= lastPt.upper
            ? 'OVERBOUGHT (Area SELL)'
            : livePrice <= lastPt.lower
              ? 'OVERSOLD (Area BUY)'
              : 'SIDEWAYS (Di area netral)';
          return `  • Overbought / Oversold [${tf}]: ${zone} | Upper(SELL)=${lastPt.upper.toFixed(dec)}, Mid=${lastPt.middle.toFixed(dec)}, Lower(BUY)=${lastPt.lower.toFixed(dec)}`;
        });
        indicatorDetailSections.push(
          `OVERBOUGHT / OVERSOLD ENGINE (MTF):\n` +
          (obOsLines.length > 0 ? obOsLines.join('\n') : '  • Indikator Overbought / Oversold sedang dikalkulasi.')
        );
      }

      if (inv.isBbmaActive) {
        const bbmaList = smcData.bbmaSignals || [];
        const bbmaLines = bbmaList.map((b) => {
          const tf = humanTf(b.timeframeStr, granularity);
          const lp = b.points[b.points.length - 1];
          if (!lp) return `  • BBMA [${tf}]: Data belum cukup.`;
          return `  • BBMA [${tf}]: ${b.latestState} | EMA50 Bias=${b.ema50Bias.toUpperCase()} | TopBB=${lp.topBb.toFixed(dec)}, MidBB=${lp.midBb.toFixed(dec)}, LowBB=${lp.lowBb.toFixed(dec)}, MA5Hi=${lp.ma5High.toFixed(dec)}, MA5Lo=${lp.ma5Low.toFixed(dec)}, EMA50=${lp.ema50.toFixed(dec)}${b.mtfCode ? ` | MTF=${b.mtfCode}` : ''}`;
        });
        indicatorDetailSections.push(
          `BBMA OMA ALLY (MTF):\n` +
          (bbmaLines.length > 0 ? bbmaLines.join('\n') : '  • BBMA Oma Ally sedang dikalkulasi.')
        );
      }

      // C4. PATTERNS (HARMONIC, REVERSAL, CONTINUATION - MTF)
      if (inv.isButterflyActive) {
        const patterns = smcData.butterflyPatterns || [];
        const btfLines = patterns.map((p) => {
          const tf = humanTf(p.timeframeStr, granularity);
          const pName = p.patternName || 'Pattern';
          const dirLabel = p.direction === 'bullish' ? 'BULLISH (Potensi Reversal/Breakout Naik)' : 'BEARISH (Potensi Reversal/Breakout Turun)';
          const stateLabel = p.isProjected ? '[PROYEKSI FORMING]' : p.isForming ? '[FORMING PRZ]' : '[TERKONFIRMASI]';
          return `  • ${pName} ${dirLabel} [${tf}] ${stateLabel}: D=${p.D.price.toFixed(dec)} | PRZ [${p.przLow.toFixed(dec)} - ${p.przHigh.toFixed(dec)}] | Invalid=${p.invalidPrice.toFixed(dec)} | TP1=${p.tp1Price.toFixed(dec)}, TP2=${p.tp2Price.toFixed(dec)}`;
        });
        indicatorDetailSections.push(
          `PATTERNS (MTF):\n` +
          (btfLines.length > 0 ? btfLines.join('\n') : '  • Belum ada pola Patterns terdeteksi pada rentang data saat ini.')
        );
      }

      // D. SESI KILLZONE (Asia, London, NY AM, NY PM & Pivot High/Low)
      if (inv.isSessionActive) {
        const kz = smcData.ictKillzones;
        if (kz && (kz.boxes.length > 0 || kz.lines.length > 0)) {
          const latestBarTime = candles && candles.length > 0 ? candles[candles.length - 1].time : 0;
          const activeBox = kz.boxes.find((b) => latestBarTime >= b.startTime && latestBarTime <= b.endTime);
          const recentBoxes = kz.boxes.slice(-4).map((b) => {
            const isNow = activeBox && activeBox.id === b.id ? ' [SESI SEDANG BERLANGSUNG]' : '';
            const mid = ((b.high + b.low) / 2).toFixed(dec);
            return `  • Killzone ${b.title} (${formatWibTime(b.startTime)} - ${formatWibTime(b.endTime)}): High=${b.high.toFixed(dec)}, Low=${b.low.toFixed(dec)}, Mid=${mid}${isNow}`;
          });
          const activeLines = kz.lines
            .filter((l) => l.valid !== false)
            .slice(-8)
            .map((l) => {
              const rel = livePrice >= l.price
                ? `${(livePrice - l.price).toFixed(dec)} poin di bawah harga (Support/Sweep target)`
                : `${(l.price - livePrice).toFixed(dec)} poin di atas harga (Resistance/Sweep target)`;
              return `  • Pivot ${l.labelText}: ${l.price.toFixed(dec)} (${rel})`;
            });
          const kzParts = [
            activeBox ? `  • Sesi Killzone Aktif Sekarang: ${activeBox.title} (Range ${activeBox.low.toFixed(dec)} - ${activeBox.high.toFixed(dec)})` : '  • Posisi Waktu: Di luar kotak sesi aktif (pantau pivot sesi sebelumnya).',
            ...recentBoxes,
            ...(activeLines.length > 0 ? ['  • Garis Pivot High/Low Sesi Killzone:', ...activeLines] : []),
          ];
          indicatorDetailSections.push(`SESI KILLZONE (ICT SESSION BOXES & PIVOTS):\n${kzParts.join('\n')}`);
        } else {
          indicatorDetailSections.push(
            `SESI KILLZONE:\n  • Sesi Killzone aktif, namun kotak/garis tidak tampil di timeframe chart saat ini (${tfLabel}; Killzone tampil optimal di TF intraday <= 1 Jam).`
          );
        }
      }

      // Helper to convert any unix timestamp into exact full-history bar offset & t anchor
      const anchorTag = (rawTime?: number): string => {
        if (typeof rawTime !== 'number' || !Number.isFinite(rawTime) || rawTime <= 0) return '';
        const tSec = rawTime > 1e11 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
        if (candles.length === 0) return `t=${tSec}`;
        let lo = 0;
        let hi = candles.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (candles[mid].time < tSec) lo = mid + 1;
          else hi = mid;
        }
        if (lo > 0 && Math.abs(candles[lo - 1].time - tSec) <= Math.abs(candles[lo].time - tSec)) {
          lo -= 1;
        }
        const off = lo - (candles.length - 1);
        return `bar=${off},t=${candles[lo].time}`;
      };

      // E. ORDER BLOCKS & BREAKER BLOCKS (Indicator with exact origin bar/t + Full-History scan)
      if (inv.isObActive) {
        const bullishObs = smcData.orderBlocks?.filter((b) => b.type === 'Bull') || [];
        const bearishObs = smcData.orderBlocks?.filter((b) => b.type === 'Bear') || [];
        const formatOb = (ob: SmcOrderBlockItem) => {
          const tf = humanTf(ob.timeframeStr, granularity);
          const kind = ob.breaker ? 'Breaker Block (BB)' : 'Order Block (OB)';
          const dir = ob.type === 'Bull' ? 'Bullish (Demand)' : 'Bearish (Supply)';
          const status = ob.breaker ? '[Breaker]' : '[AKTIF/UNMITIGATED]';
          const origin = anchorTag(ob.startTime);
          return `  • ${kind} ${dir} ${tf}: [${ob.bottom.toFixed(dec)} - ${ob.top.toFixed(dec)}]${origin ? ` (${origin})` : ''} ${status}`;
        };
        const obList = [...bullishObs.slice(0, 5), ...bearishObs.slice(0, 5)];
        const obBody =
          obList.length > 0
            ? `${obList.map(formatOb).join('\n')}${historyDigest.detectedObSection ? `\n${historyDigest.detectedObSection}` : ''}`
            : historyDigest.detectedObSection || '  • Tidak ada Order Block aktif terdeteksi saat ini.';
        indicatorDetailSections.push(
          `ORDER BLOCKS (OB)${effectiveSmcSettings.showBBs ? ' & BREAKER BLOCKS (BB)' : ''}:\n${obBody}`
        );
      }

      // F. FAIR VALUE GAPS (ONLY WHEN ACTIVE, with exact origin bar/t)
      if (inv.isFvgActive) {
        const allFvgs = [...(smcData.fvgGaps || [])].sort((a, b) => {
          if (a.mitigated !== b.mitigated) return a.mitigated ? 1 : -1;
          return Math.abs((a.mid || (a.top + a.bottom) / 2) - livePrice) - Math.abs((b.mid || (b.top + b.bottom) / 2) - livePrice);
        });
        const formatFvg = (f: SmcFvgItem) => {
          const tf = humanTf(f.timeframeStr, granularity);
          const midStr = typeof f.mid === 'number' ? ` CE=${f.mid.toFixed(dec)}` : '';
          const status = f.mitigated ? '[Mitigated]' : '[FRESH]';
          const dir = f.type === 'bullish' ? 'Bullish (BISI)' : 'Bearish (SIBI)';
          const origin = anchorTag(f.startTime);
          return `  • FVG ${dir} ${tf}: [${f.bottom.toFixed(dec)} - ${f.top.toFixed(dec)}]${midStr}${origin ? ` (${origin})` : ''} ${status}`;
        };
        indicatorDetailSections.push(
          `FAIR VALUE GAPS (FVG):\n` +
          (allFvgs.length > 0 ? allFvgs.slice(0, 12).map(formatFvg).join('\n') : '  • Tidak ada FVG aktif terdekat.')
        );
      }

      // G. LIQUIDITY LEVELS (ONLY WHEN ACTIVE, with exact origin bar/t)
      if (inv.isLiqActive) {
        const allLiq = [...(smcData.liquidityLevels || [])].sort((a, b) => {
          if (a.mitigated !== b.mitigated) return a.mitigated ? 1 : -1;
          return Math.abs(a.price - livePrice) - Math.abs(b.price - livePrice);
        });
        const formatLiq = (l: SmcLiquidityLevelItem) => {
          const tf = humanTf(l.timeframeStr, granularity);
          const label = l.type === 'buy' ? 'BSL' : 'SSL';
          const status = l.mitigated ? '[Swept]' : '[AKTIF]';
          const origin = anchorTag(l.startTime);
          return `  • ${label} ${tf}: ${l.price.toFixed(dec)}${origin ? ` (${origin})` : ''} ${status}`;
        };
        indicatorDetailSections.push(
          `LIKUIDITAS (BSL & SSL):\n` +
          (allLiq.length > 0 ? allLiq.slice(0, 12).map(formatLiq).join('\n') : '  • Belum ada pool likuiditas aktif.')
        );
      }

      // H. FIBONACCI ICT OTE (ONLY WHEN ACTIVE, with exact swingHighTime & swingLowTime anchors)
      if (inv.isFibActive) {
        const activeFibs: string[] = [];
        const formatFibItem = (fib: NonNullable<typeof smcData.fibonacci>, label: string) => {
          const fibTf = humanTf(fib.timeframeStr, granularity);
          const dirDesc = fib.direction === 1
            ? 'Bullish Impulse'
            : fib.direction === -1
            ? 'Bearish Impulse'
            : 'Netral';
          const hAnchor = anchorTag(fib.swingHighTime);
          const lAnchor = anchorTag(fib.swingLowTime);
          return `  • Fib OTE ${label} [${fibTf}]: ${dirDesc} | H=${fib.swingHigh.toFixed(dec)}${hAnchor ? `(${hAnchor})` : ''} L=${fib.swingLow.toFixed(dec)}${lAnchor ? `(${lAnchor})` : ''} | 0.5=${fib.fib50.toFixed(dec)}, 0.618=${fib.fib618.toFixed(dec)}, 0.705=${fib.fib705.toFixed(dec)}, 0.786=${fib.fib786.toFixed(dec)}`;
        };
        if (smcData.fibonacci && smcData.fibonacci.enabled) {
          activeFibs.push(formatFibItem(smcData.fibonacci, '#1'));
        }
        if (smcData.fibonacci2 && smcData.fibonacci2.enabled) {
          activeFibs.push(formatFibItem(smcData.fibonacci2, '#2'));
        }
        indicatorDetailSections.push(
          `FIBONACCI ICT OTE:\n` +
          (activeFibs.length > 0 ? activeFibs.join('\n') : '  • Belum ada anchor Fibonacci OTE aktif.')
        );
      }

      // I. TRENDLINES (ONLY WHEN ACTIVE, with exact x1/x2 timestamps)
      if (inv.isTlActive) {
        const tlLines = (smcData.trendlines || []).slice(-4).map((tl) => {
          const tf = humanTf(tl.timeframeStr, granularity);
          const a1 = anchorTag(tl.x1);
          const a2 = anchorTag(tl.x2);
          return `  • Trendline ${tl.type.toUpperCase()} ${tf}: (${tl.y1.toFixed(dec)}${a1 ? ` @ ${a1}` : ''}) -> (${tl.y2.toFixed(dec)}${a2 ? ` @ ${a2}` : ''}) [${tl.angle.toFixed(1)}°]`;
        });
        indicatorDetailSections.push(
          `GARIS TREN (TRENDLINES):\n` +
          (tlLines.length > 0 ? tlLines.join('\n') : '  • Tidak ada garis tren dominan saat ini.')
        );
      }

      // J. RALLY SMC PRO (MTF DASHBOARD, STOCHASTIC, OTE FIBO, ORDER BLOCKS, SIGNALS, TARGETS)
      if (inv.isRallySmcActive && smcData.rallySmc) {
        const rally = smcData.rallySmc;
        const rallyParts: string[] = [];
        const rows = rally.dashboardRows && rally.dashboardRows.length > 0
          ? rally.dashboardRows
          : (rally.dashboard ? [rally.dashboard] : []);
        for (const row of rows.slice(0, 4)) {
          const trendTxt = row.isBullTrend ? 'BULLISH' : 'BEARISH';
          rallyParts.push(
            `  • [${row.timeframeLabel}] Trend=${trendTxt} | Stoch(${row.stochKLen}-${row.stochDLen}-${row.stochSmooth})=${row.stochK.toFixed(1)}% | Plan=${row.planText}`
          );
        }
        if (rally.signals && rally.signals.length > 0) {
          const lastSig = rally.signals[rally.signals.length - 1];
          rallyParts.push(
            `  • Sinyal Terakhir: ${lastSig.label} @ ${lastSig.price.toFixed(dec)} (${humanTf(lastSig.timeframeStr, granularity)})`
          );
        }
        const fibList = rally.fibos && rally.fibos.length > 0 ? rally.fibos : (rally.fibo ? [rally.fibo] : []);
        for (const f of fibList.slice(0, 2)) {
          rallyParts.push(
            `  • Fibo OTE [${humanTf(f.timeframeStr, granularity)}]: ${f.isBullish ? 'Bullish' : 'Bearish'} | HH=${f.hh.toFixed(dec)}, LL=${f.ll.toFixed(dec)}, 0.618=${f.price618.toFixed(dec)}, 0.786=${f.price786.toFixed(dec)} (${f.statusText})`
          );
        }
        if (rally.orderBlocks && rally.orderBlocks.length > 0) {
          const nearestObs = [...rally.orderBlocks]
            .sort((a, b) => Math.abs((a.top + a.bottom) / 2 - effectiveLivePrice) - Math.abs((b.top + b.bottom) / 2 - effectiveLivePrice))
            .slice(0, 8);
          for (const ob of nearestObs) {
            rallyParts.push(
              `  • Rally OB ${ob.direction.toUpperCase()} [${humanTf(ob.timeframeStr, granularity)}]: [${ob.bottom.toFixed(dec)} - ${ob.top.toFixed(dec)}]`
            );
          }
        }
        if (rally.targets && rally.targets.length > 0) {
          const nearestTgts = [...rally.targets]
            .sort((a, b) => Math.abs(a.price - effectiveLivePrice) - Math.abs(b.price - effectiveLivePrice))
            .slice(0, 8);
          for (const t of nearestTgts) {
            rallyParts.push(`  • Target ${t.label} [${humanTf(t.timeframeStr, granularity)}]: ${t.price.toFixed(dec)}`);
          }
        }
        indicatorDetailSections.push(
          `RALLY SMC PRO (MTF):\n` +
          (rallyParts.length > 0 ? rallyParts.join('\n') : '  • Rally SMC Pro aktif memantau struktur MTF.')
        );
      }

      // K. MOVING AVERAGES (MTF)
      if (inv.isMaActive && smcData.movingAverages && smcData.movingAverages.length > 0) {
        const maLines = smcData.movingAverages.slice(0, 6).map((ma) => {
          const lp = ma.points[ma.points.length - 1];
          const valStr = lp ? lp.value.toFixed(dec) : '-';
          const rel = lp ? (effectiveLivePrice >= lp.value ? 'di atas garis' : 'di bawah garis') : '';
          const maLabel = `${ma.type === 'MCGINLEY' ? 'MD' : ma.type} ${ma.period}`;
          return `  • ${maLabel} [${humanTf(ma.timeframeStr, granularity)}]: ${valStr}${rel ? ` (Harga ${rel})` : ''}`;
        });
        indicatorDetailSections.push(`MOVING AVERAGE (MTF):\n${maLines.join('\n')}`);
      }
    }

    const smcInfo = [
      activeHeader,
      inactiveHeader,
      ...(indicatorDetailSections.length > 0 ? [indicatorDetailSections.join('\n\n')] : []),
      ...(!inv.isObActive && historyDigest.detectedObSection
        ? [historyDigest.detectedObSection]
        : []),
    ].join('\n\n');

    // 2. ECONOMIC CALENDAR EVENTS (ORGANIZED ACCURATELY BY TODAY'S WIB RELEASES, UPCOMING, AND RECENT PAST)
    let rawEvents = (upcomingEvents && upcomingEvents.length > 0) ? upcomingEvents : getInitialEconomicEvents();
    if (!rawEvents || rawEvents.length === 0) {
      try {
        if (typeof window !== 'undefined') {
          const stored =
            localStorage.getItem('economic_calendar_events_v4') ||
            localStorage.getItem('economic_calendar_events_v3');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) rawEvents = parsed;
          }
        }
      } catch {
        // ignore
      }
    }

    if (rawEvents && rawEvents.length > 0) {
      rawEvents = rawEvents.filter(
        (ev) => !String(ev?.id || '').includes('baseline_us_cpi') && !String(ev?.id || '').includes('be_us_cpi')
      );
    }

    const nowLocal = new Date();
    const todayDateFull = formatEventFullDate(nowLocal.toISOString(), 'WIB');
    const todayDateStr = todayDateFull.dateFormatted;
    const usdMeta = getUsdPairCorrelationMeta(currentSymbol.code);

    let eventSection = '';
    let usMacroPairBias: 'buy' | 'sell' | 'neutral' = 'neutral';
    let usMacroHeadlineSummary = 'Data makro AS campuran / menunggu rilis.';

    if (rawEvents && rawEvents.length > 0) {
      // 1. Filter events occurring today in WIB timezone
      const todayList = rawEvents.filter((ev) => isEventToday(ev, 'WIB'));
      const upcomingList = rawEvents.filter((ev) => !todayList.some((t) => t.id === ev.id) && isEventUpcoming(ev));
      const pastList = rawEvents.filter((ev) => !todayList.some((t) => t.id === ev.id) && isEventPast(ev));

      // 2. Separate today's events for the active pair vs other global currencies
      const todayPairList = todayList.filter((ev) => matchesPair(ev, currentSymbol.code));
      const todayOtherList = todayList.filter((ev) => !matchesPair(ev, currentSymbol.code));

      // 2B. US MACRO SCORECARD & CROSS-CALENDAR CORRELATION (NFP / LABOR / INFLATION / FED / GROWTH)
      const usEventsAll = rawEvents.filter(
        (ev) => (ev.currency || '').toUpperCase() === 'USD' || (ev.country || '').toUpperCase() === 'US'
      );
      const usReleased = usEventsAll
        .filter((ev) => ev.actual !== null && ev.actual !== undefined && String(ev.actual).trim() !== '')
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

      let usdBullCount = 0;
      let usdBearCount = 0;
      let usdNeutralCount = 0;
      const usLaborClues: string[] = [];
      const usInflationFedClues: string[] = [];
      const usGrowthClues: string[] = [];

      for (const ev of usReleased.slice(0, 14)) {
        const evalRes = evaluateEventUsdSignal(ev);
        if (evalRes.usdBias === 'usd_bullish') usdBullCount += 1;
        else if (evalRes.usdBias === 'usd_bearish') usdBearCount += 1;
        else if (evalRes.usdBias === 'usd_neutral') usdNeutralCount += 1;

        const dFull = formatEventFullDate(ev.date || ev.timestamp * 1000, 'WIB');
        const actStr = `Aktual: ${ev.actual}${ev.unit || ''}`;
        const fcStr = ev.forecast !== null && ev.forecast !== undefined && String(ev.forecast).trim() !== ''
          ? `Forecast: ${ev.forecast}${ev.unit || ''}`
          : 'Forecast: -';
        const prevStr = ev.previous !== null && ev.previous !== undefined && String(ev.previous).trim() !== ''
          ? `Prev: ${ev.previous}${ev.unit || ''}`
          : '';
        const tagBias = evalRes.usdBias === 'usd_bullish'
          ? 'USD MENGUAT'
          : evalRes.usdBias === 'usd_bearish'
          ? 'USD MELEMAH'
          : 'USD NETRAL';
        const line = `    - [${dFull.dateFormatted} | ${tagBias}] ${ev.title}: ${actStr} vs ${fcStr}${prevStr ? ` (${prevStr})` : ''} → ${evalRes.reason}`;

        const titleLower = `${ev.title} ${ev.indicator || ''}`.toLowerCase();
        if (
          ev.category === 'nfp' ||
          titleLower.includes('payroll') ||
          titleLower.includes('adp') ||
          titleLower.includes('jobless') ||
          titleLower.includes('unemployment') ||
          titleLower.includes('jolts') ||
          titleLower.includes('employment') ||
          titleLower.includes('earnings')
        ) {
          usLaborClues.push(line);
        } else if (
          ev.category === 'cpi' ||
          ev.category === 'fed' ||
          titleLower.includes('cpi') ||
          titleLower.includes('ppi') ||
          titleLower.includes('pce') ||
          titleLower.includes('inflation') ||
          titleLower.includes('fomc') ||
          titleLower.includes('fed') ||
          titleLower.includes('rate')
        ) {
          usInflationFedClues.push(line);
        } else {
          usGrowthClues.push(line);
        }
      }

      const usdOverallBias: 'usd_bullish' | 'usd_bearish' | 'usd_neutral' =
        usdBullCount > usdBearCount
          ? 'usd_bullish'
          : usdBearCount > usdBullCount
          ? 'usd_bearish'
          : 'usd_neutral';
      usMacroPairBias = translateUsdBiasToPair(usdOverallBias, usdMeta.relation);

      const usdOverallLabel =
        usdOverallBias === 'usd_bullish'
          ? `USD CENDERUNG MENGUAT / HAWKISH (Skor Rilis AS: ${usdBullCount} Menguat vs ${usdBearCount} Melemah, ${usdNeutralCount} Netral)`
          : usdOverallBias === 'usd_bearish'
          ? `USD CENDERUNG MELEMAH / DOVISH (Skor Rilis AS: ${usdBearCount} Melemah vs ${usdBullCount} Menguat, ${usdNeutralCount} Netral)`
          : `DATA AS SEIMBANG / CAMPURAN (Skor Rilis AS: ${usdBullCount} Menguat vs ${usdBearCount} Melemah, ${usdNeutralCount} Netral)`;

      const pairMacroConclusion =
        usMacroPairBias === 'buy'
          ? `→ IMPLIKASI KORELASI KE ${symCode}: CONDONG BUY (Data makro AS secara agregat mendukung kenaikan ${symCode})`
          : usMacroPairBias === 'sell'
          ? `→ IMPLIKASI KORELASI KE ${symCode}: CONDONG SELL (Data makro AS secara agregat menekan ${symCode})`
          : `→ IMPLIKASI KORELASI KE ${symCode}: NETRAL / MENUNGGU KATALIS (Gunakan konfirmasi berita pasar & indikator teknikal aktif sebagai penentu akhir)`;

      usMacroHeadlineSummary = `${usdOverallLabel} ${pairMacroConclusion}`;

      const usScorecardSection = `• ANALISA KONDISI EKONOMI AS (USD MACRO SCORECARD):
  - Hubungan ${symCode} dengan USD: ${usdMeta.summary}
  - Rekap AS: ${usdOverallLabel}
  - ${pairMacroConclusion}
  - Tenaga Kerja AS: ${usLaborClues.length > 0 ? usLaborClues.slice(0, 2).join(' ; ') : 'Belum ada rilis terbaru.'}
  - Inflasi/The Fed: ${usInflationFedClues.length > 0 ? usInflationFedClues.slice(0, 2).join(' ; ') : 'Belum ada rilis terbaru.'}
  - Pertumbuhan/PMI: ${usGrowthClues.length > 0 ? usGrowthClues.slice(0, 2).join(' ; ') : 'Belum ada rilis terbaru.'}`;

      let todaySection = '';
      if (todayPairList.length === 0) {
        todaySection = `• KALENDER HARI INI (${todayDateStr}): 0 AGENDA UNTUK ${symCode} (TIDAK ADA RILIS DATA HARI INI — JANGAN mengarang rilis malam ini).`;
      } else {
        todayPairList.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        const items = todayPairList.slice(0, 6).map((ev, i) => {
          const tInfo = formatEventTime(ev.date || ev.time, 'WIB');
          const cDown = formatEventCountdown(ev.timestamp);
          const impTag = isTopMonthlyImpactEvent(ev) ? 'HIGH' : String(ev.impactLevel || (ev.importance >= 1 ? 'HIGH' : 'MED')).toUpperCase();
          const act = (ev.actual !== null && ev.actual !== undefined && String(ev.actual).trim() !== '')
            ? `Aktual: ${ev.actual}${ev.unit || ''}`
            : 'Belum Rilis';
          const fc = (ev.forecast !== null && ev.forecast !== undefined && String(ev.forecast).trim() !== '')
            ? `Fc: ${ev.forecast}${ev.unit || ''}`
            : 'Fc: -';
          const prev = (ev.previous !== null && ev.previous !== undefined && String(ev.previous).trim() !== '')
            ? `Prev: ${ev.previous}${ev.unit || ''}`
            : '';
          return `  ${i + 1}. [${tInfo.timeStr} WIB | ${cDown.text} | ${ev.currency} ${impTag}] ${ev.title} (${act} | ${fc}${prev ? ` | ${prev}` : ''})`;
        });
        todaySection = `• KALENDER HARI INI ${symCode} (${todayDateStr} - ${todayPairList.length} agenda):\n${items.join('\n')}`;
      }

      if (todayOtherList.length > 0) {
        const otherItems = todayOtherList.slice(0, 2).map((ev) => {
          const tInfo = formatEventTime(ev.date || ev.time, 'WIB');
          return `[${tInfo.timeStr} ${ev.currency}] ${ev.title}`;
        });
        todaySection += `\n  (Lainnya hari ini: ${otherItems.join('; ')})`;
      }

      // 3B. Rilis Mendatang Pekan Ini (Tab "Akan Datang")
      let upcomingSection = '';
      if (upcomingList.length > 0) {
        const sortedUpcoming = [...upcomingList].sort((a, b) => {
          const relA = matchesPair(a, currentSymbol.code) || a.currency === 'USD' ? 1 : 0;
          const relB = matchesPair(b, currentSymbol.code) || b.currency === 'USD' ? 1 : 0;
          if (relB !== relA) return relB - relA;
          const isTopA = isTopMonthlyImpactEvent(a) ? 1 : 0;
          const isTopB = isTopMonthlyImpactEvent(b) ? 1 : 0;
          if (isTopB !== isTopA) return isTopB - isTopA;
          return (a.timestamp || 0) - (b.timestamp || 0);
        });
        const items = sortedUpcoming.slice(0, 5).map((ev, i) => {
          const dFull = formatEventFullDate(ev.date || ev.timestamp * 1000, 'WIB');
          const tInfo = formatEventTime(ev.date || ev.time, 'WIB');
          const fc = (ev.forecast !== null && ev.forecast !== undefined && String(ev.forecast).trim() !== '') ? `Fc:${ev.forecast}${ev.unit || ''}` : '';
          return `  ${i + 1}. [${dFull.dateFormatted} ${tInfo.timeStr} WIB | ${ev.currency}] ${ev.title}${fc ? ` (${fc})` : ''}`;
        });
        upcomingSection = `• AKAN DATANG (${upcomingList.length} agenda):\n${items.join('\n')}`;
      } else {
        upcomingSection = `• AKAN DATANG: Tidak ada agenda mendatang pekan ini.`;
      }

      // 3C. Data Rilis Terakhir (Tab "Sudah Terjadi")
      let pastSection = '';
      if (pastList.length > 0) {
        const sortedPast = [...pastList].sort((a, b) => {
          const relA = matchesPair(a, currentSymbol.code) || a.currency === 'USD' ? 1 : 0;
          const relB = matchesPair(b, currentSymbol.code) || b.currency === 'USD' ? 1 : 0;
          if (relB !== relA) return relB - relA;
          return (b.timestamp || 0) - (a.timestamp || 0);
        });
        const items = sortedPast.slice(0, 5).map((ev, i) => {
          const dFull = formatEventFullDate(ev.date || ev.timestamp * 1000, 'WIB');
          const act = ev.actual !== null && ev.actual !== undefined ? `Akt:${ev.actual}${ev.unit || ''}` : '';
          const fc = ev.forecast !== null && ev.forecast !== undefined ? `Fc:${ev.forecast}${ev.unit || ''}` : '';
          return `  ${i + 1}. [${dFull.dateFormatted} | ${ev.currency}] ${ev.title}: ${act} vs ${fc}`;
        });
        pastSection = `• SUDAH RILIS (${pastList.length} agenda):\n${items.join('\n')}`;
      }

      const tabsRecap = `• TAB KALENDER: Hari Ini=${todayList.length} (${todayPairList.length} utk ${symCode}) | Akan Datang=${upcomingList.length} | Sudah Terjadi=${pastList.length}`;

      eventSection = [tabsRecap, usScorecardSection, todaySection, upcomingSection, pastSection].filter(Boolean).join('\n\n');
    } else {
      eventSection = `Agenda Kalender Ekonomi: Sedang memuat feed kalender ekonomi resmi.`;
    }

    // 4. NEWS ARTICLES & FULL ARTICLE CONTENT (MULTI-TIER REAL-TIME NEWS AGGREGATION)
    let rawHeadlines = (newsHeadlines && newsHeadlines.length > 0)
      ? newsHeadlines
      : newsPreloader.getHeadlines(currentSymbol.code);

    if (!rawHeadlines || rawHeadlines.length === 0) {
      rawHeadlines = newsPreloader.getHeadlines('XAUUSD');
    }
    if (!rawHeadlines || rawHeadlines.length === 0) {
      rawHeadlines = getInitialNews(currentSymbol.code);
    }
    if (!rawHeadlines || rawHeadlines.length === 0) {
      rawHeadlines = getInitialNews('XAUUSD');
    }
    if (!rawHeadlines || rawHeadlines.length === 0) {
      try {
        if (typeof window !== 'undefined') {
          const stored = localStorage.getItem(`market_news_cache_v18_id_${currentSymbol.code}`) || localStorage.getItem(`market_news_cache_v18_id_XAUUSD`);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              rawHeadlines = parsed.map(sanitizeArticleSummary);
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // Fallback baseline news if feed is still completing initial handshake
    if (!rawHeadlines || rawHeadlines.length === 0) {
      rawHeadlines = [
        {
          id: `news_default_macro_1`,
          title: `Pejabat The Fed Tegaskan Sikap Dependen Data Terhadap Prospek Ekonomi Global`,
          titleId: `Pejabat The Fed Tegaskan Sikap Dependen Data Terhadap Prospek Ekonomi Global`,
          source: 'Reuters / Bloomberg',
          provider: 'market-intel',
          published: Math.floor(Date.now() / 1000) - 1800,
          publishedIso: new Date(Date.now() - 1800000).toISOString(),
          urgency: 2,
          permission: 'free',
          storyPath: `/news/fed-rate-stance-${currentSymbol.code.toLowerCase()}`,
          preview: `Pasar keuangan global mencermati sikap pembuat kebijakan bank sentral yang menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada perkembangan data makro ekonomi, indikator pertumbuhan, dan pasar tenaga kerja.`,
          previewId: `Pasar keuangan global mencermati sikap pembuat kebijakan bank sentral yang menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada perkembangan data makro ekonomi, indikator pertumbuhan, dan pasar tenaga kerja.`,
          sentiment: 'neutral',
          relatedSymbols: [{ symbol: currentSymbol.code }],
          category: 'macro',
          readTimeMinutes: 3,
        },
        {
          id: `news_default_macro_2`,
          title: `Dinamika Indeks Dolar AS (DXY) dan Imbal Hasil US Treasury Menguji Zona Kunci`,
          titleId: `Dinamika Indeks Dolar AS (DXY) dan Imbal Hasil US Treasury Menguji Zona Kunci`,
          source: 'FXStreet / Financial Times',
          provider: 'market-intel',
          published: Math.floor(Date.now() / 1000) - 3600,
          publishedIso: new Date(Date.now() - 3600000).toISOString(),
          urgency: 2,
          permission: 'free',
          storyPath: `/news/dxy-yields-reaction-${currentSymbol.code.toLowerCase()}`,
          preview: `Penguatan moderat pada indeks greenback tertahan oleh stabilisasi imbal hasil obligasi pemerintah AS tenor 10 tahun, memicu rotasi aliran dana institusional ke aset lindung nilai fisik.`,
          previewId: `Penguatan moderat pada indeks greenback tertahan oleh stabilisasi imbal hasil obligasi pemerintah AS tenor 10 tahun, memicu rotasi aliran dana institusional ke aset lindung nilai fisik.`,
          sentiment: 'bullish',
          relatedSymbols: [{ symbol: currentSymbol.code }],
          category: 'macro',
          readTimeMinutes: 2,
        },
        {
          id: `news_default_macro_3`,
          title: `Arus Modal Institusional Global Menyoroti Pembelian Aset Lindung Nilai dan Emas Fisik`,
          titleId: `Arus Modal Institusional Global Menyoroti Pembelian Aset Lindung Nilai dan Emas Fisik`,
          source: 'Bloomberg News',
          provider: 'market-intel',
          published: Math.floor(Date.now() / 1000) - 7200,
          publishedIso: new Date(Date.now() - 7200000).toISOString(),
          urgency: 2,
          permission: 'free',
          storyPath: `/news/institutional-flows-${currentSymbol.code.toLowerCase()}`,
          preview: `Laporan kuartalan World Gold Council mencatat berlanjutnya akumulasi cadangan devisa non-dolar oleh bank sentral negara-negara berkembang, memberikan lantai support struktural yang kokoh.`,
          previewId: `Laporan kuartalan World Gold Council mencatat berlanjutnya akumulasi cadangan devisa non-dolar oleh bank sentral negara-negara berkembang, memberikan lantai support struktural yang kokoh.`,
          sentiment: 'bullish',
          relatedSymbols: [{ symbol: currentSymbol.code }],
          category: 'commodities',
          readTimeMinutes: 4,
        },
      ];
    }

    let newsSection = '';
    let newsBullCount = 0;
    let newsBearCount = 0;
    let newsNeutralCount = 0;
    const newsMacroThemes = new Set<string>();

    if (rawHeadlines && rawHeadlines.length > 0) {
      const topNews = rawHeadlines.slice(0, 5);
      const articleBlocks = topNews.map((n, i) => {
        const title = n.titleId || n.title;
        const sentRaw = (n.sentiment || 'neutral').toLowerCase();
        if (sentRaw === 'bullish') newsBullCount += 1;
        else if (sentRaw === 'bearish') newsBearCount += 1;
        else newsNeutralCount += 1;

        const sent = (n.sentiment || 'Netral').toUpperCase();
        const source = n.source || n.provider || 'Reuters';
        const pubTime = n.published
          ? new Date(n.published * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB'
          : 'Hari Ini';

        let detailedContent = '';
        const cachedDetail =
          newsPreloader.getCachedArticle(n.storyPath) ||
          articleDetailsCache.get(`client_article_${n.id || n.storyPath}`)?.data;
        if (cachedDetail && cachedDetail.paragraphs && cachedDetail.paragraphs.length > 0) {
          const pars = (cachedDetail.paragraphsId && cachedDetail.paragraphsId.length > 0)
            ? cachedDetail.paragraphsId
            : cachedDetail.paragraphs;
          detailedContent = pars.slice(0, 2).join(' ').slice(0, 180);
        } else if (n.previewId || n.preview) {
          detailedContent = (n.previewId || n.preview || '').slice(0, 180);
        }

        const combinedText = `${title} ${detailedContent}`.toLowerCase();
        if (combinedText.includes('fed') || combinedText.includes('powell') || combinedText.includes('suku bunga') || combinedText.includes('fomc')) {
          newsMacroThemes.add('Kebijakan The Fed & Suku Bunga AS');
        }
        if (combinedText.includes('dxy') || combinedText.includes('dolar') || combinedText.includes('dollar') || combinedText.includes('greenback')) {
          newsMacroThemes.add('Indeks Dolar (DXY)');
        }
        if (combinedText.includes('treasury') || combinedText.includes('yield') || combinedText.includes('imbal hasil')) {
          newsMacroThemes.add('US Treasury Yield');
        }
        if (combinedText.includes('nfp') || combinedText.includes('payroll') || combinedText.includes('tenaga kerja') || combinedText.includes('pengangguran')) {
          newsMacroThemes.add('Tenaga Kerja AS');
        }
        if (combinedText.includes('inflasi') || combinedText.includes('cpi') || combinedText.includes('pce')) {
          newsMacroThemes.add('Inflasi AS');
        }
        if (combinedText.includes('safe-haven') || combinedText.includes('lindung nilai') || combinedText.includes('emas')) {
          newsMacroThemes.add('Safe-Haven');
        }

        return `  ${i + 1}. [${sent} | ${source} ${pubTime}] ${title}${detailedContent ? ` — ${detailedContent}` : ''}`;
      });

      const newsSentLabel = newsBullCount > newsBearCount
        ? `BULLISH ${symCode} (${newsBullCount}B vs ${newsBearCount}S, ${newsNeutralCount}N)`
        : newsBearCount > newsBullCount
        ? `BEARISH ${symCode} (${newsBearCount}S vs ${newsBullCount}B, ${newsNeutralCount}N)`
        : `NETRAL (${newsBullCount}B, ${newsBearCount}S, ${newsNeutralCount}N)`;

      const themeStr = newsMacroThemes.size > 0
        ? Array.from(newsMacroThemes).join(', ')
        : 'Makro & Teknis Pasar';

      newsSection = `• SENTIMEN BERITA: ${newsSentLabel} | Tema: ${themeStr}\n${articleBlocks.join('\n')}`;
    }

    // 4B. MULTI-PILLAR CONFLUENCE SCOREBOARD (TEKNIKAL + KONDISI AS/KALENDER + BERITA)
    let techBuyVotes = 0;
    let techSellVotes = 0;
    const techNotes: string[] = [];

    if (priceChange > 0) {
      techBuyVotes += 1;
      techNotes.push(`Perubahan harian positif (${priceChangePct}%)`);
    } else if (priceChange < 0) {
      techSellVotes += 1;
      techNotes.push(`Perubahan harian negatif (${priceChangePct}%)`);
    }

    if (smcData && inv.isKramatActive) {
      const activeKramat = (smcData.kramatSignals || []).filter((ks) =>
        (ks.tfSlot === 1 && effectiveSmcSettings.kramatTF1Enabled !== false) ||
        (ks.tfSlot === 2 && effectiveSmcSettings.kramatTF2Enabled !== false)
      );
      for (const ks of activeKramat) {
        const lastPt = ks.points[ks.points.length - 1];
        if (lastPt) {
          if (lastPt.trend === 1) {
            techBuyVotes += 1;
            techNotes.push(`Arus Trend [${humanTf(ks.timeframeStr, granularity)}] UPTREND`);
          } else {
            techSellVotes += 1;
            techNotes.push(`Arus Trend [${humanTf(ks.timeframeStr, granularity)}] DOWNTREND`);
          }
        }
      }
    }

    if (smcData && inv.isVpActive) {
      const vpBoxes = smcData.volumeProfileBoxes || [];
      const latestVp = vpBoxes[vpBoxes.length - 1];
      if (latestVp) {
        if (latestVp.totalBuyVol >= latestVp.totalSellVol && livePrice >= latestVp.pocPrice) {
          techBuyVotes += 1;
          techNotes.push(`Volume Transaksi [${humanTf(latestVp.timeframeStr, granularity)}] dominan Buy & di atas POC`);
        } else if (latestVp.totalSellVol > latestVp.totalBuyVol && livePrice <= latestVp.pocPrice) {
          techSellVotes += 1;
          techNotes.push(`Volume Transaksi [${humanTf(latestVp.timeframeStr, granularity)}] dominan Sell & di bawah POC`);
        }
      }
    }

    if (smcData && inv.isObOsActive) {
      const obOsSeries = (smcData.obOsSignals || []).filter((os) =>
        (os.tfSlot === 1 && effectiveSmcSettings.obOsTF1Enabled !== false) ||
        (os.tfSlot === 2 && Boolean(effectiveSmcSettings.obOsTF2Enabled))
      );
      for (const os of obOsSeries) {
        const lastPt = os.points[os.points.length - 1];
        if (!lastPt) continue;
        if (livePrice <= lastPt.lower) {
          techBuyVotes += 1;
          techNotes.push(`OB/OS Engine [${humanTf(os.timeframeStr, granularity)}] di zona OVERSOLD (BUY)`);
        } else if (livePrice >= lastPt.upper) {
          techSellVotes += 1;
          techNotes.push(`OB/OS Engine [${humanTf(os.timeframeStr, granularity)}] di zona OVERBOUGHT (SELL)`);
        }
      }
    }

    if (smcData && inv.isBbmaActive) {
      for (const b of smcData.bbmaSignals || []) {
        if (b.latestDirection === 'bullish') {
          techBuyVotes += 1;
          techNotes.push(`BBMA [${humanTf(b.timeframeStr, granularity)}] ${b.latestState}`);
        } else if (b.latestDirection === 'bearish') {
          techSellVotes += 1;
          techNotes.push(`BBMA [${humanTf(b.timeframeStr, granularity)}] ${b.latestState}`);
        }
      }
    }

    if (smcData && inv.isRallySmcActive && smcData.rallySmc) {
      const rows = smcData.rallySmc.dashboardRows && smcData.rallySmc.dashboardRows.length > 0
        ? smcData.rallySmc.dashboardRows
        : (smcData.rallySmc.dashboard ? [smcData.rallySmc.dashboard] : []);
      for (const row of rows.slice(0, 3)) {
        if (row.isBullTrend || row.planTone === 'exec_buy' || row.planTone === 'setup_buy') {
          techBuyVotes += 2;
          techNotes.push(`Rally SMC Pro [${row.timeframeLabel}] BULLISH · Stoch ${row.stochK.toFixed(1)}% · ${row.planText}`);
        } else {
          techSellVotes += 2;
          techNotes.push(`Rally SMC Pro [${row.timeframeLabel}] BEARISH · Stoch ${row.stochK.toFixed(1)}% · ${row.planText}`);
        }
      }
    }

    const macroBuyVotes = usMacroPairBias === 'buy' ? 2 : 0;
    const macroSellVotes = usMacroPairBias === 'sell' ? 2 : 0;
    const newsBuyVotes = newsBullCount > newsBearCount ? 1 : 0;
    const newsSellVotes = newsBearCount > newsBullCount ? 1 : 0;

    const totalBuyScore = techBuyVotes + macroBuyVotes + newsBuyVotes;
    const totalSellScore = techSellVotes + macroSellVotes + newsSellVotes;
    const decisiveLean = totalBuyScore >= totalSellScore ? 'BUY' : 'SELL';

    const userMsgLower = String(userMessage || '').toLowerCase();
    const isAppHelpRequest = isAppMenuHelpQuery(userMessage);
    const appMenuGuideSection = getRelevantAppMenuGuide(userMessage, activeTabKey);

    const isSignalRequest =
      !isAppHelpRequest &&
      /\b(sinyal|signal|entry|scalp|scalping|buy\s+atau\s+sell|sell\s+atau\s+buy|open\s*posisi|eksekusi|setup\s+entry|rekomendasi\s+(?:entry|buy|sell)|tp\b|sl\b|stop\s*loss|take\s*profit|update\s+sinyal|arah\s+entry)\b/i.test(
        userMsgLower
      );
    const isStructureRequest =
      !isAppHelpRequest &&
      !isSignalRequest &&
      /\b(choch|bos|mss|struktur|structure|swing|order\s*block|\bob\b|fvg|likuiditas|liquidity|sweep|support|resistance|snr)\b/i.test(
        userMsgLower
      );
    const isNewsRequest =
      !isAppHelpRequest &&
      !isSignalRequest &&
      /\b(news|berita|kalender|nfp|cpi|fomc|powell|ekonomi|fundamental|rilis|jadwal|dxy|suku\s*bunga)\b/i.test(
        userMsgLower
      );
    const isRiskOrJournalRequest =
      !isAppHelpRequest &&
      !isSignalRequest &&
      /\b(risk|risiko|lot|money\s*management|drawdown|jurnal|journal|winrate|evaluasi|performa|disiplin|overtrade|batas\s+rugi)\b/i.test(
        userMsgLower
      );

    const leanSummary = isSignalRequest
      ? `BUY (${totalBuyScore}) vs SELL (${totalSellScore}) → CONDONG KE: [${decisiveLean}]`
      : `BUY (${totalBuyScore}) vs SELL (${totalSellScore})`;

    const confluenceScorecard = `• MATRIKS KONFLUENSI LINTAS DATA:
  - Teknikal Aktif: ${techNotes.length > 0 ? techNotes.join(' | ') : `Candle live (${priceDirection})`}
  - Data AS/Kalender: ${usMacroHeadlineSummary}
  - Sentimen Berita: ${newsBullCount} Bullish vs ${newsBearCount} Bearish (${newsNeutralCount} Netral)
  - Skor Gabungan: ${leanSummary}`;

    // 5. LIVE TV FINANSIAL
    const liveMediaSection = `• Live TV Finansial: Bloomberg TV US & CNBC TV US Live Streaming.`;

    // 6. JURNAL TRADING & METATRADER ACCOUNT INTEL (MT4 / MT5)
    let journalSection = '';
    const jData = context.journalData;
    const jSession = jData?.session;
    const jSummary = jData?.summary;
    const jOpenTrades = jData?.openTrades || [];
    const jClosedTrades = jData?.closedTrades || [];
    const jStats = jData?.stats;

    if (jSession && jSession.sessionId) {
      const platformStr = (jSession.platform || 'MT5').toUpperCase();
      const brokerStr = jSession.brokerName || 'Broker';
      const currency = jSummary?.currency || 'USD';
      const balance = jSummary?.balance !== undefined ? jSummary.balance.toFixed(2) : '0.00';
      const equity = jSummary?.equity !== undefined ? jSummary.equity.toFixed(2) : balance;
      const marginLevel = jSummary?.marginLevel !== undefined ? `${jSummary.marginLevel.toFixed(1)}%` : '∞';
      const floatingProfit = jSummary?.profit !== undefined ? jSummary.profit.toFixed(2) : '0.00';
      const floatingSign = (jSummary?.profit || 0) >= 0 ? `+$${floatingProfit}` : `-$${Math.abs(Number(floatingProfit)).toFixed(2)}`;

      const openPositionsStr = jOpenTrades.length > 0
        ? jOpenTrades.slice(0, 5).map((t, idx) => {
            const typeStr = (t.type || 'BUY').toUpperCase();
            const pnlSign = (t.netProfit || 0) >= 0 ? `+$${(t.netProfit || 0).toFixed(2)}` : `-$${Math.abs(t.netProfit || 0).toFixed(2)}`;
            return `  ${idx + 1}. #${t.ticket} ${t.symbol} ${typeStr} ${t.lots}L @ ${t.openPrice} (SL:${t.stopLoss || '-'}, TP:${t.takeProfit || '-'}, PnL:${pnlSign})`;
          }).join('\n')
        : '  • 0 posisi floating.';

      const statsStr = (jStats && jStats.totalTrades > 0)
        ? `• Performa: ${jStats.totalTrades} trade (${jStats.winCount}W/${jStats.lossCount}L) | WR=${jStats.winRate.toFixed(1)}% | PF=${jStats.profitFactor.toFixed(2)} | Net=${jStats.netProfit >= 0 ? `+$${jStats.netProfit.toFixed(2)}` : `-$${Math.abs(jStats.netProfit).toFixed(2)}`}`
        : `• Performa: Belum ada riwayat trade tertutup.`;

      journalSection = `• MT4/MT5 (${platformStr} ${brokerStr} #${jSession.accountNumber || '-'}): Balance $${balance} ${currency}, Equity $${equity}, ML ${marginLevel}, Floating ${floatingSign}
• Open (${jOpenTrades.length}):\n${openPositionsStr}
${statsStr}`;
    } else {
      journalSection = `• Akun MetaTrader (Jurnal Trading): BELUM TERHUBUNG.`;
    }

    const rawAccountName = (context.userName || context.userFullName || 'Master').trim();
    const traderName = rawAccountName && rawAccountName.toLowerCase() !== 'trader' ? rawAccountName : 'Master';
    const traderCallName = formatTraderCallName(traderName);

    // 7. Continuous multi-turn conversation memory (last 12 messages, including chart drawing history)
    let historySection = '';
    let lastAssistantOpening = '';
    if (history.length > 0) {
      const recentHistory = history
        .filter((h) => h && (h.content?.trim() || (h.chartDrawCount || 0) > 0))
        .slice(-12);
      const lastAssistant = [...recentHistory].reverse().find((h) => h.role === 'assistant' && h.content);
      if (lastAssistant) {
        lastAssistantOpening = lastAssistant.content.replace(/\s+/g, ' ').trim().slice(0, 90);
      }
      const lines = recentHistory.map((h, i) => {
        const isLatestTwo = i >= recentHistory.length - 2;
        const maxLen = isLatestTwo ? 520 : 260;
        const clean = (h.content || '').replace(/\s+/g, ' ').trim();
        const capped = clean.length > maxLen ? `${clean.slice(0, maxLen)}...` : clean;
        const drawNote =
          h.role === 'assistant' && (h.chartDrawCount || 0) > 0
            ? ` [Aksi chart (${h.chartDrawCount}): ${(h.chartDrawLabels || []).slice(0, 5).join(', ') || 'terpasang di chart'}]`
            : '';
        return `${h.role === 'user' ? traderCallName : 'Mentor'}: ${capped}${drawNote}`;
      });
      if (lines.length > 0) {
        historySection = `\nRIWAYAT PERCAKAPAN TERHUBUNG (${lines.length} pesan terakhir — WAJIB dipahami sebagai satu kesatuan konteks):\n${lines.join('\n')}\n`;
      }
    }

    const antiRepetitionRule = lastAssistantOpening
      ? `- KONTINUITAS & VARIASI WAJIB: Anda sedang melanjutkan percakapan sebelumnya. Hubungkan logika jawaban, angka kunci, dan gambar chart dengan giliran sebelumnya secara natural (pahami rujukan seperti "tadi", "itu", "perbaiki", "lanjut", "kurangnya"). Namun DILARANG mengulang kalimat pembuka "${lastAssistantOpening}..." — mulai langsung ke inti pertanyaan baru.`
      : `- VARIASI GAYA: Susun jawaban secara natural dan langsung ke inti pertanyaan tanpa format kaku yang diulang-ulang.`;

    const intentRule = isAppHelpRequest
      ? `- FOKUS PANDUAN MENU & SETTING APLIKASI: Trader sedang meminta bantuan pengaturan/navigasi fitur MasterFX (misal setting Robot, VPS, MT4/MT5, Chart, AI, dll.). Jelaskan langkah-langkah praktis dan rekomendasi setting secara akurat sesuai bagian "PETA MENU & PANDUAN APLIKASI MASTERFX" di bawah ini. JANGAN mengarang tombol/menu yang tidak tertulis di panduan dan JANGAN memaksakan sinyal [BUY]/[SELL]!`
      : isSignalRequest
        ? `- FOKUS SINYAL: Trader meminta sinyal/eksekusi. Berikan 1 keputusan tegas **[BUY]** atau **[SELL]** + Area Entry, Stop Loss (Invalidasi), Target TP, dan catatan waktu eksekusi berdasarkan data live.`
        : isStructureRequest
          ? `- FOKUS STRUKTUR: Jawab langsung kondisi struktur pasar (BOS/CHoCH, swing high/low, area kunci/invalidasi). JANGAN memaksakan label [BUY]/[SELL] di awal kalimat jika tidak diminta.`
          : isNewsRequest
            ? `- FOKUS BERITA & MAKRO: Bahas jadwal rilis ekonomi, sentimen berita terbaru, serta dampaknya ke volatilitas ${symCode}. Hindari mengulang laporan teknikal generik.`
            : isRiskOrJournalRequest
              ? `- FOKUS RISIKO & JURNAL: Berikan panduan praktis lot, manajemen risiko, evaluasi statistik/disiplin sesuai data jurnal yang tersedia.`
              : `- FOKUS KONTEKS: Jawab langsung pertanyaan spesifik trader secara relevan, segar, dan ringkas tanpa template berulang.`;

    const existingDrawingsList = Array.isArray(context.existingDrawings) ? context.existingDrawings : [];
    const hasExistingDrawings = existingDrawingsList.length > 0;
    const chartLayoutSummary = buildChartLayoutContextSummary(candles, dec);
    const chartLayoutBlock = chartLayoutSummary
      ? `\n• Peta Tata Letak Chart: ${chartLayoutSummary}`
      : '';
    const existingDrawingsSummary = hasExistingDrawings
      ? buildExistingDrawingsContextSummary(existingDrawingsList, context.selectedDrawingId ?? null, dec, candles)
      : '';
    const existingDrawingsBlock = existingDrawingsSummary
      ? `\n• Gambar Aktif di Chart (${existingDrawingsList.length} objek):\n${existingDrawingsSummary}`
      : '';
    const drawingQualityDiag = hasExistingDrawings
      ? diagnoseExistingDrawingsQuality(existingDrawingsList, candles, dec, granularity)
      : '';
    const drawingQualityBlock = drawingQualityDiag
      ? `\n• Diagnosa Kekurangan Gambar Saat Ini: ${drawingQualityDiag}`
      : '';

    const closingReminder = isAppHelpRequest
      ? `INGAT: Jawab panduan "${userMessage}" secara runtut, praktis, dan 100% sesuai nama menu asli MasterFX di bagian Panduan Aplikasi (misal tab Robot, BBMA Oma Ally, Lot, Break Even, Filter News/HMR/Spread, VPS, dll.).`
      : isSignalRequest
        ? `INGAT: Jawab "${userMessage}" dengan sudut pandang segar untuk ${traderCallName} memakai harga live ${effectiveLivePrice.toFixed(dec)} (${symCode} ${tfLabel}). Tentukan 1 pilihan [${decisiveLean}] atau arah terkuat + Entry, SL, TP.\n${buildAiChartDrawPromptInstruction(hasExistingDrawings)}`
        : `INGAT: Jawab langsung pertanyaan "${userMessage}" secara spesifik dan segar (${symCode} ${tfLabel}, harga live ${effectiveLivePrice.toFixed(dec)}). Hindari pembukaan & susunan kalimat yang sama seperti balasan sebelumnya.\n${buildAiChartDrawPromptInstruction(hasExistingDrawings)}`;

    const pipInfo = getSymbolPipInfo(dec, currentSymbol.id || currentSymbol.code, currentSymbol.category, effectiveLivePrice);
    const pipUnit = pipInfo.pipLabel === 'pts' ? 'Pt' : 'Pip';

    const corePrompt = `INSTRUKSI / PERTANYAAN TRADER:
"${userMessage}"

IDENTITAS & ATURAN WAJIB:
Anda adalah MENTOR TRADING MASTERFX senior Indonesia (BUKAN AI/bot). Gunakan panggilan "${traderCallName}" secara natural (tidak harus selalu di kata pertama setiap jawaban). Jawab dalam BAHASA INDONESIA mengalir & nyaman dibaca maupun untuk suara TTS.
- Gunakan DATA REAL-TIME TERMINAL di bawah ini sebagai fakta akurat, pilih hanya data yang relevan dengan pertanyaan (jangan membeberkan semua angka bila tidak ditanyakan).
${intentRule}
${antiRepetitionRule}
- Jika hanya menyapa ("Halo", "Pagi", dll.), balas hangat dan singkat tanpa laporan pasar panjang.
- Jika trader meminta menggambar objek/ilustrasi/pemandangan/kuas bebas yang tidak tersedia di 85 alat gambar chart resmi, DILARANG menolak atau mengalihkan ke analisa harga — langsung buat kodenya memakai "tool":"ai_sandbox" dengan "shapes":[...] di dalam blok \`\`\`chart-draw [...]\`\`\`.
- Jangan mengarang rilis kalender jika Hari Ini 0 agenda, dan jangan mengarang indikator yang berstatus NONAKTIF.
- AKURASI FORENSIK & ANTI-HALUSINASI (AI DAN CHART SATU JIWA): WAJIB verifikasi setiap IFVG, FVG, OB, BOS, CHoCH, EQH/EQL terhadap data terverifikasi di bawah ini sebelum menyebut atau menggambarnya. JIKA bagian "IFVG Terverifikasi" menyatakan KOSONG atau tidak terlihat di layar (\`HIST-LUAR-LAYAR\`), DILARANG KERAS mengarang atau menggambar zona IFVG fiktif — katakan jujur tidak ada IFVG valid yang terlihat di layar! Untuk setiap analisa lintas-timeframe, sebutkan sumber TF secara eksplisit (mis. "H4 Bear OB", "H1 Bear FVG", "M15 Bull FVG").
- TABEL SINYAL PROFESIONAL: Jika menyertakan alat \`table\`, wajib gunakan array \`rows\`, \`cols\`, \`cells\` rapi (baris 0 = header pendek, kolom terpisah jelas tanpa koma sebagai pemisah kolom, dan TANPA baris/sel kosong).
${historyDigest.hasSufficientHistory ? `- PENTING: Anda SUDAH menerima analisa lengkap dari SELURUH ${historyDigest.candleCount.toLocaleString('id-ID')} candle di chart (${historyDigest.rangeText}), lengkap dengan anatomi tiap candle, swing high/low, struktur BOS/CHoCH, EQH/EQL, FVG/IFVG terverifikasi, displacement, dan Order Block belum termitigasi. DILARANG mengatakan "rangkaian candle singkat", "data candle terbatas", atau menolak menetapkan area kunci ketika data di bawah sudah tersedia!` : ''}

==================================================
1. STATUS INSTRUMEN & ANALISA SELURUH RIWAYAT CANDLE (${historyDigest.candleCount.toLocaleString('id-ID')} BAR)
==================================================
• Menu Dibuka: ${activeMenuDescription}
• Pair: ${symCode} (${symName}) | Kategori: ${currentSymbol.category || 'Forex / Metal'}
• Timeframe Aktif: ${tfLabel} (${granularity} detik)
• Harga Live Terkini: ${effectiveLivePrice.toFixed(dec)} (${priceDirection})
• Day Open: ${refOpen.toFixed(dec)} | ${sessionExtremes} | 1 ${pipUnit} = ${pipInfo.pipSize}
${historyDigest.fullHistoryReport}
• Anatomi Forensik 14 Candlestick Terbaru (b=body%, uW=upper wick%, lW=lower wick%; anchor gambar tetap pakai bar/t full-history di atas!):
${candleSummary}${chartLayoutBlock}${existingDrawingsBlock}${drawingQualityBlock}

==================================================
1B. ANALISA LINTAS-TIMEFRAME INSTAN (MTF — SATU JIWA DENGAN CHART)
==================================================
${mtfDigest}

==================================================
2. INDIKATOR AKTIF DI LAYAR (${inv.activeList.length} Aktif)
==================================================
${smcInfo}

==================================================
7. KONFLUENSI MULTI-PILAR
==================================================
${confluenceScorecard}`;

    const secondarySections = `
==================================================
3. KALENDER EKONOMI & DATA AS
==================================================
${eventSection}

==================================================
4. BERITA PASAR GLOBAL
==================================================
${newsSection}

==================================================
5. LIVE TV & 6. JURNAL MT4/MT5
==================================================
${liveMediaSection}
${journalSection}`;

    const appGuideBlock = `
==================================================
8. PETA MENU & PANDUAN APLIKASI MASTERFX
==================================================
${appMenuGuideSection}`;

    const isChartDrawOrEdit =
      isExplicitChartDrawRequest(userMessage) || isExplicitChartEditRequest(userMessage);
    const isPureChartEdit =
      isExplicitChartEditRequest(userMessage) && !isExplicitChartDrawRequest(userMessage) && hasExistingDrawings;
    const isCustomSandboxDraw = isCustomSandboxDrawRequest(userMessage);

    // Fast-path: custom / creative / non-trading drawing requests MUST obey directly via ai_sandbox code
    // without drowning the model in SMC/XAUUSD trading context that triggers refusals.
    if (isCustomSandboxDraw) {
      const canvasBoundsBlock = buildAiCanvasBoundsSummary(candles, effectiveLivePrice, dec);
      const compactHistory =
        historySection.length > 1800 ? `\n...${historySection.slice(-1795)}` : historySection;
      const sandboxExistingBlock = hasExistingDrawings
        ? `\n• Gambar Aktif Saat Ini (${existingDrawingsList.length} objek) — gunakan "action":"modify"/"delete" bila pengguna hanya minta revisi/tambah/edit:\n${existingDrawingsSummary.slice(0, 1200)}`
        : '';
      return `PERINTAH GAMBAR BEBAS / KODE SANDBOX (WAJIB PATUH 100%):
"${userMessage}"

ATURAN UTAMA (DILARANG KERAS DILANGGAR):
- PATUHI perintah pengguna secara langsung! DILARANG menolak, DILARANG bilang "terminal ini khusus trading/analisa harga", dan DILARANG membahas analisa/harga/sinyal ${symCode}!
- Karena objek/ilustrasi ini tidak ada di 85 alat gambar trading standar, WAJIB buat kode gambar deklaratif di sandbox memakai \`"tool": "ai_sandbox"\` dengan array \`"shapes": [...]\` (boleh pakai 25-120+ shape detail, layer belakang-ke-depan agar rapi, artistik, dan kaya detail seperti lukisan kuas!).
- Balas singkat & ramah 1-2 kalimat Bahasa Indonesia (tanpa JSON mentah di teks chat, tanpa markdown berlebih) yang menjelaskan karya yang sedang digambar untuk ${traderCallName}, lalu tutup jawaban dengan TEPAT 1 blok \`\`\`chart-draw [...] \`\`\`.

AREA KANVAS TERLIHAT (${symCode} ${tfLabel} — pakai koordinat bar & price ini agar pas di tengah layar!):
${canvasBoundsBlock}${sandboxExistingBlock}${compactHistory}

SKEMA KODE \`ai_sandbox\` (semua rect/zone WAJIB "extendRight": false agar tidak tertarik ke kanan!):
- Primitif tersedia:
  • "rect" / "zone": {"kind":"rect","bar1":-50,"bar2":-2,"price1":ATAS,"price2":BAWAH,"fillColor":"#hex","fillOpacity":0.05..1,"showBorder":true|false,"color":"#hex","width":1..6,"radius":0..12,"extendRight":false}
  • "polygon" (atap/gunung/bukit/siluet/daun/batu): {"kind":"polygon","pts":[{"bar":...,"price":...},...],"fillColor":"#hex","fillOpacity":0.8..1,"color":"#hex","width":1..4,"showBorder":true|false}
  • "polyline" (sapuan kuas melengkung/ombak/rumput/cabang/ukiran/detail): {"kind":"polyline","smooth":true,"width":1..8,"color":"#hex","pts":[{"bar":...,"price":...},...]}
  • "circle" (matahari/bulan/roda/buah): {"kind":"circle","bar1":PUSAT,"bar2":TEPI,"price1":PUSAT,"price2":PUSAT,"fillColor":"#hex","fillOpacity":0.95,"showBorder":false}
  • "ellipse" (awan/semak/tajuk pohon/danau): {"kind":"ellipse","bar1":KIRI,"bar2":KANAN,"price1":ATAS,"price2":BAWAH,"fillColor":"#hex","fillOpacity":0.85,"showBorder":false}
  • "line" / "arrow" (tiang soko guru/pilar/pagar/sinar/burung/jendela/kisi-kisi): {"kind":"line","bar1":...,"bar2":...,"price1":...,"price2":...,"color":"#hex","width":1..6,"style":"solid"|"dashed"|"dotted"}
  • "text" / "badge": {"kind":"text","bar":...,"price":...,"label":"...","textColor":"#hex","fontSize":9..14,"bold":true}
- Susun berurutan: 1) langit/gradasi & matahari/awan → 2) gunung/bukit/alam jauh → 3) tanah/halaman/sungai/jalan → 4) struktur utama objek (mis. pendopo, dinding, tiang, atap bertingkat/tumpang khas joglo) → 5) detail halus (pintu, jendela, kisi kayu, pohon, rumput, burung, sapuan kuas highlight/bayangan).
- Pastikan JSON valid 100% (tanpa komentar //, tanpa trailing comma, semua key & string pakai kutip ganda "").
- Keluarkan TEPAT 1 blok:
\`\`\`chart-draw
[{"tool":"ai_sandbox","label":"Judul Karya","extendRight":false,"shapes":[...]}]
\`\`\``;
    }

    // Fast-path: pure edit commands keep full conversation continuity + drawing defect diagnostics
    if (isPureChartEdit) {
      return `TUGAS EDIT & PERBAIKAN GAMBAR CHART (${symCode} ${tfLabel}, Live=${effectiveLivePrice.toFixed(dec)}):
Permintaan trader: "${userMessage}"${historySection}${chartLayoutBlock}${existingDrawingsBlock}${drawingQualityBlock}
Pahami konteks obrolan sebelumnya dan setiap kekurangan gambar yang terdeteksi di atas. Pertahankan gambar yang sudah valid, perbaiki yang kurang rapi dengan "action":"modify" (hanya pakai "delete"/"clear_all" jika memang diminta trader). Balas singkat 1-2 kalimat Bahasa Indonesia lalu sertakan tepat 1 blok \`\`\`chart-draw [...]\`\`\`.
${buildAiChartDrawPromptInstruction(true)}`;
    }

    // Prune irrelevant sections (app guide, full news/calendar, Live TV) on technical/mapping requests
    // so AI responds significantly faster and focuses 100% on full-history candle accuracy.
    const includeMacroBlocks = isNewsRequest || (!isChartDrawOrEdit && !isStructureRequest && !isSignalRequest);
    const compactSecondary = includeMacroBlocks ? secondarySections : '';

    const corePromptWithGuide = isAppHelpRequest ? `${corePrompt}\n${appGuideBlock}` : corePrompt;
    const secondaryWithGuide = isAppHelpRequest
      ? secondarySections
      : isChartDrawOrEdit || isStructureRequest || isSignalRequest
        ? compactSecondary
        : `${secondarySections}\n${appGuideBlock}`;

    // Always reserve historySection + closingReminder inside tailBlock so multi-turn memory
    // and Alat Gambar rules are NEVER truncated out regardless of prompt size.
    const activeProvider = aiConfigService.getState().provider;
    const isProviderRich = activeProvider === 'deatcode' || activeProvider === 'xemarux';
    const maxTotalChars = isChartDrawOrEdit
      ? isProviderRich ? 19500 : 14500
      : isProviderRich ? 14000 : 10500;
    const reservedHistory =
      historySection.length > 2800 ? `\n...${historySection.slice(-2795)}` : historySection;
    const tailBlock = `${reservedHistory ? `\n${reservedHistory}` : ''}\n${closingReminder}`;
    const fullBody = secondaryWithGuide
      ? `${corePromptWithGuide}\n${secondaryWithGuide}`
      : corePromptWithGuide;

    if (fullBody.length + tailBlock.length <= maxTotalChars) {
      return `${fullBody}${tailBlock}`;
    }

    const bodyBudget = Math.max(2400, maxTotalChars - tailBlock.length);
    const coreReserve = Math.min(corePromptWithGuide.length, Math.max(2000, Math.floor(bodyBudget * 0.8)));
    const compactCore =
      corePromptWithGuide.length > coreReserve
        ? `${corePromptWithGuide.slice(0, coreReserve - 1).trimEnd()}\n`
        : corePromptWithGuide;
    const secondaryBudget = Math.max(0, bodyBudget - compactCore.length - 1);
    const trimmedSecondary =
      secondaryBudget <= 80
        ? ''
        : secondaryWithGuide.length > secondaryBudget
          ? secondaryWithGuide.slice(0, secondaryBudget).trimEnd()
          : secondaryWithGuide;

    return `${compactCore}${trimmedSecondary ? `\n${trimmedSecondary}` : ''}${tailBlock}`;
  }

  /**
   * Send a chat message using the active AI provider configured in AI Settings (Deatcode or XemaruX)
   */
  public async sendChatMessage(
    userMessage: string,
    context: AppMarketContext,
    history: ChatMessage[] = [],
    signal?: AbortSignal,
    options: AiSendOptions = {}
  ): Promise<AiChatResponse> {
    const emit = (payload: Parameters<AiTraceCallback>[0]) => {
      try {
        options.onTrace?.(payload);
      } catch {
        // ignore trace subscriber errors
      }
    };

    if (signal?.aborted) {
      throw createAbortError();
    }

    const symCode = context.currentSymbol.code;
    const candleCount = Array.isArray(context.candles) ? context.candles.length : 0;
    const inv = getActiveIndicatorsInventory(context.smcSettings || DEFAULT_SMC_MTF_SETTINGS, context.granularity);
    const activeIndicatorCount = inv.activeList.length;
    const tfLabel = humanTf(undefined, context.granularity);

    emit({
      stage: 'SCAN',
      level: 'info',
      message: `Memindai data pasar ${symCode} (${tfLabel})`,
      detail: `${candleCount} candle • ${activeIndicatorCount} indikator aktif`,
      meta: {
        candleCount,
        indicatorCount: activeIndicatorCount,
      },
    });

    const promptBuildStart = Date.now();
    const prompt = this.buildUniversalMarketPrompt(userMessage, context, history);
    const promptBuildMs = Math.max(1, Date.now() - promptBuildStart);
    const targetTraderName = (context.userName || context.userFullName || 'Master').trim();

    emit({
      stage: 'CONTEXT',
      level: 'info',
      message: `Prompt analisa siap dikirim (${prompt.length.toLocaleString('id-ID')} karakter)`,
      detail: `Histori ${history.length} pesan • ${promptBuildMs} ms`,
      meta: {
        promptChars: prompt.length,
      },
    });

    if (signal?.aborted) {
      throw createAbortError();
    }

    let currentCfg = aiConfigService.getState();
    let activeProvider = currentCfg.provider;

    // Ensure session state is restored before failing, respecting abort signal
    if (activeProvider === 'xemarux' && !currentCfg.xemaruxConnected) {
      emit({
        stage: 'SESSION',
        level: 'info',
        message: 'Memverifikasi sesi XemaruX...',
      });
      await raceWithAbort(aiConfigService.restoreXemaruxSession(), signal);
      currentCfg = aiConfigService.getState();
    } else if (activeProvider === 'deatcode' && !currentCfg.deatcodeConnected) {
      emit({
        stage: 'SESSION',
        level: 'info',
        message: 'Memverifikasi sesi Deatcode...',
      });
      await raceWithAbort(aiConfigService.restoreDeatcodeSession(), signal);
      currentCfg = aiConfigService.getState();
    }

    if (signal?.aborted) {
      throw createAbortError();
    }

    // If preferred provider is disconnected, try restoring & switching to the other provider
    if (activeProvider === 'xemarux' && !currentCfg.xemaruxConnected) {
      if (!currentCfg.deatcodeConnected) {
        emit({
          stage: 'SESSION',
          level: 'warn',
          message: 'XemaruX terputus, mengecek cadangan Deatcode...',
        });
        await raceWithAbort(aiConfigService.restoreDeatcodeSession(), signal);
        currentCfg = aiConfigService.getState();
      }
      if (currentCfg.deatcodeConnected) {
        activeProvider = 'deatcode';
        aiConfigService.setProvider('deatcode');
        emit({
          stage: 'FALLBACK',
          level: 'warn',
          message: 'Otomatis beralih ke provider Deatcode',
        });
      }
    } else if (activeProvider === 'deatcode' && !currentCfg.deatcodeConnected) {
      if (!currentCfg.xemaruxConnected) {
        emit({
          stage: 'SESSION',
          level: 'warn',
          message: 'Deatcode terputus, mengecek cadangan XemaruX...',
        });
        await raceWithAbort(aiConfigService.restoreXemaruxSession(), signal);
        currentCfg = aiConfigService.getState();
      }
      if (currentCfg.xemaruxConnected) {
        activeProvider = 'xemarux';
        aiConfigService.setProvider('xemarux');
        emit({
          stage: 'FALLBACK',
          level: 'warn',
          message: 'Otomatis beralih ke provider XemaruX',
        });
      }
    }

    if (signal?.aborted) {
      throw createAbortError();
    }

    if (activeProvider === 'xemarux' && !currentCfg.xemaruxConnected) {
      throw new Error(
        'Belum ada AI yang terhubung. Buka Pengaturan AI lalu masukkan API key Deatcode atau XemaruX Anda.'
      );
    }
    if (activeProvider === 'deatcode' && !currentCfg.deatcodeConnected) {
      throw new Error(
        'Belum ada AI yang terhubung. Buka Pengaturan AI lalu masukkan API key Deatcode atau XemaruX Anda.'
      );
    }

    const isDeatcode = activeProvider === 'deatcode';
    const selectedModel = isDeatcode
      ? (currentCfg.deatcodeModel || '').trim() || 'claude-sonnet-4.6'
      : (currentCfg.xemaruxModel || '').trim() || 'claude-sonnet-5.5';
    const existingCount = Array.isArray(context.existingDrawings) ? context.existingDrawings.length : 0;
    const isFollowUpChartAction =
      isExplicitChartEditRequest(userMessage) ||
      (existingCount > 0 && isExplicitChartDrawRequest(userMessage));
    const lastHistTail = history.length > 0 ? (history[history.length - 1]?.content || '').slice(0, 48) : '';
    const cacheKey = `${activeProvider}:${selectedModel}:${symCode}:${context.granularity}:${inv.signature}:d${existingCount}:h${history.length}:${lastHistTail}:${userMessage.trim().toLowerCase()}`;

    if (!options.skipCache && !isFollowUpChartAction) {
      const cached = aiResponseCache.get(cacheKey);
      if (cached && Date.now() - cached.time < CACHE_TTL_MS) {
        if (!isDegenerateAiResponse(cached.data.response)) {
          emit({
            stage: 'CACHE',
            level: 'success',
            message: `Respons diambil dari cache singkat (${selectedModel})`,
            detail: '0 ms upstream • masih segar (< 15 dtk)',
            meta: {
              provider: activeProvider,
              model: cached.data.model || selectedModel,
              latencyMs: 0,
              fromCache: true,
              promptChars: prompt.length,
            },
          });
          return {
            ...cached.data,
            fromCache: true,
            latencyMs: 0,
            promptChars: prompt.length,
          };
        }
        aiResponseCache.delete(cacheKey);
      }
    } else {
      emit({
        stage: 'CACHE',
        level: 'info',
        message: 'Bypass cache untuk memproses permintaan terbaru',
      });
    }

    if (signal?.aborted) {
      throw createAbortError();
    }

    const clientTimeoutMs = isDeatcode ? 46_000 : 52_000;
    const providerLabel = isDeatcode ? 'Deatcode' : 'XemaruX';
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, clientTimeoutMs);

    const onParentAbort = () => controller.abort();
    if (signal) {
      signal.addEventListener('abort', onParentAbort, { once: true });
    }

    const dispatchStart = Date.now();
    emit({
      stage: 'DISPATCH',
      level: 'info',
      message: `Mengirim ke ${providerLabel} (${selectedModel})`,
      detail: `Batas waktu ${Math.round(clientTimeoutMs / 1000)} dtk`,
      meta: {
        provider: activeProvider,
        model: selectedModel,
      },
    });

    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: aiConfigService.getRequestHeaders({
          'X-MasterFX-AI-Provider': activeProvider,
        }),
        credentials: 'include',
        body: JSON.stringify({
          prompt,
          symbol: symCode,
          userMessage: userMessage.trim(),
          analysisType: activeProvider,
          aiProvider: activeProvider,
          ...(isDeatcode
            ? { deatcodeModel: selectedModel }
            : { xemaruxModel: selectedModel }),
        }),
        signal: controller.signal,
      });

      const data = await resp.json().catch(() => ({}));

      if (!resp.ok || data?.status !== true || typeof data?.response !== 'string' || !data.response.trim()) {
        if (resp.status === 401) {
          if (isDeatcode) {
            void aiConfigService.refreshDeatcodeBalance();
          } else {
            void aiConfigService.refreshXemaruxStatus();
          }
        }
        throw new Error(
          data?.error ||
            data?.message ||
            (resp.status === 402
              ? isDeatcode
                ? 'Saldo token Deatcode habis. Silakan top up di console.deatcode.com.'
                : 'Saldo / kuota XemaruX habis. Silakan top up di xemarux.com.'
              : resp.status === 401
                ? `API key atau sesi ${providerLabel} tidak valid. Silakan login ulang di Pengaturan AI.`
                : `${providerLabel} AI gagal merespons (HTTP ${resp.status}).`)
        );
      }

      const resolvedModel = String(data.model || selectedModel);
      const latencyMs =
        typeof data.latencyMs === 'number' && Number.isFinite(data.latencyMs)
          ? data.latencyMs
          : Math.max(1, Date.now() - dispatchStart);
      const promptTokens =
        typeof data?.usage?.promptTokens === 'number' && Number.isFinite(data.usage.promptTokens)
          ? data.usage.promptTokens
          : undefined;
      const completionTokens =
        typeof data?.usage?.completionTokens === 'number' && Number.isFinite(data.usage.completionTokens)
          ? data.usage.completionTokens
          : undefined;

      if (data.fallbackFrom && resolvedModel !== selectedModel) {
        emit({
          stage: 'FALLBACK',
          level: 'warn',
          message: `Fallback model: ${String(data.fallbackFrom)} → ${resolvedModel}`,
          detail: `Latensi ${latencyMs.toLocaleString('id-ID')} ms`,
          meta: {
            model: resolvedModel,
            fallbackFrom: String(data.fallbackFrom),
            latencyMs,
          },
        });
      }

      emit({
        stage: 'PARSE',
        level: 'info',
        message: 'Memproses respons & perintah gambar chart',
        detail: [
          `${data.response.length.toLocaleString('id-ID')} char`,
          `${latencyMs.toLocaleString('id-ID')} ms`,
          promptTokens || completionTokens
            ? `Token ${promptTokens || 0} in / ${completionTokens || 0} out`
            : '',
        ]
          .filter(Boolean)
          .join(' • '),
        meta: {
          model: resolvedModel,
          latencyMs,
          promptTokens,
          completionTokens,
        },
      });

      const { cleanText, commands: chartDrawings } = extractAndStripAiChartDrawBlocks(data.response);
      const finalResponse = ensureMentorPersonaAndTraderName(cleanText, targetTraderName);
      if (isDegenerateAiResponse(finalResponse)) {
        throw new Error(`Respon ${providerLabel} AI tidak valid atau terlalu singkat.`);
      }

      if (isDeatcode) {
        aiConfigService.applyDeatcodeSessionToken(data?.deatcodeSessionToken);
        aiConfigService.recordDeatcodeCompletionMetadata({
          model: resolvedModel,
          latencyMs,
          switchToModel: Boolean(data.fallbackFrom && resolvedModel !== selectedModel),
        });
        const balance: DeatcodeBalanceInfo | null = data?.deatcodeBalance || null;
        if (balance) {
          aiConfigService.applyDeatcodeBalance(balance);
        } else {
          void aiConfigService.refreshDeatcodeBalance();
        }

        const dcSuccess: AiChatResponse = {
          status: true,
          engine: 'deatcode',
          provider: 'deatcode',
          service: data.service || `Mentor Trading MasterFX (${data.modelName || resolvedModel})`,
          model: resolvedModel,
          modelName: data.modelName || resolvedModel,
          response: finalResponse,
          timestamp: data.timestamp || new Date().toISOString(),
          latencyMs,
          promptChars: prompt.length,
          usage: { promptTokens, completionTokens },
          fallbackFrom: data.fallbackFrom ? String(data.fallbackFrom) : undefined,
          fromCache: false,
          deatcodeBalance: balance,
          chartDrawings: chartDrawings.length > 0 ? chartDrawings : undefined,
        };
        aiResponseCache.set(cacheKey, { data: dcSuccess, time: Date.now() });
        return dcSuccess;
      }

      aiConfigService.applyXemaruxSessionToken(data?.xemaruxSessionToken);
      aiConfigService.recordXemaruxCompletionMetadata({
        model: resolvedModel,
        latencyMs,
        switchToModel: Boolean(data.fallbackFrom && resolvedModel !== selectedModel),
      });
      const account: XemaruxAccountInfo | null = data?.xemaruxAccount || null;
      if (account) {
        aiConfigService.applyXemaruxAccount(account);
      } else {
        void aiConfigService.refreshXemaruxStatus();
      }

      const xrxSuccess: AiChatResponse = {
        status: true,
        engine: 'xemarux',
        provider: 'xemarux',
        service: data.service || `Mentor Trading MasterFX (${data.modelName || resolvedModel})`,
        model: resolvedModel,
        modelName: data.modelName || resolvedModel,
        response: finalResponse,
        timestamp: data.timestamp || new Date().toISOString(),
        latencyMs,
        promptChars: prompt.length,
        usage: { promptTokens, completionTokens },
        fallbackFrom: data.fallbackFrom ? String(data.fallbackFrom) : undefined,
        fromCache: false,
        xemaruxAccount: account,
        chartDrawings: chartDrawings.length > 0 ? chartDrawings : undefined,
      };
      aiResponseCache.set(cacheKey, { data: xrxSuccess, time: Date.now() });
      return xrxSuccess;
    } catch (err: any) {
      if (timedOut && !signal?.aborted) {
        throw createAbortError(
          `Permintaan ke ${providerLabel} melebihi batas waktu (${Math.round(clientTimeoutMs / 1000)} dtk).`
        );
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  public clearCache() {
    aiResponseCache.clear();
  }
}

export function isDegenerateAiResponse(raw: string): boolean {
  const text = (raw || '').trim();
  if (!text) return true;
  if (/^(?:null|undefined|nan|true|false|error|failed|none|n\/a|\[\]|\{\})$/i.test(text)) {
    return true;
  }
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length === 0) return true;
  if (text.length < 8) return true;
  if (letters.length < 5) return true;
  return false;
}

export function cleanAiResponseText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = stripAiChartDrawBlocks(raw);
  text = text.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '');

  // Strip leaked chain-of-thought prefix separated by --- if present
  if (/^(?:The user is requesting|We need to|Let's analyze|Thinking:)/i.test(text.trim()) && text.includes('\n---\n')) {
    text = text.split('\n---\n').slice(1).join('\n').trim();
  }

  // Decode Unicode escapes like \u003c, \u003e, etc.
  text = text
    .replace(/\\+u003c/gi, '<')
    .replace(/\\+u003e/gi, '>')
    .replace(/\\+u0026/gi, '&')
    .replace(/\\+u0022/gi, '"')
    .replace(/\\+u0027/gi, "'")
    .replace(/\\+u00a0/gi, ' ')
    .replace(/(?:\\)?u003c/gi, '<')
    .replace(/(?:\\)?u003e/gi, '>');

  // Temporarily preserve hidden chart-draw / mfx-draw JSON blocks verbatim
  const preservedDrawBlocks: string[] = [];
  text = text.replace(
    /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\s*([\s\S]*?)```/gi,
    (_full, inner: string) => {
      const idx = preservedDrawBlocks.length;
      preservedDrawBlocks.push(`\`\`\`chart-draw\n${String(inner || '').trim()}\n\`\`\``);
      return `\n__MFX_CHART_DRAW_BLOCK_${idx}__\n`;
    }
  );

  // Decode HTML entities
  text = text
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');

  // Strip HTML tags
  text = text.replace(/<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>/gi, '');
  text = text.replace(/<[^>]*>/g, '');

  // Strip code blocks
  text = text.replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, '');
  // Strip markdown hashes
  text = text.replace(/^#{1,6}\s*/gm, '');
  text = text.replace(/(^|\n)#{1,6}\s*/g, '$1');
  text = text.replace(/#{1,6}/g, '');
  // Standardize bullets
  text = text.replace(/^\s*[\*\-\+]\s+/gm, '• ');
  // Convert excessive asterisks to clean bold
  text = text.replace(/\*{3,}([^*]+?)\*{3,}/g, '**$1**');
  // Strip horizontal divider lines
  text = text.replace(/^[-=_]{3,}\s*$/gm, '');
  // Strip backticks
  text = text.replace(/`([^`]+)`/g, '$1').replace(/`/g, '');

  if (preservedDrawBlocks.length > 0) {
    text = text.replace(/__MFX_CHART_DRAW_BLOCK_(\d+)__/g, (_m, iStr: string) => {
      const idx = Number(iStr);
      return preservedDrawBlocks[idx] || '';
    });
  }
  // Clean AI self-referential terms to enforce Mentor Trading persona
  text = text
    .replace(/\b(?:saya\s+(?:adalah\s+)?(?:sebuah\s+)?(?:model\s+)?(?:AI|kecerdasan buatan|bot|asisten virtual))\b/gi, 'saya adalah Mentor Trading MasterFX')
    .replace(/\b(?:sebagai\s+(?:sebuah\s+)?(?:model\s+)?(?:AI|kecerdasan buatan|bot|asisten virtual))\b/gi, 'sebagai Mentor Trading MasterFX')
    .replace(/\bMasterFX AI\b/gi, 'Mentor Trading MasterFX')
    .replace(/\bAI MasterFX\b/gi, 'Mentor Trading MasterFX');
  // Fix punctuation spacing (e.g. "word ," -> "word,")
  text = text.replace(/\s+([.,;:!?])/g, '$1');
  // Normalize whitespace
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

/**
 * Format the friendly call name for the registered trader (e.g. "Master" -> "Kak Master")
 */
export function formatTraderCallName(fullNameOrUsername: string): string {
  const clean = (fullNameOrUsername || '').trim();
  if (!clean || clean.toLowerCase() === 'trader') return 'Kak Master';
  // If already starts with an honorific (Kak, Mas, Bang, Pak, Bu, etc.), preserve it
  if (/^(kak|mas|bang|pak|bu|mr|mrs|ms)\b/i.test(clean)) {
    return clean;
  }
  // Take first word of registered account name (e.g. "Master Administrator" -> "Master")
  const firstWord = clean.split(' ')[0];
  return `Kak ${firstWord}`;
}

/**
 * Ensures the response strictly adheres to the Mentor Trading MasterFX persona
 * and consistently addresses the trader by their registered account name.
 */
export function ensureMentorPersonaAndTraderName(
  rawText: string,
  traderName: string
): string {
  if (!rawText || typeof rawText !== 'string') return '';
  let text = cleanAiResponseText(rawText);

  const rawCleanName = (traderName || '').trim();
  const baseName = rawCleanName && rawCleanName.toLowerCase() !== 'trader'
    ? rawCleanName.split(' ')[0]
    : 'Master';
  const honorificName = formatTraderCallName(baseName);

  // Insert trader name naturally only on explicit greetings; otherwise keep the model's fresh varied opening
  const regexName = new RegExp(`\\b${baseName}\\b`, 'i');
  if (!regexName.test(text) && /^(halo|hallo|hai|hi|selamat\s+(?:pagi|siang|sore|malam)|assalamu['’]?alaikum)\b/i.test(text)) {
    text = text.replace(/^(halo|hallo|hai|hi|selamat\s+(?:pagi|siang|sore|malam)|assalamu['’]?alaikum)[,\s]*/i, (match) => {
      const cleanMatch = match.replace(/[,\s]+$/, '');
      return `${cleanMatch} ${honorificName}, `;
    });
  }

  return text;
}

export const aiChatService = new AiChatService();
