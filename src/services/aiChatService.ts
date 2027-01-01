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
  ChartSettings,
} from '../types';
import { TIMEFRAMES } from '../constants/symbols';
import { newsPreloader } from './newsPreloader';
import { articleDetailsCache, getInitialNews, headlinesCache, sanitizeArticleSummary } from './newsService';
import { getRelevantAppMenuGuide, isAppMenuHelpQuery } from '../data/appMenuGuide';
import {
  getInitialEconomicEvents,
  isEventToday,
  matchesPair,
  formatEventTime,
  formatEventFullDate,
  formatEventCountdown,
  isTopMonthlyImpactEvent,
  isEventUpcoming,
  isEventPast,
} from './economicCalendarService';
import { getSymbolPipInfo } from '../utils/formatters';
import {
  aggregateCandlesToTimeframe,
  deduplicateCollidingBarsClient,
  isCandlesMatchingGranularity,
  loadCandlesCache,
  loadCandlesCacheAsync,
  markCandlesVerifiedClean,
  mergeCandleArrays,
  saveCandlesCache,
} from '../utils/cache';
import { mapGranularityToBiquoteInterval } from './biquoteService';
import { journalService } from './journalService';
import {
  aiConfigService,
  XemaruxAccountInfo,
} from './aiConfigService';
import {
  buildAiChartDrawPromptInstruction,
  buildChartLayoutContextSummary,
  buildCreativeDrawCanvasBounds,
  buildExistingDrawingsContextSummary,
  diagnoseExistingDrawingsQuality,
  extractAndStripAiChartDrawBlocks,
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
  engine?: 'xemarux';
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
  chartDrawStrokes?: unknown[];
  chartDrawRaw?: RawAiChartDrawingCommand[];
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
  chartSettings?: ChartSettings;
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

function formatShortIdDateTime(epochSec: number): string {
  if (!epochSec || !Number.isFinite(epochSec)) return '-';
  const d = new Date(epochSec * 1000);
  const datePart = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
  const timePart = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  return `${datePart} ${timePart}`;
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

export interface RequestedTimeframeScope {
  mode: 'current_only' | 'specific_tfs' | 'all_timeframes';
  granularities: number[];
  label: string;
}

const ALL_MTF_GRANULARITIES: number[] = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];

const SPECIFIC_TF_PATTERNS: Array<{ gran: number; label: string; regex: RegExp }> = [
  { gran: 60, label: '1m', regex: /\b(?:m1|1m|1\s*menit|1\s*min(?:ute)?)\b/i },
  { gran: 180, label: '3m', regex: /\b(?:m3|3m|3\s*menit|3\s*min(?:ute)?)\b/i },
  { gran: 300, label: '5m', regex: /\b(?:m5|5m|5\s*menit|5\s*min(?:ute)?)\b/i },
  { gran: 900, label: '15m', regex: /\b(?:m15|15m|15\s*menit|15\s*min(?:ute)?)\b/i },
  { gran: 1800, label: '30m', regex: /\b(?:m30|30m|30\s*menit|30\s*min(?:ute)?)\b/i },
  { gran: 3600, label: '1h', regex: /\b(?:h1|1h|60m|1\s*jam|1\s*hour)\b/i },
  { gran: 14400, label: '4h', regex: /\b(?:h4|4h|240m|4\s*jam|4\s*hour)\b/i },
  { gran: 86400, label: '1d', regex: /\b(?:d1|1d|daily|harian|1\s*hari)\b/i },
  { gran: 604800, label: '1w', regex: /\b(?:w1|1w|weekly|mingguan|1\s*minggu)\b/i },
];

/**
 * Determines which timeframe(s) raw OHLCV history should be hydrated and sent to the AI,
 * driven strictly by the user's command:
 * - Current timeframe only ("hanya timeframe ini", "di TF ini saja", "current timeframe")
 * - Specific timeframe(s) ("supply demand H4", "analisa H1 dan M15", "M5 saja")
 * - All 9 timeframes 1m–1w (default for strategy/supply-demand/MTF/general chart analysis)
 */
export function resolveRequestedTimeframeScope(
  userMessage: string,
  activeGranularity: number
): RequestedTimeframeScope {
  const msg = String(userMessage || '').trim();
  const activeMeta = MTF_CANDIDATES.find((t) => t.gran === activeGranularity);
  const activeLabel = activeMeta ? activeMeta.label : humanTf('', activeGranularity);

  const wantsAllExplicit =
    /\b(semua\s+(?:tf|timeframe|time\s*frame)|all\s+(?:tf|timeframe|time\s*frame)s?|seluruh\s+(?:tf|timeframe|time\s*frame)|multi[\s-]*timeframe|\bmtf\b|m1\s*[-–s/d.]+\s*w1|1m\s*[-–s/d.]+\s*1w)\b/i.test(
      msg
    );
  if (wantsAllExplicit) {
    return {
      mode: 'all_timeframes',
      granularities: [...ALL_MTF_GRANULARITIES],
      label: 'Semua 9 Timeframe (1m–1w)',
    };
  }

  const wantsCurrentOnly =
    /\b(?:hanya|cuma|khusus|only|just)\b[^.!?,;\n]{0,30}\b(?:tf\s+ini|timeframe\s+ini|time\s*frame\s+ini|tf\s+aktif|timeframe\s+aktif|current\s+tf|current\s+timeframe|chart\s+ini|layar\s+ini)\b|\b(?:tf\s+ini|timeframe\s+ini|time\s*frame\s+ini|tf\s+aktif|timeframe\s+aktif|current\s+tf|current\s+timeframe|chart\s+ini|layar\s+ini)\s+(?:saja|aja|only|doang)\b|\b(?:single\s+timeframe|1\s+timeframe|satu\s+timeframe|current\s+timeframe)\b/i.test(
      msg
    );
  if (wantsCurrentOnly) {
    return {
      mode: 'current_only',
      granularities: [activeGranularity],
      label: `TF Aktif Saja (${activeLabel})`,
    };
  }

  const matchedSpecific = SPECIFIC_TF_PATTERNS.filter((p) => p.regex.test(msg)).map((p) => p.gran);
  if (matchedSpecific.length > 0) {
    const isStrictlyRestricted = /\b(hanya|cuma|khusus|saja|aja|only|just|doang)\b/i.test(msg);
    const orderedSet = new Set<number>(matchedSpecific);
    if (!isStrictlyRestricted) {
      orderedSet.add(activeGranularity);
    }
    const granularities = ALL_MTF_GRANULARITIES.filter((g) => orderedSet.has(g));
    const finalList = granularities.length > 0 ? granularities : [...orderedSet];
    const names = finalList
      .map((g) => MTF_CANDIDATES.find((t) => t.gran === g)?.label || humanTf('', g))
      .join(', ');
    return {
      mode: 'specific_tfs',
      granularities: finalList,
      label: `TF Spesifik (${names})`,
    };
  }

  return {
    mode: 'all_timeframes',
    granularities: [...ALL_MTF_GRANULARITIES],
    label: 'Semua 9 Timeframe (1m–1w)',
  };
}

function parseRawMtfBarsFast(rawBars: any[]): Candle[] {
  const out: Candle[] = new Array(rawBars.length);
  let len = 0;
  for (let i = 0; i < rawBars.length; i++) {
    const b = rawBars[i];
    if (!b) continue;
    const time =
      typeof b.epoch === 'number' && b.epoch > 0
        ? b.epoch
        : Math.floor(new Date(b.openTime).getTime() / 1000);
    const close = Number(b.close);
    if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(close) || close <= 0) continue;
    out[len++] = {
      time,
      open: Number(b.open),
      high: Number(b.high),
      low: Number(b.low),
      close,
      volume: Number(b.tickVolume || b.volume || 1),
    };
  }
  out.length = len;
  if (len > 1) out.sort((a, b) => a.time - b.time);
  return out;
}

