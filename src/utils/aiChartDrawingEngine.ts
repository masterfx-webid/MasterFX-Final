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

export type AiDrawingAction = 'add' | 'modify' | 'delete' | 'clear_all';

export interface RawAiChartDrawingCommand {
  action?: AiDrawingAction;
  /** Target existing drawing: stroke id, label text, tool alias, 'selected', 'last', or 'all' */
  target?: string;
  tool?: AiAllowedToolId;
  /** Optional tool conversion when modifying (e.g. horizontal -> horizontal_ray, trendline -> ray/arrow) */
  newTool?: AiAllowedToolId;
  label?: string;
  tone?: AiDrawingTone;
  color?: string;
  fillColor?: string;
  fillOpacity?: number;
  fillEnabled?: boolean;
  showBorder?: boolean;
  showLabel?: boolean;
  showPriceLabels?: boolean;
  style?: 'solid' | 'dashed' | 'dotted';
  width?: number;
  opacity?: number;
  extendLeft?: boolean;
  extendRight?: boolean;
  hidden?: boolean;
  locked?: boolean;
  textColor?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle' | 'bottom';
  /** Tool-specific modifiers */
  fibShowBg?: boolean;
  fibShowPrices?: boolean;
  fibShowLevels?: boolean;
  fibReverse?: boolean;
  fibOneColor?: string;
  posAlwaysShowStats?: boolean;
  posTargetColor?: string;
  posStopColor?: string;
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

/** Compact instruction appended to AI prompt so models can emit create/modify/delete drawing commands. */
export function buildAiChartDrawPromptInstruction(hasExistingDrawings: boolean = false): string {
  const editHint = hasExistingDrawings
    ? ` Untuk mengubah/hapus gambar yg ada di chart, gunakan "action":"modify"|"delete"|"clear_all" dan "target":"<id/label/selected/all>" (bisa ubah color,style,width,label,price,price1,price2,entry,sl,tp,extendRight,fillEnabled,fillOpacity,hidden,locked,newTool,fibShowBg,fibReverse).`
    : '';
  return `GAMBAR CHART OTOMATIS (khusus analisa teknikal/setup/perintah gambar, bukan sapaan/bantuan menu): di akhir jawaban boleh tambahkan 1 blok JSON tersembunyi \`\`\`chart-draw [{"action":"add|modify|delete","target":"","tool":"trendline|horizontal_ray|horizontal|rectangle|fib_retracement|long_position|short_position|arrow","label":"singkat","tone":"bull|bear|neutral|gold|violet","color":"#hex","style":"solid|dashed|dotted","width":1.5,"price1":0,"price2":0,"bar1":-30,"bar2":0,"entry":0,"sl":0,"tp":0}]\`\`\` maksimal 6 objek dengan harga akurat.${editHint}`;
}

/** True when user explicitly asks AI to draw/mark/illustrate on the chart. */
export function isExplicitChartDrawRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  return /\b(gambar|gambarkan|menggambar|tandai|tanda\s+di\s+chart|plot|lukis|coret|sketsa|draw|chart\s*draw|tarik\s+garis|pasang\s+garis|bikin\s+garis|tampilkan\s+di\s+chart|tunjuk\w*\s+di\s+chart|area\s+di\s+chart|zona\s+di\s+chart)\b/i.test(
    userMessage
  );
}

/** True when user asks AI to modify, restyle, move, lock, hide, or delete an existing chart drawing tool. */
export function isExplicitChartEditRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  const mentionsEditVerb =
    /\b(ubah|ganti|edit|modif\w*|sesuaikan|perbaiki|perbesar|perkecil|perlebar|perpanjang|pendek\w*|tebal\w*|tipis\w*|geser|pindah\w*|naik\w*|turun\w*|hapus|buang|bersihkan|hilangkan|sembunyi\w*|hide|tampilkan\s+lagi|munculkan|show|kunci|lock|buka\s+kunci|unlock|jadikan|warnai|putus[\s-]*putus|dashed|titik[\s-]*titik|dotted|solid|balik\s+(?:arah\s+)?fib)\b/i.test(
      userMessage
    );
  const mentionsDrawingTarget =
    /\b(gambar|garis|trend\s*line|tren|horizontal|sinar|ray|kotak|box|persegi|zona|zone|ob\b|order\s*block|fvg|gap|support|resistance|fib\w*|fibonacci|posisi|setup|panah|arrow|label|teks|catatan|callout|selected|yang\s+dipilih|semua\s+gambar|tp\b|sl\b|entry\b|background|warna|fill|opacity|transparansi|border|ekstensi)\b/i.test(
      userMessage
    );
  return mentionsEditVerb && mentionsDrawingTarget;
}

