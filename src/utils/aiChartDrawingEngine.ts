import type { Candle, SmcCalculatedOutput } from '../types';
import type { PenStroke } from '../components/MasterFxChart';
import {
  DEFAULT_ENGINE_FIB_CONFIG,
  DEFAULT_STATS_ITEMS_OFF,
  type PositionToolConfig,
} from './drawingToolsEngine';
import {
  AI_PLAN_STROKE_ID_PREFIX,
  parseAiExecutionPlan,
  type ParsedAiExecutionPlan,
} from './aiExecutionPlanParser';

export type AiAllowedToolId =
  | 'horizontal'
  | 'horizontal_ray'
  | 'trendline'
  | 'ray'
  | 'rectangle'
  | 'fib_retracement'
  | 'long_position'
  | 'short_position'
  | 'arrow'
  | 'callout'
  | 'price_note';

export type AiDrawingTone = 'bull' | 'bear' | 'neutral' | 'gold' | 'violet';

export interface RawAiChartDrawingCommand {
  tool: AiAllowedToolId;
  label?: string;
  tone?: AiDrawingTone;
  color?: string;
  style?: 'solid' | 'dashed' | 'dotted';
  /** Start/primary price (or zone top/bottom) */
  price?: number;
  price1?: number;
  price2?: number;
  /** For long_position / short_position */
  entry?: number;
  tp?: number;
  sl?: number;
  /** Optional relative candle offsets from latest bar (negative int, e.g. -25 = 25 bars ago, 0 = latest bar, +8 = future bars) */
  bar1?: number;
  bar2?: number;
  /** Optional explicit unix timestamps in seconds */
  time1?: number;
  time2?: number;
}

export interface BuildAiChartDrawingsParams {
  symbolId: string;
  symbolCode?: string;
  decimals: number;
  granularity: number;
  referencePrice: number;
  aiText: string;
  rawCommands?: RawAiChartDrawingCommand[];
  parsedPlan?: ParsedAiExecutionPlan | null;
  candles: Candle[];
  smcData?: SmcCalculatedOutput;
  isDarkTheme?: boolean;
}

export interface AiChartDrawingResult {
  strokes: PenStroke[];
  side: 'BUY' | 'SELL' | null;
  source: 'structured' | 'synthesized' | 'plan_only' | 'none';
  summaryLabels: string[];
}

const CHART_DRAW_BLOCK_REGEX = /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\s*([\s\S]*?)```/gi;
const CHART_DRAW_UNCLOSED_REGEX = /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\b[\s\S]*$/i;

const ALLOWED_TOOL_SET = new Set<AiAllowedToolId>([
  'horizontal',
  'horizontal_ray',
  'trendline',
  'ray',
  'rectangle',
  'fib_retracement',
  'long_position',
  'short_position',
  'arrow',
  'callout',
  'price_note',
]);

function getToneColor(tone: AiDrawingTone | undefined, isDark: boolean): string {
  switch (tone) {
    case 'bull':
      return isDark ? '#2dd4bf' : '#089981';
    case 'bear':
      return isDark ? '#fb7185' : '#f23645';
    case 'gold':
      return isDark ? '#f59e0b' : '#d97706';
    case 'violet':
      return isDark ? '#a78bfa' : '#7c3aed';
    case 'neutral':
    default:
      return isDark ? '#60a5fa' : '#475569';
  }
}

function getToneFillColor(tone: AiDrawingTone | undefined, isDark: boolean): string {
  switch (tone) {
    case 'bull':
      return isDark ? '#14b8a6' : '#089981';
    case 'bear':
      return isDark ? '#f43f5e' : '#f23645';
    case 'gold':
      return isDark ? '#f59e0b' : '#d97706';
    case 'violet':
      return isDark ? '#8b5cf6' : '#7c3aed';
    case 'neutral':
    default:
      return isDark ? '#3b82f6' : '#64748b';
  }
}

/** Compact instruction appended to AI prompt so models can emit real drawing commands. */
export function buildAiChartDrawPromptInstruction(): string {
  return `GAMBAR CHART OTOMATIS (khusus analisa teknikal/setup, bukan sapaan/bantuan menu): di akhir jawaban boleh tambahkan 1 blok JSON tersembunyi \`\`\`chart-draw [{"tool":"trendline|horizontal_ray|rectangle|fib_retracement|long_position|short_position|arrow","label":"singkat","tone":"bull|bear|neutral","price1":0,"price2":0,"bar1":-30,"bar2":0,"entry":0,"sl":0,"tp":0}]\`\`\` maksimal 6 objek dengan harga akurat.`;
}

/** True when user explicitly asks AI to draw/mark/illustrate on the chart. */
export function isExplicitChartDrawRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  return /\b(gambar|gambarkan|menggambar|tandai|tanda\s+di\s+chart|plot|lukis|coret|sketsa|draw|chart\s*draw|tarik\s+garis|pasang\s+garis|bikin\s+garis|tampilkan\s+di\s+chart|tunjuk\w*\s+di\s+chart|area\s+di\s+chart|zona\s+di\s+chart)\b/i.test(
    userMessage
  );
}