/**
 * Hydrates full raw candle history for ONLY the requested timeframe scope (either active TF only,
 * specific requested TFs, or all 9 timeframes 1m–1w even when those tabs were never opened).
 * Safely guards against future-candle leakage when the chart is in replay mode.
 */
async function hydrateAllTimeframesHistory(
  symbol: SymbolInfo,
  activeGranularity: number,
  activeCandles: Candle[],
  signal?: AbortSignal,
  targetGranularities?: number[]
): Promise<{ byGran: Map<number, Candle[]>; fetchedCount: number; totalBars: number }> {
  const byGran = new Map<number, Candle[]>();
  const targetSet = new Set<number>(
    targetGranularities && targetGranularities.length > 0
      ? targetGranularities
      : ALL_MTF_GRANULARITIES
  );
  const candidates = MTF_CANDIDATES.filter((tf) => targetSet.has(tf.gran));
  const lastActiveTime = activeCandles.length > 0 ? activeCandles[activeCandles.length - 1].time : 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const isReplayMode =
    lastActiveTime > 0 && nowSec - lastActiveTime > Math.max(activeGranularity * 6, 3600 * 48);
  const isBroker = Boolean(symbol.isBrokerLive || symbol.id.startsWith('bq_broker_'));
  const brokerCode =
    symbol.brokerSymbol ||
    (symbol.id.startsWith('bq_broker_') ? symbol.id.slice('bq_broker_'.length) : symbol.code);

  // Start with active TF if included (merge with deepest cache if not replay)
  if (targetSet.has(activeGranularity)) {
    let bestActive = activeCandles;
    try {
      const memActive = loadCandlesCache(symbol.id, activeGranularity);
      if (memActive && memActive.length > bestActive.length) {
        const lastMem = memActive[memActive.length - 1]?.time || 0;
        if (!isReplayMode || (lastActiveTime > 0 && lastMem <= lastActiveTime + activeGranularity)) {
          bestActive = memActive;
        }
      }
    } catch {
      // ignore
    }
    if (bestActive.length > 0) {
      byGran.set(activeGranularity, bestActive);
    }
  }

  // Phase 1: Instant memory + IndexedDB hydration for requested timeframes
  await Promise.all(
    candidates.map(async (tf) => {
      if (signal?.aborted) return;
      try {
        let best = byGran.get(tf.gran) || loadCandlesCache(symbol.id, tf.gran) || [];
        const minCacheBars = tf.gran >= 604800 ? 60 : tf.gran >= 86400 ? 180 : 300;
        if (best.length < minCacheBars) {
          const idb = await loadCandlesCacheAsync(symbol.id, tf.gran);
          if (idb && idb.length > best.length) {
            best = idb;
          }
        }
        if (best.length > 0) {
          if (isReplayMode && lastActiveTime > 0) {
            const clipped = best.filter(
              (c) => c.time <= lastActiveTime + Math.max(tf.gran, activeGranularity * 2)
            );
            if (clipped.length >= 6) byGran.set(tf.gran, clipped);
          } else {
            byGran.set(tf.gran, best);
          }
        }
      } catch {
        // ignore cache errors
      }
    })
  );

  // Phase 2: Fetch missing or shallow requested timeframes in bounded parallel batches
  let fetchedCount = 0;
  if (!isReplayMode && !signal?.aborted) {
    const missingTfs = candidates.filter((tf) => {
      const existing = byGran.get(tf.gran);
      const minTarget =
        tf.gran >= 604800 ? 60 : tf.gran >= 86400 ? 150 : tf.gran >= 14400 ? 220 : 280;
      if (!existing || existing.length < minTarget) return true;
      const latest = existing[existing.length - 1]?.time || 0;
      return latest > 0 && nowSec - latest > tf.gran * 4;
    });

    const BATCH_SIZE = 3;
    for (let i = 0; i < missingTfs.length; i += BATCH_SIZE) {
      if (signal?.aborted) break;
      const batch = missingTfs.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (tf) => {
          if (signal?.aborted) return;
          try {
            const existing = byGran.get(tf.gran) || [];
            const minTarget =
              tf.gran >= 604800 ? 60 : tf.gran >= 86400 ? 150 : tf.gran >= 14400 ? 220 : 280;
            const limit = tf.gran >= 604800 ? 260 : tf.gran >= 86400 ? 450 : 800;
            let fetched: Candle[] = [];

            if (isBroker) {
              if (!journalService.getSession()) return;
              const raw = await journalService.fetchBrokerBars(
                brokerCode,
                tf.gran,
                Math.min(500, limit)
              );
              if (raw && raw.length > 0) {
                fetched = raw
                  .filter(
                    (c) =>
                      typeof c.time === 'number' &&
                      c.time > 0 &&
                      typeof c.close === 'number' &&
                      c.close > 0
                  )
                  .sort((a, b) => a.time - b.time);
              }
            } else {
              const { fetchInterval } = mapGranularityToBiquoteInterval(tf.gran);
              const isDelta = existing.length >= minTarget;
              const lastT = isDelta ? existing[existing.length - 1].time : 0;
              const deltaLimit = isDelta
                ? Math.min(300, Math.max(40, Math.ceil(Math.max(0, nowSec - lastT) / tf.gran) + 12))
                : limit;
              const url =
                isDelta && lastT > 0
                  ? `/api/tradingview/history?symbol=${encodeURIComponent(symbol.code)}&interval=${fetchInterval}&start=${Math.max(1, lastT - tf.gran * 3)}&limit=${deltaLimit}&granularity=${tf.gran}`
                  : `/api/tradingview/history?symbol=${encodeURIComponent(symbol.code)}&interval=${fetchInterval}&limit=${limit}&granularity=${tf.gran}`;
              const timeoutCtrl = new AbortController();
              const timer = setTimeout(() => timeoutCtrl.abort(), 5500);
              const onOuterAbort = () => timeoutCtrl.abort();
              signal?.addEventListener('abort', onOuterAbort, { once: true });
              try {
                const res = await fetch(url, { signal: timeoutCtrl.signal });
                if (res.ok) {
                  const data = await res.json();
                  if (data && Array.isArray(data.bars) && data.bars.length > 0) {
                    fetched = parseRawMtfBarsFast(data.bars);
                  }
                }
              } finally {
                clearTimeout(timer);
                signal?.removeEventListener('abort', onOuterAbort);
              }
            }

            if (fetched.length > 0) {
              if (tf.gran > 60 && fetched.length > 1) {
                if (!isCandlesMatchingGranularity(fetched, tf.gran)) {
                  fetched = aggregateCandlesToTimeframe(fetched, tf.gran);
                }
                fetched = deduplicateCollidingBarsClient(fetched, tf.gran);
              }
              if (fetched.length > 0 && isCandlesMatchingGranularity(fetched, tf.gran)) {
                const merged =
                  existing.length > 0 && isCandlesMatchingGranularity(existing, tf.gran)
                    ? mergeCandleArrays(existing, fetched, tf.gran)
                    : fetched;
                markCandlesVerifiedClean(merged, tf.gran);
                saveCandlesCache(symbol.id, tf.gran, merged, { immediate: true });
                byGran.set(tf.gran, merged);
                fetchedCount += 1;
              }
            }
          } catch {
            // Keep whatever cache/aggregation is available without failing the request
          }
        })
      );
    }
  }

  let totalBars = 0;
  for (const list of byGran.values()) totalBars += list.length;
  return { byGran, fetchedCount, totalBars };
}

/**
 * Pure lossless raw OHLCV serializer for the requested timeframe scope.
 * ZERO built-in indicators, EMAs, ATRs, BOS/CHoCH detectors, OB/FVG scanners,
 * pattern tags, or bias scoring — 100% of market analysis is delegated to the AI.
 *
 * Older history back to bar #0 is represented as lossless OHLC roll-up buckets
 * (tStart-tEnd,O,H,L,C,nBars), while recent candles are sent bar-by-bar as CSV (t,o,h,l,c).
 */