/** Compact summary of drawings currently on the chart so AI can accurately modify/delete them. */
export function buildExistingDrawingsContextSummary(
  strokes: PenStroke[],
  selectedStrokeId: string | null,
  decimals: number
): string {
  if (!Array.isArray(strokes) || strokes.length === 0) return '';
  const dec = Math.max(0, Math.min(8, decimals || 2));
  const items = strokes.slice(-14).map((s) => {
    const isSel = selectedStrokeId && s.id === selectedStrokeId;
    const p0 = s.points?.[0]?.price;
    const p1 = s.points && s.points.length > 1 ? s.points[s.points.length - 1]?.price : undefined;
    const posStr =
      s.toolId === 'long_position' || s.toolId === 'short_position'
        ? `entry=${typeof p0 === 'number' ? p0.toFixed(dec) : '?'} sl=${typeof s.slPrice === 'number' ? s.slPrice.toFixed(dec) : '?'} tp=${typeof s.tpPrice === 'number' ? s.tpPrice.toFixed(dec) : '?'}`
        : typeof p0 === 'number' && typeof p1 === 'number' && Math.abs(p0 - p1) > 1e-8
          ? `p1=${p0.toFixed(dec)} p2=${p1.toFixed(dec)}`
          : typeof p0 === 'number'
            ? `p=${p0.toFixed(dec)}`
            : '';
    const flags: string[] = [];
    if (isSel) flags.push('DIPILIH');
    if (s.hidden) flags.push('HIDDEN');
    if (s.locked) flags.push('LOCKED');
    const lbl = s.labelText ? `"${s.labelText}"` : '(tanpa label)';
    return `- id=${s.id} | tool=${s.toolId || s.type || 'line'} | label=${lbl} | ${posStr} | warna=${s.color} | style=${s.lineStyle || 'SOLID'} | w=${s.width}${flags.length ? ` [${flags.join(',')}]` : ''}`;
  });
  const text = items.join('\n');
  return text.length > 900 ? text.slice(0, 900) : text;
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
    const rawAction = typeof obj.action === 'string' ? obj.action.trim().toLowerCase() : undefined;
    const action: AiDrawingAction =
      rawAction === 'modify' || rawAction === 'edit' || rawAction === 'update' || rawAction === 'ubah'
        ? 'modify'
        : rawAction === 'delete' || rawAction === 'remove' || rawAction === 'hapus'
          ? 'delete'
          : rawAction === 'clear_all' || rawAction === 'clear' || rawAction === 'reset'
            ? 'clear_all'
            : 'add';
    const tool = normalizeToolAlias(obj.tool ?? obj.toolId ?? obj.type);
    const newTool = normalizeToolAlias(obj.newTool ?? obj.convertTo);
    if (action === 'add' && !tool) continue;

    const toNum = (v: unknown): number | undefined => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') {
        const cleaned = v.replace(/,/g, '').trim();
        const n = Number(cleaned);
        if (Number.isFinite(n)) return n;
      }
      return undefined;
    };
    const toBool = (v: unknown): boolean | undefined => {
      if (typeof v === 'boolean') return v;
      if (typeof v === 'string') {
        const s = v.trim().toLowerCase();
        if (s === 'true' || s === 'ya' || s === 'on' || s === '1') return true;
        if (s === 'false' || s === 'tidak' || s === 'off' || s === '0') return false;
      }
      return undefined;
    };

    const resolveHex = (v: unknown): string | undefined => {
      if (typeof v !== 'string') return undefined;
      const s = v.trim();
      if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
      return resolveIndonesianColorName(s);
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
      rawStyle === 'dashed' || rawStyle === 'dash' || rawStyle === 'putus' || rawStyle === 'putus-putus'
        ? 'dashed'
        : rawStyle === 'dotted' || rawStyle === 'dot' || rawStyle === 'titik' || rawStyle === 'titik-titik'
          ? 'dotted'
          : rawStyle === 'solid' || rawStyle === 'lurus'
            ? 'solid'
            : undefined;

    const rawHAlign = typeof obj.hAlign === 'string' ? obj.hAlign.toLowerCase() : undefined;
    const hAlign =
      rawHAlign === 'left' || rawHAlign === 'center' || rawHAlign === 'right' ? rawHAlign : undefined;
    const rawVAlign = typeof obj.vAlign === 'string' ? obj.vAlign.toLowerCase() : undefined;
    const vAlign =
      rawVAlign === 'top' || rawVAlign === 'middle' || rawVAlign === 'bottom' ? rawVAlign : undefined;

    result.push({
      action,
      target: typeof obj.target === 'string' ? obj.target.trim().slice(0, 80) : undefined,
      tool: tool ?? undefined,
      newTool: newTool ?? undefined,
      label: typeof obj.label === 'string' ? obj.label.trim().slice(0, 32) : undefined,
      tone,
      color: resolveHex(obj.color),
      fillColor: resolveHex(obj.fillColor ?? obj.bgColor),
      fillOpacity: toNum(obj.fillOpacity ?? obj.bgOpacity),
      fillEnabled: toBool(obj.fillEnabled ?? obj.showFill ?? obj.showBackground),
      showBorder: toBool(obj.showBorder),
      showLabel: toBool(obj.showLabel),
      showPriceLabels: toBool(obj.showPriceLabels),
      style,
      width: toNum(obj.width ?? obj.lineWidth ?? obj.thickness),
      opacity: toNum(obj.opacity ?? obj.lineOpacity),
      extendLeft: toBool(obj.extendLeft),
      extendRight: toBool(obj.extendRight),
      hidden: toBool(obj.hidden),
      locked: toBool(obj.locked),
      textColor: resolveHex(obj.textColor),
      fontSize: toNum(obj.fontSize),
      bold: toBool(obj.bold ?? obj.textBold),
      italic: toBool(obj.italic ?? obj.textItalic),
      hAlign,
      vAlign,
      fibShowBg: toBool(obj.fibShowBg ?? obj.fibShowBackground),
      fibShowPrices: toBool(obj.fibShowPrices),
      fibShowLevels: toBool(obj.fibShowLevels),
      fibReverse: toBool(obj.fibReverse),
      fibOneColor: resolveHex(obj.fibOneColor),
      posAlwaysShowStats: toBool(obj.posAlwaysShowStats),
      posTargetColor: resolveHex(obj.posTargetColor),
      posStopColor: resolveHex(obj.posStopColor),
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

    if (result.length >= 10) break;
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

function resolveIndonesianColorName(input: string): string | undefined {
  const s = input.toLowerCase();
  if (/\b(merah|red|rose|crimson)\b/.test(s)) return '#f23645';
  if (/\b(hijau|green|emerald|teal|toska|tosca|cyan)\b/.test(s)) return '#089981';
  if (/\b(biru|blue|azure|navy|langit)\b/.test(s)) return '#3b82f6';
  if (/\b(kuning|yellow|emas|gold|amber)\b/.test(s)) return '#f59e0b';
  if (/\b(oranye|orange|jingga)\b/.test(s)) return '#ea580c';
  if (/\b(ungu|purple|violet|lavender)\b/.test(s)) return '#8b5cf6';
  if (/\b(pink|magenta|merah\s+muda)\b/.test(s)) return '#ec4899';
  if (/\b(putih|white)\b/.test(s)) return '#e2e8f0';
  if (/\b(hitam|black|gelap)\b/.test(s)) return '#131722';
  if (/\b(abu|abu-abu|gray|grey|slate|netral)\b/.test(s)) return '#64748b';
  return undefined;
}

function parseFlexibleNumberInText(raw: string, referencePrice: number): number | null {
  const token = raw.trim().replace(/[^\d.,]/g, '');
  if (!token || !/\d/.test(token)) return null;
  let parsed: number;
  if (token.includes('.') && token.includes(',')) {
    parsed =
      token.lastIndexOf('.') > token.lastIndexOf(',')
        ? Number(token.replace(/,/g, ''))
        : Number(token.replace(/\./g, '').replace(',', '.'));
  } else if (token.includes(',')) {
    parsed = /^\d{1,3}(,\d{3})+$/.test(token)
      ? Number(token.replace(/,/g, ''))
      : Number(token.replace(/,/g, '.'));
  } else if (/^\d{1,3}(\.\d{3})+$/.test(token) && referencePrice > 0) {
    const asDec = Number(token);
    const asInt = Number(token.replace(/\./g, ''));
    parsed =
      Math.abs(Math.log((asInt || 1e-9) / referencePrice)) <
      Math.abs(Math.log((asDec || 1e-9) / referencePrice))
        ? asInt
        : asDec;
  } else {
    parsed = Number(token);
  }
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  if (referencePrice > 0 && (parsed < referencePrice * 0.45 || parsed > referencePrice * 2.2)) {
    return null;
  }
  return parsed;
}

/**
 * Deterministic fallback parser for direct Indonesian drawing modification commands,
 * ensuring edits always execute even if a fast AI model omits the JSON ```chart-draw``` block.
 */
export function parseDirectDrawingEditFromUserMessage(
  userMessage: string,
  referencePrice: number
): RawAiChartDrawingCommand[] {
  if (!userMessage || !isExplicitChartEditRequest(userMessage)) return [];
  const lower = userMessage.toLowerCase();

  // Clear all drawings
  if (/\b(hapus|bersihkan|buang)\s+semua\s+(?:gambar|alat|garis|coretan|drawing|objek)\b/.test(lower)) {
    return [{ action: 'clear_all', target: 'all' }];
  }

  let target = 'selected';
  let toolFilter: AiAllowedToolId | undefined;
  if (/\b(semua\s+(?:gambar|garis|objek|kotak|zona)|semuanya|seluruh\s+gambar)\b/.test(lower)) {
    target = 'all';
  } else if (/\b(yang\s+dipilih|terpilih|selected|aktif)\b/.test(lower)) {
    target = 'selected';
  } else if (/\b(trend\s*line|garis\s+tren|garis\s+miring|tren)\b/.test(lower)) {
    target = 'trendline';
    toolFilter = 'trendline';
  } else if (/\b(horizontal\s*ray|sinar\s+horizontal|garis\s+break|bos|choch)\b/.test(lower)) {
    target = 'horizontal_ray';
    toolFilter = 'horizontal_ray';
  } else if (/\b(garis\s+horizontal|horizontal|support|resistance|garis\s+datar)\b/.test(lower)) {
    target = 'horizontal';
    toolFilter = 'horizontal';
  } else if (/\b(kotak|box|persegi|zona|zone|ob\b|order\s*block|fvg|gap|demand|supply|double\s+bottom)\b/.test(lower)) {
    target = 'rectangle';
    toolFilter = 'rectangle';
  } else if (/\b(fib\w*|fibonacci|retracement|ote)\b/.test(lower)) {
    target = 'fib_retracement';
    toolFilter = 'fib_retracement';
  } else if (/\b(posisi\s+buy|long\s+position|setup\s+buy)\b/.test(lower)) {
    target = 'long_position';
    toolFilter = 'long_position';
  } else if (/\b(posisi\s+sell|short\s+position|setup\s+sell)\b/.test(lower)) {
    target = 'short_position';
    toolFilter = 'short_position';
  } else if (/\b(posisi|setup|entry)\b/.test(lower)) {
    target = 'position';
  } else if (/\b(panah|arrow|proyeksi)\b/.test(lower)) {
    target = 'arrow';
    toolFilter = 'arrow';
  } else if (/\b(terakhir|barusan|last)\b/.test(lower)) {
    target = 'last';
  }

  // Delete command
  if (/\b(hapus|buang|delete|remove)\b/.test(lower) && !/\b(background|bg|fill|warna|label|teks|border)\b/.test(lower)) {
    return [{ action: 'delete', target, tool: toolFilter }];
  }

  const cmd: RawAiChartDrawingCommand = { action: 'modify', target, tool: toolFilter };
  let hasAnyChange = false;

  // Visibility & Lock
  if (/\b(sembunyi\w*|hide)\b/.test(lower)) {
    cmd.hidden = true;
    hasAnyChange = true;
  } else if (/\b(tampilkan\s+lagi|munculkan|show|unhide)\b/.test(lower)) {
    cmd.hidden = false;
    hasAnyChange = true;
  }
  if (/\b(buka\s+kunci|unlock|lepas\s+kunci)\b/.test(lower)) {
    cmd.locked = false;
    hasAnyChange = true;
  } else if (/\b(kunci|lock)\b/.test(lower)) {
    cmd.locked = true;
    hasAnyChange = true;
  }

  // Color
  const color = resolveIndonesianColorName(lower);
  if (color) {
    cmd.color = color;
    cmd.fillColor = color;
    cmd.textColor = color;
    if (toolFilter === 'fib_retracement') cmd.fibOneColor = color;
    hasAnyChange = true;
  }

  // Line style
  if (/\b(putus[\s-]*putus|dashed|dash)\b/.test(lower)) {
    cmd.style = 'dashed';
    hasAnyChange = true;
  } else if (/\b(titik[\s-]*titik|dotted|dot)\b/.test(lower)) {
    cmd.style = 'dotted';
    hasAnyChange = true;
  } else if (/\b(solid|lurus|penuh|utuh)\b/.test(lower)) {
    cmd.style = 'solid';
    hasAnyChange = true;
  }

  // Line width
  if (/\b(tebal\w*|bold|besar)\b/.test(lower)) {
    cmd.width = 2.8;
    hasAnyChange = true;
  } else if (/\b(tipis\w*|halus|kecil)\b/.test(lower)) {
    cmd.width = 1;
    hasAnyChange = true;
  } else if (/\b(sedang|normal)\b/.test(lower)) {
    cmd.width = 1.75;
    hasAnyChange = true;
  }

  // Background / fill
  if (/\b(hilangkan|hapus|tanpa|mati\w*|off)\s+(?:background|bg|fill|isi|arsiran)\b/.test(lower)) {
    cmd.fillEnabled = false;
    cmd.fibShowBg = false;
    hasAnyChange = true;
  } else if (/\b(tampilkan|aktifkan|pakai|nyalakan|on)\s+(?:background|bg|fill|isi|arsiran)\b/.test(lower)) {
    cmd.fillEnabled = true;
    cmd.fibShowBg = true;
    hasAnyChange = true;
  }

  // Extend
  if (/\b(perpanjang|extend)\s+(?:ke\s+)?kanan\b/.test(lower)) {
    cmd.extendRight = true;
    hasAnyChange = true;
  } else if (/\b(perpanjang|extend)\s+(?:ke\s+)?kiri\b/.test(lower)) {
    cmd.extendLeft = true;
    hasAnyChange = true;
  } else if (/\b(perpanjang|extend)\b/.test(lower)) {
    cmd.extendRight = true;
    hasAnyChange = true;
  }

  // Fib reverse
  if (/\b(balik\s+(?:arah\s+)?fib\w*|reverse\s+fib\w*)\b/.test(lower)) {
    cmd.fibReverse = true;
    hasAnyChange = true;
  }

  // Label rename: e.g. ganti label jadi "Demand Kuat" or ubah nama menjadi BOS Valid
  const labelMatch = userMessage.match(
    /\b(?:label|teks|nama|tulisan)\s+(?:nya\s+)?(?:jadi|menjadi|ke|=)\s*["“']?([^"”',.\n]{1,30})["”']?/i
  );
  if (labelMatch?.[1]?.trim()) {
    cmd.label = labelMatch[1].trim();
    cmd.showLabel = true;
    hasAnyChange = true;
  }

  // Explicit TP / SL / Entry adjustments (allows optional target phrase like "posisi buy" before jadi/ke/=)
  const tpMatch = userMessage.match(/\btp\s*[1]?\b(?:(?!\b(?:sl|entry|dan)\b)[^,\d]){0,28}\b(?:jadi|menjadi|ke|=)\s*([\d.,]+)/i);
  if (tpMatch?.[1]) {
    const px = parseFlexibleNumberInText(tpMatch[1], referencePrice);
    if (px !== null) {
      cmd.tp = px;
      hasAnyChange = true;
    }
  }
  const slMatch = userMessage.match(/\bsl\b(?:(?!\b(?:tp|entry|dan)\b)[^,\d]){0,28}\b(?:jadi|menjadi|ke|=)\s*([\d.,]+)/i);
  if (slMatch?.[1]) {
    const px = parseFlexibleNumberInText(slMatch[1], referencePrice);
    if (px !== null) {
      cmd.sl = px;
      hasAnyChange = true;
    }
  }
  const entryMatch = userMessage.match(/\bentry\b(?:(?!\b(?:tp|sl|dan)\b)[^,\d]){0,28}\b(?:jadi|menjadi|ke|=)\s*([\d.,]+)/i);
  if (entryMatch?.[1]) {
    const px = parseFlexibleNumberInText(entryMatch[1], referencePrice);
    if (px !== null) {
      cmd.entry = px;
      hasAnyChange = true;
    }
  }

  // Move single horizontal / support / resistance price: e.g. "geser support ke 3548"
  if (cmd.tp === undefined && cmd.sl === undefined && cmd.entry === undefined) {
    const moveMatch = userMessage.match(
      /\b(?:geser|pindah\w*|ubah|ganti)\b[^\d]{0,36}\b(?:ke|jadi|menjadi|=)\s*([\d.,]+)/i
    );
    if (moveMatch?.[1]) {
      const px = parseFlexibleNumberInText(moveMatch[1], referencePrice);
      if (px !== null) {
        cmd.price = px;
        hasAnyChange = true;
      }
    }
  }

  // Tool conversion: e.g. "jadikan sinar horizontal" / "ubah garis jadi panah"
  if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:sinar\s+horizontal|horizontal\s+ray)\b/.test(lower)) {
    cmd.newTool = 'horizontal_ray';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:panah|arrow)\b/.test(lower)) {
    cmd.newTool = 'arrow';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:garis\s+tren|trendline)\b/.test(lower)) {
    cmd.newTool = 'trendline';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:sinar|ray)\b/.test(lower)) {
    cmd.newTool = 'ray';
    hasAnyChange = true;
  }

  return hasAnyChange ? [cmd] : [];
}