/** Remove any ```chart-draw ... ``` JSON blocks from text so chat UI and TTS stay clean. */
export function stripAiChartDrawBlocks(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(CHART_DRAW_BLOCK_REGEX, '')
    .replace(CHART_DRAW_UNCLOSED_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeToolAlias(rawTool: unknown): AiAllowedToolId | null {
  if (typeof rawTool !== 'string') return null;
  const s = rawTool.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (ALLOWED_TOOL_SET.has(s as AiAllowedToolId)) return s as AiAllowedToolId;
  if (s === 'hline' || s === 'horizontal_line' || s === 'support' || s === 'resistance') return 'horizontal';
  if (s === 'hray' || s === 'bos' || s === 'choch' || s === 'break') return 'horizontal_ray';
  if (s === 'trend' || s === 'trend_line' || s === 'line') return 'trendline';
  if (s === 'rect' || s === 'box' || s === 'zone' || s === 'ob' || s === 'fvg' || s === 'gap') return 'rectangle';
  if (s === 'fib' || s === 'fibo' || s === 'fibonacci' || s === 'fib_retracement') return 'fib_retracement';
  if (s === 'long' || s === 'buy_position' || s === 'buy') return 'long_position';
  if (s === 'short' || s === 'sell_position' || s === 'sell') return 'short_position';
  if (s === 'projection' || s === 'arrow_line') return 'arrow';
  if (s === 'note' || s === 'text' || s === 'label') return 'callout';
  return null;
}

function parseRawCommandsArray(jsonText: string): RawAiChartDrawingCommand[] {
  const trimmed = jsonText.trim();
  if (!trimmed) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Attempt forgiving bracket slice extraction
    const start = trimmed.indexOf('[');
    const end = trimmed.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return [];
      }
    } else {
      return [];
    }
  }

  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { drawings?: unknown }).drawings)
      ? (parsed as { drawings: unknown[] }).drawings
      : [];

  const result: RawAiChartDrawingCommand[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const tool = normalizeToolAlias(obj.tool ?? obj.toolId ?? obj.type);
    if (!tool) continue;

    const toNum = (v: unknown): number | undefined => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') {
        const cleaned = v.replace(/,/g, '').trim();
        const n = Number(cleaned);
        if (Number.isFinite(n)) return n;
      }
      return undefined;
    };

    const rawTone = typeof obj.tone === 'string' ? obj.tone.toLowerCase() : undefined;
    const tone: AiDrawingTone | undefined =
      rawTone === 'bull' || rawTone === 'bullish' || rawTone === 'buy' || rawTone === 'green'
        ? 'bull'
        : rawTone === 'bear' || rawTone === 'bearish' || rawTone === 'sell' || rawTone === 'red'
          ? 'bear'
          : rawTone === 'gold' || rawTone === 'amber' || rawTone === 'yellow'
            ? 'gold'
            : rawTone === 'violet' || rawTone === 'purple'
              ? 'violet'
              : rawTone === 'neutral' || rawTone === 'blue' || rawTone === 'slate'
                ? 'neutral'
                : undefined;

    const rawStyle = typeof obj.style === 'string' ? obj.style.toLowerCase() : undefined;
    const style: 'solid' | 'dashed' | 'dotted' | undefined =
      rawStyle === 'dashed' || rawStyle === 'dash'
        ? 'dashed'
        : rawStyle === 'dotted' || rawStyle === 'dot'
          ? 'dotted'
          : rawStyle === 'solid'
            ? 'solid'
            : undefined;

    result.push({
      tool,
      label: typeof obj.label === 'string' ? obj.label.trim().slice(0, 28) : undefined,
      tone,
      color: typeof obj.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(obj.color.trim()) ? obj.color.trim() : undefined,
      style,
      price: toNum(obj.price),
      price1: toNum(obj.price1 ?? obj.fromPrice ?? obj.top),
      price2: toNum(obj.price2 ?? obj.toPrice ?? obj.bottom),
      entry: toNum(obj.entry ?? obj.entryPrice),
      tp: toNum(obj.tp ?? obj.tpPrice ?? obj.takeProfit),
      sl: toNum(obj.sl ?? obj.slPrice ?? obj.stopLoss),
      bar1: toNum(obj.bar1 ?? obj.fromBar),
      bar2: toNum(obj.bar2 ?? obj.toBar),
      time1: toNum(obj.time1),
      time2: toNum(obj.time2),
    });

    if (result.length >= 9) break;
  }

  return result;
}

/**
 * Extracts structured ```chart-draw [...]``` commands from an AI response and returns
 * the cleaned Indonesian response text with zero raw JSON left behind.
 */
export function extractAndStripAiChartDrawBlocks(rawText: string): {
  cleanText: string;
  commands: RawAiChartDrawingCommand[];
} {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', commands: [] };
  }

  const commands: RawAiChartDrawingCommand[] = [];
  CHART_DRAW_BLOCK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CHART_DRAW_BLOCK_REGEX.exec(rawText)) !== null) {
    const parsed = parseRawCommandsArray(match[1] || '');
    for (const cmd of parsed) {
      if (commands.length < 9) commands.push(cmd);
    }
  }

  return {
    cleanText: stripAiChartDrawBlocks(rawText),
    commands,
  };
}