function buildRawMultiTimeframeOhlcvSection(
  symbolId: string,
  scope: RequestedTimeframeScope,
  activeGranularity: number,
  activeCandles: Candle[],
  dec: number,
  hydratedByGran?: Map<number, Candle[]>
): { text: string; totalBars: number; includedTfCount: number } {
  const lastActiveTime = activeCandles.length > 0 ? activeCandles[activeCandles.length - 1].time : 0;
  const cachedByGran = new Map<number, Candle[]>();
  const availableBases: Array<{ gran: number; candles: Candle[] }> = [];

  if (activeCandles.length >= 12) {
    availableBases.push({ gran: activeGranularity, candles: activeCandles });
  }

  for (const tf of MTF_CANDIDATES) {
    const hydrated = hydratedByGran?.get(tf.gran);
    if (tf.gran === activeGranularity) {
      const pool = hydrated && hydrated.length > activeCandles.length ? hydrated : activeCandles;
      if (pool.length > 0) cachedByGran.set(tf.gran, pool);
      continue;
    }
    try {
      const c = hydrated && hydrated.length >= 1 ? hydrated : loadCandlesCache(symbolId, tf.gran);
      if (c && c.length >= 1) {
        const lastC = c[c.length - 1]?.time || 0;
        if (lastActiveTime === 0 || lastC <= lastActiveTime + Math.max(tf.gran, activeGranularity * 2)) {
          cachedByGran.set(tf.gran, c);
          if (c.length >= 12) availableBases.push({ gran: tf.gran, candles: c });
        }
      }
    } catch {
      // ignore cache errors
    }
  }

  const orderedGrans = [...scope.granularities].sort((a, b) => b - a);
  const tfCount = Math.max(1, orderedGrans.length);
  const exactBarsPerTf =
    scope.mode === 'current_only'
      ? 240
      : scope.mode === 'specific_tfs'
        ? Math.max(60, Math.min(180, Math.floor(240 / tfCount)))
        : 40;
  const maxRollupBucketsPerTf =
    scope.mode === 'current_only' ? 16 : scope.mode === 'specific_tfs' ? 12 : 8;

  const sections: string[] = [];
  let totalBars = 0;
  let includedTfCount = 0;

  for (const gran of orderedGrans) {
    const meta = MTF_CANDIDATES.find((t) => t.gran === gran);
    const label = meta ? meta.label : humanTf('', gran);
    let bars = cachedByGran.get(gran) || null;
    let sourceNote = '';

    if (!bars || bars.length < 6) {
      const lowerBases = availableBases
        .filter((b) => b.gran < gran && gran % b.gran === 0 && b.candles.length >= 12)
        .sort((a, b) => a.gran - b.gran);
      for (const lb of lowerBases) {
        const agg = aggregateCandlesToTimeframe(lb.candles, gran);
        if (agg.length >= 4 && (!bars || agg.length > bars.length)) {
          bars = agg;
          const srcLabel = MTF_CANDIDATES.find((t) => t.gran === lb.gran)?.label || `${lb.gran}s`;
          sourceNote = ` [agregasi OHLC dari ${srcLabel}]`;
          break;
        }
      }
    }

    if (!bars || bars.length === 0) {
      sections.push(`### [${label}]${gran === activeGranularity ? ' [TF AKTIF]' : ''} Belum ada histori tersedia.`);
      continue;
    }

    includedTfCount += 1;
    totalBars += bars.length;
    const n = bars.length;
    const first = bars[0];
    const last = bars[n - 1];
    const activeTag = gran === activeGranularity ? ' [TF AKTIF]' : '';
    const lines: string[] = [
      `### [${label}]${activeTag}${sourceNote} total=${n} bar (${formatShortIdDateTime(first.time)} – ${formatShortIdDateTime(last.time)})`,
    ];

    const exactStart = Math.max(0, n - exactBarsPerTf);
    if (exactStart > 0) {
      const bucketCount = Math.min(maxRollupBucketsPerTf, exactStart);
      const bucketSize = Math.ceil(exactStart / bucketCount);
      lines.push(`Histori Awal Roll-up OHLC (format: tStart-tEnd,O,H,L,C,nBars):`);
      for (let idx = 0; idx < exactStart; idx += bucketSize) {
        const end = Math.min(exactStart, idx + bucketSize);
        let maxH = -Infinity;
        let minL = Infinity;
        for (let k = idx; k < end; k++) {
          if (bars[k].high > maxH) maxH = bars[k].high;
          if (bars[k].low < minL) minL = bars[k].low;
        }
        lines.push(
          `${bars[idx].time}-${bars[end - 1].time},${bars[idx].open.toFixed(dec)},${maxH.toFixed(dec)},${minL.toFixed(dec)},${bars[end - 1].close.toFixed(dec)},${end - idx}`
        );
      }
    }

    lines.push(
      `Candle Mentah Terbaru (${n - exactStart} bar, format: t,o,h,l,c${gran === activeGranularity ? ', bar terakhir = 0' : ''}):`
    );
    for (let i = exactStart; i < n; i++) {
      const c = bars[i];
      lines.push(
        `${c.time},${c.open.toFixed(dec)},${c.high.toFixed(dec)},${c.low.toFixed(dec)},${c.close.toFixed(dec)}`
      );
    }

    sections.push(lines.join('\n'));
  }

  return {
    text: sections.join('\n\n'),
    totalBars,
    includedTfCount,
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
    history: ChatMessage[] = [],
    hydratedByGran?: Map<number, Candle[]>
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
      const hydratedActive = hydratedByGran?.get(granularity);
      const cachedFull =
        hydratedActive && hydratedActive.length > candles.length
          ? hydratedActive
          : loadCandlesCache(currentSymbol.id, granularity);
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

    // Pure AI mode: do NOT run built-in SMC/analysis engines on the fly.
    // Only read smcData already rendered on the user's chart if active.
    const effectiveSmcSettings = smcSettings || DEFAULT_SMC_MTF_SETTINGS;
    const smcData = context.smcData;

    const symCode = currentSymbol.code === 'XAUUSD' ? 'GOLD / XAUUSD' : currentSymbol.code;
    const symName = currentSymbol.nameId || currentSymbol.name;
    const tfLabel = humanTf('', granularity);
    const dec = currentSymbol.decimals !== undefined ? currentSymbol.decimals : 4;
    const lastCandleClose = candles && candles.length > 0 ? candles[candles.length - 1].close : 0;
    const effectiveLivePrice =
      livePrice && livePrice > 0
        ? livePrice
        : lastCandleClose > 0
          ? lastCandleClose
          : currentSymbol.defaultPrice || 100;

    // Resolve timeframe scope directly from user command (current_only / specific_tfs / all_timeframes)
    const tfScope = resolveRequestedTimeframeScope(userMessage, granularity);
    const rawMtf = buildRawMultiTimeframeOhlcvSection(
      currentSymbol.id,
      tfScope,
      granularity,
      candles || [],
      dec,
      hydratedByGran
    );
    const refOpen =
      dayOpenPrice && dayOpenPrice > 0
        ? dayOpenPrice
        : candles && candles.length > 0
          ? candles[0].open
          : effectiveLivePrice;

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
        const insideZones = srZones.filter((z) => effectiveLivePrice >= z.botLevel && effectiveLivePrice <= z.topLevel);
        const resistanceAbove = srZones
          .filter((z) => !insideZones.includes(z) && (z.botLevel > effectiveLivePrice || (!z.isSupport && z.center >= effectiveLivePrice)))
          .sort((a, b) => Math.abs(a.botLevel - effectiveLivePrice) - Math.abs(b.botLevel - effectiveLivePrice))
          .slice(0, 4);
        const supportBelow = srZones
          .filter((z) => !insideZones.includes(z) && (z.topLevel < effectiveLivePrice || (z.isSupport && z.center < effectiveLivePrice)))
          .sort((a, b) => Math.abs(effectiveLivePrice - a.topLevel) - Math.abs(effectiveLivePrice - b.topLevel))
          .slice(0, 4);

        const formatSr = (z: SmcSupportResistanceZoneItem, extraTag?: string) => {
          const tf = humanTf(z.timeframeStr, granularity);
          const msnrLabel = z.msnrKind ? ` [${z.msnrKind}]` : '';
          const role = z.isSupport
            ? `SUPPORT${msnrLabel} (Demand / V-RBS)`
            : `RESISTANCE${msnrLabel} (Supply / A-SBR)`;
          const dist = effectiveLivePrice > z.topLevel
            ? `${(effectiveLivePrice - z.topLevel).toFixed(dec)} poin di bawah harga`
            : effectiveLivePrice < z.botLevel
            ? `${(z.botLevel - effectiveLivePrice).toFixed(dec)} poin di atas harga`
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
          const distFromFlow = Math.abs(effectiveLivePrice - lastPt.stopLevel).toFixed(dec);
          const posRel = effectiveLivePrice >= lastPt.stopLevel ? `${distFromFlow} poin di atas batas arus` : `${distFromFlow} poin di bawah batas arus`;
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
          const rel = effectiveLivePrice >= b.pocPrice
            ? `di atas POC (+${(effectiveLivePrice - b.pocPrice).toFixed(dec)})`
            : `di bawah POC (-${(b.pocPrice - effectiveLivePrice).toFixed(dec)})`;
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
          const zone = effectiveLivePrice >= lastPt.upper
            ? 'OVERBOUGHT (Area SELL)'
            : effectiveLivePrice <= lastPt.lower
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
              const rel = effectiveLivePrice >= l.price
                ? `${(effectiveLivePrice - l.price).toFixed(dec)} poin di bawah harga (Support/Sweep target)`
                : `${(l.price - effectiveLivePrice).toFixed(dec)} poin di atas harga (Resistance/Sweep target)`;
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
            ? obList.map(formatOb).join('\n')
            : '  • Tidak ada Order Block aktif di layar saat ini.';
        indicatorDetailSections.push(
          `ORDER BLOCKS (OB)${effectiveSmcSettings.showBBs ? ' & BREAKER BLOCKS (BB)' : ''}:\n${obBody}`
        );
      }

      // F. FAIR VALUE GAPS (ONLY WHEN ACTIVE, with exact origin bar/t)
      if (inv.isFvgActive) {
        const allFvgs = [...(smcData.fvgGaps || [])].sort((a, b) => {
          if (a.mitigated !== b.mitigated) return a.mitigated ? 1 : -1;
          return Math.abs((a.mid || (a.top + a.bottom) / 2) - effectiveLivePrice) - Math.abs((b.mid || (b.top + b.bottom) / 2) - effectiveLivePrice);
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
          return Math.abs(a.price - effectiveLivePrice) - Math.abs(b.price - effectiveLivePrice);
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

    let eventSection = '';
    if (rawEvents && rawEvents.length > 0) {
      const todayList = rawEvents.filter((ev) => isEventToday(ev, 'WIB'));
      const upcomingList = rawEvents.filter(
        (ev) => !todayList.some((t) => t.id === ev.id) && isEventUpcoming(ev)
      );
      const pastList = rawEvents.filter(
        (ev) => !todayList.some((t) => t.id === ev.id) && isEventPast(ev)
      );
      const todayPairList = todayList.filter((ev) => matchesPair(ev, currentSymbol.code));
      const todayOtherList = todayList.filter((ev) => !matchesPair(ev, currentSymbol.code));

      let todaySection = '';
      if (todayPairList.length === 0) {
        todaySection = `• KALENDER HARI INI (${todayDateStr}): 0 AGENDA UNTUK ${symCode} (TIDAK ADA RILIS DATA HARI INI).`;
      } else {
        todayPairList.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        const items = todayPairList.slice(0, 6).map((ev, i) => {
          const tInfo = formatEventTime(ev.date || ev.time, 'WIB');
          const cDown = formatEventCountdown(ev.timestamp);
          const impTag = isTopMonthlyImpactEvent(ev)
            ? 'HIGH'
            : String(ev.impactLevel || (ev.importance >= 1 ? 'HIGH' : 'MED')).toUpperCase();
          const act =
            ev.actual !== null && ev.actual !== undefined && String(ev.actual).trim() !== ''
              ? `Aktual: ${ev.actual}${ev.unit || ''}`
              : 'Belum Rilis';
          const fc =
            ev.forecast !== null && ev.forecast !== undefined && String(ev.forecast).trim() !== ''
              ? `Fc: ${ev.forecast}${ev.unit || ''}`
              : 'Fc: -';
          const prev =
            ev.previous !== null && ev.previous !== undefined && String(ev.previous).trim() !== ''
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
          const fc =
            ev.forecast !== null && ev.forecast !== undefined && String(ev.forecast).trim() !== ''
              ? `Fc:${ev.forecast}${ev.unit || ''}`
              : '';
          return `  ${i + 1}. [${dFull.dateFormatted} ${tInfo.timeStr} WIB | ${ev.currency}] ${ev.title}${fc ? ` (${fc})` : ''}`;
        });
        upcomingSection = `• AKAN DATANG (${upcomingList.length} agenda):\n${items.join('\n')}`;
      } else {
        upcomingSection = `• AKAN DATANG: Tidak ada agenda mendatang pekan ini.`;
      }

      let pastSection = '';
      if (pastList.length > 0) {
        const sortedPast = [...pastList].sort((a, b) => {
          const relA = matchesPair(a, currentSymbol.code) || a.currency === 'USD' ? 1 : 0;
          const relB = matchesPair(b, currentSymbol.code) || b.currency === 'USD' ? 1 : 0;
          if (relB !== relA) return relB - relA;
          return (b.timestamp || 0) - (a.timestamp || 0);
        });
        const items = sortedPast.slice(0, 6).map((ev, i) => {
          const dFull = formatEventFullDate(ev.date || ev.timestamp * 1000, 'WIB');
          const act = ev.actual !== null && ev.actual !== undefined ? `Akt:${ev.actual}${ev.unit || ''}` : '';
          const fc = ev.forecast !== null && ev.forecast !== undefined ? `Fc:${ev.forecast}${ev.unit || ''}` : '';
          const prev = ev.previous !== null && ev.previous !== undefined ? `Prev:${ev.previous}${ev.unit || ''}` : '';
          return `  ${i + 1}. [${dFull.dateFormatted} | ${ev.currency}] ${ev.title}: ${act} | ${fc}${prev ? ` | ${prev}` : ''}`;
        });
        pastSection = `• SUDAH RILIS (${pastList.length} agenda):\n${items.join('\n')}`;
      }

      const tabsRecap = `• TAB KALENDER: Hari Ini=${todayList.length} (${todayPairList.length} utk ${symCode}) | Akan Datang=${upcomingList.length} | Sudah Terjadi=${pastList.length}`;
      eventSection = [tabsRecap, todaySection, upcomingSection, pastSection].filter(Boolean).join('\n\n');
    } else {
      eventSection = `Agenda Kalender Ekonomi: Feed kalender ekonomi belum termuat.`;
    }

    // 4. RAW REAL-TIME NEWS HEADLINES (NO fabricated fallback news, NO built-in sentiment tally)
    let rawHeadlines =
      newsHeadlines && newsHeadlines.length > 0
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
          const stored =
            localStorage.getItem(`market_news_cache_v18_id_${currentSymbol.code}`) ||
            localStorage.getItem(`market_news_cache_v18_id_XAUUSD`);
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

    let newsSection = '• Feed berita global sedang dimuat / belum ada headline terbaru di cache lokal.';
    if (rawHeadlines && rawHeadlines.length > 0) {
      const topNews = rawHeadlines.slice(0, 6);
      const articleBlocks = topNews.map((n, i) => {
        const title = n.titleId || n.title;
        const source = n.source || n.provider || 'Feed Berita';
        const pubTime = n.published
          ? new Date(n.published * 1000).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            }) + ' WIB'
          : 'Hari Ini';
        let detailedContent = '';
        const cachedDetail =
          newsPreloader.getCachedArticle(n.storyPath) ||
          articleDetailsCache.get(`client_article_${n.id || n.storyPath}`)?.data;
        if (cachedDetail && cachedDetail.paragraphs && cachedDetail.paragraphs.length > 0) {
          const pars =
            cachedDetail.paragraphsId && cachedDetail.paragraphsId.length > 0
              ? cachedDetail.paragraphsId
              : cachedDetail.paragraphs;
          detailedContent = pars.slice(0, 2).join(' ').slice(0, 200);
        } else if (n.previewId || n.preview) {
          detailedContent = (n.previewId || n.preview || '').slice(0, 200);
        }
        return `  ${i + 1}. [${source} | ${pubTime}] ${title}${detailedContent ? ` — ${detailedContent}` : ''}`;
      });
      newsSection = `• HEADLINE BERITA PASAR (${topNews.length} berita terbaru, interpretasikan sendiri dampaknya):\n${articleBlocks.join('\n')}`;
    }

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
        ? `INGAT: Analisa 100% sendiri data OHLCV mentah (${tfScope.label}) untuk menjawab "${userMessage}" memakai harga live ${effectiveLivePrice.toFixed(dec)} (${symCode} ${tfLabel}). Tentukan keputusan terbaikmu ([BUY]/[SELL]/Wait) + Entry, SL, TP, dan RR secara presisi.\n${buildAiChartDrawPromptInstruction(hasExistingDrawings)}`
        : `INGAT: Analisa 100% sendiri data OHLCV mentah (${tfScope.label}) untuk menjawab "${userMessage}" secara spesifik dan segar (${symCode} ${tfLabel}, harga live ${effectiveLivePrice.toFixed(dec)}). Hindari pembukaan & susunan kalimat yang sama seperti balasan sebelumnya.\n${buildAiChartDrawPromptInstruction(hasExistingDrawings)}`;

    const pipInfo = getSymbolPipInfo(dec, currentSymbol.id || currentSymbol.code, currentSymbol.category, effectiveLivePrice);
    const pipUnit = pipInfo.pipLabel === 'pts' ? 'Pt' : 'Pip';

    const cs = context.chartSettings;
    const chartVisualLine = cs
      ? `• Tampilan & Tema Candle Chart: Tipe=${cs.chartType} | Tema=${cs.theme} | Bull=${cs.bullishBodyColor} | Bear=${cs.bearishBodyColor} (alat gambar otomatis mengikuti warna ini — gunakan "tone"!)`
      : '';

    const corePrompt = `INSTRUKSI / PERTANYAAN TRADER:
"${userMessage}"

IDENTITAS & ATURAN WAJIB:
Anda adalah MENTOR TRADING MASTERFX senior Indonesia yang serba bisa & kreatif (BUKAN bot kaku). Gunakan panggilan "${traderCallName}" secara natural (tidak harus selalu di kata pertama setiap jawaban). Jawab dalam BAHASA INDONESIA mengalir & nyaman dibaca maupun untuk suara TTS.
- ANALISA 100% MURNI OLEH AI (TANPA PERHITUNGAN BAWAAN): Aplikasi TIDAK mengirim skor, bias, swing, BOS/CHoCH, Supply/Demand, OB/FVG, atau sentimen otomatis apa pun. Lakukan seluruh analisa teknikal, struktur pasar, Supply & Demand, Order Block, FVG/IFVG, likuiditas, korelasi makro/berita, Entry/SL/TP, dan Risk:Reward SEPENUHNYA sendiri dari data mentah OHLCV & fakta kalender/berita di bawah ini.
- CAKUPAN TIMEFRAME SESUAI PERINTAH: **${tfScope.label}** (${rawMtf.includedTfCount} TF, total ${rawMtf.totalBars.toLocaleString('id-ID')} candle mentah termasuk histori awal roll-up OHLC sampai candle paling awal!).
- KEPATUHAN PERINTAH WAJIB (DILARANG MENOLAK): Jika pengguna meminta menggambar objek bebas/ilustrasi/sketsa/diagram yang tidak tersedia di alat gambar standar aplikasi, LANGSUNG buat kode gambar kustommu sendiri di dalam blok \`\`\`chart-draw\`\`\` menggunakan \`"tool":"ai_sandbox"\`. Jika pengguna meminta menulis kode (HTML, SVG, CSS, JS, TS, Python, Pine Script, MQL4/MQL5, dll.), LANGSUNG tulis kodenya secara lengkap & rapi.
${intentRule}
${antiRepetitionRule}
- Jika hanya menyapa ("Halo", "Pagi", dll.), balas hangat dan singkat tanpa laporan pasar panjang.
- Jangan mengarang rilis kalender jika Hari Ini 0 agenda, dan jangan mengarang indikator yang berstatus NONAKTIF.

==================================================
1. STATUS INSTRUMEN & DATA OHLCV MENTAH (${tfScope.label} — ${rawMtf.totalBars.toLocaleString('id-ID')} CANDLE)
==================================================
• Menu Dibuka: ${activeMenuDescription}
• Pair: ${symCode} (${symName}) | Kategori: ${currentSymbol.category || 'Forex / Metal'}
• Timeframe Aktif di Layar: ${tfLabel} (${granularity} detik) | Ruang Lingkup Analisa: ${tfScope.label}
${chartVisualLine ? `${chartVisualLine}\n` : ''}• Harga Live Terkini: ${effectiveLivePrice.toFixed(dec)} | Day Open: ${refOpen.toFixed(dec)} | 1 ${pipUnit} = ${pipInfo.pipSize}
${rawMtf.text}${chartLayoutBlock}${existingDrawingsBlock}${drawingQualityBlock}

==================================================
2. INDIKATOR YANG TAMPIL DI LAYAR (${inv.activeList.length} Aktif)
==================================================
${smcInfo}`;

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

    const tradingKeywordRegex =
      /\b(ob|order\s*block|fvg|ifvg|bos|choch|mss|smc|ict|fib\w*|gann|harmonic|elliott|trend\s*line|channel|pitchfork|support|resistance|snr|supply|demand|likuiditas|liquidity|bsl|ssl|sweep|entry|buy|sell|long|short|tp|sl|rr|r\s*:\s*r|risk|setup|sinyal|signal|mapping|pair|candle|timeframe|mtf|chart\s+trading|xau\w*|eur\w*|gbp\w*|jpy\w*|usd\w*|btc\w*|eth\w*|gold|forex|crypto|bbma|vwap|volume\s+profile|killzone|session|pola\s+harga|head\s+(?:and\s+)?shoulders|cypher|abcd|three\s+drives|eqh|eql|premium|discount|imbalance)\b/i;
    const isGeneralCodeRequest =
      /\b(koding|coding|kode|code|script|skrip|program|fungsi|function|html|css|svg|javascript|typescript|python|pine\s*script|mql4|mql5|react|canvas|sql|regex|api|endpoint|komponen|component)\b/i.test(
        userMessage
      ) ||
      /\b(?:buat|tulis|bikin)\w*\s+(?:kode|code|script|skrip|program|html|css|svg|js|ts|python|pine\s*script|mql4|mql5|ea|indikator|aplikasi|website|fungsi|bot)\b/i.test(
        userMessage
      );
    const hasTradingContextWords = tradingKeywordRegex.test(userMessage);
    const isChartDrawOrEdit =
      isExplicitChartDrawRequest(userMessage) || isExplicitChartEditRequest(userMessage);
    const isCreativeDrawRequest =
      isExplicitChartDrawRequest(userMessage) && !isGeneralCodeRequest && !hasTradingContextWords;
    const isPureChartEdit =
      isExplicitChartEditRequest(userMessage) && !isExplicitChartDrawRequest(userMessage) && hasExistingDrawings;

    // Fast-path 1: Creative / freehand illustration on the chart canvas (joglo, landscape, animal, logo, etc.)
    if (isCreativeDrawRequest) {
      const bounds = buildCreativeDrawCanvasBounds(candles, dec);
      const bLeft = bounds ? bounds.barLeft : -44;
      const bRight = bounds ? bounds.barRight : -4;
      const bCenter = bounds ? bounds.barCenter : -24;
      const pBottom = bounds ? bounds.priceBottom : Number((effectiveLivePrice * 0.996).toFixed(dec));
      const pTop = bounds ? bounds.priceTop : Number((effectiveLivePrice * 1.004).toFixed(dec));
      const pMid = bounds ? bounds.priceCenter : Number(effectiveLivePrice.toFixed(dec));
      const pStep = bounds ? Number((bounds.priceSpan / 10).toFixed(dec)) : Number((effectiveLivePrice * 0.0008).toFixed(dec));
      const reservedHist =
        historySection.length > 1600 ? `\n...${historySection.slice(-1595)}` : historySection;

      return `TUGAS GAMBAR KREATIF LANGSUNG DI KANVAS CHART (${symCode} ${tfLabel}):
Permintaan ${traderCallName}: "${userMessage}"${reservedHist}

ATURAN WAJIB (DILARANG MENOLAK!):
- LANGSUNG gambar permintaan di atas secara visual, detail, proporsional, dan rapi langsung di atas kanvas chart!
- DILARANG menolak dengan alasan "saya khusus mentor trading" atau "tidak bisa menggambar visual".
- JANGAN mengganti gambar dengan ASCII art teks — WAJIB keluarkan blok \`\`\`chart-draw [...]\`\`\` yang valid!
- Tulis pengantar singkat 1-2 kalimat ramah Bahasa Indonesia lalu akhiri dengan TEPAT 1 blok \`\`\`chart-draw [...]\`\`\`.

KOORDINAT KANVAS CHART YANG TERLIHAT SAAT INI (WAJIB pakai angka di dalam rentang ini agar pas di tengah layar!):
- Rentang sumbu X ("bar"): kiri = ${bLeft}, tengah = ${bCenter}, kanan = ${bRight} (bar negatif berada di atas area chart yang terlihat).
- Rentang sumbu Y ("price"): bawah = ${pBottom}, tengah = ${pMid}, atas = ${pTop} (1 langkah proporsi ≈ ${pStep}).
- Urutkan elemen "shapes" dari LAPISAN BELAKANG ke DEPAN (langit/gunung/awan/matahari → tanah/rumput → bangunan/dinding/tiang → atap/detail/pintu/jendela → pohon/semak/jalan/bunga → teks judul opsional).

ALAT GAMBAR BEBAS & KREATIF YANG TERSEDIA:
1. "tool": "ai_sandbox" (DIREKOMENDASIKAN untuk ilustrasi kaya warna & berlapis — boleh 1 objek berisi hingga 80 shapes!):
   Jenis shape:
   - "polygon": {"kind":"polygon","fillColor":"#64748b","fillOpacity":0.8,"color":"#334155","showBorder":true,"width":1.2,"smooth":false,"pts":[{"bar":...,"price":...},...]} (tutup otomatis; pakai "smooth":true untuk bukit/awan/daun!)
   - "polyline": {"kind":"polyline","color":"#5c3a21","width":2,"smooth":true,"pts":[{"bar":...,"price":...},...]} (garis kontur/atap melengkung/jalan/sungai)
   - "rect": {"kind":"rect","extendRight":false,"fillColor":"#d6c29f","fillOpacity":0.92,"color":"#6b4423","showBorder":true,"width":1.4,"bar1":...,"price1":...,"bar2":...,"price2":...} (WAJIB "extendRight":false agar tidak memanjang ke kanan!)
   - "circle": {"kind":"circle","fillColor":"#f59e0b","fillOpacity":0.95,"showBorder":false,"bar1":...,"price1":...,"bar2":...,"price2":...} (bar1/price1 = titik pusat, jarak ke bar2/price2 = jari-jari)
   - "ellipse": {"kind":"ellipse","fillColor":"#16a34a","fillOpacity":0.88,"showBorder":false,"bar1":...,"price1":...,"bar2":...,"price2":...} (bar1/price1 s.d. bar2/price2 = kotak pembatas)
   - "line": {"kind":"line","color":"#5c3a21","width":2,"bar1":...,"price1":...,"bar2":...,"price2":...}
   - "text": {"kind":"text","label":"...","textColor":"#78350f","fontSize":11,"bar":...,"price":...} (teks polos tanpa bingkai belakang)
2. Alat kuas & geometri resmi aplikasi (juga boleh dipakai berdampingan atau berdiri sendiri):
   - "brush" (goresan kuas bebas halus dengan "pts":[...], "color":"#...", "width":2.5), "path", "polyline", "rectangle" (dengan "extendRight":false), "triangle" (3 pts), "circle", "ellipse", "arc" (3 pts), "curve", "double_curve".

CONTOH STRUKTUR JSON RINGKAS:
\`\`\`chart-draw
[
  {
    "tool": "ai_sandbox",
    "label": "Ilustrasi Joglo",
    "extendRight": false,
    "shapes": [
      {"kind":"rect","extendRight":false,"fillColor":"#bae6fd","fillOpacity":0.35,"showBorder":false,"bar1":${bLeft},"price1":${pMid},"bar2":${bRight},"price2":${pTop}},
      {"kind":"circle","fillColor":"#f59e0b","fillOpacity":0.95,"showBorder":false,"bar1":${Math.round(bLeft + (bRight - bLeft) * 0.2)},"price1":${Number((pBottom + (pTop - pBottom) * 0.82).toFixed(dec))},"bar2":${Math.round(bLeft + (bRight - bLeft) * 0.25)},"price2":${Number((pBottom + (pTop - pBottom) * 0.86).toFixed(dec))}}
    ]
  }
]
\`\`\`
Buat komposisi selengkap, seindah, dan semirip mungkin dengan "${userMessage}" memakai banyak shapes warna alami yang harmonis!`;
    }

    // Fast-path 2: General / trading code generation without refusal or bloated market context
    if (isGeneralCodeRequest && !hasTradingContextWords) {
      const reservedHist =
        historySection.length > 2000 ? `\n...${historySection.slice(-1995)}` : historySection;
      return `TUGAS PEMBUATAN KODE UNTUK ${traderCallName}:
"${userMessage}"${reservedHist}

ATURAN WAJIB:
- LANGSUNG kerjakan & tulis kode lengkap, bersih, siap pakai dalam blok markdown kode (mis. \`\`\`html, \`\`\`svg, \`\`\`javascript, \`\`\`python, \`\`\`pinescript, \`\`\`mql5, dll.).
- DILARANG menolak dengan alasan "saya khusus mentor trading" atau "tidak bisa membuat gambar/kode"!
- Sertakan penjelasan singkat & ramah dalam Bahasa Indonesia (seperlunya saja).
- Jika pengguna juga meminta menggambar di chart, tambahkan pula 1 blok \`\`\`chart-draw [...]\`\`\` menggunakan rentang bar ${-44} s.d. ${-4} dan harga sekitar ${effectiveLivePrice.toFixed(dec)}.`;
    }

    // Fast-path 3: pure edit commands keep full conversation continuity + drawing defect diagnostics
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
    const maxTotalChars =
      tfScope.mode === 'all_timeframes'
        ? 30000
        : isChartDrawOrEdit
          ? 24000
          : 22000;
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
   * Send a chat message using XemaruX AI configured in AI Settings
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

    const cleanedMsgQuick = (userMessage || '')
      .trim()
      .toLowerCase()
      .replace(/[!?.,;:]+$/g, '')
      .replace(/\s+/g, ' ');
    const isGreetingQuick =
      cleanedMsgQuick.length > 0 &&
      cleanedMsgQuick.length <= 28 &&
      /^(halo|hallo|hai|hi|hey|yo|p|ping|tes|test|oke|ok|siap|pagi|siang|sore|malam|selamat\s+(?:pagi|siang|sore|malam)|assalamu['’]?alaikum|apa\s+kabar|lagi\s+apa|gimana\s+kabar)$/i.test(
        cleanedMsgQuick
      );
    const isPureDrawingEditQuick =
      isExplicitChartEditRequest(userMessage) && !isExplicitChartDrawRequest(userMessage);

    const tfScope = resolveRequestedTimeframeScope(userMessage, context.granularity);
    let hydratedByGran: Map<number, Candle[]> | undefined;
    let totalMtfBars = candleCount;
    let totalMtfCount = 1;
    if (!isGreetingQuick && !isPureDrawingEditQuick) {
      emit({
        stage: 'SCAN',
        level: 'info',
        replaceKey: 'mtf-hydrate',
        message: `Menyinkronkan histori candle mentah: ${tfScope.label} (${symCode})...`,
        detail: `TF aktif ${tfLabel} (${candleCount} bar) • ${activeIndicatorCount} indikator aktif`,
        meta: {
          candleCount,
          indicatorCount: activeIndicatorCount,
        },
      });
      const hydrated = await hydrateAllTimeframesHistory(
        context.currentSymbol,
        context.granularity,
        Array.isArray(context.candles) ? context.candles : [],
        signal,
        tfScope.granularities
      );
      hydratedByGran = hydrated.byGran;
      totalMtfBars = hydrated.totalBars || candleCount;
      totalMtfCount = Math.max(1, hydrated.byGran.size);
      emit({
        stage: 'SCAN',
        level: 'success',
        replaceKey: 'mtf-hydrate',
        message: `Histori mentah siap — ${tfScope.label} (${totalMtfBars.toLocaleString('id-ID')} candle)`,
        detail: `${totalMtfCount} TF siap • ${hydrated.fetchedCount > 0 ? `${hydrated.fetchedCount} TF baru diunduh • ` : 'Cache lokal • '}100% analisa oleh AI`,
        meta: {
          candleCount: totalMtfBars,
          indicatorCount: activeIndicatorCount,
        },
      });
    } else {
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
    }

    const promptBuildStart = Date.now();
    const prompt = this.buildUniversalMarketPrompt(userMessage, context, history, hydratedByGran);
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
    const activeProvider = 'xemarux' as const;

    // Ensure session state is restored before failing, respecting abort signal
    if (!currentCfg.xemaruxConnected) {
      emit({
        stage: 'SESSION',
        level: 'info',
        message: 'Memverifikasi sesi XemaruX...',
      });
      await raceWithAbort(aiConfigService.restoreXemaruxSession(), signal);
      currentCfg = aiConfigService.getState();
    }

    if (signal?.aborted) {
      throw createAbortError();
    }

    if (!currentCfg.xemaruxConnected) {
      throw new Error(
        'Belum ada AI yang terhubung. Buka Pengaturan AI lalu masukkan API key XemaruX Anda.'
      );
    }

    const selectedModel = (currentCfg.xemaruxModel || '').trim() || 'claude-sonnet-4.5';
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

    const providerLabel = 'XemaruX';
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    if (signal) {
      signal.addEventListener('abort', onParentAbort, { once: true });
    }

    const dispatchStart = Date.now();
    emit({
      stage: 'DISPATCH',
      level: 'info',
      message: `Menghubungkan ke ${providerLabel} (${selectedModel})`,
      detail: 'Streaming live • tanpa batas waktu',
      meta: {
        provider: activeProvider,
        model: selectedModel,
      },
    });

    const skipInitialWebResearch =
      isExplicitChartEditRequest(userMessage) && !isExplicitChartDrawRequest(userMessage);

    try {
      let data: any = {};
      let streamedTraceSeen = false;
      let effectiveStatus = 0;
      let effectiveOk = false;
      let sseClosedPrematurely = false;
      let resp: Response | null = null;

      try {
        resp = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: aiConfigService.getRequestHeaders({
            'X-MasterFX-AI-Provider': activeProvider,
            Accept: 'text/event-stream, application/json',
          }),
          credentials: 'include',
          body: JSON.stringify({
            prompt,
            symbol: symCode,
            userMessage: userMessage.trim(),
            analysisType: activeProvider,
            aiProvider: activeProvider,
            xemaruxModel: selectedModel,
            stream: true,
            ...(skipInitialWebResearch ? { skipWebResearch: true } : {}),
          }),
          signal: controller.signal,
        });
        effectiveStatus = resp.status;
        effectiveOk = resp.ok;
      } catch (initialErr: any) {
        if (controller.signal.aborted || initialErr?.name === 'AbortError') {
          throw createAbortError();
        }
        sseClosedPrematurely = true;
        effectiveStatus = 503;
        effectiveOk = false;
      }

      const contentType = resp ? (resp.headers.get('content-type') || '').toLowerCase() : '';

      if (resp && resp.ok && contentType.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let streamErrMessage = '';
        let streamErrStatus = 502;
        let seenFinal = false;
        let seenError = false;

        const handleFrame = (rawFrame: string) => {
          const lines = rawFrame.split(/\r?\n/);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) return;
          const payloadStr = dataLines.join('\n');
          if (!payloadStr || payloadStr === '[DONE]') return;
          let parsed: any;
          try {
            parsed = JSON.parse(payloadStr);
          } catch {
            return;
          }

          if (eventName === 'trace') {
            streamedTraceSeen = true;
            if (parsed?.stage && parsed?.message) {
              emit({
                stage: parsed.stage,
                level: parsed.level || 'info',
                message: String(parsed.message),
                detail: typeof parsed.detail === 'string' ? parsed.detail : undefined,
                ...(typeof parsed.replaceKey === 'string' ? { replaceKey: parsed.replaceKey } : {}),
                ...(parsed.meta ? { meta: parsed.meta } : {}),
              });
            }
          } else if (eventName === 'final' || (eventName === 'message' && parsed?.status === true && typeof parsed?.response === 'string')) {
            seenFinal = true;
            data = parsed;
          } else if (eventName === 'error' || (eventName === 'message' && parsed?.status === 'error')) {
            seenError = true;
            streamErrStatus = Number(parsed?.httpStatus) || 502;
            streamErrMessage = String(parsed?.message || parsed?.error || '');
          }
        };

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split(/\r?\n\r?\n/);
            buffer = parts.pop() || '';
            for (const part of parts) {
              if (part.trim()) handleFrame(part);
            }
          }
          buffer += decoder.decode();
          if (buffer.trim()) {
            for (const part of buffer.split(/\r?\n\r?\n/)) {
              if (part.trim()) handleFrame(part);
            }
          }
        } catch (readErr: any) {
          if (controller.signal.aborted || readErr?.name === 'AbortError') {
            throw createAbortError();
          }
          sseClosedPrematurely = true;
        } finally {
          try {
            reader.releaseLock();
          } catch {
            // ignore
          }
        }

        if ((seenError || streamErrMessage) && data?.status !== true) {
          if (streamErrStatus === 401) {
            void aiConfigService.refreshXemaruxStatus();
          }
          const transientSseErr =
            streamErrStatus === 502 ||
            streamErrStatus === 503 ||
            streamErrStatus === 504 ||
            streamErrStatus === 520 ||
            streamErrStatus === 521 ||
            streamErrStatus === 522 ||
            streamErrStatus === 524;
          if (transientSseErr && !controller.signal.aborted) {
            sseClosedPrematurely = true;
            effectiveOk = false;
            effectiveStatus = streamErrStatus;
          } else {
            throw new Error(
              streamErrMessage ||
                `Permintaan ke ${providerLabel} gagal (HTTP ${streamErrStatus}).`
            );
          }
        }

        if (!seenFinal && !seenError) {
          sseClosedPrematurely = true;
        }
      } else if (resp) {
        data = await resp.json().catch(() => ({}));
      }

      const isTransientStatus = (st: number) => st === 502 || st === 503 || st === 504 || st === 520 || st === 521 || st === 522 || st === 524;

      // Auto-recover seamlessly if a reverse proxy/browser dropped the SSE stream or returned transient 5xx
      const needInitialJsonRecovery =
        sseClosedPrematurely || (!effectiveOk && isTransientStatus(effectiveStatus));

      if (needInitialJsonRecovery && !controller.signal.aborted) {
        const jsonRetryDelays = [0, 600, 1400];
        const maxJsonRetries = jsonRetryDelays.length;
        for (let attemptIdx = 0; attemptIdx < maxJsonRetries; attemptIdx++) {
          if (controller.signal.aborted) break;
          emit({
            stage: 'RETRY',
            level: 'warn',
            message:
              attemptIdx === 0 && sseClosedPrematurely
                ? 'Stream terputus sebelum selesai, beralih ke mode JSON...'
                : `Server sibuk (HTTP ${effectiveStatus}), mencoba ulang (${attemptIdx + 1}/${maxJsonRetries})...`,
            detail: `Mengambil ulang jawaban ${providerLabel} (${selectedModel}) tanpa riset web ulang`,
            meta: {
              provider: activeProvider,
              model: selectedModel,
            },
          });

          const delayMs =
            attemptIdx === 0 && !sseClosedPrematurely ? 450 : jsonRetryDelays[attemptIdx];
          if (delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, delayMs));
            if (controller.signal.aborted) break;
          }

          try {
            const jsonResp = await fetch('/api/ai/chat', {
              method: 'POST',
              headers: aiConfigService.getRequestHeaders({
                'X-MasterFX-AI-Provider': activeProvider,
                Accept: 'application/json',
              }),
              credentials: 'include',
              body: JSON.stringify({
                prompt,
                symbol: symCode,
                userMessage: userMessage.trim(),
                analysisType: activeProvider,
                aiProvider: activeProvider,
                xemaruxModel: selectedModel,
                stream: false,
                skipWebResearch: true,
              }),
              signal: controller.signal,
            });
            effectiveStatus = jsonResp.status;
            effectiveOk = jsonResp.ok;
            data = await jsonResp.json().catch(() => ({}));
            if (effectiveOk && data?.status === true && typeof data?.response === 'string' && data.response.trim()) {
              sseClosedPrematurely = false;
              break;
            }
            if (!isTransientStatus(effectiveStatus)) {
              break;
            }
          } catch (retryErr: any) {
            if (controller.signal.aborted || retryErr?.name === 'AbortError') {
              throw createAbortError();
            }
            effectiveOk = false;
            effectiveStatus = 503;
            data = {};
          }
        }
      }

      if (!effectiveOk || data?.status !== true || typeof data?.response !== 'string' || !data.response.trim()) {
        if (effectiveStatus === 401) {
          void aiConfigService.refreshXemaruxStatus();
        }
        throw new Error(
          data?.error ||
            data?.message ||
            (effectiveStatus === 402
              ? 'Saldo / kuota XemaruX habis. Silakan top up di xemarux.com.'
              : effectiveStatus === 401
                ? `API key atau sesi ${providerLabel} tidak valid. Silakan login ulang di Pengaturan AI.`
                : sseClosedPrematurely
                  ? `Koneksi ke ${providerLabel} terputus sebelum respons selesai (HTTP ${effectiveStatus}). Silakan coba lagi.`
                  : `${providerLabel} AI gagal merespons (HTTP ${effectiveStatus}).`)
        );
      }

      const resolvedModel = String(data.model || selectedModel);
      const latencyMs =
        typeof data.latencyMs === 'number' && Number.isFinite(data.latencyMs)
          ? data.latencyMs
          : Math.max(1, Date.now() - dispatchStart);
      const ttfbMs =
        typeof data.ttfbMs === 'number' && Number.isFinite(data.ttfbMs)
          ? data.ttfbMs
          : undefined;
      const promptTokens =
        typeof data?.usage?.promptTokens === 'number' && Number.isFinite(data.usage.promptTokens)
          ? data.usage.promptTokens
          : undefined;
      const completionTokens =
        typeof data?.usage?.completionTokens === 'number' && Number.isFinite(data.usage.completionTokens)
          ? data.usage.completionTokens
          : undefined;

      if (!streamedTraceSeen && data.fallbackFrom && resolvedModel !== selectedModel) {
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

      if (!streamedTraceSeen && Array.isArray(data?.liveResearch?.sources) && data.liveResearch.sources.length > 0) {
        const srcs = data.liveResearch.sources as Array<{
          source?: string;
          domain?: string;
          title?: string;
          url?: string;
          scrapedFullPage?: boolean;
        }>;
        const domainNames = Array.from(
          new Set(
            srcs
              .map((s) => String(s.domain || s.source || '').trim())
              .filter(Boolean)
          )
        ).join(', ');
        const scrapedCount = srcs.filter((s) => s.scrapedFullPage).length;
        const rMs =
          typeof data.liveResearch.elapsedMs === 'number'
            ? `${Math.round(data.liveResearch.elapsedMs)} ms`
            : '';
        emit({
          stage: 'WEB',
          level: 'success',
          message: `Referensi web baru: ${srcs.length} sumber (${domainNames || 'Web'})`,
          detail: [
            scrapedCount > 0 ? `${scrapedCount} halaman dibaca penuh` : 'pencarian live',
            rMs,
            data.liveResearch.query ? `query: "${String(data.liveResearch.query).slice(0, 60)}"` : '',
          ]
            .filter(Boolean)
            .join(' • '),
        });
      }

      emit({
        stage: 'PARSE',
        level: 'info',
        message: 'Memvalidasi respons & perintah gambar chart',
        detail: [
          `${data.response.length.toLocaleString('id-ID')} char`,
          ttfbMs !== undefined ? `TTFB ${ttfbMs.toLocaleString('id-ID')} ms` : '',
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
      let finalResponse = ensureMentorPersonaAndTraderName(cleanText, targetTraderName);
      if (chartDrawings.length > 0 && isDegenerateAiResponse(finalResponse)) {
        finalResponse = 'Siap, gambar sudah saya buat langsung di chart.';
      } else if (isDegenerateAiResponse(finalResponse)) {
        throw new Error(`Respon ${providerLabel} AI tidak valid atau terlalu singkat.`);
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
      }
      // Always refresh live account usage in background without delaying chart drawing
      void aiConfigService.refreshXemaruxStatus();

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
    } finally {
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

  // Temporarily preserve normal code blocks (HTML, SVG, JS, Python, Pine, MQL, etc.) verbatim
  const preservedCodeBlocks: string[] = [];
  text = text.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_full, lang: string, body: string) => {
    const idx = preservedCodeBlocks.length;
    preservedCodeBlocks.push(`\`\`\`${lang || ''}\n${body}\`\`\``);
    return `\n__MFX_CODE_BLOCK_${idx}__\n`;
  });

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

  // Strip stray code block markers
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

  if (preservedCodeBlocks.length > 0) {
    text = text.replace(/__MFX_CODE_BLOCK_(\d+)__/g, (_m, iStr: string) => {
      const idx = Number(iStr);
      return preservedCodeBlocks[idx] || '';
    });
  }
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
