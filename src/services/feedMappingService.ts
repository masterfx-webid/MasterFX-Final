import {
  BacktestOrderType,
  Candle,
  DEFAULT_SMC_MTF_SETTINGS,
  SymbolInfo,
} from '../types';
import {
  CorrelatedAssetConfig,
  CorrelatedAssetLiveQuote,
  FeedContentMode,
  FeedExtractedSetup,
  FeedKeyLevel,
  FeedMappingItem,
  FeedMappingSettings,
  FeedScheduleInterval,
  FeedSessionKey,
  FeedSessionWindow,
  FeedTakeProfitTarget,
  FeedWindowBar,
} from '../types/feedMapping';
import { BIQUOTE_SYMBOLS, TIMEFRAMES, findAnySymbol, resolveCanonicalSymbolCode } from '../constants/symbols';
import { mapGranularityToBiquoteInterval } from './biquoteService';
import { aiChatService, humanTf } from './aiChatService';
import { aiConfigService } from './aiConfigService';
import { RawAiChartDrawingCommand } from '../utils/aiChartDrawingEngine';

const SETTINGS_STORAGE_KEY = 'masterfx_feed_mapping_settings_v1';
const ITEMS_STORAGE_KEY = 'masterfx_feed_mapping_items_v1';

const FEED_TRADING_PROMPT_REGEX =
  /\b(mapping|analisa|analisis|setup|sinyal|signal|entry|buy\s*limit|sell\s*limit|buy\s*stop|sell\s*stop|buy|sell|long|short|sl|tp\d*|r\s*:\s*r|risk\s*reward|stop\s*loss|take\s*profit|bos|choch|mss|smc|ict|fvg|ifvg|order\s*block|ob|liquidity|likuiditas|bsl|ssl|eqh|eql|sweep|support|resistance|snr|supply|demand|fib\w*|gann|harmonic|elliott|wyckoff|bbma|vwap|pivot|killzone|session\s+sweep|sesi\s+(?:asia|london|ny|new\s*york)|breakout|retest|scalp\w*|swing\s+(?:high|low|trade|trading)|price\s*action|struktur\s+(?:market|pasar)|trend\s*line|premium|discount|imbalance|chart\s+pattern|head\s+(?:and\s+)?shoulders|posisi\s+trading|order\s+type|trading\s+plan|timeframe|mtf)\b/i;

const FEED_FAKE_TRADING_TITLE_REGEX =
  /\b(BUY|SELL|Demand|Supply|Order Block|FVG|IFVG|BOS|CHoCH|Liquidity|Sweep|Bullish|Bearish|Setup|SL|TP\d*)\b/i;

export function isTradingMappingPrompt(prompt: string): boolean {
  const clean = String(prompt || '').trim();
  if (!clean) return false;
  return FEED_TRADING_PROMPT_REGEX.test(clean);
}

export function detectFeedContentMode(
  prompt: string,
  commands: RawAiChartDrawingCommand[] = [],
  setup: FeedExtractedSetup | null = null
): FeedContentMode {
  const cleanPrompt = String(prompt || '').trim();
  const hasCommands = Array.isArray(commands) && commands.length > 0;
  const hasPositionCommand =
    hasCommands &&
    commands.some((cmd) => {
      const tool = String((cmd as any)?.tool || '').toLowerCase();
      if (tool === 'long_position' || tool === 'short_position') return true;
      if (tool === 'ai_sandbox' && Array.isArray((cmd as any)?.shapes)) {
        return (cmd as any).shapes.some((s: any) => {
          const sk = String(s?.kind || s?.tool || '').toLowerCase();
          return sk === 'long_position' || sk === 'short_position';
        });
      }
      return false;
    });

  if (cleanPrompt) {
    if (isTradingMappingPrompt(cleanPrompt)) return 'mapping';
    if (hasCommands) return 'drawing';
    return 'general';
  }

  if (hasPositionCommand || setup) return 'mapping';
  if (hasCommands) return 'drawing';
  return 'general';
}

export function resolveFeedItemMode(item: FeedMappingItem): FeedContentMode {
  if (item.contentMode === 'mapping' || item.contentMode === 'drawing' || item.contentMode === 'general') {
    return item.contentMode;
  }
  return detectFeedContentMode(item.promptUsed || '', item.rawCommands || [], item.setup || null);
}

function formatPromptTitle(prompt: string, fallback: string): string {
  const cleaned = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return capitalized.length > 76 ? `${capitalized.slice(0, 73)}...` : capitalized;
}

export const FEED_INTERVAL_OPTIONS: Array<{ value: FeedScheduleInterval; label: string; ms: number | null }> = [
  { value: 'manual', label: 'Manual saja', ms: null },
  { value: 'custom', label: 'Kustom (atur sendiri)', ms: null },
  { value: '1h', label: 'Setiap 1 jam', ms: 60 * 60 * 1000 },
  { value: '2h', label: 'Setiap 2 jam', ms: 2 * 60 * 60 * 1000 },
  { value: '4h', label: 'Setiap 4 jam', ms: 4 * 60 * 60 * 1000 },
  { value: '6h', label: 'Setiap 6 jam', ms: 6 * 60 * 60 * 1000 },
  { value: '8h', label: 'Setiap 8 jam', ms: 8 * 60 * 60 * 1000 },
  { value: 'session', label: 'Per sesi baru', ms: 60 * 60 * 1000 },
];

function toFeedTfLabel(rawLabel: string): string {
  const m = /^(\d+)([mhdw])$/i.exec(rawLabel.trim());
  if (!m) return rawLabel.toUpperCase();
  return `${m[2].toUpperCase()}${m[1]}`;
}

export const FEED_TIMEFRAME_OPTIONS: Array<{
  label: string;
  value: number;
  category: 'minutes' | 'hours_days';
}> = TIMEFRAMES.map((tf) => ({
  label: toFeedTfLabel(tf.label),
  value: tf.value,
  category: tf.category === 'minutes' ? 'minutes' : 'hours_days',
}));

export const FEED_PAIR_QUICK_LIST = [
  'XAUUSD',
  'BTCUSD',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'XAGUSD',
  'USOIL',
  'NAS100',
];

export const DEFAULT_FEED_SESSIONS: Record<FeedSessionKey, FeedSessionWindow> = {
  asia: {
    key: 'asia',
    label: 'Asia',
    enabled: true,
    startHour: 6,
    startMinute: 0,
    endHour: 13,
    endMinute: 0,
  },
  london: {
    key: 'london',
    label: 'London',
    enabled: true,
    startHour: 14,
    startMinute: 0,
    endHour: 21,
    endMinute: 0,
  },
  newyork: {
    key: 'newyork',
    label: 'New York',
    enabled: true,
    startHour: 19,
    startMinute: 0,
    endHour: 4,
    endMinute: 0,
  },
};

export function getDefaultFeedSettings(): FeedMappingSettings {
  const aiState = aiConfigService.getState();
  return {
    selectedModelId: aiState.zrouterModel || '',
    customPrompt: '',
    symbolCode: 'XAUUSD',
    granularity: 3600,
    granularities: [3600],
    interval: '4h',
    customIntervalValue: 5,
    customIntervalUnit: 'minutes',
    sessions: {
      asia: { ...DEFAULT_FEED_SESSIONS.asia },
      london: { ...DEFAULT_FEED_SESSIONS.london },
      newyork: { ...DEFAULT_FEED_SESSIONS.newyork },
    },
    autoUpdateEnabled: true,
    lastAutoRunAt: null,
    lastAiCheckAt: null,
    lastAiDecisionReason: '',
  };
}

export function normalizeGranularities(list?: unknown, fallback?: unknown): number[] {
  const validValues = new Set(FEED_TIMEFRAME_OPTIONS.map((t) => t.value));
  const picked: number[] = [];
  if (Array.isArray(list)) {
    for (const raw of list) {
      const n = Number(raw);
      if (validValues.has(n) && !picked.includes(n)) picked.push(n);
    }
  }
  if (picked.length === 0) {
    const fb = Number(fallback);
    if (validValues.has(fb)) picked.push(fb);
    else picked.push(3600);
  }
  return picked.sort((a, b) => a - b);
}

export function formatShortTfCode(granularity: number): string {
  const found = FEED_TIMEFRAME_OPTIONS.find((t) => t.value === granularity);
  if (found) return found.label;
  if (granularity < 3600) return `M${Math.max(1, Math.round(granularity / 60))}`;
  if (granularity < 86400) return `H${Math.max(1, Math.round(granularity / 3600))}`;
  if (granularity < 604800) return `D${Math.max(1, Math.round(granularity / 86400))}`;
  return `W${Math.max(1, Math.round(granularity / 604800))}`;
}

export function formatFullDateTimeWib(ms: number): string {
  try {
    const dt = new Date(ms);
    const datePart = dt.toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const timePart = dt.toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).replace('.', ':');
    return `${datePart}, ${timePart} WIB`;
  } catch {
    return '';
  }
}