function isValidPrice(price: number | undefined, refPrice: number): price is number {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return false;
  if (refPrice > 0) {
    return price >= refPrice * 0.45 && price <= refPrice * 2.2;
  }
  return true;
}

function resolveTimeForOffset(candles: Candle[], granularity: number, offsetFromLast: number): number {
  const gran = Math.max(60, granularity || 300);
  if (!candles || candles.length === 0) {
    return Math.floor(Date.now() / 1000) + Math.round(offsetFromLast) * gran;
  }
  const lastIdx = candles.length - 1;
  const targetIdx = lastIdx + Math.round(offsetFromLast);
  if (targetIdx >= 0 && targetIdx <= lastIdx) {
    return Number(candles[targetIdx].time);
  }
  if (targetIdx < 0) {
    return Number(candles[0].time) + targetIdx * gran;
  }
  return Number(candles[lastIdx].time) + (targetIdx - lastIdx) * gran;
}

function findNearestCandleTime(candles: Candle[], candidateTime: number | undefined, fallbackOffset: number, granularity: number): number {
  if (typeof candidateTime === 'number' && Number.isFinite(candidateTime) && candidateTime > 1_000_000_000) {
    if (candles.length === 0) return Math.floor(candidateTime);
    const first = Number(candles[0].time);
    const last = Number(candles[candles.length - 1].time);
    const gran = Math.max(60, granularity || 300);
    if (candidateTime >= first - gran * 5 && candidateTime <= last + gran * 40) {
      return Math.floor(candidateTime);
    }
  }
  return resolveTimeForOffset(candles, granularity, fallbackOffset);
}

function buildDefaultAiPositionConfig(isDark: boolean): PositionToolConfig {
  return {
    accountSize: 1000,
    accountCurrency: 'USD',
    lotSize: 0.1,
    riskAmount: 20,
    riskMode: 'percent',
    leverage: 100,
    qtyPrecision: '0.01',
    targetFillColor: isDark ? '#10b981' : '#089981',
    targetFillOpacity: isDark ? 0.17 : 0.14,
    stopFillColor: isDark ? '#f43f5e' : '#f23645',
    stopFillOpacity: isDark ? 0.17 : 0.14,
    textColor: isDark ? '#e5e5e5' : '#131722',
    fontSize: 9.5,
    alwaysShowStats: true,
    compactStats: true,
    statsItems: {
      tpPriceOffset: true,
      tpPercentOffset: false,
      tpTickOffset: true,
      tpAmount: false,
      tpPl: false,
      openClosePl: false,
      quantity: false,
      riskRewardRatio: true,
      slPriceOffset: true,
      slPercentOffset: false,
      slTickOffset: true,
      slAmount: false,
      slPl: false,
    },
  };
}

function makeStrokeId(symbolId: string, key: string, idx: number): string {
  return `${AI_PLAN_STROKE_ID_PREFIX}${symbolId}_${idx}_${key.replace(/[^a-z0-9_]/gi, '').slice(0, 18)}`;
}

function makePoint(time: number | null, price: number) {
  return { x: 0, y: 0, time, price, logical: null };
}