function matchTargetStrokeIndices(
  strokes: PenStroke[],
  selectedStrokeId: string | null,
  cmd: RawAiChartDrawingCommand
): number[] {
  if (strokes.length === 0) return [];
  const rawTarget = (cmd.target || '').trim().toLowerCase();

  if (rawTarget === 'all' || cmd.action === 'clear_all') {
    return strokes.map((_, i) => i);
  }

  // 1. Exact ID match
  if (rawTarget) {
    const idIdx = strokes.findIndex((s) => s.id.toLowerCase() === rawTarget);
    if (idIdx >= 0) return [idIdx];
  }

  // 2. Selected stroke
  if (rawTarget === 'selected' && selectedStrokeId) {
    const selIdx = strokes.findIndex((s) => s.id === selectedStrokeId);
    if (selIdx >= 0) return [selIdx];
  }

  // 3. Explicit 'last'
  if (rawTarget === 'last') {
    return [strokes.length - 1];
  }

  // 4. Special 'position' wildcard (matches long_position or short_position)
  if (rawTarget === 'position') {
    const posIdx = [...strokes]
      .map((s, i) => ({ s, i }))
      .reverse()
      .find(({ s }) => s.toolId === 'long_position' || s.toolId === 'short_position')?.i;
    if (posIdx !== undefined) return [posIdx];
  }

  // 5. Label substring match
  if (rawTarget && rawTarget !== 'selected') {
    const labelMatches = strokes
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => (s.labelText || '').toLowerCase().includes(rawTarget))
      .map(({ i }) => i);
    if (labelMatches.length > 0) return labelMatches;
  }

  // 6. Tool type match (use target alias or cmd.tool)
  const toolMatchId = normalizeToolAlias(rawTarget) || cmd.tool;
  if (toolMatchId) {
    const toolMatches = strokes
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => {
        if (s.toolId === toolMatchId) return true;
        if (toolMatchId === 'horizontal' && s.toolId === 'horizontal_ray') return true;
        if (toolMatchId === 'rectangle' && s.type === 'box' && s.toolId !== 'long_position' && s.toolId !== 'short_position') return true;
        return false;
      })
      .map(({ i }) => i);
    if (toolMatches.length > 0) {
      // Return the most recently added matching tool (or all if user asked by tool name on style)
      return [toolMatches[toolMatches.length - 1]];
    }
  }

  // 7. Fallback to selected stroke or latest stroke if user said modify with no specific match
  if (selectedStrokeId) {
    const selIdx = strokes.findIndex((s) => s.id === selectedStrokeId);
    if (selIdx >= 0) return [selIdx];
  }
  return [strokes.length - 1];
}