export function formatTimeframesSummary(granularities: number[]): string {
  const norm = normalizeGranularities(granularities);
  return norm.map((g) => formatShortTfCode(g)).join(', ');
}

export function clampCustomIntervalValue(value: number, unit: 'minutes' | 'hours'): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return unit === 'hours' ? 1 : 5;
  return unit === 'hours' ? Math.min(24, n) : Math.min(1440, n);
}

export function loadFeedSettings(): FeedMappingSettings {
  const defaults = getDefaultFeedSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const unit: 'minutes' | 'hours' =
      parsed.customIntervalUnit === 'hours' ? 'hours' : 'minutes';
    const granularities = normalizeGranularities(parsed.granularities, parsed.granularity);
    return {
      ...defaults,
      ...parsed,
      granularity: granularities[0],
      granularities,
      customIntervalUnit: unit,
      customIntervalValue: clampCustomIntervalValue(parsed.customIntervalValue, unit),
      sessions: {
        asia: { ...defaults.sessions.asia, ...(parsed.sessions?.asia || {}) },
        london: { ...defaults.sessions.london, ...(parsed.sessions?.london || {}) },
        newyork: { ...defaults.sessions.newyork, ...(parsed.sessions?.newyork || {}) },
      },
      lastAiCheckAt:
        typeof parsed.lastAiCheckAt === 'number' && Number.isFinite(parsed.lastAiCheckAt)
          ? parsed.lastAiCheckAt
          : null,
      lastAiDecisionReason:
        typeof parsed.lastAiDecisionReason === 'string'
          ? parsed.lastAiDecisionReason.slice(0, 220)
          : '',
    };
  } catch {
    return defaults;
  }
}