function convertCommandToPenStroke(
  cmd: RawAiChartDrawingCommand,
  symbolId: string,
  idx: number,
  candles: Candle[],
  granularity: number,
  referencePrice: number,
  isDark: boolean
): PenStroke | null {
  const tone =
    cmd.tone ||
    (cmd.tool === 'long_position'
      ? 'bull'
      : cmd.tool === 'short_position'
        ? 'bear'
        : 'neutral');
  const color = cmd.color || getToneColor(tone, isDark);
  const fillColor = cmd.color || getToneFillColor(tone, isDark);
  const lineStyle = cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID';
  const labelText = cmd.label?.trim() || '';

  if (cmd.tool === 'long_position' || cmd.tool === 'short_position') {
    const isLong = cmd.tool === 'long_position';
    const entry = isValidPrice(cmd.entry, referencePrice)
      ? cmd.entry
      : isValidPrice(cmd.price ?? cmd.price1, referencePrice)
        ? (cmd.price ?? cmd.price1)!
        : referencePrice;
    if (!isValidPrice(entry, referencePrice)) return null;

    const fallbackSpan = Math.max(entry * 0.0035, 1e-5);
    const tp = isValidPrice(cmd.tp, referencePrice)
      ? cmd.tp
      : isLong
        ? entry + fallbackSpan * 2
        : entry - fallbackSpan * 2;
    const sl = isValidPrice(cmd.sl, referencePrice)
      ? cmd.sl
      : isLong
        ? entry - fallbackSpan
        : entry + fallbackSpan;

    const tStart = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -2, granularity);
    const tEnd = findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? 14, granularity);

    return {
      id: makeStrokeId(symbolId, isLong ? 'pos_long' : 'pos_short', idx),
      type: 'box',
      toolId: cmd.tool,
      color: isLong ? (isDark ? '#34d399' : '#089981') : isDark ? '#fb7185' : '#f23645',
      width: 1.5,
      lineStyle: 'DASHED',
      lineOpacity: 0.9,
      fillEnabled: true,
      fillColor,
      fillOpacity: 0.16,
      showBorder: true,
      showLabel: Boolean(labelText),
      labelText: labelText || (isLong ? 'Setup BUY' : 'Setup SELL'),
      textColor: color,
      fontSize: 9.5,
      textBold: true,
      alwaysShowStats: true,
      statsMode: 'show',
      statsItems: { ...DEFAULT_STATS_ITEMS_OFF },
      positionConfig: buildDefaultAiPositionConfig(isDark),
      tpPrice: tp,
      slPrice: sl,
      points: [makePoint(tStart, entry), makePoint(tEnd > tStart ? tEnd : resolveTimeForOffset(candles, granularity, 14), tp)],
    };
  }

  if (cmd.tool === 'horizontal' || cmd.tool === 'horizontal_ray') {
    const px = isValidPrice(cmd.price, referencePrice)
      ? cmd.price
      : isValidPrice(cmd.price1, referencePrice)
        ? cmd.price1
        : null;
    if (px === null) return null;
    const t1 = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -18, granularity);
    return {
      id: makeStrokeId(symbolId, cmd.tool === 'horizontal_ray' ? 'hray' : 'hline', idx),
      type: 'horizontal',
      toolId: cmd.tool,
      color,
      width: cmd.tool === 'horizontal_ray' ? 1.5 : 1.2,
      lineStyle: cmd.style ? lineStyle : 'DASHED',
      lineOpacity: 0.95,
      extendLeft: cmd.tool === 'horizontal',
      extendRight: true,
      showPriceLabels: true,
      showLabel: true,
      labelText: labelText || 'Level',
      textColor: color,
      fontSize: 9.5,
      textBold: true,
      textHAlign: cmd.tool === 'horizontal_ray' ? 'left' : 'right',
      textVAlign: 'top',
      points: [makePoint(cmd.tool === 'horizontal_ray' ? t1 : null, px)],
    };
  }

  if (cmd.tool === 'rectangle') {
    const p1 = cmd.price1 ?? cmd.price;
    const p2 = cmd.price2;
    if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;
    const top = Math.max(p1, p2);
    const bot = Math.min(p1, p2);
    if (Math.abs(top - bot) < 1e-10) return null;
    const t1 = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -24, granularity);
    const t2 = findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? 8, granularity);
    return {
      id: makeStrokeId(symbolId, 'zone', idx),
      type: 'box',
      toolId: 'rectangle',
      color,
      width: 1.2,
      lineStyle: cmd.style ? lineStyle : 'SOLID',
      lineOpacity: 0.82,
      fillEnabled: true,
      fillColor,
      fillOpacity: isDark ? 0.16 : 0.12,
      showBorder: true,
      showLabel: Boolean(labelText),
      labelText: labelText || 'Key Zone',
      textColor: color,
      fontSize: 9.5,
      textBold: true,
      textHAlign: 'left',
      textVAlign: 'top',
      points: [makePoint(Math.min(t1, t2), top), makePoint(Math.max(t1, t2) > Math.min(t1, t2) ? Math.max(t1, t2) : resolveTimeForOffset(candles, granularity, 8), bot)],
    };
  }

  if (cmd.tool === 'trendline' || cmd.tool === 'ray' || cmd.tool === 'arrow') {
    const p1 = cmd.price1 ?? cmd.price;
    const p2 = cmd.price2;
    if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;
    const t1 = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -36, granularity);
    const t2 = findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? (cmd.tool === 'arrow' ? 12 : -4), granularity);
    return {
      id: makeStrokeId(symbolId, cmd.tool, idx),
      type: cmd.tool === 'arrow' ? 'arrow' : 'line',
      toolId: cmd.tool,
      color,
      width: cmd.tool === 'arrow' ? 2 : 1.75,
      lineStyle: cmd.style ? lineStyle : 'SOLID',
      lineOpacity: 0.96,
      arrowHead: cmd.tool === 'arrow',
      rightArrow: cmd.tool === 'arrow',
      extendRight: cmd.tool === 'ray',
      showLabel: Boolean(labelText),
      labelText,
      textColor: color,
      fontSize: 9.5,
      textBold: true,
      textHAlign: 'center',
      textVAlign: 'top',
      points: [makePoint(t1, p1), makePoint(t2 !== t1 ? t2 : resolveTimeForOffset(candles, granularity, 8), p2)],
    };
  }

  if (cmd.tool === 'fib_retracement') {
    const p1 = cmd.price1 ?? cmd.price;
    const p2 = cmd.price2;
    if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;
    if (Math.abs(p1 - p2) < 1e-10) return null;
    const t1 = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -42, granularity);
    const t2 = findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? -2, granularity);
    return {
      id: makeStrokeId(symbolId, 'fib', idx),
      type: 'fib',
      toolId: 'fib_retracement',
      color: isDark ? '#94a3b8' : '#475569',
      width: 1,
      lineStyle: 'SOLID',
      lineOpacity: 0.85,
      showLabel: Boolean(labelText),
      labelText: labelText || 'Fib OTE',
      textColor: color,
      fontSize: 9,
      textBold: true,
      fibConfig: {
        ...DEFAULT_ENGINE_FIB_CONFIG,
        trendLineEnabled: true,
        showPrices: true,
        showLevels: true,
        showBackground: true,
        backgroundOpacity: 0.08,
      },
      points: [makePoint(t1, p1), makePoint(t2 > t1 ? t2 : resolveTimeForOffset(candles, granularity, -1), p2)],
    };
  }

  if (cmd.tool === 'callout' || cmd.tool === 'price_note') {
    const px = isValidPrice(cmd.price ?? cmd.price1, referencePrice) ? (cmd.price ?? cmd.price1)! : null;
    if (px === null || !labelText) return null;
    const t1 = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -4, granularity);
    return {
      id: makeStrokeId(symbolId, cmd.tool, idx),
      type: 'horizontal',
      toolId: cmd.tool,
      color,
      width: 1.2,
      lineStyle: 'SOLID',
      lineOpacity: 0.9,
      showLabel: true,
      labelText,
      textColor: isDark ? '#e5e5e5' : '#131722',
      fillColor,
      fillOpacity: 0.16,
      fontSize: 9.5,
      textBold: true,
      points: [makePoint(t1, px)],
    };
  }

  return null;
}