function applyPatchToStroke(
  original: PenStroke,
  cmd: RawAiChartDrawingCommand,
  candles: Candle[],
  granularity: number,
  referencePrice: number,
  isDark: boolean
): PenStroke {
  const next: PenStroke = {
    ...original,
    points: original.points.map((pt) => ({ ...pt })),
    ...(original.fibConfig ? { fibConfig: { ...original.fibConfig } } : {}),
    ...(original.positionConfig ? { positionConfig: { ...original.positionConfig } } : {}),
  };

  if (cmd.tone && !cmd.color) {
    next.color = getToneColor(cmd.tone, isDark);
    if (!cmd.fillColor && (next.type === 'box' || next.toolId === 'rectangle')) {
      next.fillColor = getToneFillColor(cmd.tone, isDark);
    }
  }
  if (cmd.color) next.color = cmd.color;
  if (cmd.fillColor) next.fillColor = cmd.fillColor;
  if (typeof cmd.fillOpacity === 'number') {
    next.fillOpacity = Math.max(0, Math.min(1, cmd.fillOpacity));
  }
  if (typeof cmd.fillEnabled === 'boolean') next.fillEnabled = cmd.fillEnabled;
  if (typeof cmd.showBorder === 'boolean') next.showBorder = cmd.showBorder;
  if (typeof cmd.showLabel === 'boolean') next.showLabel = cmd.showLabel;
  if (typeof cmd.showPriceLabels === 'boolean') next.showPriceLabels = cmd.showPriceLabels;
  if (cmd.label !== undefined) {
    next.labelText = cmd.label;
    next.showLabel = cmd.label.length > 0;
  }
  if (cmd.style) {
    next.lineStyle = cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID';
  }
  if (typeof cmd.width === 'number') {
    next.width = Math.max(0.5, Math.min(8, cmd.width));
  }
  if (typeof cmd.opacity === 'number') {
    next.lineOpacity = Math.max(0.05, Math.min(1, cmd.opacity));
  }
  if (typeof cmd.extendLeft === 'boolean') next.extendLeft = cmd.extendLeft;
  if (typeof cmd.extendRight === 'boolean') next.extendRight = cmd.extendRight;
  if (typeof cmd.hidden === 'boolean') next.hidden = cmd.hidden;
  if (typeof cmd.locked === 'boolean') next.locked = cmd.locked;
  if (cmd.textColor) next.textColor = cmd.textColor;
  if (typeof cmd.fontSize === 'number') next.fontSize = Math.max(7, Math.min(24, cmd.fontSize));
  if (typeof cmd.bold === 'boolean') next.textBold = cmd.bold;
  if (typeof cmd.italic === 'boolean') next.textItalic = cmd.italic;
  if (cmd.hAlign) next.textHAlign = cmd.hAlign;
  if (cmd.vAlign) next.textVAlign = cmd.vAlign;

  // Tool conversion (keeps points/style intact)
  if (cmd.newTool) {
    next.toolId = cmd.newTool;
    if (cmd.newTool === 'horizontal' || cmd.newTool === 'horizontal_ray') {
      next.type = 'horizontal';
      next.extendLeft = cmd.newTool === 'horizontal';
      next.extendRight = true;
    } else if (cmd.newTool === 'arrow') {
      next.type = 'arrow';
      next.arrowHead = true;
      next.rightArrow = true;
    } else if (cmd.newTool === 'ray') {
      next.type = 'line';
      next.extendRight = true;
      next.arrowHead = false;
      next.rightArrow = false;
    } else if (cmd.newTool === 'trendline') {
      next.type = 'line';
      next.extendRight = false;
      next.arrowHead = false;
      next.rightArrow = false;
    }
  }

  // Price & position adjustments
  const isPos = next.toolId === 'long_position' || next.toolId === 'short_position';
  if (isPos) {
    if (isValidPrice(cmd.entry, referencePrice) && next.points[0]) {
      next.points[0].price = cmd.entry;
    }
    if (isValidPrice(cmd.tp, referencePrice)) {
      next.tpPrice = cmd.tp;
      if (next.points[1]) next.points[1].price = cmd.tp;
    }
    if (isValidPrice(cmd.sl, referencePrice)) {
      next.slPrice = cmd.sl;
    }
    if (cmd.posAlwaysShowStats !== undefined || cmd.posTargetColor || cmd.posStopColor) {
      next.positionConfig = {
        ...(next.positionConfig || buildDefaultAiPositionConfig(isDark)),
        ...(cmd.posAlwaysShowStats !== undefined ? { alwaysShowStats: cmd.posAlwaysShowStats } : {}),
        ...(cmd.posTargetColor ? { targetFillColor: cmd.posTargetColor } : {}),
        ...(cmd.posStopColor ? { stopFillColor: cmd.posStopColor } : {}),
      };
    }
  } else {
    if (isValidPrice(cmd.price, referencePrice) && next.points[0]) {
      const oldP0 = typeof next.points[0].price === 'number' ? next.points[0].price : cmd.price;
      const delta = cmd.price - oldP0;
      next.points[0].price = cmd.price;
      if (next.points.length > 1 && cmd.price2 === undefined && typeof next.points[1].price === 'number') {
        next.points[1].price = next.points[1].price + delta;
      }
    }
    if (isValidPrice(cmd.price1, referencePrice) && next.points[0]) {
      next.points[0].price = cmd.price1;
    }
    if (isValidPrice(cmd.price2, referencePrice)) {
      if (next.points.length > 1) {
        next.points[next.points.length - 1].price = cmd.price2;
      }
    }
  }

  // Optional bar/time repositioning
  if (typeof cmd.bar1 === 'number' && next.points[0]) {
    next.points[0].time = resolveTimeForOffset(candles, granularity, cmd.bar1);
  } else if (typeof cmd.time1 === 'number' && next.points[0]) {
    next.points[0].time = findNearestCandleTime(candles, cmd.time1, -10, granularity);
  }
  if (next.points.length > 1) {
    if (typeof cmd.bar2 === 'number') {
      next.points[next.points.length - 1].time = resolveTimeForOffset(candles, granularity, cmd.bar2);
    } else if (typeof cmd.time2 === 'number') {
      next.points[next.points.length - 1].time = findNearestCandleTime(candles, cmd.time2, 0, granularity);
    }
  }

  // Fib-specific modifiers
  if (
    next.toolId === 'fib_retracement' ||
    next.type === 'fib'
  ) {
    const baseFib = next.fibConfig || { ...DEFAULT_ENGINE_FIB_CONFIG };
    next.fibConfig = {
      ...baseFib,
      ...(cmd.fibShowBg !== undefined ? { showBackground: cmd.fibShowBg } : {}),
      ...(cmd.fibShowPrices !== undefined ? { showPrices: cmd.fibShowPrices } : {}),
      ...(cmd.fibShowLevels !== undefined ? { showLevels: cmd.fibShowLevels } : {}),
      ...(cmd.fibReverse !== undefined ? { reverse: !baseFib.reverse } : {}),
      ...(cmd.fibOneColor ? { useOneColor: true, oneColor: cmd.fibOneColor } : {}),
      ...(cmd.style ? { lineStyle: cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID' } : {}),
      ...(typeof cmd.width === 'number' ? { lineWidth: Math.max(0.5, Math.min(6, cmd.width)) } : {}),
    };
  }

  return next;
}

export interface ApplyAiDrawingMutationsParams {
  existingStrokes: PenStroke[];
  selectedStrokeId: string | null;
  symbolId: string;
  candles: Candle[];
  granularity: number;
  referencePrice: number;
  commands: RawAiChartDrawingCommand[];
  isDarkTheme?: boolean;
}

export interface AiDrawingMutationResult {
  nextStrokes: PenStroke[];
  modifiedIds: string[];
  addedIds: string[];
  deletedCount: number;
  summaryLabels: string[];
  changed: boolean;
}

/**
 * Applies structured add/modify/delete/clear_all commands onto the existing chart drawings
 * array while keeping every untouched user drawing intact.
 */
export function applyAiDrawingMutations(
  params: ApplyAiDrawingMutationsParams
): AiDrawingMutationResult {
  const {
    existingStrokes,
    selectedStrokeId,
    symbolId,
    candles,
    granularity,
    referencePrice,
    commands,
    isDarkTheme = true,
  } = params;

  let nextStrokes = existingStrokes.map((s) => ({
    ...s,
    points: s.points.map((pt) => ({ ...pt })),
  }));
  const modifiedIds: string[] = [];
  const addedIds: string[] = [];
  const summaryLabels: string[] = [];
  let deletedCount = 0;

  for (const cmd of commands) {
    const action = cmd.action || 'add';

    if (action === 'clear_all') {
      deletedCount += nextStrokes.length;
      nextStrokes = [];
      summaryLabels.push('Hapus semua');
      continue;
    }

    if (action === 'delete') {
      const indices = matchTargetStrokeIndices(nextStrokes, selectedStrokeId, cmd);
      if (indices.length > 0) {
        const idxSet = new Set(indices);
        for (const i of indices) {
          const removed = nextStrokes[i];
          if (removed) summaryLabels.push(`Hapus ${removed.labelText || removed.toolId || 'gambar'}`);
        }
        nextStrokes = nextStrokes.filter((_, i) => !idxSet.has(i));
        deletedCount += indices.length;
      }
      continue;
    }

    if (action === 'modify') {
      const indices = matchTargetStrokeIndices(nextStrokes, selectedStrokeId, cmd);
      for (const idx of indices) {
        const orig = nextStrokes[idx];
        if (!orig) continue;
        const patched = applyPatchToStroke(
          orig,
          cmd,
          candles,
          granularity,
          referencePrice,
          isDarkTheme
        );
        nextStrokes[idx] = patched;
        if (!modifiedIds.includes(patched.id)) modifiedIds.push(patched.id);
        summaryLabels.push(`Ubah ${patched.labelText || patched.toolId || 'gambar'}`);
      }
      continue;
    }

    // action === 'add'
    if (cmd.tool) {
      const created = convertCommandToPenStroke(
        cmd,
        symbolId,
        nextStrokes.length,
        candles,
        granularity,
        referencePrice,
        isDarkTheme
      );
      if (created) {
        // Ensure unique ID even when adding alongside existing strokes
        const uniqueId = `${created.id}_${Date.now().toString(36).slice(-4)}`;
        const finalStroke = { ...created, id: uniqueId };
        nextStrokes.push(finalStroke);
        addedIds.push(finalStroke.id);
        summaryLabels.push(finalStroke.labelText || finalStroke.toolId || 'Gambar');
      }
    }
  }

  return {
    nextStrokes,
    modifiedIds,
    addedIds,
    deletedCount,
    summaryLabels: summaryLabels.slice(0, 6),
    changed: modifiedIds.length > 0 || addedIds.length > 0 || deletedCount > 0,
  };
}