export function saveFeedSettings(settings: FeedMappingSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadFeedItems(): FeedMappingItem[] {
  try {
    const raw = localStorage.getItem(ITEMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 40).map((item: FeedMappingItem) => {
      if (!item || typeof item !== 'object') return item;
      const decimals = typeof item.decimals === 'number' ? item.decimals : 2;
      const refPrice =
        Number(item.latestPrice) ||
        Number(item.entryPriceRef) ||
        Number(item.setup?.entryPrice) ||
        0;
      const commands = Array.isArray(item.rawCommands) ? item.rawCommands : [];
      const text = typeof item.fullAnalysis === 'string' ? item.fullAnalysis : '';
      const mode = detectFeedContentMode(item.promptUsed || '', commands, item.setup || null);

      if (mode !== 'mapping') {
        const currentTitle = typeof item.title === 'string' ? item.title : '';
        const shouldCleanTitle =
          !currentTitle ||
          (item.promptUsed && FEED_FAKE_TRADING_TITLE_REGEX.test(currentTitle) && !isTradingMappingPrompt(item.promptUsed));
        return {
          ...item,
          contentMode: mode,
          title: shouldCleanTitle
            ? formatPromptTitle(item.promptUsed, mode === 'drawing' ? 'Ilustrasi AI' : 'Respon AI')
            : currentTitle,
          bias: 'neutral' as const,
          setup: null,
          keyLevels: [],
        };
      }

      const recomputedSetup = extractSetupFromMapping(text, commands, refPrice, decimals);
      const nextSetup = recomputedSetup || item.setup || null;
      const recomputedLevels = extractKeyLevels(commands, nextSetup, decimals, text, refPrice);
      const nextLevels =
        recomputedLevels.length >= (Array.isArray(item.keyLevels) ? item.keyLevels.length : 0)
          ? recomputedLevels
          : item.keyLevels;
      return {
        ...item,
        contentMode: 'mapping' as const,
        setup: nextSetup,
        keyLevels: Array.isArray(nextLevels) ? nextLevels : [],
      };
    });
  } catch {
    return [];
  }
}

export function saveFeedItems(items: FeedMappingItem[]): void {
  try {
    localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveFeedSymbolInfo(symbolCode: string): SymbolInfo {
  const canonical = resolveCanonicalSymbolCode(symbolCode || 'XAUUSD');
  const found =
    findAnySymbol(canonical) ||
    BIQUOTE_SYMBOLS.find((s) => s.code.toUpperCase() === canonical.toUpperCase());
  if (found) return found;
  return {
    id: `bq_${canonical}`,
    code: canonical,
    name: canonical,
    nameId: canonical,
    category: 'Forex',
    decimals: canonical.includes('JPY') ? 3 : canonical.includes('XAU') ? 2 : 5,
    source: 'biquote',
  };
}

export function formatHourMin(hour: number, minute: number): string {
  const h = String(Math.max(0, Math.min(23, Math.floor(hour)))).padStart(2, '0');
  const m = String(Math.max(0, Math.min(59, Math.floor(minute)))).padStart(2, '0');
  return `${h}:${m}`;
}

function getCurrentWibMinutes(date: Date = new Date()): number {
  const utcMs = date.getTime() + date.getTimezoneOffset() * 60_000;
  const wibDate = new Date(utcMs + 7 * 60 * 60_000);
  return wibDate.getHours() * 60 + wibDate.getMinutes();
}

export function isMinutesInSession(nowMin: number, win: FeedSessionWindow): boolean {
  const start = win.startHour * 60 + win.startMinute;
  const end = win.endHour * 60 + win.endMinute;
  if (start === end) return true;
  if (start < end) {
    return nowMin >= start && nowMin < end;
  }
  // Overnight session (e.g., 19:00 - 04:00 WIB)
  return nowMin >= start || nowMin < end;
}

export function detectActiveFeedSessions(
  sessions: Record<FeedSessionKey, FeedSessionWindow>,
  date: Date = new Date()
): FeedSessionWindow[] {
  const nowMin = getCurrentWibMinutes(date);
  return (['asia', 'london', 'newyork'] as FeedSessionKey[])
    .map((k) => sessions[k])
    .filter((win) => win && win.enabled && isMinutesInSession(nowMin, win));
}

export function getActiveSessionLabel(
  sessions: Record<FeedSessionKey, FeedSessionWindow>,
  date: Date = new Date()
): { key: FeedSessionKey | 'custom'; label: string } {
  const active = detectActiveFeedSessions(sessions, date);
  if (active.length === 0) return { key: 'custom', label: 'Luar Sesi' };
  if (active.length === 1) return { key: active[0].key, label: `Sesi ${active[0].label}` };
  return {
    key: active[active.length - 1].key,
    label: `Overlap ${active.map((a) => a.label).join(' / ')}`,
  };
}

export function isWithinEnabledFeedSession(
  settings: FeedMappingSettings,
  nowMs: number = Date.now()
): boolean {
  const anySessionEnabled = (['asia', 'london', 'newyork'] as FeedSessionKey[]).some(
    (k) => settings.sessions[k]?.enabled
  );
  if (!anySessionEnabled) return true;
  const active = detectActiveFeedSessions(settings.sessions, new Date(nowMs));
  return active.length > 0;
}

export function getScheduleIntervalMs(settings: FeedMappingSettings): number | null {
  if (settings.interval === 'manual' || settings.interval === 'ai_auto') return null;
  if (settings.interval === 'custom') {
    const unit = settings.customIntervalUnit === 'hours' ? 'hours' : 'minutes';
    const val = clampCustomIntervalValue(settings.customIntervalValue, unit);
    return val * (unit === 'hours' ? 60 * 60 * 1000 : 60 * 1000);
  }
  const opt = FEED_INTERVAL_OPTIONS.find((o) => o.value === settings.interval);
  return opt?.ms ?? null;
}

export function formatScheduleIntervalLabel(settings: FeedMappingSettings): string {
  if (settings.interval === 'manual') return 'Manual saja';
  if (settings.interval === 'ai_auto') return 'Otomatis • AI';
  if (settings.interval === 'custom') {
    const unit = settings.customIntervalUnit === 'hours' ? 'hours' : 'minutes';
    const val = clampCustomIntervalValue(settings.customIntervalValue, unit);
    return `Setiap ${val} ${unit === 'hours' ? 'jam' : 'menit'}`;
  }
  return FEED_INTERVAL_OPTIONS.find((o) => o.value === settings.interval)?.label || 'Manual';
}

export function getNextScheduledRunAt(settings: FeedMappingSettings): number | null {
  if (!settings.autoUpdateEnabled || settings.interval === 'manual' || settings.interval === 'ai_auto') {
    return null;
  }
  const ms = getScheduleIntervalMs(settings);
  if (!ms) return null;
  const base = settings.lastAutoRunAt || Date.now();
  return base + ms;
}

export function isScheduleDue(settings: FeedMappingSettings, nowMs: number = Date.now()): boolean {
  if (!settings.autoUpdateEnabled || settings.interval === 'manual' || settings.interval === 'ai_auto') {
    return false;
  }
  if (!isWithinEnabledFeedSession(settings, nowMs)) return false;
  if (!settings.lastAutoRunAt) return true;
  if (settings.interval === 'session') {
    const active = detectActiveFeedSessions(settings.sessions, new Date(nowMs));
    const prevActive = detectActiveFeedSessions(settings.sessions, new Date(settings.lastAutoRunAt));
    const prevKey = prevActive.map((s) => s.key).join(',');
    const nowKey = active.map((s) => s.key).join(',');
    if (prevKey !== nowKey && nowMs - settings.lastAutoRunAt > 20 * 60_000) return true;
    return false;
  }
  const ms = getScheduleIntervalMs(settings);
  if (!ms) return false;
  return nowMs - settings.lastAutoRunAt >= ms;
}

/**
 * Isolated live candle fetcher — reads directly from /api/tradingview/history
 * so it NEVER touches the main Chart tab's biquoteService singleton.
 */
export async function fetchIsolatedLiveBars(
  symbolCode: string,
  granularity: number,
  limit: number = 300
): Promise<FeedWindowBar[]> {
  const canonical = resolveCanonicalSymbolCode(symbolCode);
  const { fetchInterval } = mapGranularityToBiquoteInterval(granularity);
  const safeLimit = Math.max(50, Math.min(1000, Math.round(limit)));
  const url = `/api/tradingview/history?symbol=${encodeURIComponent(canonical)}&interval=${encodeURIComponent(fetchInterval)}&limit=${safeLimit}&granularity=${granularity}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Gagal memuat candle live ${canonical} (${res.status}).`);
  }
  const json = await res.json();
  const rawBars: any[] = Array.isArray(json?.bars) ? json.bars : [];
  const map = new Map<number, FeedWindowBar>();
  for (const b of rawBars) {
    const time = Number(b?.epoch ?? b?.time ?? 0);
    const open = Number(b?.open);
    const high = Number(b?.high);
    const low = Number(b?.low);
    const close = Number(b?.close);
    if (!Number.isFinite(time) || time <= 0) continue;
    if (![open, high, low, close].every((v) => Number.isFinite(v) && v > 0)) continue;
    map.set(time, {
      time,
      open,
      high,
      low,
      close,
      volume: Number(b?.volume ?? b?.tickVolume ?? 0) || 0,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

export interface IsolatedQuoteSnapshot {
  symbol: string;
  price: number;
  bid: number;
  ask: number;
  high: number | null;
  low: number | null;
  dayDiffPercent: number | null;
  direction: 'up' | 'down' | 'flat';
  updatedAt: number;
}

export async function fetchIsolatedLiveQuote(
  symbolCode: string
): Promise<IsolatedQuoteSnapshot | null> {
  const canonical = resolveCanonicalSymbolCode(symbolCode);
  try {
    const res = await fetch(`/api/biquote/quote?symbol=${encodeURIComponent(canonical)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    const bid = Number(data?.bid || 0);
    const ask = Number(data?.ask || 0);
    const mid = Number(data?.mid || 0);
    const price = bid > 0 ? bid : mid > 0 ? mid : ask > 0 ? ask : Number(data?.last || 0);
    if (!Number.isFinite(price) || price <= 0) return null;
    const diff = Number(data?.dayDiffPercent);
    const rawDir = String(data?.direction || '').toUpperCase();
    const direction: 'up' | 'down' | 'flat' =
      rawDir === 'UP' || (Number.isFinite(diff) && diff > 0)
        ? 'up'
        : rawDir === 'DOWN' || (Number.isFinite(diff) && diff < 0)
          ? 'down'
          : 'flat';
    return {
      symbol: canonical,
      price,
      bid: bid > 0 ? bid : price,
      ask: ask > 0 ? ask : price,
      high: Number.isFinite(Number(data?.high)) && Number(data?.high) > 0 ? Number(data.high) : null,
      low: Number.isFinite(Number(data?.low)) && Number(data?.low) > 0 ? Number(data.low) : null,
      dayDiffPercent: Number.isFinite(diff) ? diff : null,
      direction,
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export function getCorrelatedPairsForSymbol(symbolCode: string): CorrelatedAssetConfig[] {
  const code = resolveCanonicalSymbolCode(symbolCode).toUpperCase();
  if (code.includes('XAU') || code === 'GOLD') {
    return [
      { code: 'XAGUSD', label: 'Silver / USD', relationship: 'positive', note: 'Logam mulia searah kuat dengan emas' },
      { code: 'EURUSD', label: 'EUR / USD', relationship: 'positive', note: 'Proksi pelemahan USD terhadap emas' },
      { code: 'USDJPY', label: 'USD / JPY', relationship: 'inverse', note: 'Imbal hasil AS & kekuatan USD' },
      { code: 'USDCHF', label: 'USD / CHF', relationship: 'inverse', note: 'Safe-haven kompetitor USD' },
      { code: 'USOIL', label: 'WTI Crude Oil', relationship: 'positive', note: 'Ekspektasi inflasi & komoditas' },
      { code: 'BTCUSD', label: 'Bitcoin / USD', relationship: 'context', note: 'Sentimen risiko & aset lindung nilai' },
    ];
  }
  if (code.includes('XAG') || code === 'SILVER') {
    return [
      { code: 'XAUUSD', label: 'Gold / USD', relationship: 'positive', note: 'Korelasi logam mulia utama' },
      { code: 'EURUSD', label: 'EUR / USD', relationship: 'positive', note: 'Sensitivitas Dolar AS' },
      { code: 'USDJPY', label: 'USD / JPY', relationship: 'inverse', note: 'Arah USD & yield obligasi AS' },
      { code: 'USOIL', label: 'WTI Crude Oil', relationship: 'positive', note: 'Siklus komoditas industri' },
      { code: 'GBPUSD', label: 'GBP / USD', relationship: 'positive', note: 'Beta mata uang mayor terhadap USD' },
    ];
  }
  if (code.includes('BTC') || code.includes('ETH') || code.includes('SOL')) {
    const list: CorrelatedAssetConfig[] = [
      { code: 'ETHUSD', label: 'Ethereum / USD', relationship: 'positive', note: 'Rotasi likuiditas altcoin utama' },
      { code: 'SOLUSD', label: 'Solana / USD', relationship: 'positive', note: 'Beta tinggi pasar kripto' },
      { code: 'NAS100', label: 'Nasdaq 100', relationship: 'positive', note: 'Sentimen aset risiko teknologi AS' },
      { code: 'XAUUSD', label: 'Gold / USD', relationship: 'context', note: 'Perbandingan aset store-of-value' },
      { code: 'EURUSD', label: 'EUR / USD', relationship: 'positive', note: 'Arah Dolar AS global' },
      { code: 'USDJPY', label: 'USD / JPY', relationship: 'inverse', note: 'Likuiditas carry trade global' },
    ];
    return list.filter((c) => c.code !== code);
  }
  if (code.includes('EURUSD')) {
    return [
      { code: 'GBPUSD', label: 'GBP / USD', relationship: 'positive', note: 'Korelasi kuat mata uang Eropa' },
      { code: 'USDCHF', label: 'USD / CHF', relationship: 'inverse', note: 'Cermin klasik invers terhadap EUR/USD' },
      { code: 'XAUUSD', label: 'Gold / USD', relationship: 'positive', note: 'Sama-sama berlawanan dengan Dolar AS' },
      { code: 'USDJPY', label: 'USD / JPY', relationship: 'inverse', note: 'Indikasi penguatan/pelemahan USD' },
      { code: 'AUDUSD', label: 'AUD / USD', relationship: 'positive', note: 'Sentimen risiko global vs USD' },
      { code: 'USDCAD', label: 'USD / CAD', relationship: 'inverse', note: 'Kontra arah kekuatan USD' },
    ];
  }
  if (code.includes('GBPUSD')) {
    return [
      { code: 'EURUSD', label: 'EUR / USD', relationship: 'positive', note: 'Pasangan Eropa paling berkorelasi' },
      { code: 'USDCHF', label: 'USD / CHF', relationship: 'inverse', note: 'Cermin kekuatan USD' },
      { code: 'XAUUSD', label: 'Gold / USD', relationship: 'positive', note: 'Sensitif terhadap indeks USD' },
      { code: 'USDJPY', label: 'USD / JPY', relationship: 'inverse', note: 'Arah USD terhadap safe-haven yen' },
      { code: 'AUDUSD', label: 'AUD / USD', relationship: 'positive', note: 'Risk-on / risk-off mayor' },
    ];
  }
  if (code.includes('JPY')) {
    const list: CorrelatedAssetConfig[] = [
      { code: 'XAUUSD', label: 'Gold / USD', relationship: 'inverse', note: 'Safe-haven & yield obligasi AS' },
      { code: 'EURUSD', label: 'EUR / USD', relationship: 'inverse', note: 'Arah Dolar AS berlawanan' },
      { code: 'USDCHF', label: 'USD / CHF', relationship: 'positive', note: 'Dolar AS terhadap mata uang defensif' },
      { code: 'GBPJPY', label: 'GBP / JPY', relationship: 'positive', note: 'Korelasi lintas pasangan Yen' },
      { code: 'USOIL', label: 'WTI Crude Oil', relationship: 'positive', note: 'Dampak biaya impor energi Jepang' },
    ];
    return list.filter((c) => c.code !== code);
  }
  const fallbackList: CorrelatedAssetConfig[] = [
    { code: 'XAUUSD', label: 'Gold / USD', relationship: 'context', note: 'Barometer risiko & lindung nilai' },
    { code: 'EURUSD', label: 'EUR / USD', relationship: 'context', note: 'Proksi utama kekuatan Dolar AS' },
    { code: 'USDJPY', label: 'USD / JPY', relationship: 'context', note: 'Indikator yield AS & sentimen yen' },
    { code: 'BTCUSD', label: 'Bitcoin / USD', relationship: 'context', note: 'Sentimen likuiditas & risiko global' },
    { code: 'USOIL', label: 'WTI Crude Oil', relationship: 'context', note: 'Barometer komoditas & inflasi' },
  ];
  return fallbackList.filter((c) => c.code !== code);
}

export async function fetchLiveCorrelations(
  symbolCode: string,
  primaryBias: 'bullish' | 'bearish' | 'neutral'
): Promise<CorrelatedAssetLiveQuote[]> {
  const configs = getCorrelatedPairsForSymbol(symbolCode);
  const quotes = await Promise.all(configs.map((c) => fetchIsolatedLiveQuote(c.code)));
  return configs.map((cfg, idx) => {
    const q = quotes[idx];
    if (!q) {
      return {
        ...cfg,
        price: null,
        changePct: null,
        direction: 'flat',
        alignment: 'menunggu',
        updatedAt: null,
      };
    }
    let alignment: CorrelatedAssetLiveQuote['alignment'] = 'netral';
    if (primaryBias === 'neutral' || q.direction === 'flat') {
      alignment = 'netral';
    } else if (cfg.relationship === 'positive') {
      const sameDir =
        (primaryBias === 'bullish' && q.direction === 'up') ||
        (primaryBias === 'bearish' && q.direction === 'down');
      alignment = sameDir ? 'searah' : 'berlawanan';
    } else if (cfg.relationship === 'inverse') {
      const inverseValid =
        (primaryBias === 'bullish' && q.direction === 'down') ||
        (primaryBias === 'bearish' && q.direction === 'up');
      alignment = inverseValid ? 'searah' : 'berlawanan';
    } else {
      alignment = q.direction === 'up' ? 'searah' : 'berlawanan';
    }
    return {
      ...cfg,
      price: q.price,
      changePct: q.dayDiffPercent,
      direction: q.direction,
      alignment,
      updatedAt: q.updatedAt,
    };
  });
}

function parseNumericToken(raw: string): number | null {
  let cleaned = String(raw || '')
    .replace(/[$_\s]/g, '')
    .replace(/[.,]+$/, '')
    .trim();
  if (!cleaned) return null;

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    // Whichever separator appears last is the decimal separator
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    // Single comma followed by 1-2 or 4+ digits -> decimal separator; 3 digits at end could be thousands
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length !== 3) {
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot && !hasComma) {
    const parts = cleaned.split('.');
    // Indonesian thousands format like 47.393 or 3.576 -> only strip if multiple dots
    if (parts.length > 2) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function stripMarkdownForParsing(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/`/g, '')
    .replace(/(^|\s)\*(?=\S)|(?<=\S)\*(\s|$)/g, '$1$2')
    .replace(/[•·▪◦]+/g, ' ');
}

function isPriceNearRef(val: number | null, referencePrice: number): val is number {
  if (val === null || !Number.isFinite(val) || val <= 0) return false;
  if (!(referencePrice > 0)) return true;
  const ratio = val / referencePrice;
  return ratio >= 0.4 && ratio <= 2.5;
}

function formatRiskRewardRatio(entry: number, sl: number | null, tp: number): string | undefined {
  if (!sl || !Number.isFinite(entry) || !Number.isFinite(sl) || !Number.isFinite(tp)) return undefined;
  const risk = Math.abs(entry - sl);
  const reward = Math.abs(tp - entry);
  if (!(risk > 0) || !(reward > 0)) return undefined;
  const rr = reward / risk;
  if (!Number.isFinite(rr) || rr <= 0 || rr >= 50) return undefined;
  return `1:${rr.toFixed(2)}`;
}

/**
 * Extracts structured trade setup (BUY / SELL / BUY LIMIT / SELL LIMIT / BUY STOP / SELL STOP)
 * including multiple TP targets and individual Risk:Reward ratios from AI analysis text and/or chart drawing commands.
 */
export function extractSetupFromMapping(
  text: string,
  commands: RawAiChartDrawingCommand[],
  referencePrice: number,
  decimals: number
): FeedExtractedSetup | null {
  const sourceText = stripMarkdownForParsing(text);

  // 1. Detect explicit order type
  let orderType: BacktestOrderType | null = null;
  if (/\bBUY\s*LIMIT\b/i.test(sourceText)) orderType = 'BUY_LIMIT';
  else if (/\bSELL\s*LIMIT\b/i.test(sourceText)) orderType = 'SELL_LIMIT';
  else if (/\bBUY\s*STOP\b/i.test(sourceText)) orderType = 'BUY_STOP';
  else if (/\bSELL\s*STOP\b/i.test(sourceText)) orderType = 'SELL_STOP';
  else if (
    /\b(?:SETUP|ORDER(?:\s*TYPE)?|POSISI|SINYAL|REKOMENDASI|ACTION|ARAH|BIAS)\s*[:=\-]?\s*BUY\b/i.test(sourceText) ||
    /\bBUY\s+NOW\b/i.test(sourceText)
  ) {
    orderType = 'BUY';
  } else if (
    /\b(?:SETUP|ORDER(?:\s*TYPE)?|POSISI|SINYAL|REKOMENDASI|ACTION|ARAH|BIAS)\s*[:=\-]?\s*SELL\b/i.test(sourceText) ||
    /\bSELL\s+NOW\b/i.test(sourceText)
  ) {
    orderType = 'SELL';
  }

  // Fallback: detect from long/short position drawing commands
  if (!orderType && Array.isArray(commands)) {
    for (const cmd of commands) {
      const tool = String(cmd.tool || '').toLowerCase();
      const lbl = String(cmd.label || '').toUpperCase();
      if (tool.includes('long_position') || lbl.includes('BUY LIMIT') || lbl.includes('BUY STOP')) {
        orderType = lbl.includes('LIMIT') ? 'BUY_LIMIT' : lbl.includes('STOP') ? 'BUY_STOP' : 'BUY';
        break;
      }
      if (tool.includes('short_position') || lbl.includes('SELL LIMIT') || lbl.includes('SELL STOP')) {
        orderType = lbl.includes('LIMIT') ? 'SELL_LIMIT' : lbl.includes('STOP') ? 'SELL_STOP' : 'SELL';
        break;
      }
    }
  }

  if (!orderType) return null;

  const side: 'BUY' | 'SELL' = orderType.startsWith('BUY') ? 'BUY' : 'SELL';
  const orderMode: 'market' | 'pending' = orderType === 'BUY' || orderType === 'SELL' ? 'market' : 'pending';

  const grabPrice = (patterns: RegExp[]): number | null => {
    for (const re of patterns) {
      const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
      const globalRe = new RegExp(re.source, flags);
      let m: RegExpExecArray | null;
      while ((m = globalRe.exec(sourceText)) !== null) {
        if (!m[1]) continue;
        const val = parseNumericToken(m[1]);
        if (isPriceNearRef(val, referencePrice)) {
          return Number(val.toFixed(decimals));
        }
      }
    }
    return null;
  };

  // Prefer structured line-level matches first (e.g. "- Entry: 3576.60")
  let entryPrice = grabPrice([
    /^\s*(?:[-–—]|\d+[.)])?\s*(?:entry(?:\s*(?:price|point|zone|zona|area))?|ep|harga\s*masuk|area\s*entry|trigger)\s*(?:\([^)]*\))?\s*[:=\-]\s*(?:sekitar|di|at|~)?\s*\$?(\d[\d.,]*)/im,
    /\b(?:entry(?:\s*(?:price|point|zone|zona|area))?|ep|harga\s*masuk|area\s*entry|trigger)\s*(?:\([^)]*\))?\s*(?:di|at|:|=|-|sekitar|~)+\s*\$?(\d[\d.,]*)/i,
  ]);
  let stopLoss = grabPrice([
    /^\s*(?:[-–—]|\d+[.)])?\s*(?:stop\s*loss|sl|invalidasi)\s*(?:\([^)]*\))?\s*[:=\-]\s*(?:sekitar|di|at|~)?\s*\$?(\d[\d.,]*)/im,
    /\b(?:stop\s*loss|sl|invalidasi)\s*(?:\([^)]*\))?\s*(?:di|at|:|=|-|sekitar|~)+\s*\$?(\d[\d.,]*)/i,
  ]);

  // Extract ALL numbered and unnumbered TP targets from text
  const rawTargets: Array<{ index: number; price: number; explicitLabel?: string }> = [];
  const pushRawTarget = (index: number, price: number | null, explicitLabel?: string) => {
    if (!isPriceNearRef(price, referencePrice)) return;
    const rounded = Number(price.toFixed(decimals));
    if (rawTargets.some((t) => Math.abs(t.price - rounded) < Math.pow(10, -decimals) * 0.5)) {
      return;
    }
    rawTargets.push({ index, price: rounded, explicitLabel });
  };

  // 1) Numbered TP targets: TP1, TP 2, Take Profit 3, Target 1, etc.
  const numberedTpRe = /\b(?:tp|take\s*profit|target(?:\s*profit)?)\s*(\d+)\s*(?:\([^)]*\))?\s*(?:di|at|:|=|-|sekitar|~)+\s*\$?(\d[\d.,]*)/gi;
  let tpMatch: RegExpExecArray | null;
  while ((tpMatch = numberedTpRe.exec(sourceText)) !== null) {
    const idx = Number(tpMatch[1]);
    if (!Number.isFinite(idx) || idx < 1 || idx > 10) continue;
    pushRawTarget(idx, parseNumericToken(tpMatch[2]), `Take Profit ${idx}`);
  }

  // 2) Unnumbered TP targets (only if no numbered targets found yet, or to catch standalone TP)
  if (rawTargets.length === 0) {
    const singleTpRe = /\b(?:take\s*profit|tp)\s*(?:\([^)]*\))?\s*(?:di|at|:|=|-|sekitar|~)+\s*\$?(\d[\d.,]*)/gi;
    while ((tpMatch = singleTpRe.exec(sourceText)) !== null) {
      pushRawTarget(rawTargets.length + 1, parseNumericToken(tpMatch[1]));
    }
  }

  // 3) Read explicit entry / sl / tp / tp1 / tp2 / tp3 fields from chart-draw commands
  //    (especially `long_position` / `short_position` and nested `ai_sandbox.shapes[]`)
  const inspectCommand = (cmd: any) => {
    if (!cmd || typeof cmd !== 'object') return;
    const tool = String(cmd.tool || cmd.kind || '').toLowerCase();
    const lbl = String(cmd.label || '').toLowerCase();

    if (tool === 'long_position' || tool === 'short_position') {
      const cEntry = Number(cmd.entry ?? cmd.price ?? cmd.price1 ?? 0);
      const cSl = Number(cmd.sl ?? cmd.stopLoss ?? 0);
      const cTp = Number(cmd.tp ?? cmd.takeProfit ?? 0);
      const cTp1 = Number(cmd.tp1 ?? 0);
      const cTp2 = Number(cmd.tp2 ?? 0);
      const cTp3 = Number(cmd.tp3 ?? 0);
      if (!entryPrice && isPriceNearRef(cEntry, referencePrice)) {
        entryPrice = Number(cEntry.toFixed(decimals));
      }
      if (!stopLoss && isPriceNearRef(cSl, referencePrice)) {
        stopLoss = Number(cSl.toFixed(decimals));
      }
      if (isPriceNearRef(cTp1, referencePrice)) pushRawTarget(1, cTp1, 'Take Profit 1');
      if (isPriceNearRef(cTp2, referencePrice)) pushRawTarget(2, cTp2, 'Take Profit 2');
      if (isPriceNearRef(cTp3, referencePrice)) pushRawTarget(3, cTp3, 'Take Profit 3');
      if (isPriceNearRef(cTp, referencePrice)) {
        pushRawTarget(rawTargets.length + 1, cTp);
      }
      return;
    }

    const px = Number(cmd.price ?? cmd.price1 ?? cmd.pts?.[0]?.price ?? 0);
    if (!isPriceNearRef(px, referencePrice)) return;
    if (!entryPrice && /\b(entry|buy\s*limit|sell\s*limit|buy\s*stop|sell\s*stop)\b/.test(lbl)) {
      entryPrice = Number(px.toFixed(decimals));
    }
    if (!stopLoss && /\b(sl|stop\s*loss|invalid)\b/.test(lbl)) {
      stopLoss = Number(px.toFixed(decimals));
    }
    const lblTpNum = /\b(?:tp|take\s*profit|target)\s*(\d+)\b/.exec(lbl);
    if (lblTpNum) {
      const idx = Number(lblTpNum[1]);
      if (idx >= 1 && idx <= 10) {
        pushRawTarget(idx, px, `Take Profit ${idx}`);
      }
    } else if (/\b(tp|take\s*profit|target)\b/.test(lbl)) {
      pushRawTarget(rawTargets.length + 1, px);
    }
  };

  if (Array.isArray(commands)) {
    for (const cmd of commands) {
      inspectCommand(cmd);
      if (String(cmd?.tool || '').toLowerCase() === 'ai_sandbox' && Array.isArray(cmd?.shapes)) {
        for (const sh of cmd.shapes) {
          inspectCommand(sh);
        }
      }
    }
  }

  const finalEntry = entryPrice ?? (referencePrice > 0 ? Number(referencePrice.toFixed(decimals)) : 0);
  if (!finalEntry) return null;

  // Sort targets by direction from entry (closest to farthest), re-label cleanly as Take Profit 1, 2, 3...
  const sortedTargets = rawTargets
    .filter((t) => Math.abs(t.price - finalEntry) > 0)
    .sort((a, b) => {
      if (side === 'BUY') return a.price - b.price;
      return b.price - a.price;
    });

  // Also grab any explicit R:R strings from text as fallback if stopLoss is missing
  const explicitRrByTp = new Map<number, string>();
  const rrPairRe = /\b1\s*:\s*(\d+(?:[.,]\d+)?)\s*(?:ke|to|for|at|->|→)?\s*(?:tp|target)\s*(\d+)\b/gi;
  let rrMatch: RegExpExecArray | null;
  while ((rrMatch = rrPairRe.exec(sourceText)) !== null) {
    const rrNum = parseNumericToken(rrMatch[1]);
    const tpIdx = Number(rrMatch[2]);
    if (rrNum && tpIdx >= 1 && tpIdx <= 10) {
      explicitRrByTp.set(tpIdx, `1:${rrNum.toFixed(2)}`);
    }
  }

  const takeProfits: FeedTakeProfitTarget[] = sortedTargets.map((t, i) => {
    const idx = i + 1;
    const computedRr = formatRiskRewardRatio(finalEntry, stopLoss, t.price);
    return {
      label: `Take Profit ${idx}`,
      price: t.price,
      riskReward: computedRr || explicitRrByTp.get(idx),
    };
  });

  const takeProfit = takeProfits[0]?.price ?? null;
  const takeProfit2 = takeProfits[1]?.price ?? undefined;
  const takeProfit3 = takeProfits[2]?.price ?? undefined;

  let riskReward = takeProfits[0]?.riskReward;
  if (!riskReward) {
    const fallbackRrMatch = /\b(?:risk\s*[:/]?\s*reward|r\s*:\s*r)\b[^\n]{0,40}?\b1\s*:\s*(\d+(?:[.,]\d+)?)/i.exec(sourceText);
    if (fallbackRrMatch && fallbackRrMatch[1]) {
      const rrNum = parseNumericToken(fallbackRrMatch[1]);
      if (rrNum && rrNum > 0 && rrNum < 50) {
        riskReward = `1:${rrNum.toFixed(2)}`;
      }
    }
  }

  return {
    orderType,
    side,
    orderMode,
    entryPrice: finalEntry,
    stopLoss,
    takeProfit,
    takeProfit2,
    takeProfit3,
    takeProfits: takeProfits.length > 0 ? takeProfits : undefined,
    riskReward,
  };
}