interface SwingPivot {
  idx: number;
  time: number;
  price: number;
}

function findSwingPivots(
  candles: Candle[],
  kind: 'high' | 'low',
  lookbackBars: number = 95,
  strength: number = 3
): SwingPivot[] {
  if (!candles || candles.length < strength * 2 + 3) return [];
  const start = Math.max(strength, candles.length - lookbackBars);
  const end = candles.length - strength - 1;
  const pivots: SwingPivot[] = [];

  for (let i = start; i <= end; i++) {
    const val = kind === 'high' ? candles[i].high : candles[i].low;
    let isPivot = true;
    for (let k = 1; k <= strength; k++) {
      const left = kind === 'high' ? candles[i - k].high : candles[i - k].low;
      const right = kind === 'high' ? candles[i + k].high : candles[i + k].low;
      if (kind === 'high') {
        if (left >= val || right > val) {
          isPivot = false;
          break;
        }
      } else {
        if (left <= val || right < val) {
          isPivot = false;
          break;
        }
      }
    }
    if (isPivot) {
      pivots.push({ idx: i, time: Number(candles[i].time), price: val });
    }
  }
  return pivots;
}

function detectResponseBias(aiText: string, planSide: 'BUY' | 'SELL' | null, smcData?: SmcCalculatedOutput): 'BUY' | 'SELL' | null {
  if (planSide) return planSide;
  const bullHits = (aiText.match(/\b(bullish|buy|naik|pantulan\s+naik|akumulasi|higher\s+low|double\s+bottom|break\s+up|reclaim)\b/gi) || []).length;
  const bearHits = (aiText.match(/\b(bearish|sell|turun|tekanan\s+jual|distribusi|lower\s+high|double\s+top|breakdown)\b/gi) || []).length;
  if (bullHits >= bearHits + 2) return 'BUY';
  if (bearHits >= bullHits + 2) return 'SELL';
  const msTrend = smcData?.marketStructure?.trend;
  if (msTrend === 'bullish') return 'BUY';
  if (msTrend === 'bearish') return 'SELL';
  return null;
}

/**
 * Checks if an AI message actually contains technical analysis / chart structure commentary
 * worth visualizing on the chart (so casual greetings or app settings Q&A never draw clutter).
 */
function hasTechnicalAnalysisIntent(aiText: string, plan: ParsedAiExecutionPlan | null, hasCommands: boolean): boolean {
  if (hasCommands) return true;
  if (plan && plan.levels.length > 0) return true;
  if (!aiText || aiText.length < 40) return false;
  const techMatches = aiText.match(
    /\b(support|resistance|order\s*block|ob\b|fvg|fair\s+value\s+gap|gap|bos|choch|break\s+of\s+structure|liquidity|likuiditas|demand|supply|swing\s+high|swing\s+low|higher\s+low|lower\s+high|double\s+bottom|double\s+top|trendline|tren|fibonacci|fib\b|ote|retracement|entry|stop\s*loss|take\s*profit|reclaim|breakout|breakdown|pullback|retest)\b/gi
  );
  return Boolean(techMatches && techMatches.length >= 2);
}

/**
 * Builds professional, editable chart PenStrokes using MasterFX's existing drawing tools
 * from the AI's structured commands, parsed execution plan, candle swings, and SMC structure.
 */