export function extractKeyLevels(
  commands: RawAiChartDrawingCommand[],
  setup: FeedExtractedSetup | null,
  decimals: number,
  analysisText: string = '',
  referencePrice: number = 0
): FeedKeyLevel[] {
  const levels: FeedKeyLevel[] = [];
  const seen = new Set<string>();
  const pushLevel = (
    label: string,
    price: number,
    kind: FeedKeyLevel['kind'],
    priceMax?: number
  ) => {
    if (!Number.isFinite(price) || price <= 0) return;
    const rounded = Number(price.toFixed(decimals));
    const roundedMax =
      priceMax && Number.isFinite(priceMax) && priceMax > 0
        ? Number(priceMax.toFixed(decimals))
        : undefined;
    const low = roundedMax && roundedMax < rounded ? roundedMax : rounded;
    const high = roundedMax && roundedMax !== rounded ? Math.max(rounded, roundedMax) : undefined;
    const key = `${kind}:${low}:${high ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    levels.push({ label: label.slice(0, 44), price: low, priceMax: high, kind });
  };

  if (setup) {
    pushLevel(`Entry (${setup.orderType.replace('_', ' ')})`, setup.entryPrice, 'entry');
    if (setup.stopLoss) pushLevel('Stop Loss', setup.stopLoss, 'sl');
    if (Array.isArray(setup.takeProfits) && setup.takeProfits.length > 0) {
      setup.takeProfits.forEach((tp, idx) => {
        pushLevel(tp.label || `Take Profit ${idx + 1}`, tp.price, 'tp');
      });
    } else {
      if (setup.takeProfit) pushLevel('Take Profit 1', setup.takeProfit, 'tp');
      if (setup.takeProfit2) pushLevel('Take Profit 2', setup.takeProfit2, 'tp');
      if (setup.takeProfit3) pushLevel('Take Profit 3', setup.takeProfit3, 'tp');
    }
  }

  const classifyKind = (lbl: string): FeedKeyLevel['kind'] => {
    const lower = lbl.toLowerCase();
    if (lower.includes('res') || lower.includes('supply') || lower.includes('swing high') || /\b(r1|r2|r3|bsl|pdh)\b/.test(lower)) return 'resistance';
    if (lower.includes('sup') || lower.includes('demand') || lower.includes('swing low') || /\b(s1|s2|s3|ssl|pdl)\b/.test(lower)) return 'support';
    if (lower.includes('ob') || lower.includes('fvg') || lower.includes('ifvg') || lower.includes('zone') || lower.includes('zona') || lower.includes('order block')) return 'zone';
    if (/\bsl\b|stop\s*loss|invalid/.test(lower)) return 'sl';
    if (/\btp\b|\btp\d|take\s*profit/.test(lower)) return 'tp';
    if (/\bentry\b/.test(lower)) return 'entry';
    return 'pivot';
  };

  // Parse "Level penting:" / "Key Levels:" section from analysis text (supports single prices & ranges)
  if (analysisText) {
    const cleanText = stripMarkdownForParsing(analysisText);
    const lines = cleanText.split('\n');
    let inLevelsSection = false;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^(?:level\s*penting|level\s*kunci|key\s*levels?)\s*:?\s*$/i.test(line)) {
        inLevelsSection = true;
        continue;
      }
      if (inLevelsSection && /^[A-Za-z][A-Za-z\s]+:\s*$/.test(line)) {
        inLevelsSection = false;
        continue;
      }
      if (!inLevelsSection) continue;

      const m = /^(?:[-–—]|\d+[.)])?\s*([^:\n]{2,42}):\s*\$?(\d[\d.,]*)(?:\s*[-–—]\s*\$?(\d[\d.,]*))?/.exec(line);
      if (m) {
        const lbl = m[1].trim();
        const p1 = parseNumericToken(m[2]);
        const p2 = m[3] ? parseNumericToken(m[3]) : null;
        if (isPriceNearRef(p1, referencePrice)) {
          pushLevel(lbl, p1, classifyKind(lbl), isPriceNearRef(p2, referencePrice) ? p2 : undefined);
        }
      }
      if (levels.length >= 14) break;
    }
  }

  const pushFromCommand = (cmd: any) => {
    if (!cmd || typeof cmd !== 'object') return;
    if (levels.length >= 14) return;
    const tool = String(cmd.tool || cmd.kind || '').toLowerCase();
    if (tool === 'long_position' || tool === 'short_position') return;
    const lbl = String(cmd.label || cmd.tool || '').trim();
    if (!lbl || /^(bos|choch|hh|hl|lh|ll|eq|ssl|bsl|text|polyline|line|arrow)$/i.test(lbl)) return;
    const p1 = Number(cmd.price ?? cmd.price1 ?? cmd.pts?.[0]?.price ?? 0);
    const p2 = Number(cmd.price2 ?? 0);
    if (!isPriceNearRef(p1, referencePrice)) return;
    pushLevel(
      lbl,
      p1,
      classifyKind(lbl),
      isPriceNearRef(p2, referencePrice) && Math.abs(p2 - p1) > 0 ? p2 : undefined
    );
  };

  if (Array.isArray(commands)) {
    for (const cmd of commands) {
      pushFromCommand(cmd);
      if (String(cmd?.tool || '').toLowerCase() === 'ai_sandbox' && Array.isArray(cmd?.shapes)) {
        for (const sh of cmd.shapes) {
          pushFromCommand(sh);
        }
      }
      if (levels.length >= 14) break;
    }
  }

  return levels;
}

function inferBias(text: string, setup: FeedExtractedSetup | null): 'bullish' | 'bearish' | 'neutral' {
  if (setup) return setup.side === 'BUY' ? 'bullish' : 'bearish';
  const bullHits = (text.match(/\b(bullish|uptrend|buy|akumulasi|accumulation|rebound|kenaikan|naik)\b/gi) || []).length;
  const bearHits = (text.match(/\b(bearish|downtrend|sell|distribusi|distribution|breakdown|tekanan jual|turun)\b/gi) || []).length;
  if (bullHits >= bearHits + 2) return 'bullish';
  if (bearHits >= bullHits + 2) return 'bearish';
  if (bullHits > bearHits) return 'bullish';
  if (bearHits > bullHits) return 'bearish';
  return 'neutral';
}

function extractHeadline(text: string, symbolCode: string, tfLabel: string): string {
  const firstLine = String(text || '')
    .split('\n')
    .map((l) => l.replace(/^[#*\-•\s]+/, '').replace(/\*\*/g, '').trim())
    .find((l) => l.length >= 12 && l.length <= 120);
  if (firstLine) {
    return firstLine.length > 92 ? `${firstLine.slice(0, 89)}...` : firstLine;
  }
  return `Mapping ${symbolCode} · ${tfLabel}`;
}

/**
 * Uses the user's selected AI model to generate or refine a professional mapping prompt.
 */
export async function generateAiMappingPrompt(
  symbolCode: string,
  granularity: number,
  seedHint: string,
  modelId?: string
): Promise<string> {
  const symbolInfo = resolveFeedSymbolInfo(symbolCode);
  const tfLabel = humanTf(undefined, granularity);
  const bars = await fetchIsolatedLiveBars(symbolInfo.code, granularity, 40).catch(() => []);
  const liveQuote = await fetchIsolatedLiveQuote(symbolInfo.code);
  const candles: Candle[] = bars.map((b) => ({
    time: b.time,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));

  const seedWantsTrading = !seedHint.trim() || isTradingMappingPrompt(seedHint);
  const promptRequest = seedWantsTrading
    ? [
        `Buatkan 1 perintah (prompt) analisa & mapping chart trading dalam bahasa Indonesia untuk pair ${symbolInfo.code} timeframe ${tfLabel}.`,
        seedHint.trim() ? `Fokus pengguna: "${seedHint.trim()}".` : 'Fokus: struktur market, zona kunci, dan skenario setup yang jelas.',
        'Tulis HANYA isi prompt-nya saja dalam 2–3 kalimat padat dan siap pakai (tanpa sapaan, tanpa pembukaan, tanpa blok ```chart-draw).',
      ].join(' ')
    : [
        `Sempurnakan ide perintah berikut menjadi 1 prompt bahasa Indonesia yang jelas, ringkas, dan siap dipakai: "${seedHint.trim()}".`,
        'Jangan menambahkan instruksi trading/mapping bila tidak diminta. Tulis HANYA isi prompt-nya saja dalam 1–2 kalimat (tanpa sapaan, tanpa blok ```chart-draw).',
      ].join(' ');

  const res = await aiChatService.sendChatMessage(
    promptRequest,
    {
      currentSymbol: symbolInfo,
      granularity,
      livePrice: liveQuote?.price ?? (candles.length > 0 ? candles[candles.length - 1].close : null),
      candles,
      smcSettings: DEFAULT_SMC_MTF_SETTINGS,
    },
    [],
    undefined,
    {
      zrouterModel: modelId || undefined,
      disableAgent: true,
    }
  );

  return res.response
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .trim();
}

/**
 * Executes a full fresh live AI mapping for the feed (isolated from main Chart tab!).
 */
export async function generateFeedMappingItem(params: {
  settings: FeedMappingSettings;
  symbolCode?: string;
  granularity?: number;
  trigger: 'manual' | 'scheduled';
  existingItem?: FeedMappingItem;
}): Promise<FeedMappingItem> {
  const { settings, trigger, existingItem } = params;
  const symbolInfo = resolveFeedSymbolInfo(params.symbolCode || existingItem?.symbolCode || settings.symbolCode);
  const granularity = params.granularity || existingItem?.granularity || settings.granularity || 3600;
  const tfLabel = humanTf(undefined, granularity);
  const fetchLimit = 300;

  const [bars, liveQuote] = await Promise.all([
    fetchIsolatedLiveBars(symbolInfo.code, granularity, fetchLimit),
    fetchIsolatedLiveQuote(symbolInfo.code),
  ]);

  if (bars.length < 10) {
    throw new Error(`Data candle live untuk ${symbolInfo.code} (${tfLabel}) belum mencukupi.`);
  }

  const windowBars = bars;
  const latestBar = windowBars[windowBars.length - 1];
  const refPrice = liveQuote?.price ?? latestBar.close;
  const sessionInfo = getActiveSessionLabel(settings.sessions);

  const candles: Candle[] = windowBars.map((b) => ({
    time: b.time,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));

  const userPrompt = (
    existingItem ? existingItem.promptUsed || settings.customPrompt : settings.customPrompt
  ).trim();

  if (!userPrompt) {
    throw new Error('Tuliskan perintah terlebih dahulu di menu Pengaturan.');
  }

  const promptIsTrading = isTradingMappingPrompt(userPrompt);
  const outgoingPrompt =
    existingItem && promptIsTrading
      ? `${userPrompt}\n\nCatatan pembaruan: bandingkan kondisi harga sekarang (${refPrice.toFixed(symbolInfo.decimals)}) dengan sebelumnya (${existingItem.entryPriceRef.toFixed(symbolInfo.decimals)}).`
      : userPrompt;

  const aiRes = await aiChatService.sendChatMessage(
    outgoingPrompt,
    {
      currentSymbol: symbolInfo,
      granularity,
      livePrice: refPrice,
      candles,
      smcSettings: DEFAULT_SMC_MTF_SETTINGS,
    },
    [],
    undefined,
    {
      zrouterModel: settings.selectedModelId || undefined,
      disableAgent: true,
    }
  );

  const commands: RawAiChartDrawingCommand[] = Array.isArray(aiRes.chartDrawings)
    ? aiRes.chartDrawings
    : [];

  const rawSetup = extractSetupFromMapping(aiRes.response, commands, refPrice, symbolInfo.decimals);
  const contentMode = detectFeedContentMode(userPrompt, commands, rawSetup);

  const isMappingMode = contentMode === 'mapping';
  const setup = isMappingMode ? rawSetup : null;
  const bias = isMappingMode ? inferBias(aiRes.response, setup) : 'neutral';
  const keyLevels = isMappingMode
    ? extractKeyLevels(commands, setup, symbolInfo.decimals, aiRes.response, refPrice)
    : [];

  const title = isMappingMode
    ? extractHeadline(aiRes.response, symbolInfo.code, tfLabel)
    : contentMode === 'drawing'
      ? formatPromptTitle(userPrompt, `Ilustrasi ${symbolInfo.code}`)
      : formatPromptTitle(userPrompt, extractHeadline(aiRes.response, symbolInfo.code, tfLabel));

  const summaryClean = aiRes.response
    .split('\n')
    .map((l) => l.replace(/^[#*\-•\s]+/, '').replace(/\*\*/g, '').trim())
    .filter((l) => l.length > 16 && l !== title)
    .slice(0, 2)
    .join(' ')
    .slice(0, 220);

  const nowMs = Date.now();
  const basePriceRef = existingItem ? existingItem.entryPriceRef : refPrice;
  const priceChangePct =
    basePriceRef > 0 ? ((refPrice - basePriceRef) / basePriceRef) * 100 : 0;

  const fallbackRevSummary = isMappingMode
    ? `Pembaruan mapping ${symbolInfo.code} (${tfLabel})`
    : contentMode === 'drawing'
      ? `Pembaruan ilustrasi: ${title}`
      : `Pembaruan respon AI`;

  const newRevision = {
    id: `rev_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowMs,
    trigger: existingItem ? (trigger === 'scheduled' ? 'scheduled' : 'manual') : 'initial',
    sessionLabel: sessionInfo.label,
    livePrice: refPrice,
    priceChangePct,
    bias,
    summary: summaryClean || fallbackRevSummary,
    modelName: aiRes.modelName || aiRes.model || 'AI Model',
  } as const;

  if (existingItem) {
    return {
      ...existingItem,
      contentMode,
      title,
      updatedAt: nowMs,
      sessionKey: sessionInfo.key,
      sessionLabel: sessionInfo.label,
      modelId: aiRes.model || settings.selectedModelId,
      modelName: aiRes.modelName || aiRes.model || existingItem.modelName,
      promptUsed: userPrompt,
      bias,
      summary: summaryClean || existingItem.summary,
      fullAnalysis: aiRes.response,
      latestPrice: refPrice,
      priceRangeStartTime: windowBars[0].time,
      priceRangeEndTime: latestBar.time,
      maxBarsWindow: windowBars.length,
      rawCommands: commands.length > 0 ? commands : existingItem.rawCommands,
      setup: isMappingMode ? setup || existingItem.setup : null,
      keyLevels: isMappingMode
        ? keyLevels.length > 0
          ? keyLevels
          : existingItem.keyLevels
        : [],
      revisions: [newRevision, ...existingItem.revisions].slice(0, 30),
      updateCount: (existingItem.updateCount || 1) + 1,
    };
  }

  return {
    id: `feed_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    contentMode,
    title,
    symbolId: symbolInfo.id,
    symbolCode: symbolInfo.code,
    symbolName: symbolInfo.nameId || symbolInfo.name,
    decimals: symbolInfo.decimals,
    granularity,
    timeframeLabel: tfLabel,
    createdAt: nowMs,
    updatedAt: nowMs,
    sessionKey: sessionInfo.key,
    sessionLabel: sessionInfo.label,
    modelId: aiRes.model || settings.selectedModelId,
    modelName: aiRes.modelName || aiRes.model || 'AI Model',
    promptUsed: userPrompt,
    bias,
    summary: summaryClean || fallbackRevSummary,
    fullAnalysis: aiRes.response,
    entryPriceRef: refPrice,
    latestPrice: refPrice,
    priceRangeStartTime: windowBars[0].time,
    priceRangeEndTime: latestBar.time,
    maxBarsWindow: windowBars.length,
    rawCommands: commands,
    setup,
    keyLevels,
    revisions: [newRevision],
    trigger,
    updateCount: 1,
    boostCount: 0,
    boostedByMe: false,
  };
}

export interface AiAutoMarketEvaluation {
  checked: boolean;
  shouldPublish: boolean;
  reason: string;
  urgency?: 'low' | 'medium' | 'high';
}

const AI_AUTO_MIN_CHECK_COOLDOWN_MS = 3 * 60_000;
const AI_AUTO_PERIODIC_RECHECK_MS = 20 * 60_000;

function computeCandleTelemetry(bars: FeedWindowBar[], refPrice: number) {
  const count = bars.length;
  const slice = bars.slice(-24);
  const ranges = slice.map((b) => Math.max(0, b.high - b.low));
  const avgRange = ranges.length > 0 ? ranges.reduce((a, b) => a + b, 0) / ranges.length : 0;
  const recent3 = bars.slice(-3);
  const recentRange =
    recent3.length > 0
      ? recent3.reduce((a, b) => a + Math.max(0, b.high - b.low), 0) / recent3.length
      : 0;
  const volatilityRatio = avgRange > 0 ? recentRange / avgRange : 1;

  const prevWindow = count > 22 ? bars.slice(-22, -2) : bars.slice(0, Math.max(1, count - 1));
  const prevHigh = prevWindow.length > 0 ? Math.max(...prevWindow.map((b) => b.high)) : refPrice;
  const prevLow = prevWindow.length > 0 ? Math.min(...prevWindow.map((b) => b.low)) : refPrice;
  const breakoutHigh = prevWindow.length >= 6 && refPrice > prevHigh;
  const breakdownLow = prevWindow.length >= 6 && refPrice < prevLow;

  const lastBar = bars[count - 1];
  const lastBody = Math.abs(lastBar.close - lastBar.open);
  const lastFullRange = Math.max(0, lastBar.high - lastBar.low);
  const upperWick = Math.max(0, lastBar.high - Math.max(lastBar.open, lastBar.close));
  const lowerWick = Math.max(0, Math.min(lastBar.open, lastBar.close) - lastBar.low);
  const hasRejectionWick =
    lastFullRange > 0 && Math.max(upperWick, lowerWick) / lastFullRange >= 0.58;
  const momentumBar = avgRange > 0 && lastBody >= avgRange * 1.15;

  return {
    atrApprox: avgRange,
    volatilityRatio: Number(volatilityRatio.toFixed(2)),
    breakoutHigh,
    breakdownLow,
    prevHigh,
    prevLow,
    hasRejectionWick,
    momentumBar,
  };
}

function parseAiGatekeeperJson(raw: string): {
  publish: boolean;
  reason: string;
  urgency: 'low' | 'medium' | 'high';
} | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]);
    if (typeof parsed?.publish !== 'boolean') return null;
    const urgencyRaw = String(parsed?.urgency || '').toLowerCase();
    const urgency: 'low' | 'medium' | 'high' =
      urgencyRaw === 'high' ? 'high' : urgencyRaw === 'medium' ? 'medium' : 'low';
    const reason = String(parsed?.reason || '')
      .replace(/\s+/g, ' ')
      .replace(/["<>`]/g, '')
      .trim()
      .slice(0, 160);
    return {
      publish: parsed.publish,
      reason: reason || (parsed.publish ? 'Momentum market signifikan terdeteksi AI.' : 'Kondisi market belum berubah signifikan.'),
      urgency,
    };
  } catch {
    return null;
  }
}

/**
 * Evaluates live market conditions and asks the selected AI model whether
 * a new Feed Mapping should automatically appear/refresh right now.
 * Uses a zero-cost candle pre-filter + cooldown to avoid wasteful API calls.
 */
export async function evaluateAiAutoMarketTrigger(params: {
  settings: FeedMappingSettings;
  latestItem: FeedMappingItem | null;
  nowMs?: number;
}): Promise<AiAutoMarketEvaluation> {
  const { settings, latestItem } = params;
  const nowMs = params.nowMs ?? Date.now();
  const userPrompt = (settings.customPrompt || '').trim();

  if (!settings.autoUpdateEnabled || settings.interval !== 'ai_auto' || !userPrompt) {
    return { checked: false, shouldPublish: false, reason: '' };
  }
  if (!isWithinEnabledFeedSession(settings, nowMs)) {
    return { checked: false, shouldPublish: false, reason: '' };
  }

  // Respect minimum cooldown between AI market evaluations
  const lastCheckAt = settings.lastAiCheckAt || 0;
  if (lastCheckAt > 0 && nowMs - lastCheckAt < AI_AUTO_MIN_CHECK_COOLDOWN_MS) {
    return { checked: false, shouldPublish: false, reason: '' };
  }

  // If no mapping exists yet for this pair, publish immediately without extra gatekeeper call
  if (!latestItem) {
    return {
      checked: true,
      shouldPublish: true,
      reason: 'Belum ada mapping aktif untuk pair ini, AI langsung membuat analisa awal.',
      urgency: 'high',
    };
  }

  const symbolInfo = resolveFeedSymbolInfo(settings.symbolCode);
  const granularities = normalizeGranularities(settings.granularities, settings.granularity);
  const primaryTf = granularities[0] || 3600;
  const tfLabel = humanTf(undefined, primaryTf);

  let bars: FeedWindowBar[] = [];
  let livePrice = latestItem.latestPrice || latestItem.entryPriceRef;
  try {
    const [fetchedBars, quote] = await Promise.all([
      fetchIsolatedLiveBars(symbolInfo.code, primaryTf, 60),
      fetchIsolatedLiveQuote(symbolInfo.code),
    ]);
    bars = fetchedBars;
    if (quote?.price && Number.isFinite(quote.price)) {
      livePrice = quote.price;
    } else if (bars.length > 0) {
      livePrice = bars[bars.length - 1].close;
    }
  } catch {
    return { checked: false, shouldPublish: false, reason: '' };
  }

  if (bars.length < 15 || !Number.isFinite(livePrice) || livePrice <= 0) {
    return { checked: false, shouldPublish: false, reason: '' };
  }

  const telemetry = computeCandleTelemetry(bars, livePrice);
  const refPrice = latestItem.entryPriceRef > 0 ? latestItem.entryPriceRef : livePrice;
  const priceDelta = livePrice - refPrice;
  const priceMovePct = refPrice > 0 ? (priceDelta / refPrice) * 100 : 0;
  const moveInAtr = telemetry.atrApprox > 0 ? Math.abs(priceDelta) / telemetry.atrApprox : 0;
  const minutesSinceLastPost = Math.max(0, Math.round((nowMs - latestItem.createdAt) / 60_000));
  const sessionInfo = getActiveSessionLabel(settings.sessions, new Date(nowMs));
  const sessionChanged = sessionInfo.key !== latestItem.sessionKey;

  let setupStatus = 'belum_ada_setup';
  const prevSetup = latestItem.setup;
  if (prevSetup) {
    const isBuy = prevSetup.side === 'BUY';
    if (typeof prevSetup.stopLoss === 'number') {
      const slHit = isBuy ? livePrice <= prevSetup.stopLoss : livePrice >= prevSetup.stopLoss;
      if (slHit) setupStatus = 'sl_tersentuh';
    }
    if (setupStatus === 'belum_ada_setup' && typeof prevSetup.takeProfit === 'number') {
      const tpHit = isBuy ? livePrice >= prevSetup.takeProfit : livePrice <= prevSetup.takeProfit;
      if (tpHit) setupStatus = 'tp_tersentuh';
    }
    if (setupStatus === 'belum_ada_setup' && prevSetup.orderMode === 'pending' && prevSetup.entryPrice > 0) {
      const distAtr =
        telemetry.atrApprox > 0 ? Math.abs(livePrice - prevSetup.entryPrice) / telemetry.atrApprox : 99;
      if (distAtr <= 0.35) setupStatus = 'harga_mendekati_entry';
    }
  }

  const marketShifted =
    moveInAtr >= 1.0 ||
    telemetry.breakoutHigh ||
    telemetry.breakdownLow ||
    telemetry.volatilityRatio >= 1.35 ||
    telemetry.hasRejectionWick ||
    telemetry.momentumBar ||
    sessionChanged ||
    setupStatus === 'sl_tersentuh' ||
    setupStatus === 'tp_tersentuh' ||
    setupStatus === 'harga_mendekati_entry';

  const periodicDue =
    lastCheckAt === 0
      ? minutesSinceLastPost >= 15
      : nowMs - lastCheckAt >= AI_AUTO_PERIODIC_RECHECK_MS;

  if (!marketShifted && !periodicDue) {
    return {
      checked: false,
      shouldPublish: false,
      reason: `Market masih stabil (gerak ${moveInAtr.toFixed(1)}× ATR, volatilitas ${telemetry.volatilityRatio}×).`,
    };
  }

  const snapshot = {
    pair: symbolInfo.code,
    timeframe: tfLabel,
    session: sessionInfo.label,
    sessionChanged,
    livePrice: Number(livePrice.toFixed(symbolInfo.decimals)),
    lastMappingPrice: Number(refPrice.toFixed(symbolInfo.decimals)),
    priceMovePct: Number(priceMovePct.toFixed(3)),
    moveInAtr: Number(moveInAtr.toFixed(2)),
    volatilityRatio: telemetry.volatilityRatio,
    breakoutHigh: telemetry.breakoutHigh,
    breakdownLow: telemetry.breakdownLow,
    hasRejectionWick: telemetry.hasRejectionWick,
    momentumBar: telemetry.momentumBar,
    minutesSinceLastPost,
    previousBias: latestItem.bias,
    setupStatus,
  };

  const gatePrompt = [
    'Anda adalah evaluator kondisi market otomatis untuk Feed Mapping MasterFX.',
    'Tugas: putuskan apakah PERLU memunculkan mapping analisa baru sekarang berdasarkan perubahan kondisi market nyata (hindari spam saat market sideways/sepi).',
    `Data market live: ${JSON.stringify(snapshot)}`,
    'Balas HANYA 1 objek JSON valid tanpa markdown/kode:',
    '{"publish": true|false, "urgency": "low"|"medium"|"high", "reason": "alasan singkat bahasa Indonesia maksimal 16 kata"}',
  ].join('\n');

  try {
    const res = await aiChatService.sendChatMessage(
      gatePrompt,
      {
        currentSymbol: symbolInfo,
        granularity: primaryTf,
        livePrice,
        candles: bars.slice(-20).map((b) => ({
          time: b.time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        })),
        smcSettings: DEFAULT_SMC_MTF_SETTINGS,
      },
      [],
      undefined,
      {
        zrouterModel: settings.selectedModelId || undefined,
        disableAgent: true,
        skipCache: true,
      }
    );

    const parsed = parseAiGatekeeperJson(res.response);
    if (!parsed) {
      return {
        checked: true,
        shouldPublish: false,
        reason: 'Evaluasi AI belum valid, menunggu perubahan market berikutnya.',
        urgency: 'low',
      };
    }

    return {
      checked: true,
      shouldPublish: parsed.publish,
      reason: parsed.reason,
      urgency: parsed.urgency,
    };
  } catch {
    return {
      checked: true,
      shouldPublish: false,
      reason: 'Gagal memeriksa kondisi market ke AI, mencoba lagi nanti.',
      urgency: 'low',
    };
  }
}