export function buildAiChartPenStrokes(params: BuildAiChartDrawingsParams): AiChartDrawingResult {
  const {
    symbolId,
    decimals,
    granularity,
    referencePrice,
    aiText,
    rawCommands = [],
    candles,
    smcData,
    isDarkTheme = true,
  } = params;

  const parsedPlan =
    params.parsedPlan !== undefined
      ? params.parsedPlan
      : parseAiExecutionPlan(aiText, {
          referencePrice,
          decimals,
          symbolCode: params.symbolCode,
        });

  const strokes: PenStroke[] = [];
  const summaryLabels: string[] = [];

  const pushStroke = (stroke: PenStroke | null, summaryLabel?: string) => {
    if (!stroke) return;
    if (strokes.length >= 9) return;
    strokes.push(stroke);
    const lbl = summaryLabel || stroke.labelText || stroke.toolId || 'Drawing';
    if (lbl) summaryLabels.push(lbl);
  };

  // 1. Convert any explicit structured AI ```chart-draw``` commands first
  let structuredCount = 0;
  for (const cmd of rawCommands) {
    const converted = convertCommandToPenStroke(
      cmd,
      symbolId,
      strokes.length,
      candles,
      granularity,
      referencePrice,
      isDarkTheme
    );
    if (converted) {
      pushStroke(converted, cmd.label);
      structuredCount += 1;
    }
  }

  const hasPlan = Boolean(parsedPlan && parsedPlan.levels.length > 0);
  const shouldSynthesize = hasTechnicalAnalysisIntent(aiText, parsedPlan, structuredCount > 0);

  if (!shouldSynthesize) {
    return { strokes: [], side: null, source: 'none', summaryLabels: [] };
  }

  const bias = detectResponseBias(aiText, parsedPlan?.side ?? null, smcData);
  const hasPositionAlready = strokes.some(
    (s) => s.toolId === 'long_position' || s.toolId === 'short_position'
  );
  const hasTrendlineAlready = strokes.some((s) => s.toolId === 'trendline' || s.toolId === 'ray');
  const hasZoneAlready = strokes.some((s) => s.toolId === 'rectangle');
  const hasFibAlready = strokes.some((s) => s.toolId === 'fib_retracement');
  const hasArrowAlready = strokes.some((s) => s.toolId === 'arrow');

  // 2. If AI provided an execution plan (Entry / SL / TP), draw it with the REAL interactive
  //    long_position / short_position tool (+ horizontal_ray for TP2/TP3) instead of flat lines!
  if (hasPlan && parsedPlan && !hasPositionAlready) {
    const entries = parsedPlan.levels.filter((l) => l.kind === 'entry');
    const slLevel = parsedPlan.levels.find((l) => l.kind === 'sl');
    const tpLevels = parsedPlan.levels.filter((l) => l.kind === 'tp');
    const entryPrice = entries[0]?.price ?? referencePrice;
    const inferredSide: 'BUY' | 'SELL' =
      parsedPlan.side ||
      (slLevel && entryPrice > 0
        ? slLevel.price < entryPrice
          ? 'BUY'
          : 'SELL'
        : tpLevels[0] && entryPrice > 0
          ? tpLevels[0].price > entryPrice
            ? 'BUY'
            : 'SELL'
          : bias || 'BUY');

    const fallbackSpan = Math.max(entryPrice * 0.003, 1e-5);
    const tp1 = tpLevels[0]?.price ?? (inferredSide === 'BUY' ? entryPrice + fallbackSpan * 2 : entryPrice - fallbackSpan * 2);
    const sl = slLevel?.price ?? (inferredSide === 'BUY' ? entryPrice - fallbackSpan : entryPrice + fallbackSpan);

    pushStroke(
      convertCommandToPenStroke(
        {
          tool: inferredSide === 'BUY' ? 'long_position' : 'short_position',
          label: inferredSide === 'BUY' ? 'Setup BUY' : 'Setup SELL',
          tone: inferredSide === 'BUY' ? 'bull' : 'bear',
          entry: entryPrice,
          tp: tp1,
          sl,
          bar1: -1,
          bar2: 14,
        },
        symbolId,
        strokes.length,
        candles,
        granularity,
        referencePrice,
        isDarkTheme
      ),
      inferredSide === 'BUY' ? 'Setup BUY' : 'Setup SELL'
    );

    // Extra TP targets as crisp dashed horizontal rays
    for (let i = 1; i < Math.min(tpLevels.length, 3); i++) {
      pushStroke(
        convertCommandToPenStroke(
          {
            tool: 'horizontal_ray',
            label: tpLevels[i].label.replace(/^AI\s+/i, ''),
            tone: 'bull',
            style: 'dashed',
            price: tpLevels[i].price,
            bar1: -1,
          },
          symbolId,
          strokes.length,
          candles,
          granularity,
          referencePrice,
          isDarkTheme
        ),
        tpLevels[i].label.replace(/^AI\s+/i, '')
      );
    }
  }

  // 3. Structure-aware synthesis from real candles & SMC data when structured commands are absent/sparse
  if (structuredCount < 3 && candles.length >= 16) {
    const highPivots = findSwingPivots(candles, 'high', 95, 3);
    const lowPivots = findSwingPivots(candles, 'low', 95, 3);
    const lowerText = aiText.toLowerCase();

    // 3a. Prior High / Swing High horizontal_ray (like "Prior high" / "Swing high" in the video)
    if (highPivots.length > 0 && strokes.length < 8) {
      const highestPivot = highPivots.reduce((best, p) => (p.price > best.price ? p : best), highPivots[0]);
      if (isValidPrice(highestPivot.price, referencePrice)) {
        const lastHigh = highPivots[highPivots.length - 1];
        const usePrior = highestPivot.idx < candles.length - 10;
        const chosen = usePrior ? highestPivot : lastHigh;
        const label = usePrior ? 'Prior high' : 'Swing high';
        const barOffset = chosen.idx - (candles.length - 1);
        pushStroke(
          convertCommandToPenStroke(
            {
              tool: 'horizontal_ray',
              label,
              tone: 'neutral',
              style: 'solid',
              price: chosen.price,
              bar1: barOffset,
            },
            symbolId,
            strokes.length,
            candles,
            granularity,
            referencePrice,
            isDarkTheme
          ),
          label
        );
      }
    }

    // 3b. Trendline connecting real swing pivots (Lower high or Higher low — exact video feel!)
    if (!hasTrendlineAlready && strokes.length < 8) {
      if (highPivots.length >= 2) {
        const pB = highPivots[highPivots.length - 1];
        const pA = highPivots[highPivots.length - 2];
        const isLowerHigh = pB.price < pA.price;
        if (pB.idx > pA.idx + 2 && (isLowerHigh || bias === 'SELL')) {
          pushStroke(
            convertCommandToPenStroke(
              {
                tool: 'trendline',
                label: isLowerHigh ? 'Lower high' : 'Resistance trend',
                tone: 'bear',
                style: 'solid',
                price1: pA.price,
                price2: pB.price,
                time1: pA.time,
                time2: pB.time,
              },
              symbolId,
              strokes.length,
              candles,
              granularity,
              referencePrice,
              isDarkTheme
            ),
            isLowerHigh ? 'Lower high' : 'Trendline'
          );
        }
      }

      if (lowPivots.length >= 2 && strokes.length < 8) {
        const pB = lowPivots[lowPivots.length - 1];
        const pA = lowPivots[lowPivots.length - 2];
        const isHigherLow = pB.price > pA.price;
        if (pB.idx > pA.idx + 2 && (isHigherLow || bias === 'BUY')) {
          pushStroke(
            convertCommandToPenStroke(
              {
                tool: 'trendline',
                label: isHigherLow ? 'Higher low' : 'Support trend',
                tone: 'bull',
                style: 'solid',
                price1: pA.price,
                price2: pB.price,
                time1: pA.time,
                time2: pB.time,
              },
              symbolId,
              strokes.length,
              candles,
              granularity,
              referencePrice,
              isDarkTheme
            ),
            isHigherLow ? 'Higher low' : 'Trendline'
          );
        }
      }
    }

    // 3c. Structure Break (BOS / CHoCH / Break) from real smcData
    const latestBreak = smcData?.marketStructure?.breaks?.length
      ? smcData.marketStructure.breaks[smcData.marketStructure.breaks.length - 1]
      : null;
    if (latestBreak && isValidPrice(latestBreak.price, referencePrice) && strokes.length < 8) {
      const breakTone: AiDrawingTone = latestBreak.direction === 'bullish' ? 'bull' : 'bear';
      const breakLabel = latestBreak.label || 'Break';
      pushStroke(
        convertCommandToPenStroke(
          {
            tool: 'horizontal_ray',
            label: breakLabel,
            tone: breakTone,
            style: 'dashed',
            price: latestBreak.price,
            time1: latestBreak.startTime || latestBreak.endTime,
          },
          symbolId,
          strokes.length,
          candles,
          granularity,
          referencePrice,
          isDarkTheme
        ),
        breakLabel
      );
    }

    // 3d. Key Zone Rectangle (Order Block / FVG / Gap / Demand / Supply / Double bottom)
    if (!hasZoneAlready && strokes.length < 8) {
      const mentionsFvg = /\b(fvg|fair value gap|gap|imbalance)\b/i.test(lowerText);
      const mentionsDoubleBottom = /\bdouble\s+bottom\b/i.test(lowerText);
      const activeFvg = smcData?.fvgGaps
        ?.filter((g) => !g.mitigated && isValidPrice(g.top, referencePrice) && isValidPrice(g.bottom, referencePrice))
        .sort((a, b) => Math.abs((a.top + a.bottom) / 2 - referencePrice) - Math.abs((b.top + b.bottom) / 2 - referencePrice))[0];
      const activeOb = smcData?.orderBlocks
        ?.filter((ob) => !ob.breaker && isValidPrice(ob.top, referencePrice) && isValidPrice(ob.bottom, referencePrice))
        .sort((a, b) => Math.abs((a.top + a.bottom) / 2 - referencePrice) - Math.abs((b.top + b.bottom) / 2 - referencePrice))[0];

      if (activeFvg && (mentionsFvg || !activeOb)) {
        const isBullGap = activeFvg.type === 'bullish';
        pushStroke(
          convertCommandToPenStroke(
            {
              tool: 'rectangle',
              label: isBullGap ? 'Gap / FVG' : 'Bear FVG',
              tone: isBullGap ? 'violet' : 'bear',
              style: 'solid',
              price1: activeFvg.top,
              price2: activeFvg.bottom,
              time1: activeFvg.startTime,
              bar2: 8,
            },
            symbolId,
            strokes.length,
            candles,
            granularity,
            referencePrice,
            isDarkTheme
          ),
          'Gap / FVG'
        );
      } else if (activeOb) {
        const isBullOb = activeOb.type === 'Bull';
        const obLabel = mentionsDoubleBottom && isBullOb ? 'Double bottom' : isBullOb ? 'Demand OB' : 'Supply OB';
        pushStroke(
          convertCommandToPenStroke(
            {
              tool: 'rectangle',
              label: obLabel,
              tone: isBullOb ? 'bull' : 'bear',
              style: 'solid',
              price1: activeOb.top,
              price2: activeOb.bottom,
              time1: activeOb.startTime,
              bar2: 10,
            },
            symbolId,
            strokes.length,
            candles,
            granularity,
            referencePrice,
            isDarkTheme
          ),
          obLabel
        );
      } else if (lowPivots.length > 0 || highPivots.length > 0) {
        // Fallback zone directly from closest real pivot candle
        const preferDemand = bias !== 'SELL';
        const pivot = preferDemand
          ? lowPivots[lowPivots.length - 1]
          : highPivots[highPivots.length - 1];
        if (pivot && candles[pivot.idx]) {
          const c = candles[pivot.idx];
          const top = preferDemand ? Math.max(c.open, c.close, c.low) : c.high;
          const bot = preferDemand ? c.low : Math.min(c.open, c.close, c.high);
          if (Math.abs(top - bot) > referencePrice * 0.00015) {
            const zLabel = mentionsDoubleBottom && preferDemand ? 'Double bottom' : preferDemand ? 'Demand Zone' : 'Supply Zone';
            pushStroke(
              convertCommandToPenStroke(
                {
                  tool: 'rectangle',
                  label: zLabel,
                  tone: preferDemand ? 'bull' : 'bear',
                  style: 'solid',
                  price1: top,
                  price2: bot,
                  time1: c.time,
                  bar2: 10,
                },
                symbolId,
                strokes.length,
                candles,
                granularity,
                referencePrice,
                isDarkTheme
              ),
              zLabel
            );
          }
        }
      }
    }

    // 3e. Fibonacci Retracement if explicitly discussed in the AI response
    if (
      !hasFibAlready &&
      strokes.length < 8 &&
      /\b(fib|fibo|fibonacci|ote|retracement|golden\s+ratio|0\.618|0\.786)\b/i.test(lowerText) &&
      highPivots.length > 0 &&
      lowPivots.length > 0
    ) {
      const sh = highPivots[highPivots.length - 1];
      const sl = lowPivots[lowPivots.length - 1];
      if (Math.abs(sh.price - sl.price) > referencePrice * 0.001 && sh.time !== sl.time) {
        const first = sh.time < sl.time ? sh : sl;
        const second = sh.time < sl.time ? sl : sh;
        pushStroke(
          convertCommandToPenStroke(
            {
              tool: 'fib_retracement',
              label: 'Fib OTE',
              tone: 'gold',
              price1: first.price,
              price2: second.price,
              time1: first.time,
              time2: second.time,
            },
            symbolId,
            strokes.length,
            candles,
            granularity,
            referencePrice,
            isDarkTheme
          ),
          'Fib OTE'
        );
      }
    }

    // 3f. Directional Projection Arrow when no position box already illustrates direction
    if (!hasArrowAlready && !hasPositionAlready && bias && strokes.length < 9) {
      const moveDist = (() => {
        if (highPivots.length > 0 && lowPivots.length > 0) {
          const swingSpan = Math.abs(
            highPivots[highPivots.length - 1].price - lowPivots[lowPivots.length - 1].price
          );
          return Math.max(referencePrice * 0.0018, Math.min(swingSpan * 0.45, referencePrice * 0.015));
        }
        return referencePrice * 0.003;
      })();
      const targetPrice = bias === 'BUY' ? referencePrice + moveDist : referencePrice - moveDist;
      pushStroke(
        convertCommandToPenStroke(
          {
            tool: 'arrow',
            label: bias === 'BUY' ? 'Proyeksi Naik' : 'Proyeksi Turun',
            tone: bias === 'BUY' ? 'bull' : 'bear',
            style: 'solid',
            price1: referencePrice,
            price2: targetPrice,
            bar1: 0,
            bar2: 12,
          },
          symbolId,
          strokes.length,
          candles,
          granularity,
          referencePrice,
          isDarkTheme
        ),
        bias === 'BUY' ? 'Proyeksi Naik' : 'Proyeksi Turun'
      );
    }
  }

  const source: AiChartDrawingResult['source'] =
    structuredCount > 0
      ? 'structured'
      : strokes.length > 0
        ? hasPlan && strokes.length <= 3
          ? 'plan_only'
          : 'synthesized'
        : 'none';

  return {
    strokes,
    side: bias,
    source,
    summaryLabels: summaryLabels.slice(0, 6),
  };
}
