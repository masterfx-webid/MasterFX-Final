import type { Candle } from '../types';
import type { PenStroke } from '../components/MasterFxChart';
import {
  DRAWING_CATEGORIES,
  DRAWING_TOOLS_LIST,
  type DrawingCategoryId,
  type PenBaseDrawType,
} from '../components/DrawingToolsBottomModal';
import {
  DEFAULT_ENGINE_FIB_CONFIG,
  DEFAULT_STATS_ITEMS_OFF,
  normalizeAnnotationConfig,
  type PositionToolConfig,
} from './drawingToolsEngine';
import {
  PROCEDURAL_SCENE_TOOL_ID,
  buildProceduralSceneFromPrompt,
  isLandscapeArchitectureSubject,
  isNonChartCreativeSubject,
  normalizeProceduralSceneSpec,
  type ProceduralShapeSpec,
} from './aiProceduralSceneEngine';

export const AI_PLAN_STROKE_ID_PREFIX = 'ai_plan_';
/** Match SMC/OB/FVG/Liq indicators in smcMtfEngine & smcCanvasRenderer (+10 bar index forward projection) */
export const AI_DRAWING_FORWARD_BARS = 10;

/** Safe declarative primitive types the AI Sandbox can render directly on the chart canvas. */
export type AiSandboxPrimitiveKind =
  | 'zone'
  | 'rect'
  | 'line'
  | 'ray'
  | 'arrow'
  | 'level'
  | 'polyline'
  | 'polygon'
  | 'circle'
  | 'ellipse'
  | 'text'
  | 'badge'
  | 'callout';

export interface AiSandboxAnchor {
  time?: number | null;
  price: number;
}

export interface AiSandboxPrimitive {
  kind: AiSandboxPrimitiveKind;
  color?: string;
  fillColor?: string;
  fillOpacity?: number;
  width?: number;
  style?: 'SOLID' | 'DASHED' | 'DOTTED';
  showBorder?: boolean;
  label?: string;
  sublabel?: string;
  textColor?: string;
  fontSize?: number;
  bold?: boolean;
  labelAlign?: 'left' | 'center' | 'right';
  labelVAlign?: 'top' | 'middle' | 'bottom';
  extendLeft?: boolean;
  extendRight?: boolean;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  midline?: boolean;
  radius?: number;
  smooth?: boolean;
  showPrice?: boolean;
  points: AiSandboxAnchor[];
}

export type AiDrawingTone = 'bull' | 'bear' | 'neutral' | 'gold' | 'violet';

export type AiDrawingAction = 'add' | 'modify' | 'delete' | 'clear_all' | 'set_timeframe';

export interface RawAiChartDrawingPoint {
  price?: number;
  bar?: number;
  time?: number;
}

export interface RawAiSandboxShapeCommand {
  kind?: string;
  color?: string;
  fillColor?: string;
  fillOpacity?: number;
  width?: number;
  style?: 'solid' | 'dashed' | 'dotted';
  showBorder?: boolean;
  label?: string;
  sublabel?: string;
  textColor?: string;
  fontSize?: number;
  bold?: boolean;
  labelAlign?: 'left' | 'center' | 'right';
  labelVAlign?: 'top' | 'middle' | 'bottom';
  extendLeft?: boolean;
  extendRight?: boolean;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  midline?: boolean;
  radius?: number;
  smooth?: boolean;
  showPrice?: boolean;
  price?: number;
  price1?: number;
  price2?: number;
  bar?: number;
  bar1?: number;
  bar2?: number;
  time?: number;
  time1?: number;
  time2?: number;
  pts?: RawAiChartDrawingPoint[];
}

export interface RawAiChartDrawingCommand {
  action?: AiDrawingAction;
  /** Target timeframe for multi-timeframe drawing or action:'set_timeframe' (e.g. '1m','5m','15m','1h','4h','1d','1w') */
  timeframe?: string | number;
  /** Target existing drawing: stroke id, label text, tool alias, 'selected', 'last', or 'all' */
  target?: string;
  /** Any tool ID from the app's DRAWING_TOOLS_LIST, or 'ai_sandbox' for custom declarative shapes */
  tool?: string;
  /** Optional tool conversion when modifying */
  newTool?: string;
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
  /** Full R:R position box controls (hide/shrink/customize pills so box can render clean) */
  posAlwaysShowStats?: boolean;
  posCompactStats?: boolean;
  posFontSize?: number;
  posShowPriceOffset?: boolean;
  posShowTickOffset?: boolean;
  posShowPercent?: boolean;
  posShowRr?: boolean;
  posShowPnl?: boolean;
  posShowQty?: boolean;
  posTargetColor?: string;
  posStopColor?: string;
  posTargetOpacity?: number;
  posStopOpacity?: number;
  /** Layout placement hint for annotations/tables so they never cover live candles */
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'auto';
  /** Start/primary price (or zone top/bottom) */
  price?: number;
  price1?: number;
  price2?: number;
  /** For long_position / short_position */
  entry?: number;
  tp?: number;
  sl?: number;
  /** Optional relative candle offsets from latest bar (e.g. -25 = 25 bars ago, 0 = latest bar, +8 = future bars) */
  bar1?: number;
  bar2?: number;
  /** Optional explicit unix timestamps in seconds */
  time1?: number;
  time2?: number;
  /** Optional relative shift when modifying existing drawings (e.g. +5 bars right, -10 price down) */
  shiftBars?: number;
  shiftPrice?: number;
  /** Optional declarative table metadata when tool === 'table' */
  rows?: number;
  cols?: number;
  cells?: string[];
  tableAlign?: 'left' | 'center' | 'right';
  tableBgColor?: string;
  tableBgOpacity?: number;
  tableBorderColor?: string;
  /** Optional arbitrary multi-point anchors (for channels, pitchforks, harmonic/elliott patterns, polylines, curves, etc.) */
  pts?: RawAiChartDrawingPoint[];
  /** Optional declarative custom shapes when tool === 'ai_sandbox' */
  shapes?: RawAiSandboxShapeCommand[];
  /** Optional declarative 8-layer procedural CGI scene spec when tool === 'ai_procedural_scene' */
  scene?: Record<string, any>;
}

export interface AiCandleThemePalette {
  isDark: boolean;
  bullColor: string;
  bearColor: string;
  accentColor: string;
  neutralColor: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
}

export function resolveAiCandleThemePalette(
  settings?: {
    theme?: 'light' | 'dark' | 'black';
    backgroundColor?: string;
    bullishBodyColor?: string;
    bearishBodyColor?: string;
    bullishBorderColor?: string;
    bearishBorderColor?: string;
    chartType?: string;
  } | null,
  fallbackIsDark: boolean = true
): AiCandleThemePalette {
  const isDark =
    settings?.theme === 'dark' || settings?.theme === 'black'
      ? true
      : settings?.theme === 'light'
        ? false
        : fallbackIsDark;
  const bullColor = settings?.bullishBodyColor || (isDark ? '#2dd4bf' : '#089981');
  const bearColor = settings?.bearishBodyColor || (isDark ? '#fb7185' : '#f23645');
  const neutralColor = isDark ? '#cbd5e1' : '#334155';
  const textColor = isDark ? '#f1f5f9' : '#131722';
  const bgColor = settings?.backgroundColor || (isDark ? '#161b26' : '#ffffff');
  const borderColor = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.14)';
  return {
    isDark,
    bullColor,
    bearColor,
    accentColor: bullColor,
    neutralColor,
    textColor,
    bgColor,
    borderColor,
  };
}

function formatShortGranularityTag(granularity?: number): string {
  if (!granularity || !Number.isFinite(granularity)) return '';
  if (granularity < 3600) return `${Math.max(1, Math.round(granularity / 60))}m`;
  if (granularity < 86400) return `${Math.round(granularity / 3600)}H`;
  if (granularity < 604800) return `${Math.round(granularity / 86400)}D`;
  return `${Math.round(granularity / 604800)}W`;
}

export interface BuildAiChartDrawingsParams {
  symbolId: string;
  granularity: number;
  referencePrice: number;
  rawCommands?: RawAiChartDrawingCommand[];
  candles: Candle[];
  isDarkTheme?: boolean;
  candleTheme?: AiCandleThemePalette;
  existingStrokes?: PenStroke[];
}

export interface AiChartDrawingResult {
  strokes: PenStroke[];
  source: 'ai' | 'none';
  summaryLabels: string[];
}

const CHART_DRAW_BLOCK_REGEX = /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\s*([\s\S]*?)```/gi;
const CHART_DRAW_XML_REGEX =
  /<(?:chart[-_ ]?draw|mfx[-_ ]?draw)\b[^>]*>([\s\S]*?)<\/(?:chart[-_ ]?draw|mfx[-_ ]?draw)>/gi;
const CHART_DRAW_UNCLOSED_REGEX = /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\s*(?:[\[{][\s\S]*|\s*)$/i;
const CHART_DRAW_MANGLED_REGEX =
  /(?:^|\n)[ \t]*(?:chart[-_ ]?draw|mfx[-_ ]?draw|-draw|•\s*draw)[ \t]*\n+\s*(\[[\s\S]*\])\s*$/i;
const CHART_DRAW_RAW_TRAILING_REGEX =
  /(?:^|\n)[ \t]*(\[\s*\{[\s\S]*"(?:tool|toolId|action|shapes)"\s*:[\s\S]*\}\s*\])\s*$/i;
const CHART_DRAW_JSON_FENCE_REGEX =
  /```json\s*([\[{][\s\S]*?"(?:tool|toolId|action|shapes|drawings|commands)"\s*:[\s\S]*[\]}])\s*```/gi;

const APP_TOOL_BY_ID = new Map<
  string,
  { id: string; label: string; category: DrawingCategoryId; baseType: PenBaseDrawType }
>(
  DRAWING_TOOLS_LIST.map((t) => [
    t.id,
    { id: t.id, label: t.label, category: t.category, baseType: t.baseType },
  ])
);

/** Returns official menu metadata (id, label, category, baseType) for any tool in DrawingToolsBottomModal. */
export function getDrawingToolMeta(
  toolId: string | undefined | null
): { id: string; label: string; category: DrawingCategoryId; baseType: PenBaseDrawType } | null {
  if (!toolId) return null;
  return APP_TOOL_BY_ID.get(toolId) ?? null;
}

const STRUCTURE_LEVEL_LABEL_REGEX =
  /\b(bos|ibos|choch|ichoch|mss|imss|hh|hl|lh|ll|eqh|eql|bsl|ssl|liq|liquidity|sweep|inducement|reclaim|breaker|mitigation|neckline|swing|break|projection|proyeksi|potensi|high|low|pwh|pwl|pdh|pdl|pmh|pml|idh|idl|ifvg|fvg|ob|order\s*block|supply|demand|ote|active\s*range|range|m1|m3|m5|m15|m30|h1|h4|d1|w1)\b/i;

function buildFullOfficialToolsCatalogText(): string {
  const catOrder = DRAWING_CATEGORIES.filter((c) => c.id !== 'favorites');
  return catOrder
    .map((cat) => {
      const ids = DRAWING_TOOLS_LIST.filter((t) => t.category === cat.id).map((t) => t.id);
      return `    - ${cat.label} (${ids.length}): ${ids.join(', ')}`;
    })
    .join('\n');
}

const SANDBOX_TOOL_ID = 'ai_sandbox';

const SANDBOX_KIND_SET = new Set<AiSandboxPrimitiveKind>([
  'zone',
  'rect',
  'line',
  'ray',
  'arrow',
  'level',
  'polyline',
  'polygon',
  'circle',
  'ellipse',
  'text',
  'badge',
  'callout',
]);

const SANDBOX_FILLED_KIND_SET = new Set<AiSandboxPrimitiveKind>([
  'zone',
  'rect',
  'polygon',
  'circle',
  'ellipse',
]);

const AI_BORDERLESS_BOX_TOOL_IDS = new Set<string>([
  'rectangle',
  'rotated_rectangle',
  'circle',
  'ellipse',
  'triangle',
  'arc',
  'long_position',
  'short_position',
  'price_range',
  'date_range',
  'date_price_range',
  'anchored_vp',
  'fixed_range_vp',
  'gann_box',
]);

function isBorderlessAiBoxTool(toolId: string, baseType?: PenBaseDrawType): boolean {
  return baseType === 'box' || AI_BORDERLESS_BOX_TOOL_IDS.has(toolId);
}

function getToneColor(
  tone: AiDrawingTone | undefined,
  isDark: boolean,
  palette?: AiCandleThemePalette
): string {
  switch (tone) {
    case 'bull':
      return palette?.bullColor || (isDark ? '#2dd4bf' : '#089981');
    case 'bear':
      return palette?.bearColor || (isDark ? '#fb7185' : '#f23645');
    case 'gold':
      return isDark ? '#f59e0b' : '#b45309';
    case 'violet':
      return isDark ? '#a78bfa' : '#6d28d9';
    case 'neutral':
    default:
      return palette?.neutralColor || (isDark ? '#cbd5e1' : '#334155');
  }
}

function getToneFillColor(
  tone: AiDrawingTone | undefined,
  isDark: boolean,
  palette?: AiCandleThemePalette
): string {
  switch (tone) {
    case 'bull':
      return palette?.bullColor || (isDark ? '#14b8a6' : '#089981');
    case 'bear':
      return palette?.bearColor || (isDark ? '#f43f5e' : '#f23645');
    case 'gold':
      return isDark ? '#f59e0b' : '#b45309';
    case 'violet':
      return isDark ? '#8b5cf6' : '#6d28d9';
    case 'neutral':
    default:
      return palette?.neutralColor || (isDark ? '#94a3b8' : '#475569');
  }
}

function sanitizeAiTableData(
  rawRows: number,
  rawCols: number,
  rawCells: string[],
  labelText: string
): { rows: number; cols: number; cells: string[] } {
  const cleanCellText = (val: string): string => {
    const trimmed = String(val ?? '').trim();
    if (!trimmed) return '';
    // Fix accidental AI "Label,Value" formatting (e.g. "M15 Bias,CHoCH Bull" -> "M15 Bias: CHoCH Bull")
    return trimmed.replace(/^([A-Za-z][A-Za-z0-9 /\-]{1,18}),\s*(?=[A-Za-z])/, '$1: ');
  };

  let grid: string[][] = [];
  if (rawCells.length > 0) {
    const colsGuess = rawCols >= 1 ? Math.min(6, Math.round(rawCols)) : 2;
    const rowsGuess =
      rawRows >= 1 ? Math.min(8, Math.round(rawRows)) : Math.ceil(rawCells.length / colsGuess);
    for (let r = 0; r < rowsGuess; r++) {
      const row: string[] = [];
      for (let c = 0; c < colsGuess; c++) {
        row.push(cleanCellText(rawCells[r * colsGuess + c] ?? ''));
      }
      grid.push(row);
    }
  } else if (labelText) {
    grid = labelText
      .split(/\n|;/)
      .map((line) => line.split('|').map((c) => cleanCellText(c)))
      .filter((row) => row.some(Boolean));
  }

  // Drop completely empty rows
  grid = grid.filter((row) => row.some((c) => c.trim().length > 0));
  if (grid.length === 0) {
    return { rows: 1, cols: 1, cells: [labelText.trim() || ''] };
  }

  // Normalize column count and drop completely empty trailing columns
  let maxCols = Math.min(6, Math.max(1, ...grid.map((r) => r.length)));
  while (maxCols > 1 && grid.every((r) => !(r[maxCols - 1] || '').trim())) {
    maxCols -= 1;
  }
  const rows = Math.min(8, grid.length);
  const flat: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < maxCols; c++) {
      flat.push(grid[r]?.[c] || '');
    }
  }
  return { rows, cols: maxCols, cells: flat };
}

/**
 * Concise, intent-first prompt instruction empowering the AI to choose ONLY real editable
 * tools from the app's Alat Gambar menu. Zero built-in/preset setups exist in the app.
 */
export function buildAiChartDrawPromptInstruction(hasExistingDrawings: boolean = false): string {
  const editHint = hasExistingDrawings
    ? [
        `- EDIT & RAPIKAN GAMBAR YANG ADA: Lihat daftar "Gambar Aktif di Chart" dan "Diagnosa Kekurangan Gambar Saat Ini". Pertahankan gambar lama yang sudah valid; jika trader meminta mengedit, menggeser, mengubah warna/ukuran/gaya, memperbaiki kekurangan, merapikan, menghapus, atau menyembunyikan label, WAJIB pakai "action":"modify" atau "action":"delete" dengan "target":"<id|label|trendline|rectangle|fib_retracement|position|table|arrow|text|polyline|selected|last|all|all_trendline|all_rectangle>".`,
        `  * Properti edit: "color", "fillColor", "fillOpacity", "showBorder", "style" ("solid"|"dashed"|"dotted"), "width", "extendLeft", "extendRight", "hidden", "locked", "label", "showLabel", "fontSize", "hAlign", "vAlign", "fibReverse", "shiftBars" (geser kiri/kanan), "shiftPrice" (geser atas/bawah), "price1"/"price2"/"bar1"/"bar2", "newTool" (ubah jenis alat).`,
        `  Contoh edit box RR agar hanya tampil box tanpa label: {"action":"modify","target":"position","showLabel":false,"posAlwaysShowStats":false}`,
        `  Contoh geser tabel ke ruang kosong: {"action":"modify","target":"table","position":"top-left","fontSize":8.5}`,
        `- KONTINUITAS GAMBAR: JANGAN menghapus atau menggambar ulang seluruh chart jika trader hanya minta koreksi kecil/tambahan. Gunakan "action":"modify" untuk memperbaiki objek yang kurang rapi, dan hanya gunakan "delete"/"clear_all" jika memang diminta trader.`,
      ].join('\n')
    : '';
  return [
    `ALAT GAMBAR CHART (100% ALAT RESMI MENU ALAT GAMBAR — BUKAN preset bawaan aplikasi & BUKAN ai_sandbox!):`,
    `- Pahami maksud trader & tata letak chart terlebih dahulu. JANGAN menggambar jika trader hanya menyapa, tanya menu/setting, berita, atau tidak butuh visual di chart.`,
    `- Jika trader meminta mapping/gambar/tandai/setup/pola/analisis chart (mis. "market structure", "BOS/CHoCH", "ICT/SMC", "IFVG", "OB", "FVG", "liquidity", "supply & demand", "wyckoff", "elliott wave", "harmonic", "fibo/OTE", "trendline", "channel", "setup buy/sell", dll.), keluarkan TEPAT 1 blok JSON di akhir jawaban: \`\`\`chart-draw [...]\`\`\`.`,
    `- AKSES PENUH SEMUA ${DRAWING_TOOLS_LIST.length} ALAT GAMBAR RESMI (pilih alat PALING TEPAT dari menu Alat Gambar — setiap objek akan dipilih lewat menu & bisa digeser/diedit langsung oleh trader!):\n${buildFullOfficialToolsCatalogText()}`,
    `- PEMILIHAN ALAT PRESISI SESUAI STRATEGI (WAJIB — DILARANG pakai horizontal tak terbatas untuk struktur!):`,
    `  * MARKET STRUCTURE (BOS/CHoCH/MSS/iBOS/iCHoCH/BSL/SSL/Sweep/EQH/EQL/Swing High-Low/Neckline/Proyeksi Potensi Struktur): WAJIB pakai \`"trendline"\` (atau \`"info_line"\` untuk info jarak pips/bar, atau \`"polyline"\`/\`"path"\` untuk alur swing zig-zag HH→HL→LH→LL & proyeksi struktur) dengan \`"bar1"\`/\`"time1"\` = candle swing asal, dan \`"bar2"\`:`,
    `    - Untuk break historis (\`BOS\`/\`CHoCH\`/\`MSS\` yang sudah ditembus di masa lalu): \`"bar2"\`/\`"time2"\` = candle break persis.`,
    `    - Untuk level aktif (High/Low TF, BSL, SSL, EQH, EQL, Support, Resistance, potensi break ke depan): WAJIB proyeksikan maju sampai \`"bar2":10\` (+10 bar di depan candle terakhir seperti indikator SMC asli).`,
    `    - Selalu \`"extendLeft":false\`. DILARANG memakai \`horizontal\` atau \`horizontal_ray\` memanjang tak terbatas untuk Market Structure!`,
    `  * \`horizontal\` HANYA jika trader secara eksplisit meminta level psikologis/ATH/ATL global penuh layar.`,
    `  * Trend/Saluran/Garpu: gunakan \`trendline\`, \`ray\`, \`extended_line\`, \`trend_angle\`, \`parallel_channel\`, \`regression_trend\`, \`flat_top_bottom\`, \`disjoint_channel\`, \`pitchfork\`, \`schiff_pitchfork\`, \`modified_schiff_pitchfork\`, \`inside_pitchfork\`.`,
    `  * Fib & Gann: gunakan \`fib_retracement\`, \`fib_extension\`, \`fib_channel\`, \`fib_timezone\`, \`fib_speed_fan\`, \`fib_trend_time\`, \`fib_circles\`, \`fib_spiral\`, \`fib_arcs\`, \`fib_wedge\`, \`pitchfan\`, \`gann_box\`, \`gann_square_fixed\`, \`gann_square\`, \`gann_fan\`.`,
    `  * Harmonic/Pola/Elliott/Siklus: gunakan \`xabcd\`, \`cypher\`, \`head_shoulders\`, \`abcd\`, \`triangle_pattern\`, \`three_drives\`, \`elliott_impulse\`, \`elliott_correction\`, \`elliott_triangle\`, \`elliott_double_combo\`, \`elliott_triple_combo\`, \`cyclic_lines\`, \`time_cycles\`, \`sine_line\`.`,
    `  * Proyeksi/Volume/Pengukuran: gunakan \`long_position\`, \`short_position\`, \`forecast\`, \`bars_pattern\`, \`ghost_feed\`, \`projection\`, \`anchored_vwap\`, \`fixed_range_vp\`, \`anchored_vp\`, \`price_range\`, \`date_range\`, \`date_price_range\`.`,
    `  * Geometris/Anotasi: gunakan \`rectangle\`, \`rotated_rectangle\`, \`circle\`, \`ellipse\`, \`triangle\`, \`arc\`, \`curve\`, \`double_curve\`, \`arrow\`, \`arrow_marker\`, \`arrow_up\`, \`arrow_down\`, \`polyline\`, \`path\`, \`brush\`, \`highlighter\`, \`text\`, \`anchored_text\`, \`note\`, \`price_note\`, \`pin\`, \`table\`, \`callout\`, \`comment\`, \`price_label\`, \`signpost\`, \`flag\`.`,
    `- DILARANG memakai \`"ai_sandbox"\`! Semua objek wajib berupa alat resmi individual agar dapat dipilih, digeser, diubah ukuran, dan diedit penuh di panel Edit Alat Gambar.`,
    `- ATURAN ANTI-TUMPUK, SIMETRI & KERAPIAN PROFESIONAL:`,
    `  * DILARANG MENUMPUK LABEL: Jika 2 level timeframe berbeda berada di harga sama/sangat dekat (mis. M15 Low & M5 Low), GABUNG jadi 1 garis & label ringkas \`"M15/M5 Low"\`! Jaga jarak vertikal & horizontal antar label agar bersih terbaca.`,
    `  * ZONA AKTIF PROYEKSI KE DEPAN (bar index +10): OB/FVG/IFVG/Supply/Demand/Active Range WAJIB mulai tepat dari candle asal (\`"bar1"\`/\`"time1"\`) dan memanjang rapi maju ke \`"bar2":10\` (+10 bar di depan candle live, \`"extendRight":true\`) sejajar dengan indikator aplikasi lainnya, dengan \`"showBorder":false\`, \`"fillOpacity":0.08-0.13\`. Dilarang berhenti mendadak di tengah riwayat candle dan dilarang kotak raksasa vertikal memenuhi layar!`,
    `  * JANGAN TUTUPI HEADER SELL/BUY: Sisakan ruang aman di bagian paling atas chart.`,
    `  * TANPA BOX R:R OTOMATIS: JANGAN memunculkan \`long_position\` / \`short_position\` kecuali trader EKSPLISIT meminta entry/sinyal/setup buy/sell/RR/TP-SL! Bila diminta, gunakan \`"posCompactStats":true,"posShowPriceOffset":false,"posShowTickOffset":false,"posShowRr":true,"posFontSize":8\`.`,
    `  * HIERARKI LABEL & WARNA (WAJIB BERMAKNA — DILARANG "Teks"/"Label"!): Setiap objek teks/garis/zona WAJIB mengisi properti \`"label"\` dengan istilah trading profesional singkat 1-3 kata (mis. \`"Bull OB"\`, \`"Bear OB"\`, \`"FVG"\`, \`"IFVG"\`, \`"BOS"\`, \`"CHoCH"\`, \`"HH"\`, \`"HL"\`, \`"LH"\`, \`"LL"\`, \`"BSL"\`, \`"SSL"\`, \`"EQH"\`, \`"EQL"\`, \`"H1 High"\`, \`"M15 Low"\`). DILARANG KERAS mengirim \`"label":""\`, \`"Teks"\`, \`"Text"\`, \`"Label"\`, atau \`"Catatan"\`! Gunakan \`"fontSize":8-9\`, semua garis \`"width":1\`, selaras tema candle (\`"tone"\`: \`"bull"\` | \`"bear"\` | \`"neutral"\` | \`"gold"\` | \`"violet"\`).`,
    `  * ANCHOR CANDLE ASAL AKURAT (ANTI-MENGAMBANG WAJIB!):`,
    `    - SETIAP objek gambar (trendline, BOS/CHoCH, Swing High/Low, rectangle OB/FVG/IFVG, text, fibo, RR) WAJIB memakai \`"time1"\` (unix detik persis), \`"bar1"\`, dan \`"price1"\` yang benar-benar ada di DATA CANDLE timeframe aktif tersebut — langsung menempel pada wick High/Low atau body candle asal (bahkan jika candle asalnya jauh di kiri riwayat)!`,
    `    - DILARANG KERAS menggambar harga HTF (mis. H4 High / H1 High) yang berada di luar rentang harga candle TF aktif sebagai garis pendek mengambang di tengah layar! Jika ingin menandai level H4/H1/D1, WAJIB kirim \`{"action":"set_timeframe","timeframe":"4h"}\` (atau \`"1h"\`) terlebih dahulu agar gambar menempel persis pada candle timeframe asalnya.`,
    `    - Untuk zona OB/FVG/IFVG/Supply/Demand (\`rectangle\`), \`"price1"\` dan \`"price2"\` WAJIB memakai Low–High (atau body) persis dari candle asal di \`"bar1"\`/\`"time1"\`.`,
    `- DUKUNGAN GAMBAR BEBAS & KREATIF (DILARANG MENOLAK): Jika pengguna meminta menggambar objek bebas/ilustrasi/pemandangan (mis. rumah joglo, gunung, matahari, pohon, hewan, logo, sketsa, diagram), LANGSUNG gambar di kanvas chart memakai alat resmi individual ("rectangle", "triangle", "circle", "ellipse", "polyline", "path", "brush", "curve", "arc", "trendline", "text").`,
    `- AKSES GANTI TIMEFRAME & MULTI-TIMEFRAME (MTF): Anda MEMILIKI AKSES langsung untuk mengganti timeframe chart! Timeframe valid: "1m", "3m", "5m", "15m", "30m", "1h", "4h", "1d", "1w".`,
    `  * DEFAULT (jika trader TIDAK menyebut timeframe tertentu): analisa SELURUH timeframe secara top-down (W1, D1, H4, H1, M30, M15, M5, M3, M1) dan saat mapping letakkan \`{"action":"set_timeframe","timeframe":"..."}\` berurutan sebelum objek tiap timeframe agar tiap gambar menempel akurat pada candle aslinya.`,
    `  * PERINTAH TIMEFRAME TERTENTU (mis. "analisa H1", "mapping M15 saja", "buka H4 dan M5"): IKUTI HANYA timeframe yang diminta! Jika berbeda dari timeframe aktif, awali dengan \`{"action":"set_timeframe","timeframe":"..."}\` dan jangan menambahkan timeframe lain yang tidak diminta.`,
    editHint,
  ]
    .filter(Boolean)
    .join('\n');
}

/** True when user explicitly asks AI to draw/mark/map/illustrate on the chart. */
export function isExplicitChartDrawRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  return /\b(gambar\w*|tandai|tanda\s+di\s+chart|plot|lukis|coret\w*|sketsa|draw|chart\s*draw|mapping|petakan|tarik\s+garis|pasang\s+garis|bikin\s+garis|tampilkan\s+di\s+chart|tunjuk\w*\s+di\s+chart|area\s+di\s+chart|zona\s+di\s+chart|visualisasi\w*|ilustrasi\w*)\b/i.test(
    userMessage
  );
}

/** True when user asks AI to modify, restyle, move, lock, hide, tidy, or delete an existing chart drawing tool. */
export function isExplicitChartEditRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  const mentionsEditVerb =
    /\b(ubah|ganti|edit|modif\w*|sesuaikan|perbaiki|rapi\w*|bersih\w*|perbesar|perkecil|kecil\w*|besar\w*|perlebar|perpanjang|pendek\w*|tebal\w*|tipis\w*|geser|pindah\w*|naik\w*|turun\w*|hapus|buang|hilangkan|sembunyi\w*|hide|tampilkan\s+lagi|tampilkan\s+saja|tampil\s+saja|hanya\s+tampil\w*|munculkan|show|kunci|lock|buka\s+kunci|unlock|jadikan|warnai|putus[\s-]*putus|dashed|titik[\s-]*titik|dotted|solid|balik\s+(?:arah\s+)?fib)\b/i.test(
      userMessage
    );
  const mentionsDrawingTarget =
    /\b(gambar|chart|garis|trend\s*line|tren|horizontal|sinar|ray|kotak|box|persegi|zona|zone|ob\b|order\s*block|ifvg|fvg|gap|support|resistance|fib\w*|fibonacci|posisi|setup|rr\b|r\s*:\s*r|risk\s*reward|tabel|table|panah|arrow|label|teks|tulisan|angka|catatan|note|callout|sandbox|diagram|selected|yang\s+dipilih|semua\s+gambar|tp\b|sl\b|entry\b|background|warna|fill|opacity|transparansi|border|ekstensi)\b/i.test(
      userMessage
    );
  return mentionsEditVerb && mentionsDrawingTarget;
}

export interface CreativeDrawCanvasBounds {
  barLeft: number;
  barRight: number;
  barCenter: number;
  barSpan: number;
  priceBottom: number;
  priceTop: number;
  priceCenter: number;
  priceSpan: number;
  decimals: number;
}

/**
 * Computes clean visible chart canvas coordinates (bar offsets & price range)
 * so the AI can compose creative/freehand illustrations (joglo, landscape, logo, diagram)
 * neatly centered inside the viewport without distorting the chart scale.
 */
export function buildCreativeDrawCanvasBounds(
  candles: Candle[],
  decimals: number
): CreativeDrawCanvasBounds | null {
  if (!Array.isArray(candles) || candles.length === 0) return null;
  const slice = candles.slice(-60);
  let low = Infinity;
  let high = -Infinity;
  for (const c of slice) {
    if (Number.isFinite(c.low) && c.low < low) low = c.low;
    if (Number.isFinite(c.high) && c.high > high) high = c.high;
  }
  if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) return null;
  const rawSpan = high - low;
  const priceBottom = Number((low + rawSpan * 0.08).toFixed(decimals));
  const priceTop = Number((high - rawSpan * 0.08).toFixed(decimals));
  const priceSpan = Math.max(priceTop - priceBottom, rawSpan * 0.5);
  const priceCenter = Number(((priceBottom + priceTop) / 2).toFixed(decimals));
  const visibleBars = Math.max(24, Math.min(54, slice.length - 2));
  const barRight = -3;
  const barLeft = -(barRight * -1 + visibleBars - 4);
  const barCenter = Math.round((barLeft + barRight) / 2);
  return {
    barLeft,
    barRight,
    barCenter,
    barSpan: barRight - barLeft,
    priceBottom,
    priceTop,
    priceCenter,
    priceSpan: Number(priceSpan.toFixed(decimals)),
    decimals,
  };
}

/** Concise layout map telling AI where active candles live and which corners are empty for tables/notes. */
export function buildChartLayoutContextSummary(
  candles: Candle[],
  decimals: number
): string {
  if (!Array.isArray(candles) || candles.length === 0) return '';
  const dec = Math.max(0, Math.min(8, decimals || 2));
  const recent = candles.slice(-60);
  const lastSlice = candles.slice(-24);
  let minLow = Infinity;
  let maxHigh = -Infinity;
  let recentMin = Infinity;
  let recentMax = -Infinity;
  for (const c of recent) {
    if (Number.isFinite(c.low) && c.low < minLow) minLow = c.low;
    if (Number.isFinite(c.high) && c.high > maxHigh) maxHigh = c.high;
  }
  for (const c of lastSlice) {
    if (Number.isFinite(c.low) && c.low < recentMin) recentMin = c.low;
    if (Number.isFinite(c.high) && c.high > recentMax) recentMax = c.high;
  }
  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || maxHigh <= minLow) return '';
  const totalSpan = maxHigh - minLow;
  const lastCandle = recent[recent.length - 1];
  const lastMid = (recentMin + recentMax) / 2;
  const chartMid = (minLow + maxHigh) / 2;
  const bestTableCorner = lastMid >= chartMid ? 'bottom-left' : 'top-left';
  const leftSlice = recent.slice(0, Math.max(6, Math.floor(recent.length * 0.45)));
  const leftMax = Math.max(...leftSlice.map((c) => c.high));
  const leftMin = Math.min(...leftSlice.map((c) => c.low));
  const openTopHint = maxHigh - leftMax > totalSpan * 0.16 ? `atas-kiri bebas di atas ${leftMax.toFixed(dec)}` : `atas bebas di atas ${(maxHigh + totalSpan * 0.08).toFixed(dec)}`;
  const openBotHint = leftMin - minLow > totalSpan * 0.16 ? `bawah-kiri bebas di bawah ${leftMin.toFixed(dec)}` : `bawah bebas di bawah ${(minLow - totalSpan * 0.08).toFixed(dec)}`;
  return `Rentang 60 bar: ${minLow.toFixed(dec)}–${maxHigh.toFixed(dec)} | Candle aktif 24 bar: ${recentMin.toFixed(dec)}–${recentMax.toFixed(dec)} (bar=0,t=${lastCandle.time}) | Ruang kosong: ${openTopHint}; ${openBotHint} | Rekomendasi posisi table/catatan: "${bestTableCorner}"`;
}

/** Compact summary of drawings currently on the chart so AI can accurately modify/delete them. */
export function buildExistingDrawingsContextSummary(
  strokes: PenStroke[],
  selectedStrokeId: string | null,
  decimals: number,
  candles?: Candle[]
): string {
  if (!Array.isArray(strokes) || strokes.length === 0) return '';
  const dec = Math.max(0, Math.min(8, decimals || 2));
  const findBarOff = (t?: number | null): string => {
    if (!candles || candles.length === 0 || typeof t !== 'number' || !Number.isFinite(t) || t <= 0) {
      return '';
    }
    const idx = findNearestCandleIndex(candles, t);
    return idx >= 0 ? `bar=${idx - (candles.length - 1)},t=${candles[idx].time}` : `t=${Math.floor(t)}`;
  };
  const items = strokes.slice(-60).map((s) => {
    const isSel = selectedStrokeId && s.id === selectedStrokeId;
    const pt0 = s.points?.[0];
    const pt1 = s.points && s.points.length > 1 ? s.points[s.points.length - 1] : undefined;
    const p0 = pt0?.price;
    const p1 = pt1?.price;
    const t0Str = findBarOff(pt0?.time);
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
    if (s.showLabel === false) flags.push('LABEL_OFF');
    if (s.toolId === 'long_position' || s.toolId === 'short_position') {
      const statsOn = s.showLabel !== false && s.positionConfig?.alwaysShowStats !== false;
      flags.push(statsOn ? `STATS_ON(fs=${s.positionConfig?.fontSize ?? s.fontSize ?? 9})` : 'BOX_ONLY');
    }
    if (s.toolId === 'table' && s.annotationConfig) {
      flags.push(`${s.annotationConfig.tableRows || 2}x${s.annotationConfig.tableCols || 2}`);
    }
    const lbl = s.labelText ? `"${s.labelText}"` : '(tanpa label)';
    const originTf = s.timeframeTag || formatShortGranularityTag(s.sourceGranularity);
    const tfNote = originTf ? ` [TF=${originTf}]` : '';
    return `- id=${s.id} | tool=${s.toolId || s.type || 'line'}${tfNote} | label=${lbl} | ${posStr}${t0Str ? ` @ ${t0Str}` : ''} | fs=${s.fontSize ?? 9} | warna=${s.color} | style=${s.lineStyle || 'SOLID'} | w=${s.width}${flags.length ? ` [${flags.join(',')}]` : ''}`;
  });
  const text = items.join('\n');
  return text.length > 4800 ? text.slice(0, 4800) : text;
}

/** True when any drawing command would delete or wipe existing chart drawings. */
export function hasDestructiveDrawingCommands(
  commands?: RawAiChartDrawingCommand[] | null
): boolean {
  if (!Array.isArray(commands) || commands.length === 0) return false;
  return commands.some((c) => c.action === 'delete' || c.action === 'clear_all');
}

/**
 * Inspects existing drawings against current chart geometry and returns a concise
 * Indonesian defect report so AI can self-critique and surgically fix flaws.
 */
export function diagnoseExistingDrawingsQuality(
  strokes: PenStroke[],
  candles: Candle[],
  decimals: number,
  granularity?: number
): string {
  if (!Array.isArray(strokes) || strokes.length === 0) return '';
  const visible = strokes.filter((s) => !s.hidden);
  if (visible.length === 0) return '';

  const dec = Math.max(0, Math.min(8, decimals || 2));
  const granSec = Math.max(60, granularity || 300);
  const recent60 = Array.isArray(candles) ? candles.slice(-60) : [];
  const recent24 = Array.isArray(candles) ? candles.slice(-24) : [];
  const lastCandle = recent60.length > 0 ? recent60[recent60.length - 1] : undefined;
  const lastT = lastCandle ? Number(lastCandle.time) : 0;

  let min60 = Infinity;
  let max60 = -Infinity;
  let min24 = Infinity;
  let max24 = -Infinity;
  for (const c of recent60) {
    if (Number.isFinite(c.low) && c.low < min60) min60 = c.low;
    if (Number.isFinite(c.high) && c.high > max60) max60 = c.high;
  }
  for (const c of recent24) {
    if (Number.isFinite(c.low) && c.low < min24) min24 = c.low;
    if (Number.isFinite(c.high) && c.high > max24) max24 = c.high;
  }
  const hasCandleRange = Number.isFinite(min60) && Number.isFinite(max60) && max60 > min60;
  const span60 = hasCandleRange ? max60 - min60 : 1;

  const issues: string[] = [];

  // 1. Table overlapping active candles or RR box
  const posBoxes = visible.filter((s) => s.toolId === 'long_position' || s.toolId === 'short_position');
  for (const s of visible) {
    if (s.toolId === 'table' && s.points?.[0]) {
      const p0 = s.points[0];
      const nearActiveTime =
        lastT > 0 && typeof p0.time === 'number' && Math.abs(lastT - p0.time) < granSec * 22;
      const inActivePrice =
        hasCandleRange &&
        typeof p0.price === 'number' &&
        p0.price >= min24 - span60 * 0.08 &&
        p0.price <= max24 + span60 * 0.08;
      if (nearActiveTime || inActivePrice) {
        issues.push(`Tabel "${s.labelText || s.id}" berpotensi menutupi candle aktif (sarankan geser ke "top-left" atau "bottom-left")`);
      }
      for (const box of posBoxes) {
        const bp = box.points?.[0]?.price;
        const bt = box.points?.[0]?.time;
        if (
          typeof p0.price === 'number' &&
          typeof bp === 'number' &&
          hasCandleRange &&
          Math.abs(p0.price - bp) < span60 * 0.22 &&
          (typeof p0.time !== 'number' || typeof bt !== 'number' || Math.abs(p0.time - bt) < granSec * 20)
        ) {
          issues.push(`Tabel "${s.labelText || s.id}" dekat/tumpang tindih dengan box R:R "${box.labelText || box.id}"`);
          break;
        }
      }
    }
  }

  // 2. Stacked / bloated RR position boxes
  if (posBoxes.length > 1) {
    const bloatedBoxes = posBoxes.filter(
      (b) => b.showLabel !== false && b.positionConfig?.alwaysShowStats !== false
    );
    if (bloatedBoxes.length > 1) {
      issues.push(
        `Ada ${bloatedBoxes.length} box R:R menampilkan label penuh sekaligus (sarankan mode ringkas/box saja agar rapi)`
      );
    }
    for (let i = 0; i < posBoxes.length; i++) {
      for (let j = i + 1; j < posBoxes.length; j++) {
        const a = posBoxes[i];
        const b = posBoxes[j];
        const ap = a.points?.[0]?.price;
        const bp = b.points?.[0]?.price;
        const at = a.points?.[0]?.time;
        const bt = b.points?.[0]?.time;
        if (
          hasCandleRange &&
          typeof ap === 'number' &&
          typeof bp === 'number' &&
          Math.abs(ap - bp) < span60 * 0.08 &&
          (typeof at !== 'number' || typeof bt !== 'number' || Math.abs(at - bt) < granSec * 8)
        ) {
          issues.push(
            `Box R:R "${a.labelText || a.id}" dan "${b.labelText || b.id}" bertumpuk di area harga hampir sama`
          );
        }
      }
    }
  }

  // 3. Colliding text/note/callout labels
  const noteObjs = visible.filter(
    (s) =>
      (s.toolId === 'text' ||
        s.toolId === 'anchored_text' ||
        s.toolId === 'note' ||
        s.toolId === 'callout') &&
      s.points?.[0]
  );
  let collidingNotes = 0;
  for (let i = 0; i < noteObjs.length; i++) {
    for (let j = i + 1; j < noteObjs.length; j++) {
      const a = noteObjs[i].points[0];
      const b = noteObjs[j].points[0];
      if (
        hasCandleRange &&
        typeof a.price === 'number' &&
        typeof b.price === 'number' &&
        Math.abs(a.price - b.price) < span60 * 0.05 &&
        typeof a.time === 'number' &&
        typeof b.time === 'number' &&
        Math.abs(a.time - b.time) < granSec * 12
      ) {
        collidingNotes += 1;
      }
    }
  }
  if (collidingNotes > 0) {
    issues.push(`Ada ${collidingNotes} pasangan label teks/catatan saling berhimpitan`);
  }

  // 4. Duplicate horizontal / horizontal_ray lines
  const hLines = visible.filter(
    (s) => (s.toolId === 'horizontal' || s.toolId === 'horizontal_ray') && typeof s.points?.[0]?.price === 'number'
  );
  const dupPrices: string[] = [];
  for (let i = 0; i < hLines.length; i++) {
    for (let j = i + 1; j < hLines.length; j++) {
      const p1 = hLines[i].points[0].price!;
      const p2 = hLines[j].points[0].price!;
      const ref = Math.max(Math.abs(p1), Math.abs(p2), 1e-6);
      if (Math.abs(p1 - p2) / ref < 0.0008) {
        dupPrices.push(p1.toFixed(dec));
      }
    }
  }
  if (dupPrices.length > 0) {
    issues.push(`Garis horizontal duplikat dekat harga: ${Array.from(new Set(dupPrices)).slice(0, 3).join(', ')}`);
  }

  // 5. Heavy borders or overly opaque zone fills
  const borderedZones = visible.filter(
    (s) =>
      (s.toolId === 'rectangle' || s.toolId === 'rotated_rectangle') &&
      (s.showBorder !== false || (typeof s.fillOpacity === 'number' && s.fillOpacity > 0.28))
  );
  if (borderedZones.length > 0) {
    issues.push(
      `${borderedZones.length} zona/box masih berborder tebal atau fill terlalu pekat (sarankan showBorder:false & fillOpacity:0.12-0.16)`
    );
  }

  // 6. Bloated font sizes & missing labels
  const bloatedFonts = visible.filter((s) => typeof s.fontSize === 'number' && s.fontSize > 10.5);
  if (bloatedFonts.length > 0) {
    issues.push(`${bloatedFonts.length} objek memiliki ukuran font besar (>10.5px, sarankan 8-9.5px)`);
  }
  const unlabeledZones = visible.filter(
    (s) =>
      (s.toolId === 'rectangle' || s.toolId === 'horizontal' || s.toolId === 'horizontal_ray') &&
      (!s.labelText || !s.labelText.trim())
  );
  if (unlabeledZones.length >= 2) {
    issues.push(`${unlabeledZones.length} zona/garis belum memiliki label penjelas singkat`);
  }

  // 7. Out-of-range stale objects far outside active 60-bar range
  if (hasCandleRange) {
    const staleFar = visible.filter((s) => {
      if (s.toolId === 'table') return false;
      const p0 = s.points?.[0]?.price;
      if (typeof p0 !== 'number' || !Number.isFinite(p0)) return false;
      return p0 > max60 + span60 * 1.4 || p0 < min60 - span60 * 1.4;
    });
    if (staleFar.length > 0) {
      issues.push(
        `${staleFar.length} gambar jauh di luar rentang harga aktif 60 bar (mungkin sudah basi/out-of-range)`
      );
    }
  }

  return issues.slice(0, 7).join(' | ');
}

/** Remove any ```chart-draw ... ``` (or mangled -draw / raw tool JSON) blocks from text so chat UI and TTS stay clean. */
export function stripAiChartDrawBlocks(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(CHART_DRAW_BLOCK_REGEX, '')
    .replace(CHART_DRAW_XML_REGEX, '')
    .replace(CHART_DRAW_JSON_FENCE_REGEX, '')
    .replace(CHART_DRAW_UNCLOSED_REGEX, '')
    .replace(CHART_DRAW_MANGLED_REGEX, '')
    .replace(CHART_DRAW_RAW_TRAILING_REGEX, '')
    .replace(/\n[ \t]*(?:chart[-_ ]?draw|mfx[-_ ]?draw|-draw|•\s*draw)[ \t]*$/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeToolAlias(rawTool: unknown): string | null {
  if (typeof rawTool !== 'string') return null;
  const s = rawTool.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return null;
  if (
    s === PROCEDURAL_SCENE_TOOL_ID ||
    s === 'procedural_scene' ||
    s === 'procedural' ||
    s === 'cgi_scene' ||
    s === 'scene' ||
    s === 'landscape' ||
    s === 'pemandangan' ||
    s === 'ilustrasi'
  ) {
    return PROCEDURAL_SCENE_TOOL_ID;
  }
  if (s === SANDBOX_TOOL_ID || s === 'sandbox' || s === 'custom' || s === 'custom_sandbox' || s === 'diagram') {
    return SANDBOX_TOOL_ID;
  }
  if (APP_TOOL_BY_ID.has(s)) return s;

  // Common natural aliases mapped strictly to real DRAWING_TOOLS_LIST IDs
  const aliases: Record<string, string> = {
    hline: 'horizontal',
    horizontal_line: 'horizontal',
    garis_horizontal: 'horizontal',
    support: 'horizontal',
    resistance: 'horizontal',
    hray: 'horizontal_ray',
    sinar_horizontal: 'horizontal_ray',
    bos: 'trendline',
    ibos: 'trendline',
    choch: 'trendline',
    ichoch: 'trendline',
    imss: 'trendline',
    break: 'trendline',
    neckline: 'trendline',
    vline: 'vertical',
    vertical_line: 'vertical',
    garis_vertikal: 'vertical',
    cross: 'cross_line',
    crosshair: 'cross_line',
    trend: 'trendline',
    trend_line: 'trendline',
    garis_tren: 'trendline',
    line: 'trendline',
    sinar: 'ray',
    extended: 'extended_line',
    channel: 'parallel_channel',
    kanal_paralel: 'parallel_channel',
    regression: 'regression_trend',
    tren_regresi: 'regression_trend',
    disjoint: 'disjoint_channel',
    flat_top: 'flat_top_bottom',
    flat_bottom: 'flat_top_bottom',
    rect: 'rectangle',
    box: 'rectangle',
    persegi: 'rectangle',
    zone: 'rectangle',
    ob: 'rectangle',
    order_block: 'rectangle',
    fvg: 'rectangle',
    ifvg: 'rectangle',
    gap: 'rectangle',
    fib: 'fib_retracement',
    fibo: 'fib_retracement',
    fibonacci: 'fib_retracement',
    fib_ext: 'fib_extension',
    trend_based_fib_extension: 'fib_extension',
    fib_time: 'fib_timezone',
    fib_fan: 'fib_speed_fan',
    harmonic: 'xabcd',
    head_and_shoulders: 'head_shoulders',
    hns: 'head_shoulders',
    elliott: 'elliott_impulse',
    elliott_wave: 'elliott_impulse',
    long: 'long_position',
    buy_position: 'long_position',
    buy: 'long_position',
    short: 'short_position',
    sell_position: 'short_position',
    sell: 'short_position',
    vp: 'fixed_range_vp',
    volume_profile: 'fixed_range_vp',
    vwap: 'anchored_vwap',
    arrow_line: 'arrow',
    panah: 'arrow',
    penanda_panah: 'arrow_marker',
    panah_atas: 'arrow_up',
    panah_bawah: 'arrow_down',
    kuas: 'brush',
    coret: 'brush',
    coretan: 'brush',
    sketsa: 'brush',
    freehand: 'brush',
    pen: 'brush',
    pena: 'brush',
    crayon: 'brush',
    penanda: 'highlighter',
    stabilo: 'highlighter',
    highlight: 'highlighter',
    sektor: 'projection',
    kotak_gann: 'gann_box',
    persegi_gann: 'gann_square',
    kipas_gann: 'gann_fan',
    rentang_harga: 'price_range',
    rentang_tanggal: 'date_range',
    fib_kanal: 'fib_channel',
    fib_busur: 'fib_arcs',
    fib_lingkaran: 'fib_circles',
    fib_kipas: 'fib_speed_fan',
    persegi_terputar: 'rotated_rectangle',
    kurva_ganda: 'double_curve',
    note_label: 'note',
    catatan: 'note',
    catatan_harga: 'price_note',
    label_harga: 'price_label',
    komentar: 'comment',
    tabel: 'table',
    tanda_bendera: 'flag',
    label: 'callout',
    teks: 'text',
    teks_terjangkar: 'anchored_text',
    lingkaran: 'circle',
    elips: 'ellipse',
    segitiga: 'triangle',
    jalur: 'path',
    kurva: 'curve',
    busur: 'arc',
    rr: 'long_position',
    risk_reward: 'long_position',
    posisi_pembelian: 'long_position',
    posisi_buy: 'long_position',
    setup_buy: 'long_position',
    long_rr: 'long_position',
    posisi_penjualan: 'short_position',
    posisi_sell: 'short_position',
    setup_sell: 'short_position',
    short_rr: 'short_position',
    prediksi: 'forecast',
    prediksi_posisi: 'forecast',
    motif_bar: 'bars_pattern',
    vwap_terjangkar: 'anchored_vwap',
    profil_volume: 'fixed_range_vp',
    profil_volume_rentang_tetap: 'fixed_range_vp',
    profil_volume_terjangkar: 'anchored_vp',
    rentang_harga_dan_tanggal: 'date_price_range',
    rentang_tanggal_dan_harga: 'date_price_range',
    rentang_harga_tanggal: 'date_price_range',
    fib_ekstensi: 'fib_extension',
    fib_ekstensi_berbasis_tren: 'fib_extension',
    fib_zona_waktu: 'fib_timezone',
    fib_waktu_berbasis_tren: 'fib_trend_time',
    fib_kipas_resisten: 'fib_speed_fan',
    fib_kipas_resisten_kecepatan: 'fib_speed_fan',
    fib_busur_resisten: 'fib_arcs',
    fib_busur_resisten_kecepatan: 'fib_arcs',
    fib_baji: 'fib_wedge',
    fib_spiral_tool: 'fib_spiral',
    kotak_gann_paten: 'gann_square_fixed',
    gann_paten: 'gann_square_fixed',
    kanal_disjoin: 'disjoint_channel',
    puncak_dasar_datar: 'flat_top_bottom',
    sudut_tren: 'trend_angle',
    garis_info: 'info_line',
    garis_perpanjangan: 'extended_line',
    garis_persilangan: 'cross_line',
    pitchfork_schiff: 'schiff_pitchfork',
    pitchfork_dalam: 'inside_pitchfork',
    motif_xabcd: 'xabcd',
    motif_cypher: 'cypher',
    motif_abcd: 'abcd',
    motif_segitiga: 'triangle_pattern',
    gelombang_impulse_elliott: 'elliott_impulse',
    gelombang_koreksi_elliott: 'elliott_correction',
    gelombang_segitiga_elliott: 'elliott_triangle',
    gelombang_kombo_dobel: 'elliott_double_combo',
    gelombang_kombo_tripel: 'elliott_triple_combo',
    garis_siklus: 'cyclic_lines',
    siklus_waktu: 'time_cycles',
    garis_sinus: 'sine_line',
    tanda_panah_atas: 'arrow_up',
    tanda_panah_bawah: 'arrow_down',
    supply: 'rectangle',
    demand: 'rectangle',
    liquidity: 'trendline',
    bsl: 'trendline',
    ssl: 'trendline',
    eqh: 'trendline',
    eql: 'trendline',
    mss: 'trendline',
    sweep: 'trendline',
  };
  return aliases[s] || null;
}

function toNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function toBool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === 'ya' || s === 'on' || s === '1') return true;
    if (s === 'false' || s === 'tidak' || s === 'off' || s === '0') return false;
  }
  return undefined;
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
  if (/\b(coklat|cokelat|brown|kayu|wood|tan|sienna|terracotta|genteng)\b/.test(s)) return '#8b5a2b';
  if (/\b(krem|cream|beige)\b/.test(s)) return '#e7d5b8';
  return undefined;
}

function resolveHex(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  return resolveIndonesianColorName(s);
}

function parsePointsArray(raw: unknown): RawAiChartDrawingPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts: RawAiChartDrawingPoint[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue;
    const obj = p as Record<string, unknown>;
    const price = toNum(obj.price ?? obj.p ?? obj.y);
    const bar = toNum(obj.bar ?? obj.offset ?? obj.idx);
    const time = toNum(obj.time ?? obj.t);
    if (price !== undefined || time !== undefined || bar !== undefined) {
      pts.push({ price, bar, time });
    }
    if (pts.length >= 200) break;
  }
  return pts.length > 0 ? pts : undefined;
}

function parseStyle(v: unknown): 'solid' | 'dashed' | 'dotted' | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.toLowerCase();
  if (s === 'dashed' || s === 'dash' || s === 'putus' || s === 'putus-putus') return 'dashed';
  if (s === 'dotted' || s === 'dot' || s === 'titik' || s === 'titik-titik') return 'dotted';
  if (s === 'solid' || s === 'lurus') return 'solid';
  return undefined;
}

const GENERIC_PLACEHOLDER_LABEL_RE =
  /^(?:teks|text|label|tulisan|catatan|komentar|note|callout|title|judul|caption|isi\s*teks|placeholder|n\/?a|none|null|undefined|\.\.\.|-)$/i;

function isGenericPlaceholderLabel(value: string | undefined | null): boolean {
  if (!value) return true;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return !cleaned || GENERIC_PLACEHOLDER_LABEL_RE.test(cleaned);
}

function extractAiLabelText(obj: Record<string, unknown>, maxLen = 140): string | undefined {
  const candidates = [
    obj.label,
    obj.text,
    obj.title,
    obj.content,
    obj.caption,
    obj.name,
    obj.note,
    obj.message,
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned || GENERIC_PLACEHOLDER_LABEL_RE.test(cleaned)) continue;
    return cleaned.slice(0, maxLen);
  }
  return undefined;
}

function parseSandboxShapes(raw: unknown): RawAiSandboxShapeCommand[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: RawAiSandboxShapeCommand[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawAlign = typeof obj.labelAlign === 'string' ? obj.labelAlign.toLowerCase() : undefined;
    const labelAlign =
      rawAlign === 'left' || rawAlign === 'center' || rawAlign === 'right' ? rawAlign : undefined;
    const rawVAlign = typeof obj.labelVAlign === 'string' ? obj.labelVAlign.toLowerCase() : undefined;
    const labelVAlign =
      rawVAlign === 'top' || rawVAlign === 'middle' || rawVAlign === 'bottom' ? rawVAlign : undefined;
    out.push({
      kind: typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : undefined,
      color: resolveHex(obj.color),
      fillColor: resolveHex(obj.fillColor ?? obj.fill ?? obj.bgColor),
      fillOpacity: toNum(obj.fillOpacity ?? obj.bgOpacity ?? obj.opacity),
      width: toNum(obj.width ?? obj.lineWidth),
      style: parseStyle(obj.style ?? obj.lineStyle),
      showBorder: toBool(obj.showBorder),
      label: extractAiLabelText(obj, 140),
      sublabel: typeof obj.sublabel === 'string' && !isGenericPlaceholderLabel(obj.sublabel) ? obj.sublabel.trim().slice(0, 140) : undefined,
      textColor: resolveHex(obj.textColor),
      fontSize: toNum(obj.fontSize),
      bold: toBool(obj.bold),
      labelAlign,
      labelVAlign,
      extendLeft: toBool(obj.extendLeft),
      extendRight: toBool(obj.extendRight),
      arrowStart: toBool(obj.arrowStart),
      arrowEnd: toBool(obj.arrowEnd),
      midline: toBool(obj.midline),
      radius: toNum(obj.radius),
      smooth: toBool(obj.smooth),
      showPrice: toBool(obj.showPrice),
      price: toNum(obj.price),
      price1: toNum(obj.price1 ?? obj.top ?? obj.fromPrice),
      price2: toNum(obj.price2 ?? obj.bottom ?? obj.toPrice),
      bar: toNum(obj.bar),
      bar1: toNum(obj.bar1 ?? obj.fromBar),
      bar2: toNum(obj.bar2 ?? obj.toBar),
      time: toNum(obj.time),
      time1: toNum(obj.time1),
      time2: toNum(obj.time2),
      pts: parsePointsArray(obj.pts ?? obj.points),
    });
    if (out.length >= 200) break;
  }
  return out.length > 0 ? out : undefined;
}

function parseRawCommandsArray(jsonText: string): RawAiChartDrawingCommand[] {
  const trimmed = jsonText.trim();
  if (!trimmed) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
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
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { commands?: unknown }).commands)
        ? (parsed as { commands: unknown[] }).commands
        : parsed &&
            typeof parsed === 'object' &&
            ((parsed as Record<string, unknown>).tool ||
              (parsed as Record<string, unknown>).toolId ||
              (parsed as Record<string, unknown>).action ||
              (parsed as Record<string, unknown>).scene ||
              Array.isArray((parsed as Record<string, unknown>).shapes))
          ? [parsed]
          : [];

  const result: RawAiChartDrawingCommand[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawAction = typeof obj.action === 'string' ? obj.action.trim().toLowerCase() : undefined;
    const action: AiDrawingAction =
      rawAction === 'set_timeframe' ||
      rawAction === 'switch_timeframe' ||
      rawAction === 'change_timeframe' ||
      rawAction === 'ganti_timeframe' ||
      rawAction === 'timeframe' ||
      rawAction === 'tf'
        ? 'set_timeframe'
        : rawAction === 'modify' || rawAction === 'edit' || rawAction === 'update' || rawAction === 'ubah'
          ? 'modify'
          : rawAction === 'delete' || rawAction === 'remove' || rawAction === 'hapus'
            ? 'delete'
            : rawAction === 'clear_all' || rawAction === 'clear' || rawAction === 'reset'
              ? 'clear_all'
              : 'add';
    const rawTf = obj.timeframe ?? obj.tf ?? obj.granularity;
    const parsedTf =
      typeof rawTf === 'string' && rawTf.trim()
        ? rawTf.trim().slice(0, 24)
        : typeof rawTf === 'number' && Number.isFinite(rawTf)
          ? rawTf
          : undefined;
    const shapes = parseSandboxShapes(obj.shapes);
    const rawScene =
      obj.scene && typeof obj.scene === 'object' && !Array.isArray(obj.scene)
        ? (obj.scene as Record<string, any>)
        : undefined;
    const rawTool = normalizeToolAlias(obj.tool ?? obj.toolId ?? obj.type);
    const tool =
      rawTool ||
      (rawScene ? PROCEDURAL_SCENE_TOOL_ID : shapes && shapes.length > 0 ? SANDBOX_TOOL_ID : null);
    const newTool = normalizeToolAlias(obj.newTool ?? obj.convertTo);
    if (action === 'set_timeframe') {
      if (parsedTf === undefined || parseAiTimeframeToGranularity(parsedTf) === null) continue;
    } else if (action === 'add' && !tool) {
      continue;
    }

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

    const rawHAlign = typeof obj.hAlign === 'string' ? obj.hAlign.toLowerCase() : undefined;
    const hAlign =
      rawHAlign === 'left' || rawHAlign === 'center' || rawHAlign === 'right' ? rawHAlign : undefined;
    const rawVAlign = typeof obj.vAlign === 'string' ? obj.vAlign.toLowerCase() : undefined;
    const vAlign =
      rawVAlign === 'top' || rawVAlign === 'middle' || rawVAlign === 'bottom' ? rawVAlign : undefined;

    result.push({
      action,
      timeframe: parsedTf,
      target: typeof obj.target === 'string' ? obj.target.trim().slice(0, 80) : undefined,
      tool: tool ?? undefined,
      newTool: newTool ?? undefined,
      label:
        action === 'modify' && typeof obj.label === 'string' && obj.label.trim() === ''
          ? ''
          : extractAiLabelText(obj, 140),
      tone,
      color: resolveHex(obj.color),
      fillColor: resolveHex(obj.fillColor ?? obj.bgColor),
      fillOpacity: toNum(obj.fillOpacity ?? obj.bgOpacity),
      fillEnabled: toBool(obj.fillEnabled ?? obj.showFill ?? obj.showBackground),
      showBorder: toBool(obj.showBorder),
      showLabel: toBool(obj.showLabel),
      showPriceLabels: toBool(obj.showPriceLabels),
      style: parseStyle(obj.style),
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
      shiftBars: toNum(obj.shiftBars ?? obj.offsetBars ?? obj.moveBars),
      shiftPrice: toNum(obj.shiftPrice ?? obj.offsetPrice ?? obj.movePrice),
      rows: toNum(obj.rows ?? obj.tableRows),
      cols: toNum(obj.cols ?? obj.tableCols),
      cells: Array.isArray(obj.cells ?? obj.tableCells)
        ? ((obj.cells ?? obj.tableCells) as unknown[]).map((c) => String(c ?? '').trim().slice(0, 48)).slice(0, 48)
        : undefined,
      pts: parsePointsArray(obj.pts ?? obj.points),
      shapes,
      scene: rawScene,
    });

    if (result.length >= 200) break;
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
  const pushFromJson = (jsonCandidate: string) => {
    const parsed = parseRawCommandsArray(jsonCandidate || '');
    for (const cmd of parsed) {
      if (commands.length < 200) commands.push(cmd);
    }
  };

  CHART_DRAW_BLOCK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CHART_DRAW_BLOCK_REGEX.exec(rawText)) !== null) {
    pushFromJson(match[1] || '');
  }

  if (commands.length === 0) {
    CHART_DRAW_XML_REGEX.lastIndex = 0;
    while ((match = CHART_DRAW_XML_REGEX.exec(rawText)) !== null) {
      pushFromJson(match[1] || '');
    }
  }

  if (commands.length === 0) {
    CHART_DRAW_JSON_FENCE_REGEX.lastIndex = 0;
    while ((match = CHART_DRAW_JSON_FENCE_REGEX.exec(rawText)) !== null) {
      pushFromJson(match[1] || '');
    }
  }

  if (commands.length === 0) {
    const mangledMatch = CHART_DRAW_MANGLED_REGEX.exec(rawText);
    if (mangledMatch && mangledMatch[1]) {
      pushFromJson(mangledMatch[1]);
    }
  }

  if (commands.length === 0) {
    const rawTrailingMatch = CHART_DRAW_RAW_TRAILING_REGEX.exec(rawText);
    if (rawTrailingMatch && rawTrailingMatch[1]) {
      pushFromJson(rawTrailingMatch[1]);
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

function findNearestCandleIndex(candles: Candle[], targetTimeSec: number): number {
  const n = candles.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (Number(candles[mid].time) < targetTimeSec) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0) {
    const prevDiff = Math.abs(Number(candles[lo - 1].time) - targetTimeSec);
    const curDiff = Math.abs(Number(candles[lo].time) - targetTimeSec);
    if (prevDiff <= curDiff) return lo - 1;
  }
  return lo;
}

function normalizeUnixSec(candidateTime: number | undefined): number | undefined {
  if (typeof candidateTime !== 'number' || !Number.isFinite(candidateTime) || candidateTime <= 0) {
    return undefined;
  }
  const sec = candidateTime > 1e11 ? candidateTime / 1000 : candidateTime;
  return sec > 1_000_000_000 ? sec : undefined;
}

interface OriginCandleMatch {
  time: number;
  idx: number;
  exactPrice: number;
  dist: number;
  matched: boolean;
}

/**
 * Scan the ENTIRE loaded candle history to locate the real origin candle matching a price level or zone,
 * preferring exact wick (High/Low) touches and explicitly flagging whether a real candle actually reaches that price.
 */
function findOriginCandleMatchByPrice(
  candles: Candle[],
  price1: number,
  price2?: number
): OriginCandleMatch | undefined {
  const n = candles.length;
  if (n === 0 || !Number.isFinite(price1)) return undefined;
  const endIdx = n > 2 ? n - 2 : n - 1;

  if (typeof price2 === 'number' && Number.isFinite(price2) && Math.abs(price1 - price2) > 1e-8) {
    const lo = Math.min(price1, price2);
    const hi = Math.max(price1, price2);
    const zoneSpan = Math.max(hi - lo, Math.abs(price1) * 0.0002, 1e-8);
    let bestIdx = -1;
    let bestScore = Infinity;
    let bestEdgeErr = Infinity;
    for (let i = endIdx; i >= 0; i--) {
      const c = candles[i];
      const overlap = Math.min(c.high, hi) - Math.max(c.low, lo);
      if (overlap > 0) {
        const edgeErr = Math.abs(c.high - hi) + Math.abs(c.low - lo);
        const bodyRatio = overlap / Math.max(1e-9, Math.max(zoneSpan, c.high - c.low));
        const normalizedScore = edgeErr / zoneSpan - bodyRatio * 0.5;
        if (normalizedScore < bestScore) {
          bestScore = normalizedScore;
          bestIdx = i;
          bestEdgeErr = edgeErr;
        }
        if (edgeErr <= zoneSpan * 0.2 && bodyRatio >= 0.8) {
          bestIdx = i;
          bestEdgeErr = edgeErr;
          break;
        }
      }
    }
    if (bestIdx >= 0) {
      return {
        time: Number(candles[bestIdx].time),
        idx: bestIdx,
        exactPrice: price1,
        dist: bestEdgeErr,
        matched: true,
      };
    }
  }

  // Compute global range so matching tolerance scales naturally across Gold, Forex, Indices, and Crypto
  let globalLow = Infinity;
  let globalHigh = -Infinity;
  let sumRange = 0;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (Number.isFinite(c.low) && c.low < globalLow) globalLow = c.low;
    if (Number.isFinite(c.high) && c.high > globalHigh) globalHigh = c.high;
    if (Number.isFinite(c.high) && Number.isFinite(c.low)) {
      sumRange += Math.max(0, c.high - c.low);
    }
  }
  const avgRange = sumRange / Math.max(1, n);
  const exactWickTol = Math.max(avgRange * 0.1, Math.abs(price1) * 0.00012, 1e-7);
  const validMatchTol = Math.max(avgRange * 0.35, Math.abs(price1) * 0.00045, 1e-6);

  // Pass 1: Prefer exact wick (High/Low) touches across 100% of loaded history (most recent exact extreme first)
  let bestIdx = -1;
  let bestDist = Infinity;
  let bestPrice = price1;
  for (let i = endIdx; i >= 0; i--) {
    const c = candles[i];
    const wickCandidates = [c.high, c.low];
    for (const w of wickCandidates) {
      if (!Number.isFinite(w)) continue;
      const d = Math.abs(w - price1);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
        bestPrice = w;
      }
    }
    if (bestDist <= exactWickTol) {
      return {
        time: Number(candles[bestIdx].time),
        idx: bestIdx,
        exactPrice: bestPrice,
        dist: bestDist,
        matched: true,
      };
    }
  }

  // Pass 2: Also allow open/close body or inside-candle containment when price sits tightly inside a real candle
  for (let i = endIdx; i >= 0; i--) {
    const c = candles[i];
    const ohlc = [c.high, c.low, c.open, c.close];
    for (const v of ohlc) {
      if (!Number.isFinite(v)) continue;
      const d = Math.abs(v - price1);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
        bestPrice = v;
      }
    }
    if (price1 >= c.low && price1 <= c.high && bestDist > 0) {
      const nearestOhlc = ohlc.reduce((acc, v) =>
        Math.abs(v - price1) < Math.abs(acc - price1) ? v : acc
      );
      if (Math.abs(nearestOhlc - price1) <= Math.max(avgRange * 0.35, exactWickTol)) {
        return {
          time: Number(c.time),
          idx: i,
          exactPrice: nearestOhlc,
          dist: Math.abs(nearestOhlc - price1),
          matched: true,
        };
      }
    }
  }

  if (bestIdx < 0) return undefined;
  const insideLoadedBand =
    Number.isFinite(globalLow) &&
    Number.isFinite(globalHigh) &&
    price1 >= globalLow - validMatchTol &&
    price1 <= globalHigh + validMatchTol;

  return {
    time: Number(candles[bestIdx].time),
    idx: bestIdx,
    exactPrice: bestDist <= validMatchTol ? bestPrice : price1,
    dist: bestDist,
    matched: insideLoadedBand && bestDist <= validMatchTol,
  };
}

function findOriginCandleTimeByPrice(
  candles: Candle[],
  price1: number,
  price2?: number
): number | undefined {
  return findOriginCandleMatchByPrice(candles, price1, price2)?.time;
}

/**
 * Gently snaps a drawing endpoint price to the nearest OHLC wick/body on its anchored candle
 * when already close, so trendlines, structure breaks, and annotations kiss real candles cleanly.
 */
function snapPriceToCandleAnchor(
  candles: Candle[],
  timeSec: number,
  price: number,
  toleranceRatio = 0.00045
): number {
  if (!candles || candles.length === 0 || !Number.isFinite(timeSec) || !Number.isFinite(price)) {
    return price;
  }
  const idx = findNearestCandleIndex(candles, timeSec);
  if (idx < 0 || idx >= candles.length) return price;
  const c = candles[idx];
  const candidates = [c.high, c.low, c.open, c.close].filter((v) => Number.isFinite(v) && v > 0);
  if (candidates.length === 0) return price;
  let closest = price;
  let minDiff = Infinity;
  for (const v of candidates) {
    const d = Math.abs(v - price);
    if (d < minDiff) {
      minDiff = d;
      closest = v;
    }
  }
  const candleRange = Math.max(0, c.high - c.low);
  const tol = Math.max(Math.abs(price) * toleranceRatio, candleRange * 0.25, 1e-7);
  return minDiff <= tol ? closest : price;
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

function findNearestCandleTime(
  candles: Candle[],
  candidateTime: number | undefined,
  fallbackOffset: number,
  granularity: number,
  originPrice1?: number,
  originPrice2?: number
): number {
  const normalizedSec = normalizeUnixSec(candidateTime);
  if (normalizedSec !== undefined) {
    if (candles.length === 0) return Math.floor(normalizedSec);
    const first = Number(candles[0].time);
    const last = Number(candles[candles.length - 1].time);
    const gran = Math.max(60, granularity || 300);
    if (normalizedSec >= first - gran * 5 && normalizedSec <= last + gran * 80) {
      // Snap historical timestamps directly onto the exact nearest real candle bar
      if (normalizedSec <= last + gran) {
        const idx = findNearestCandleIndex(candles, normalizedSec);
        if (idx >= 0) return Number(candles[idx].time);
      }
      return Math.floor(normalizedSec);
    }
    // Historical timestamp predates loaded chart history: try exact price match first,
    // otherwise pin cleanly to the real LEFT EDGE of loaded history — NEVER dump mid-screen at bar=-24!
    if (normalizedSec < first - gran * 5) {
      if (typeof originPrice1 === 'number' && Number.isFinite(originPrice1)) {
        const priceMatch = findOriginCandleMatchByPrice(candles, originPrice1, originPrice2);
        if (priceMatch?.matched) return priceMatch.time;
      }
      return Math.floor(first);
    }
  }
  // If AI omitted explicit time1/bar1 (caller passes NaN fallbackOffset sentinel), snap via full-history price match
  if (Number.isNaN(fallbackOffset) && typeof originPrice1 === 'number' && Number.isFinite(originPrice1)) {
    const matched = findOriginCandleTimeByPrice(candles, originPrice1, originPrice2);
    if (matched !== undefined) return matched;
  }
  const safeOffset = Number.isFinite(fallbackOffset) ? fallbackOffset : -24;
  return resolveTimeForOffset(candles, granularity, safeOffset);
}

function buildDefaultAiPositionConfig(
  isDark: boolean,
  palette?: AiCandleThemePalette
): PositionToolConfig {
  return {
    accountSize: 1000,
    accountCurrency: 'USD',
    lotSize: 0.1,
    riskAmount: 20,
    riskMode: 'percent',
    leverage: 100,
    qtyPrecision: '0.01',
    targetFillColor: palette?.bullColor || (isDark ? '#10b981' : '#089981'),
    targetFillOpacity: isDark ? 0.15 : 0.12,
    stopFillColor: palette?.bearColor || (isDark ? '#f43f5e' : '#f23645'),
    stopFillOpacity: isDark ? 0.15 : 0.12,
    textColor: '#ffffff',
    fontSize: 8,
    alwaysShowStats: true,
    compactStats: true,
    statsItems: {
      tpPriceOffset: false,
      tpPercentOffset: false,
      tpTickOffset: false,
      tpAmount: false,
      tpPl: false,
      openClosePl: false,
      quantity: false,
      riskRewardRatio: true,
      slPriceOffset: false,
      slPercentOffset: false,
      slTickOffset: false,
      slAmount: false,
      slPl: false,
    },
  };
}

function resolveCornerAnchor(
  corner: RawAiChartDrawingCommand['position'],
  candles: Candle[],
  granularity: number,
  referencePrice: number
): { time: number; price: number } {
  const recent = candles.slice(-60);
  const lastSlice = candles.slice(-24);
  const minLow = recent.length > 0 ? Math.min(...recent.map((c) => c.low)) : referencePrice * 0.995;
  const maxHigh = recent.length > 0 ? Math.max(...recent.map((c) => c.high)) : referencePrice * 1.005;
  const recentMin = lastSlice.length > 0 ? Math.min(...lastSlice.map((c) => c.low)) : minLow;
  const recentMax = lastSlice.length > 0 ? Math.max(...lastSlice.map((c) => c.high)) : maxHigh;
  const span = Math.max(maxHigh - minLow, referencePrice * 0.004, 1e-5);
  const resolvedCorner =
    corner && corner !== 'auto'
      ? corner
      : 'bottom-left';

  const leftBarOff = -Math.min(44, Math.max(18, Math.floor(recent.length * 0.72)));
  const rightBarOff = 4;
  const barOff = resolvedCorner.endsWith('right') ? rightBarOff : leftBarOff;
  // Keep top corners inside the visible candle band below the fixed HUD header; bottom corners sit below candles
  const price = resolvedCorner.startsWith('top')
    ? maxHigh - span * 0.06
    : minLow - span * 0.02;

  return {
    time: resolveTimeForOffset(candles, granularity, barOff),
    price,
  };
}

/**
 * Automatically tidies AI-generated chart drawings so tables/notes stay in open whitespace,
 * overlapping RR boxes stagger horizontally, colliding text annotations nudge vertically,
 * and horizontal/zone labels don't pile on top of the exact same edge pixel.
 * Never mutates entry, SL, TP, OB, or FVG price levels.
 */
function organizeAiChartDrawingsLayout(
  strokes: PenStroke[],
  candles: Candle[],
  granularity: number,
  referencePrice: number,
  existingStrokes?: PenStroke[]
): PenStroke[] {
  if (strokes.length === 0) return strokes;
  const recent = candles.slice(-60);
  const lastSlice = candles.slice(-24);
  const minLow = recent.length > 0 ? Math.min(...recent.map((c) => c.low)) : referencePrice * 0.995;
  const maxHigh = recent.length > 0 ? Math.max(...recent.map((c) => c.high)) : referencePrice * 1.005;
  const recentMin = lastSlice.length > 0 ? Math.min(...lastSlice.map((c) => c.low)) : minLow;
  const recentMax = lastSlice.length > 0 ? Math.max(...lastSlice.map((c) => c.high)) : maxHigh;
  const span = Math.max(maxHigh - minLow, referencePrice * 0.004, 1e-5);
  const granSec = Math.max(60, granularity || 300);

  // Count RR position boxes to auto-compact when multiple setups share the screen
  const posIndices = strokes
    .map((s, i) => (s.toolId === 'long_position' || s.toolId === 'short_position' ? i : -1))
    .filter((i) => i >= 0);

  // Keep track of used label anchors for text/note/callout vertical de-collision (including existing chart labels)
  const usedNoteAnchors: Array<{ time: number; price: number }> = [];
  if (Array.isArray(existingStrokes)) {
    for (const ex of existingStrokes) {
      if (
        !ex.hidden &&
        (ex.toolId === 'text' || ex.toolId === 'anchored_text' || ex.toolId === 'note' || ex.toolId === 'callout') &&
        ex.points?.[0] &&
        typeof ex.points[0].price === 'number'
      ) {
        usedNoteAnchors.push({
          time: typeof ex.points[0].time === 'number' ? ex.points[0].time : 0,
          price: ex.points[0].price,
        });
      }
    }
  }
  const usedHorizLevels: number[] = [];
  const posPriceRanges: Array<{ low: number; high: number; center: number }> = [];
  for (const s of strokes) {
    if ((s.toolId === 'long_position' || s.toolId === 'short_position') && s.points?.[0]) {
      const e = Number(s.points[0].price);
      const t = typeof s.tpPrice === 'number' ? s.tpPrice : e;
      const sl = typeof s.slPrice === 'number' ? s.slPrice : e;
      if (Number.isFinite(e)) {
        const lo = Math.min(e, t, sl);
        const hi = Math.max(e, t, sl);
        posPriceRanges.push({ low: lo, high: hi, center: e });
      }
    }
  }
  let horizIdx = 0;

  return strokes.map((raw, idx) => {
    const s: PenStroke = {
      ...raw,
      points: raw.points.map((p) => ({ ...p })),
      ...(raw.positionConfig ? { positionConfig: { ...raw.positionConfig, statsItems: { ...raw.positionConfig.statsItems } } } : {}),
    };

    // 0. Preserve procedural CGI scenes untouched so their frame stays locked
    if (s.toolId === PROCEDURAL_SCENE_TOOL_ID) {
      return s;
    }

    // 1. Keep table strictly outside active candle zone AND away from RR boxes
    if (s.toolId === 'table' && s.points[0]) {
      const p0 = s.points[0];
      const lastT = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
      const nearActiveCandles =
        lastT > 0 && typeof p0.time === 'number' && Math.abs(lastT - p0.time) < granSec * 22;
      const insidePriceBody =
        typeof p0.price === 'number' &&
        p0.price >= recentMin - span * 0.1 &&
        p0.price <= recentMax + span * 0.1;
      const overlapsPosBox =
        typeof p0.price === 'number' &&
        posPriceRanges.some((r) => p0.price! >= r.low - span * 0.08 && p0.price! <= r.high + span * 0.08);
      if (nearActiveCandles || insidePriceBody || overlapsPosBox) {
        const topAnchor = resolveCornerAnchor('top-left', candles, granularity, referencePrice);
        const botAnchor = resolveCornerAnchor('bottom-left', candles, granularity, referencePrice);
        const minDist = (ptPrice: number) =>
          Math.min(
            Math.abs(ptPrice - (recentMin + recentMax) / 2),
            ...posPriceRanges.map((r) => Math.abs(ptPrice - r.center))
          );
        const chosen = minDist(botAnchor.price) >= minDist(topAnchor.price) ? botAnchor : topAnchor;
        s.points[0].time = chosen.time;
        s.points[0].price = chosen.price;
      }
      if (!s.fontSize || s.fontSize > 9) s.fontSize = 8.5;
      return s;
    }

    // 2. Stagger & compact overlapping RR boxes so they never stack identical pills
    if (s.toolId === 'long_position' || s.toolId === 'short_position') {
      const posRank = posIndices.indexOf(idx);
      if (posIndices.length > 1) {
        if (s.positionConfig) {
          s.positionConfig.fontSize = Math.min(s.positionConfig.fontSize || 8.5, 8);
          s.positionConfig.statsItems.tpPriceOffset = false;
          s.positionConfig.statsItems.slPriceOffset = false;
          s.positionConfig.statsItems.tpTickOffset = false;
          s.positionConfig.statsItems.slTickOffset = false;
          s.positionConfig.statsItems.riskRewardRatio = true;
        }
        if (s.points[1] && typeof s.points[1].time === 'number' && posRank > 0) {
          s.points[1].time = s.points[1].time + posRank * granSec * 6;
        }
        if (typeof s.extendBarsForward === 'number' && s.extendBarsForward > 0 && posRank > 0) {
          s.extendBarsForward = s.extendBarsForward + posRank * 6;
        }
      }
      return s;
    }

    // 3. Gently de-collide overlapping text/note/callout labels without floating them far off their candle
    if ((s.toolId === 'text' || s.toolId === 'anchored_text' || s.toolId === 'note' || s.toolId === 'callout') && s.points[0]) {
      const pt = s.points[0];
      const tVal = typeof pt.time === 'number' ? pt.time : 0;
      let pVal = typeof pt.price === 'number' ? pt.price : referencePrice;
      const collideThresholdP = span * 0.022;
      const collideThresholdT = granSec * 8;
      let attempts = 0;
      while (
        attempts < 2 &&
        usedNoteAnchors.some(
          (a) => Math.abs(a.time - tVal) < collideThresholdT && Math.abs(a.price - pVal) < collideThresholdP
        )
      ) {
        pVal += (attempts % 2 === 0 ? 1 : -1) * collideThresholdP;
        attempts += 1;
      }
      pt.price = pVal;
      usedNoteAnchors.push({ time: tVal, price: pVal });
      if (!s.fontSize || s.fontSize > 9) s.fontSize = 8.5;
      return s;
    }

    // 4. Separate horizontal & horizontal_ray labels cleanly (avoid colliding with nearby levels & right price badge)
    if (s.toolId === 'horizontal' || s.toolId === 'horizontal_ray') {
      const pVal = typeof s.points?.[0]?.price === 'number' ? s.points[0].price : NaN;
      const nearExistingHoriz =
        Number.isFinite(pVal) &&
        usedHorizLevels.some((lv) => Math.abs(lv - pVal) < span * 0.055);
      if (Number.isFinite(pVal)) usedHorizLevels.push(pVal);
      if (!s.textHAlign) s.textHAlign = s.toolId === 'horizontal_ray' ? 'left' : 'right';
      if (nearExistingHoriz) {
        s.textHAlign = horizIdx % 3 === 0 ? 'left' : horizIdx % 3 === 1 ? 'center' : 'right';
        s.textVAlign = horizIdx % 2 === 0 ? 'bottom' : 'top';
      } else {
        s.textVAlign = 'top';
      }
      if (!s.fontSize || s.fontSize > 9) s.fontSize = 8.5;
      horizIdx += 1;
      return s;
    }

    // 4a. De-collide flat 2-point structure segments (BOS/CHoCH/M15 Low/M5 Low) across same & prior MTF steps
    if (
      s.toolId === 'trendline' &&
      s.aiManuallyBounded &&
      s.points.length >= 2 &&
      typeof s.points[0].price === 'number' &&
      typeof s.points[1].price === 'number' &&
      Math.abs(s.points[0].price - s.points[1].price) < span * 0.002
    ) {
      const pVal = s.points[0].price;
      const priorPrices = [
        ...usedHorizLevels,
        ...(Array.isArray(existingStrokes)
          ? existingStrokes
              .filter(
                (ex) =>
                  !ex.hidden &&
                  (ex.toolId === 'horizontal' ||
                    ex.toolId === 'horizontal_ray' ||
                    (ex.toolId === 'trendline' && ex.aiManuallyBounded)) &&
                  typeof ex.points?.[0]?.price === 'number'
              )
              .map((ex) => ex.points[0].price as number)
          : []),
      ];
      const nearLevel = priorPrices.some((lv) => Math.abs(lv - pVal) < span * 0.048);
      usedHorizLevels.push(pVal);
      if (nearLevel) {
        s.textHAlign = horizIdx % 3 === 0 ? 'left' : horizIdx % 3 === 1 ? 'right' : 'center';
        s.textVAlign = horizIdx % 2 === 0 ? 'bottom' : 'top';
      } else {
        if (!s.textHAlign) s.textHAlign = 'center';
        if (!s.textVAlign) s.textVAlign = 'top';
      }
      if (!s.fontSize || s.fontSize > 9) s.fontSize = 8.5;
      horizIdx += 1;
      return s;
    }

    // 4b. Tidy ai_sandbox drawings: merge duplicate MTF levels at near-identical prices,
    //     constrain oversized edge-to-edge boxes/levels, and stagger colliding labels!
    if (s.toolId === SANDBOX_TOOL_ID && Array.isArray(s.sandboxShapes) && s.sandboxShapes.length > 0) {
      const lastBarT = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
      const earliestSafeT = lastBarT > 0 ? lastBarT - granSec * 68 : 0;
      const mergedLevels: Array<{ price: number; label: string; shapeIdx: number }> = [];
      const seenZoneLabelAnchors: Array<{ price: number; label: string }> = [];
      const seenTextAnchors: Array<{ time: number; price: number }> = [];
      const cleanedShapes: AiSandboxPrimitive[] = [];

      for (const origSh of s.sandboxShapes) {
        const sh: AiSandboxPrimitive = {
          ...origSh,
          points: origSh.points.map((pt) => ({ ...pt })),
        };

        // Clamp zone/rect left edges so they never span blindly off-screen left
        if ((sh.kind === 'zone' || sh.kind === 'rect') && sh.points.length >= 2 && earliestSafeT > 0) {
          const t0 = sh.points[0].time;
          if (typeof t0 === 'number' && t0 > 0 && t0 < earliestSafeT) {
            sh.points[0].time = earliestSafeT;
          }
          sh.showBorder = false;
          if (typeof sh.fillOpacity === 'number' && sh.fillOpacity > 0.16) {
            sh.fillOpacity = 0.12;
          }
          if (!sh.fontSize || sh.fontSize > 9) sh.fontSize = 8.5;
          if (sh.label && sh.points[0] && sh.points[1]) {
            const zMid = (sh.points[0].price + sh.points[1].price) / 2;
            const collidesZone = seenZoneLabelAnchors.some(
              (z) => Math.abs(z.price - zMid) < span * 0.045
            );
            if (collidesZone) {
              sh.labelAlign = seenZoneLabelAnchors.length % 2 === 0 ? 'right' : 'center';
              sh.labelVAlign = seenZoneLabelAnchors.length % 2 === 0 ? 'top' : 'bottom';
            } else if (!sh.labelAlign) {
              sh.labelAlign = 'left';
            }
            seenZoneLabelAnchors.push({ price: zMid, label: sh.label });
          }
        }

        // Merge duplicate MTF level lines at virtually identical prices (e.g. "M15 Low" + "M5 Low" -> "M15/M5 Low")
        if (sh.kind === 'level' && sh.points.length >= 1) {
          const lvPrice = sh.points[0].price;
          const isStructureLv = sh.label ? STRUCTURE_LEVEL_LABEL_REGEX.test(sh.label) : false;
          if (isStructureLv && sh.extendLeft !== true) {
            sh.extendLeft = false;
            if (sh.points.length >= 2 && sh.extendRight === undefined) {
              sh.extendRight = false;
            }
          }
          if (earliestSafeT > 0 && typeof sh.points[0].time === 'number' && sh.points[0].time > 0 && sh.points[0].time < earliestSafeT) {
            sh.points[0].time = earliestSafeT;
          }
          const nearSamePrice = mergedLevels.find(
            (lv) => Math.abs(lv.price - lvPrice) < span * 0.014
          );
          if (nearSamePrice && sh.label && nearSamePrice.label) {
            const prevNorm = nearSamePrice.label.trim();
            const currNorm = sh.label.trim();
            if (!prevNorm.toLowerCase().includes(currNorm.toLowerCase())) {
              const targetShape = cleanedShapes[nearSamePrice.shapeIdx];
              if (targetShape) {
                const combined = `${prevNorm} · ${currNorm}`.slice(0, 28);
                targetShape.label = combined;
                nearSamePrice.label = combined;
              }
            }
            continue; // skip duplicate overlapping level line
          }
          const nearCloseLv = mergedLevels.find(
            (lv) => Math.abs(lv.price - lvPrice) < span * 0.05
          );
          if (nearCloseLv) {
            const altIdx = mergedLevels.length;
            sh.labelAlign = altIdx % 3 === 0 ? 'left' : altIdx % 3 === 1 ? 'center' : 'right';
            sh.labelVAlign = altIdx % 2 === 0 ? 'bottom' : 'top';
          }
          if (!sh.fontSize || sh.fontSize > 9) sh.fontSize = 8.5;
          mergedLevels.push({ price: lvPrice, label: sh.label || '', shapeIdx: cleanedShapes.length });
        }

        // De-collide text/badge/callout primitives inside sandbox
        if ((sh.kind === 'text' || sh.kind === 'badge' || sh.kind === 'callout') && sh.points[0]) {
          const pt = sh.points[0];
          const tVal = typeof pt.time === 'number' ? pt.time : 0;
          let pVal = pt.price;
          const thrP = span * 0.048;
          const thrT = granSec * 12;
          let tries = 0;
          while (
            tries < 5 &&
            seenTextAnchors.some((a) => Math.abs(a.time - tVal) < thrT && Math.abs(a.price - pVal) < thrP)
          ) {
            pVal += (tries % 2 === 0 ? 1 : -1) * thrP * Math.ceil((tries + 1) / 2);
            tries += 1;
          }
          pt.price = pVal;
          seenTextAnchors.push({ time: tVal, price: pVal });
          if (!sh.fontSize || sh.fontSize > 9) sh.fontSize = 8.5;
        }

        cleanedShapes.push(sh);
      }

      s.sandboxShapes = cleanedShapes;
      return s;
    }

    // 5. Keep active rectangle/zone labels compact & non-colliding with overlapping RR boxes
    if (s.toolId === 'rectangle' || s.toolId === 'rotated_rectangle') {
      if (!s.textHAlign) s.textHAlign = 'left';
      const p0 = s.points?.[0]?.price;
      const p1 = s.points?.[1]?.price;
      if (typeof p0 === 'number' && typeof p1 === 'number' && posPriceRanges.length > 0) {
        const zLo = Math.min(p0, p1);
        const zHi = Math.max(p0, p1);
        const hitsPos = posPriceRanges.some((r) => zHi >= r.low && zLo <= r.high);
        if (hitsPos) {
          const zMid = (zLo + zHi) / 2;
          const posAvg = posPriceRanges.reduce((acc, r) => acc + r.center, 0) / posPriceRanges.length;
          s.textVAlign = zMid <= posAvg ? 'bottom' : 'top';
        }
      }
      if (!s.fontSize || s.fontSize > 9) s.fontSize = 8.5;
      return s;
    }

    return s;
  });
}

function makeStrokeId(symbolId: string, key: string, idx: number): string {
  return `${AI_PLAN_STROKE_ID_PREFIX}${symbolId}_${idx}_${key.replace(/[^a-z0-9_]/gi, '').slice(0, 18)}`;
}

function makePoint(time: number | null, price: number) {
  return { x: 0, y: 0, time, price, logical: null };
}

function normalizeSandboxPrimitive(
  raw: RawAiSandboxShapeCommand,
  candles: Candle[],
  granularity: number,
  referencePrice: number,
  defaultColor: string,
  defaultFillColor: string
): AiSandboxPrimitive | null {
  const rawKind = (raw.kind || '').toLowerCase();
  const kindAlias: Record<string, AiSandboxPrimitiveKind> = {
    box: 'zone',
    rectangle: 'rect',
    hray: 'level',
    hline: 'level',
    horizontal: 'level',
    horizontal_ray: 'level',
    segment: 'line',
    trendline: 'line',
    path: 'polyline',
    note: 'callout',
    pill: 'badge',
    label: 'badge',
  };
  const resolvedKind = (SANDBOX_KIND_SET.has(rawKind as AiSandboxPrimitiveKind)
    ? rawKind
    : kindAlias[rawKind]) as AiSandboxPrimitiveKind | undefined;
  if (!resolvedKind) return null;

  const lineStyle: 'SOLID' | 'DASHED' | 'DOTTED' =
    raw.style === 'dotted' ? 'DOTTED' : raw.style === 'dashed' ? 'DASHED' : 'SOLID';

  const anchors: AiSandboxAnchor[] = [];

  if (raw.pts && raw.pts.length > 0) {
    const step = raw.pts.length > 1 ? Math.max(1, Math.round(24 / raw.pts.length)) : 0;
    raw.pts.forEach((p, idx) => {
      if (!isValidPrice(p.price, referencePrice)) return;
      const fallbackBar = typeof p.bar === 'number' ? p.bar : -Math.max(0, (raw.pts!.length - 1 - idx) * step);
      const t = findNearestCandleTime(candles, p.time, fallbackBar, granularity);
      anchors.push({ time: t, price: p.price });
    });
  } else if (resolvedKind === 'level') {
    const px = isValidPrice(raw.price, referencePrice)
      ? raw.price
      : isValidPrice(raw.price1, referencePrice)
        ? raw.price1
        : null;
    if (px === null) return null;
    const isStructureLevel =
      typeof raw.label === 'string' && STRUCTURE_LEVEL_LABEL_REGEX.test(raw.label);
    const t1 =
      raw.time !== undefined || raw.time1 !== undefined || raw.bar !== undefined || raw.bar1 !== undefined
        ? findNearestCandleTime(candles, raw.time ?? raw.time1, raw.bar ?? raw.bar1 ?? Number.NaN, granularity, px)
        : findNearestCandleTime(candles, undefined, Number.NaN, granularity, px);
    anchors.push({ time: t1, price: px });
    // Support bounded 2-point horizontal segments (e.g., BOS/CHoCH from broken swing candle to breaking candle)
    if (raw.time2 !== undefined || raw.bar2 !== undefined) {
      const t2 = findNearestCandleTime(candles, raw.time2, raw.bar2 ?? 0, granularity, px);
      anchors.push({ time: t2, price: px });
    } else if (isStructureLevel && raw.extendRight === false) {
      const t2 = findNearestCandleTime(candles, undefined, 0, granularity);
      anchors.push({ time: t2, price: px });
    }
  } else if (resolvedKind === 'text' || resolvedKind === 'badge' || resolvedKind === 'callout') {
    const px = isValidPrice(raw.price, referencePrice)
      ? raw.price
      : isValidPrice(raw.price1, referencePrice)
        ? raw.price1
        : null;
    if (px === null) return null;
    const t = findNearestCandleTime(
      candles,
      raw.time ?? raw.time1,
      raw.bar ?? raw.bar1 ?? Number.NaN,
      granularity,
      px
    );
    anchors.push({ time: t, price: px });
  } else {
    const p1 = raw.price1 ?? raw.price;
    const p2 = raw.price2 ?? raw.price1 ?? raw.price;
    if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;
    const hasExplicitBar1 = typeof raw.bar1 === 'number' && Number.isFinite(raw.bar1);
    const hasExplicitBar = typeof raw.bar === 'number' && Number.isFinite(raw.bar);
    const t1 = findNearestCandleTime(
      candles,
      raw.time1 ?? raw.time,
      hasExplicitBar1 ? raw.bar1! : hasExplicitBar ? raw.bar! : Number.NaN,
      granularity,
      p1,
      resolvedKind === 'zone' || resolvedKind === 'rect' ? p2 : undefined
    );
    const isForwardShape = resolvedKind === 'zone' || resolvedKind === 'rect';
    const rawT2 = findNearestCandleTime(
      candles,
      raw.time2,
      raw.bar2 ?? (isForwardShape ? AI_DRAWING_FORWARD_BARS : 6),
      granularity,
      p2
    );
    const forwardEdgeT = resolveTimeForOffset(
      candles,
      granularity,
      Math.max(AI_DRAWING_FORWARD_BARS, typeof raw.bar2 === 'number' && raw.bar2 > 0 ? Math.min(20, raw.bar2) : AI_DRAWING_FORWARD_BARS)
    );
    const t2 = isForwardShape ? Math.max(rawT2, forwardEdgeT) : rawT2;
    anchors.push({ time: t1, price: p1 });
    anchors.push({ time: t2, price: p2 });
  }

  if (anchors.length === 0) return null;

  const isFilledShape = SANDBOX_FILLED_KIND_SET.has(resolvedKind);
  const resolvedWidth =
    typeof raw.width === 'number' && Number.isFinite(raw.width)
      ? Math.max(0.5, Math.min(8, raw.width))
      : 1;
  const resolvedShowBorder =
    typeof raw.showBorder === 'boolean'
      ? raw.showBorder
      : isFilledShape
        ? false
        : undefined;

  return {
    kind: resolvedKind,
    color: raw.color || defaultColor,
    fillColor: raw.fillColor || raw.color || defaultFillColor,
    fillOpacity:
      typeof raw.fillOpacity === 'number' && raw.fillOpacity >= 0
        ? raw.fillOpacity === 0
          ? 0
          : Math.max(0.04, Math.min(0.98, raw.fillOpacity))
        : isFilledShape
          ? 0.16
          : 0,
    width: resolvedWidth,
    style: lineStyle,
    showBorder: resolvedShowBorder,
    label: raw.label,
    sublabel: raw.sublabel,
    textColor: raw.textColor,
    fontSize: typeof raw.fontSize === 'number' ? Math.max(8, Math.min(18, raw.fontSize)) : 9.5,
    bold: raw.bold !== false,
    labelAlign: raw.labelAlign,
    labelVAlign: raw.labelVAlign,
    extendLeft: raw.extendLeft,
    extendRight: raw.extendRight,
    arrowStart: raw.arrowStart,
    arrowEnd: raw.arrowEnd ?? resolvedKind === 'arrow',
    midline: raw.midline,
    radius: typeof raw.radius === 'number' ? Math.max(0, Math.min(20, raw.radius)) : undefined,
    smooth: raw.smooth,
    showPrice: raw.showPrice,
    points: anchors,
  };
}

function convertCommandToPenStroke(
  cmd: RawAiChartDrawingCommand,
  symbolId: string,
  idx: number,
  candles: Candle[],
  granularity: number,
  referencePrice: number,
  isDark: boolean,
  candleTheme?: AiCandleThemePalette
): PenStroke | null {
  const toolId = cmd.tool;
  if (!toolId) return null;

  const effectiveDark = candleTheme ? candleTheme.isDark : isDark;
  const tone =
    cmd.tone ||
    (toolId === 'long_position'
      ? 'bull'
      : toolId === 'short_position'
        ? 'bear'
        : 'neutral');
  const color = cmd.color || getToneColor(tone, effectiveDark, candleTheme);
  const fillColor = cmd.fillColor || cmd.color || getToneFillColor(tone, effectiveDark, candleTheme);
  const lineStyle = cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID';
  const rawCleanLabel = cmd.label?.replace(/\s+/g, ' ').trim() || '';
  const labelText = isGenericPlaceholderLabel(rawCleanLabel) ? '' : rawCleanLabel;
  const originTfTag = formatShortGranularityTag(granularity);
  const originMeta = { sourceGranularity: granularity, timeframeTag: originTfTag };

  // 0. Declarative AI Sandbox (custom drawings when no single app tool covers the concept)
  if (toolId === SANDBOX_TOOL_ID) {
    const rawShapes = cmd.shapes || [];
    const normalizedShapes: AiSandboxPrimitive[] = [];
    for (const s of rawShapes) {
      const shape = normalizeSandboxPrimitive(s, candles, granularity, referencePrice, color, fillColor);
      if (shape) normalizedShapes.push(shape);
    }
    if (normalizedShapes.length === 0) return null;

    // Collect bounding anchors into stroke.points so selection/replay/capture see valid chart anchors
    const allAnchors = normalizedShapes.flatMap((sh) => sh.points);
    const boundingPoints = allAnchors.slice(0, 200).map((a) => makePoint(a.time ?? null, a.price));

    const hasAnyExtendingRect = normalizedShapes.some(
      (sh) => (sh.kind === 'zone' || sh.kind === 'rect') && sh.extendRight !== false
    );
    const shouldStayBounded = cmd.extendRight === false || !hasAnyExtendingRect;

    return {
      id: makeStrokeId(symbolId, 'sandbox', idx),
      type: 'free',
      toolId: SANDBOX_TOOL_ID,
      color,
      width: typeof cmd.width === 'number' ? Math.max(0.5, Math.min(8, cmd.width)) : 1,
      lineStyle,
      lineOpacity: typeof cmd.opacity === 'number' ? Math.max(0.1, Math.min(1, cmd.opacity)) : 1,
      fillColor,
      fillOpacity:
        typeof cmd.fillOpacity === 'number' && cmd.fillOpacity > 0
          ? Math.max(0.06, Math.min(0.98, cmd.fillOpacity))
          : 0.16,
      showBorder: false,
      showLabel: Boolean(labelText),
      labelText: labelText || 'AI Diagram',
      textColor: cmd.textColor || color,
      fontSize: typeof cmd.fontSize === 'number' ? Math.max(8, Math.min(18, cmd.fontSize)) : 9.5,
      textBold: cmd.bold !== false,
      points: boundingPoints,
      extendBarsForward: shouldStayBounded
        ? 0
        : Math.max(
            AI_DRAWING_FORWARD_BARS,
            typeof cmd.bar2 === 'number' && cmd.bar2 > 0 ? Math.round(cmd.bar2) : AI_DRAWING_FORWARD_BARS
          ),
      ...(cmd.extendRight === false ? { aiManuallyBounded: true } : {}),
      sandboxShapes: normalizedShapes,
    };
  }

  // 1. Long / Short Position (TradingView interactive Entry / TP / SL / R:R box)
  if (toolId === 'long_position' || toolId === 'short_position') {
    const isLong = toolId === 'long_position';
    const entry = isValidPrice(cmd.entry, referencePrice)
      ? cmd.entry
      : isValidPrice(cmd.price ?? cmd.price1, referencePrice)
        ? (cmd.price ?? cmd.price1)!
        : null;
    if (entry === null) return null;

    const fallbackSpan = Math.max(entry * 0.0035, 1e-5);
    let tp = isValidPrice(cmd.tp, referencePrice)
      ? cmd.tp
      : isLong
        ? entry + fallbackSpan * 2
        : entry - fallbackSpan * 2;
    let sl = isValidPrice(cmd.sl, referencePrice)
      ? cmd.sl
      : isLong
        ? entry - fallbackSpan
        : entry + fallbackSpan;

    // Guard against inverted TP/SL geometry relative to trade direction
    if (isLong) {
      if (tp <= entry && sl > entry) {
        const tmp = tp;
        tp = sl;
        sl = tmp;
      } else {
        if (tp <= entry) tp = entry + fallbackSpan * 2;
        if (sl >= entry) sl = entry - fallbackSpan;
      }
    } else {
      if (tp >= entry && sl < entry) {
        const tmp = tp;
        tp = sl;
        sl = tmp;
      } else {
        if (tp >= entry) tp = entry - fallbackSpan * 2;
        if (sl <= entry) sl = entry + fallbackSpan;
      }
    }

    const tStart = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -2, granularity);
    const posForwardBars = Math.max(
      AI_DRAWING_FORWARD_BARS,
      typeof cmd.bar2 === 'number' && cmd.bar2 > 0 ? Math.round(cmd.bar2) : 14
    );
    const rawPosEnd = findNearestCandleTime(candles, cmd.time2, posForwardBars, granularity);
    const minPosEnd = resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS);
    const tEnd = cmd.extendRight === false ? rawPosEnd : Math.max(rawPosEnd, minPosEnd);

    const basePosCfg = buildDefaultAiPositionConfig(effectiveDark, candleTheme);
    const hidePosStats = cmd.showLabel === false || cmd.posAlwaysShowStats === false;
    const posFontSize =
      typeof cmd.posFontSize === 'number'
        ? Math.max(7, Math.min(18, cmd.posFontSize))
        : typeof cmd.fontSize === 'number'
          ? Math.max(7, Math.min(18, cmd.fontSize))
          : basePosCfg.fontSize;
    const posOpacity =
      typeof cmd.fillOpacity === 'number' ? Math.max(0, Math.min(0.85, cmd.fillOpacity)) : 0.14;
    const posColor =
      cmd.color ||
      (isLong
        ? candleTheme?.bullColor || (effectiveDark ? '#34d399' : '#089981')
        : candleTheme?.bearColor || (effectiveDark ? '#fb7185' : '#f23645'));

    return {
      id: makeStrokeId(symbolId, isLong ? 'pos_long' : 'pos_short', idx),
      type: 'box',
      toolId,
      ...originMeta,
      color: posColor,
      width: 1,
      lineStyle: cmd.style ? lineStyle : 'DASHED',
      lineOpacity: 0.9,
      fillEnabled: cmd.fillEnabled !== false,
      fillColor: posColor,
      fillOpacity: posOpacity,
      showBorder: false,
      showLabel: !hidePosStats,
      labelText: labelText || (isLong ? 'Setup BUY' : 'Setup SELL'),
      textColor: cmd.textColor || posColor,
      fontSize: posFontSize,
      textBold: true,
      alwaysShowStats: !hidePosStats,
      statsMode: hidePosStats ? 'hidden' : 'show',
      statsItems: { ...DEFAULT_STATS_ITEMS_OFF },
      positionConfig: {
        ...basePosCfg,
        fontSize: posFontSize,
        alwaysShowStats: !hidePosStats,
        compactStats: cmd.posCompactStats !== false,
        targetFillOpacity:
          typeof cmd.posTargetOpacity === 'number'
            ? Math.max(0, Math.min(0.85, cmd.posTargetOpacity))
            : posOpacity,
        stopFillOpacity:
          typeof cmd.posStopOpacity === 'number'
            ? Math.max(0, Math.min(0.85, cmd.posStopOpacity))
            : posOpacity,
        ...(cmd.posTargetColor ? { targetFillColor: cmd.posTargetColor } : {}),
        ...(cmd.posStopColor ? { stopFillColor: cmd.posStopColor } : {}),
        statsItems: {
          ...basePosCfg.statsItems,
          ...(cmd.posShowPriceOffset !== undefined
            ? { tpPriceOffset: cmd.posShowPriceOffset, slPriceOffset: cmd.posShowPriceOffset }
            : {}),
          ...(cmd.posShowTickOffset !== undefined
            ? { tpTickOffset: cmd.posShowTickOffset, slTickOffset: cmd.posShowTickOffset }
            : {}),
          ...(cmd.posShowPercent !== undefined
            ? { tpPercentOffset: cmd.posShowPercent, slPercentOffset: cmd.posShowPercent }
            : {}),
          ...(cmd.posShowRr !== undefined ? { riskRewardRatio: cmd.posShowRr } : {}),
          ...(cmd.posShowPnl !== undefined
            ? { tpPl: cmd.posShowPnl, slPl: cmd.posShowPnl, openClosePl: cmd.posShowPnl }
            : {}),
          ...(cmd.posShowQty !== undefined ? { quantity: cmd.posShowQty } : {}),
        },
      },
      extendBarsForward: cmd.extendRight === false ? 0 : posForwardBars,
      ...(cmd.extendRight === false ? { aiManuallyBounded: true } : {}),
      tpPrice: tp,
      slPrice: sl,
      points: [makePoint(tStart, entry), makePoint(tEnd > tStart ? tEnd : resolveTimeForOffset(candles, granularity, posForwardBars), tp)],
    };
  }

  // 2. Single-point Vertical Line
  if (toolId === 'vertical') {
    const px = isValidPrice(cmd.price ?? cmd.price1, referencePrice)
      ? (cmd.price ?? cmd.price1)!
      : referencePrice;
    const t1 = findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? 0, granularity);
    return {
      id: makeStrokeId(symbolId, 'vline', idx),
      type: 'horizontal',
      toolId,
      color,
      width: 1,
      lineStyle: cmd.style ? lineStyle : 'DASHED',
      lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.9,
      showLabel: Boolean(labelText),
      labelText,
      textColor: cmd.textColor || color,
      fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 9.5,
      textBold: cmd.bold !== false,
      points: [makePoint(t1, px)],
    };
  }

  // 3. Single-point Horizontal / Horizontal Ray / Cross Line
  // Auto-upgrade structure/swing/break levels (BOS, CHoCH, MSS, H4 Low, M15 High, etc.)
  // to clean 2-point bounded trendline segments unless the command explicitly requests extendLeft:true.
  if (toolId === 'horizontal' || toolId === 'horizontal_ray' || toolId === 'cross_line') {
    const px = isValidPrice(cmd.price, referencePrice)
      ? cmd.price
      : isValidPrice(cmd.price1, referencePrice)
        ? cmd.price1
        : null;
    if (px === null) return null;

    const originMatch = findOriginCandleMatchByPrice(candles, px);
    const hasExplicitValidBar =
      cmd.bar1 !== undefined &&
      Number.isFinite(cmd.bar1) &&
      cmd.bar1 >= -(Math.max(0, candles.length - 1));
    const t1 =
      originMatch?.matched && cmd.time1 === undefined && !hasExplicitValidBar
        ? originMatch.time
        : findNearestCandleTime(
            candles,
            cmd.time1,
            cmd.bar1 !== undefined ? cmd.bar1 : Number.NaN,
            granularity,
            px
          );
    const snappedPx =
      originMatch?.matched && Math.abs(originMatch.exactPrice - px) <= Math.max(Math.abs(px) * 0.00045, 1e-6)
        ? snapPriceToCandleAnchor(candles, t1, originMatch.exactPrice, 0.00045)
        : snapPriceToCandleAnchor(candles, t1, px, 0.00045);

    // Determine whether this level actually touches ANY candle inside the loaded chart history.
    // Never turn an off-range HTF level (e.g. H4 High above all 15m bars) into a short floating segment mid-screen!
    const touchesLoadedCandle = Boolean(originMatch?.matched);
    const isStructureBreakOrSwing =
      toolId !== 'cross_line' &&
      cmd.extendLeft !== true &&
      touchesLoadedCandle &&
      ((Boolean(labelText) && STRUCTURE_LEVEL_LABEL_REGEX.test(labelText)) ||
        cmd.extendRight === false ||
        cmd.time2 !== undefined ||
        cmd.bar2 !== undefined ||
        (toolId === 'horizontal_ray' && cmd.extendRight !== true));
    if (isStructureBreakOrSwing) {
      const lastCandleTime = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
      const isHistoricalBreakSegment =
        Boolean(labelText && /\b(bos|ibos|choch|ichoch|mss|imss)\b/i.test(labelText)) &&
        ((typeof cmd.bar2 === 'number' && Number.isFinite(cmd.bar2) && cmd.bar2 < 0) ||
          (typeof cmd.time2 === 'number' && Number.isFinite(cmd.time2) && lastCandleTime > 0 && cmd.time2 <= lastCandleTime));
      const forwardEdgeT = resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS);
      const rawEndT =
        cmd.time2 !== undefined || cmd.bar2 !== undefined
          ? findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? AI_DRAWING_FORWARD_BARS, granularity)
          : forwardEdgeT;
      const safeT2 = isHistoricalBreakSegment
        ? rawEndT > t1
          ? rawEndT
          : forwardEdgeT
        : Math.max(rawEndT, forwardEdgeT);
      return {
        id: makeStrokeId(symbolId, 'struct_seg', idx),
        type: 'line',
        toolId: 'trendline',
        ...originMeta,
        color,
        width: typeof cmd.width === 'number' && Number.isFinite(cmd.width) ? Math.max(0.5, Math.min(8, cmd.width)) : 1,
        lineStyle: cmd.style ? lineStyle : 'DASHED',
        lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.92,
        extendLeft: false,
        extendRight: false,
        showPriceLabels: false,
        showLabel: cmd.showLabel !== undefined ? cmd.showLabel && Boolean(labelText) : Boolean(labelText),
        labelText,
        textColor: cmd.textColor || color,
        fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 8.5,
        textBold: cmd.bold !== false,
        textHAlign: cmd.hAlign || 'center',
        textVAlign: cmd.vAlign || 'top',
        ...(isHistoricalBreakSegment
          ? { aiManuallyBounded: true }
          : { extendBarsForward: AI_DRAWING_FORWARD_BARS }),
        points: [makePoint(t1, snappedPx), makePoint(safeT2, snappedPx)],
      };
    }

    // Off-range HTF levels (no loaded candle touches px) become clean full-width reference lines instead of floating short dashes
    const isOffRangeExternalLevel = toolId !== 'cross_line' && !touchesLoadedCandle;
    const effectiveToolId = isOffRangeExternalLevel ? 'horizontal' : toolId;
    return {
      id: makeStrokeId(symbolId, effectiveToolId === 'horizontal_ray' ? 'hray' : effectiveToolId, idx),
      type: 'horizontal',
      toolId: effectiveToolId,
      ...originMeta,
      color,
      width: 1,
      lineStyle: cmd.style ? lineStyle : 'DASHED',
      lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : isOffRangeExternalLevel ? 0.72 : 0.95,
      extendLeft: isOffRangeExternalLevel
        ? true
        : typeof cmd.extendLeft === 'boolean'
          ? cmd.extendLeft
          : effectiveToolId === 'horizontal',
      extendRight: typeof cmd.extendRight === 'boolean' ? cmd.extendRight : true,
      showPriceLabels: cmd.showPriceLabels !== false,
      showLabel: cmd.showLabel !== undefined ? cmd.showLabel : Boolean(labelText),
      labelText,
      textColor: cmd.textColor || color,
      fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 8.5,
      textBold: cmd.bold !== false,
      textHAlign: cmd.hAlign || (effectiveToolId === 'horizontal_ray' ? 'left' : 'right'),
      textVAlign: cmd.vAlign || 'top',
      points: [makePoint(isOffRangeExternalLevel && candles.length > 0 ? Number(candles[0].time) : t1, snappedPx)],
    };
  }

  // 4. Annotation & single-point markers (text, callout, note, price_note, pin, flag, etc.)
  const singleAnnotationTools = new Set([
    'text',
    'anchored_text',
    'note',
    'price_note',
    'pin',
    'table',
    'callout',
    'comment',
    'price_label',
    'signpost',
    'flag',
    'arrow_up',
    'arrow_down',
    'anchored_vwap',
    'anchored_vp',
  ]);
  if (singleAnnotationTools.has(toolId)) {
    const requiresRealLabel =
      toolId === 'text' ||
      toolId === 'anchored_text' ||
      toolId === 'note' ||
      toolId === 'callout' ||
      toolId === 'comment' ||
      toolId === 'price_note';
    if (requiresRealLabel && isGenericPlaceholderLabel(labelText)) {
      return null;
    }
    const isTableCornerHint = toolId === 'table' && (cmd.position || (cmd.price === undefined && cmd.price1 === undefined && cmd.bar1 === undefined && cmd.time1 === undefined));
    const tableAutoAnchor = isTableCornerHint
      ? resolveCornerAnchor(cmd.position || 'auto', candles, granularity, referencePrice)
      : null;
    const px = tableAutoAnchor
      ? tableAutoAnchor.price
      : isValidPrice(cmd.price ?? cmd.price1, referencePrice)
        ? (cmd.price ?? cmd.price1)!
        : referencePrice;
    if (!isValidPrice(px, referencePrice)) return null;
    const t1 = tableAutoAnchor
      ? tableAutoAnchor.time
      : findNearestCandleTime(
          candles,
          cmd.time1,
          cmd.bar1 !== undefined ? cmd.bar1 : Number.NaN,
          granularity,
          px
        );
    const snappedAnnotationPx =
      tableAutoAnchor || toolId === 'table'
        ? px
        : snapPriceToCandleAnchor(candles, t1, px, 0.0022);
    const isTwoPointAnnotation = toolId === 'price_note' || toolId === 'callout';

    // Build table annotation config from explicit rows/cols/cells or pipe/newline-delimited label
    let annotationConfig = undefined;
    if (toolId === 'table') {
      const cleanedTable = sanitizeAiTableData(
        typeof cmd.rows === 'number' ? cmd.rows : 0,
        typeof cmd.cols === 'number' ? cmd.cols : 0,
        Array.isArray(cmd.cells) ? cmd.cells.slice(0, 48) : [],
        labelText
      );

      annotationConfig = normalizeAnnotationConfig(
        {
          tableRows: cleanedTable.rows,
          tableCols: cleanedTable.cols,
          tableCells: cleanedTable.cells,
          ...(cmd.tableAlign ? { tableAlign: cmd.tableAlign } : {}),
          textBgEnabled: true,
          textBgColor: cmd.tableBgColor || (candleTheme?.bgColor || (effectiveDark ? '#161b26' : '#ffffff')),
          textBgOpacity: typeof cmd.tableBgOpacity === 'number' ? Math.max(0.25, Math.min(1, cmd.tableBgOpacity)) : 0.94,
          textBorderColor: cmd.tableBorderColor || (candleTheme?.borderColor || (effectiveDark ? '#363a45' : '#e2e8f0')),
        },
        'table'
      );
    }

    const granSec = Math.max(60, granularity || 300);
    const p2Annotation = isTwoPointAnnotation
      ? isValidPrice(cmd.price2, referencePrice)
        ? cmd.price2
        : px + Math.max(px * 0.0018, 1e-5)
      : px;
    const t2Annotation = isTwoPointAnnotation
      ? cmd.time2 !== undefined || cmd.bar2 !== undefined
        ? findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? 2, granularity)
        : t1 + granSec * 6
      : t1;

    const defaultAnnotationTextColor =
      toolId === 'table'
        ? candleTheme?.textColor || (effectiveDark ? '#f1f5f9' : '#131722')
        : toolId === 'price_label' || toolId === 'price_note' || toolId === 'comment' || toolId === 'signpost'
          ? '#ffffff'
          : color;

    return {
      id: makeStrokeId(symbolId, toolId, idx),
      type: toolId === 'anchored_vwap' ? 'line' : toolId === 'anchored_vp' ? 'box' : 'horizontal',
      toolId,
      ...originMeta,
      color: toolId === 'table' ? (cmd.color || candleTheme?.neutralColor || (effectiveDark ? '#cbd5e1' : '#334155')) : color,
      width: 1,
      lineStyle,
      lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.95,
      showLabel: Boolean(labelText) || toolId === 'price_label' || toolId === 'table',
      labelText,
      textColor: cmd.textColor || defaultAnnotationTextColor,
      fillColor,
      fillOpacity: typeof cmd.fillOpacity === 'number' ? cmd.fillOpacity : 0.16,
      fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : toolId === 'table' ? 8.5 : 9,
      textBold: toolId === 'table' ? false : cmd.bold !== false,
      ...(annotationConfig ? { annotationConfig } : {}),
      points: isTwoPointAnnotation
        ? [makePoint(t1, snappedAnnotationPx), makePoint(t2Annotation, p2Annotation)]
        : [makePoint(t1, snappedAnnotationPx)],
    };
  }

  // 5. Multi-point tools via `pts` (channels, pitchforks, harmonic/elliott patterns, polyline, path, triangle, etc.)
  const toolMeta = APP_TOOL_BY_ID.get(toolId);
  if (!toolMeta) return null;

  if (cmd.pts && cmd.pts.length >= 2) {
    const builtPts = cmd.pts
      .map((p, pIdx) => {
        if (!isValidPrice(p.price, referencePrice)) return null;
        const t = findNearestCandleTime(
          candles,
          p.time,
          typeof p.bar === 'number' ? p.bar : -Math.max(0, (cmd.pts!.length - 1 - pIdx) * 8),
          granularity
        );
        return makePoint(t, p.price);
      })
      .filter((p): p is ReturnType<typeof makePoint> => p !== null);

    if (builtPts.length >= 2) {
      const isBorderlessMulti = isBorderlessAiBoxTool(toolId, toolMeta.baseType);
      const isFreehandOrShape =
        toolId === 'brush' ||
        toolId === 'highlighter' ||
        toolId === 'path' ||
        toolId === 'polyline' ||
        toolId === 'curve' ||
        toolId === 'double_curve' ||
        toolId === 'arc' ||
        toolId === 'triangle' ||
        toolId === 'circle' ||
        toolId === 'ellipse';
      const resolvedMultiWidth =
        isFreehandOrShape && typeof cmd.width === 'number' && Number.isFinite(cmd.width)
          ? Math.max(0.5, Math.min(8, cmd.width))
          : 1;
      return {
        id: makeStrokeId(symbolId, toolId, idx),
        type: toolMeta.baseType,
        toolId,
        color,
        width: resolvedMultiWidth,
        lineStyle: cmd.style ? lineStyle : 'SOLID',
        lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.94,
        fillEnabled: cmd.fillEnabled !== false,
        fillColor,
        fillOpacity:
          typeof cmd.fillOpacity === 'number' && cmd.fillOpacity > 0
            ? Math.max(0.06, Math.min(0.98, cmd.fillOpacity))
            : isDark
              ? 0.18
              : 0.15,
        showBorder: typeof cmd.showBorder === 'boolean' ? cmd.showBorder : isBorderlessMulti ? false : true,
        showLabel: Boolean(labelText),
        labelText,
        textColor: cmd.textColor || color,
        fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 9.5,
        textBold: cmd.bold !== false,
        extendLeft: cmd.extendLeft,
        extendRight: typeof cmd.extendRight === 'boolean' ? cmd.extendRight : toolId === 'ray' || toolId === 'extended_line',
        arrowHead: toolId === 'arrow' || toolId === 'path' || toolId === 'arrow_marker',
        rightArrow: toolId === 'arrow' || toolId === 'arrow_marker',
        ...(toolMeta.baseType === 'fib'
          ? {
              fibConfig: {
                ...DEFAULT_ENGINE_FIB_CONFIG,
                lineWidth: 1,
                trendLineEnabled: true,
                showPrices: cmd.fibShowPrices !== false,
                showLevels: cmd.fibShowLevels !== false,
                showBackground: cmd.fibShowBg !== false,
                reverse: Boolean(cmd.fibReverse),
                backgroundOpacity: 0.08,
                ...(cmd.fibOneColor ? { useOneColor: true, oneColor: cmd.fibOneColor } : {}),
              },
            }
          : {}),
        points: builtPts,
      };
    }
  }

  // 6. Standard 2-point tools (rectangle, circle, ellipse, gann_box, price_range, fixed_range_vp, trendline, ray, arrow, fib_retracement, etc.)
  const p1 = cmd.price1 ?? cmd.price;
  const isFlatLineTool = toolId === 'trendline' || toolId === 'info_line' || toolId === 'ray';
  const p2 = cmd.price2 ?? (isFlatLineTool ? p1 : undefined);
  if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;

  const isActuallyFlat = isFlatLineTool && Math.abs(p1 - p2) <= Math.max(Math.abs(p1) * 1e-6, 1e-8);
  const isBoxLike = toolMeta.baseType === 'box';
  if (isBoxLike && Math.abs(p1 - p2) < 1e-10) return null;

  const isForwardZone = toolId === 'rectangle' || toolId === 'rotated_rectangle';
  const isForwardFib =
    toolId === 'fib_retracement' || toolId === 'fib_extension' || toolId === 'fib_channel';
  const granSec = Math.max(60, granularity || 300);
  const explicitNoExtend = cmd.extendRight === false;

  let t1 = findNearestCandleTime(
    candles,
    cmd.time1,
    cmd.bar1 !== undefined ? cmd.bar1 : Number.NaN,
    granularity,
    p1,
    isBoxLike ? p2 : undefined
  );

  // For flat structure/level trendlines (BOS, CHoCH, H1/M15 High/Low, EQH/EQL), verify candle touch so it NEVER floats detached
  if (isActuallyFlat && candles.length > 0) {
    const match = findOriginCandleMatchByPrice(candles, p1);
    const t1Idx = findNearestCandleIndex(candles, t1);
    const t1Candle = t1Idx >= 0 ? candles[t1Idx] : null;
    const t1Tol = t1Candle ? Math.max((t1Candle.high - t1Candle.low) * 0.25, Math.abs(p1) * 0.00045, 1e-6) : 0;
    const t1Touches = Boolean(t1Candle && p1 >= t1Candle.low - t1Tol && p1 <= t1Candle.high + t1Tol);
    const t1BestDiff = t1Candle
      ? Math.min(Math.abs(t1Candle.high - p1), Math.abs(t1Candle.low - p1), Math.abs(t1Candle.open - p1), Math.abs(t1Candle.close - p1))
      : Infinity;
    if (!t1Touches || (match?.matched && match.dist + 1e-6 < t1BestDiff * 0.5)) {
      if (match?.matched) {
        t1 = match.time;
      } else {
        // Off-range HTF level (no loaded candle touches p1) -> clean full-width dashed reference line, never a floating stub!
        return {
          id: makeStrokeId(symbolId, 'horizontal', idx),
          type: 'horizontal',
          toolId: 'horizontal',
          ...originMeta,
          color,
          width: 1,
          lineStyle: cmd.style ? lineStyle : 'DASHED',
          lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.72,
          extendLeft: true,
          extendRight: true,
          showPriceLabels: cmd.showPriceLabels !== false,
          showLabel: cmd.showLabel !== undefined ? cmd.showLabel : Boolean(labelText),
          labelText,
          textColor: cmd.textColor || color,
          fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 8.5,
          textBold: cmd.bold !== false,
          textHAlign: cmd.hAlign || 'right',
          textVAlign: cmd.vAlign || 'top',
          points: [makePoint(Number(candles[0].time), p1)],
        };
      }
    }
  }

  const rawT2 = findNearestCandleTime(
    candles,
    cmd.time2,
    cmd.bar2 !== undefined
      ? cmd.bar2
      : cmd.time2 === undefined && (toolId === 'arrow' || isBoxLike)
        ? AI_DRAWING_FORWARD_BARS
        : Number.NaN,
    granularity,
    p2
  );

  const lastCandleTime2Pt = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
  const isHistoricalFlatBreak =
    isActuallyFlat &&
    Boolean(labelText && /\b(bos|ibos|choch|ichoch|mss|imss)\b/i.test(labelText)) &&
    ((typeof cmd.bar2 === 'number' && Number.isFinite(cmd.bar2) && cmd.bar2 < 0) ||
      (typeof cmd.time2 === 'number' && Number.isFinite(cmd.time2) && lastCandleTime2Pt > 0 && cmd.time2 <= lastCandleTime2Pt));
  const shouldForwardProjectFlatLevel = isActuallyFlat && !isHistoricalFlatBreak;
  const forwardTargetBars = Math.max(
    AI_DRAWING_FORWARD_BARS,
    typeof cmd.bar2 === 'number' && cmd.bar2 > 0 ? Math.round(cmd.bar2) : AI_DRAWING_FORWARD_BARS
  );
  const forwardTargetTime = resolveTimeForOffset(candles, granularity, forwardTargetBars);
  // Active zones (OB/FVG/IFVG/Supply/Demand/Range) and active flat levels always project forward to bar index + 10
  const t2 = isForwardZone || shouldForwardProjectFlatLevel
    ? Math.max(rawT2, forwardTargetTime)
    : rawT2;

  const snappedP1 = isBoxLike ? p1 : snapPriceToCandleAnchor(candles, t1, p1, 0.00045);
  const snappedP2 = isBoxLike
    ? p2
    : isActuallyFlat
      ? snappedP1
      : snapPriceToCandleAnchor(candles, rawT2, p2, 0.00045);

  const ptFirst = isBoxLike
    ? makePoint(Math.min(t1, t2), Math.max(p1, p2))
    : makePoint(t1, snappedP1);
  const ptSecond = isBoxLike
    ? makePoint(
        Math.max(t1, t2) > Math.min(t1, t2) ? Math.max(t1, t2) : forwardTargetTime,
        Math.min(p1, p2)
      )
    : makePoint(t2 !== t1 ? t2 : resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS), snappedP2);

  const isBorderless2Pt = isBorderlessAiBoxTool(toolId, toolMeta.baseType);

  const isThreePointTool = new Set([
    'parallel_channel',
    'disjoint_channel',
    'flat_top_bottom',
    'pitchfork',
    'schiff_pitchfork',
    'modified_schiff_pitchfork',
    'inside_pitchfork',
    'pitchfan',
    'fib_extension',
    'fib_channel',
    'fib_trend_time',
    'fib_wedge',
    'triangle',
    'rotated_rectangle',
    'double_curve',
    'arc',
    'projection',
  ]).has(toolId);

  const finalPoints = [ptFirst, ptSecond];
  if (isThreePointTool) {
    const span = Math.max(Math.abs(p2 - p1), Math.abs(p1) * 0.002, 1e-5);
    const tSpan = Math.max(granSec * 6, Math.abs(ptSecond.time! - ptFirst.time!));
    if (toolId === 'parallel_channel' || toolId === 'disjoint_channel' || toolId === 'flat_top_bottom' || toolId === 'fib_channel' || toolId === 'rotated_rectangle') {
      finalPoints.push(makePoint(ptFirst.time, ptFirst.price! + (p2 >= p1 ? -span * 0.45 : span * 0.45)));
    } else if (toolId === 'fib_extension' || toolId === 'fib_trend_time') {
      finalPoints.push(makePoint(ptSecond.time! + Math.round(tSpan * 0.45), ptFirst.price! + (p2 - p1) * 0.5));
    } else if (toolId === 'triangle' || toolId === 'projection' || toolId === 'double_curve' || toolId === 'arc') {
      finalPoints.push(makePoint(Math.round((ptFirst.time! + ptSecond.time!) / 2), ptFirst.price! + (p2 >= p1 ? span * 0.65 : -span * 0.65)));
    } else {
      // Pitchfork / Schiff / Pitchfan / Fib Wedge
      finalPoints.push(makePoint(ptSecond.time! + Math.round(tSpan * 0.35), ptSecond.price! + (p2 >= p1 ? -span * 0.6 : span * 0.6)));
    }
  }

  const isCreative2Pt =
    toolId === 'rectangle' ||
    toolId === 'rotated_rectangle' ||
    toolId === 'circle' ||
    toolId === 'ellipse' ||
    toolId === 'triangle' ||
    toolId === 'arc' ||
    toolId === 'curve' ||
    toolId === 'double_curve' ||
    toolId === 'brush' ||
    toolId === 'highlighter' ||
    toolId === 'path' ||
    toolId === 'polyline';
  const resolved2PtWidth =
    isCreative2Pt && typeof cmd.width === 'number' && Number.isFinite(cmd.width)
      ? Math.max(0.5, Math.min(8, cmd.width))
      : 1;

  return {
    id: makeStrokeId(symbolId, toolId, idx),
    type: toolMeta.baseType,
    toolId,
    ...originMeta,
    color,
    width: resolved2PtWidth,
    lineStyle: cmd.style ? lineStyle : 'SOLID',
    lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.94,
    fillEnabled: cmd.fillEnabled !== false,
    fillColor,
    fillOpacity:
      typeof cmd.fillOpacity === 'number' && cmd.fillOpacity > 0
        ? Math.max(0.06, Math.min(0.98, cmd.fillOpacity))
        : effectiveDark
          ? 0.16
          : 0.13,
    showBorder: typeof cmd.showBorder === 'boolean' ? cmd.showBorder : isBorderless2Pt ? false : true,
    showLabel: Boolean(labelText),
    labelText,
    textColor: cmd.textColor || color,
    fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 8.5,
    textBold: cmd.bold !== false,
    textHAlign: cmd.hAlign || (isBoxLike ? 'left' : 'center'),
    textVAlign: cmd.vAlign || 'top',
    extendLeft: typeof cmd.extendLeft === 'boolean' ? cmd.extendLeft : toolId === 'extended_line',
    extendRight: typeof cmd.extendRight === 'boolean' ? cmd.extendRight : toolId === 'ray' || toolId === 'extended_line',
    ...(isForwardZone || isForwardFib || shouldForwardProjectFlatLevel
      ? {
          extendBarsForward: forwardTargetBars,
        }
      : isHistoricalFlatBreak
        ? { aiManuallyBounded: true }
        : explicitNoExtend && !isBoxLike
          ? { extendBarsForward: 0, aiManuallyBounded: true }
          : {}),
    arrowHead: toolId === 'arrow' || toolId === 'arrow_marker',
    rightArrow: toolId === 'arrow' || toolId === 'arrow_marker',
    ...(toolMeta.baseType === 'fib'
      ? {
          fibConfig: {
            ...DEFAULT_ENGINE_FIB_CONFIG,
            lineWidth: 1,
            trendLineEnabled: true,
            showPrices: cmd.fibShowPrices !== false,
            showLevels: cmd.fibShowLevels !== false,
            showBackground: cmd.fibShowBg !== false,
            reverse: Boolean(cmd.fibReverse),
            backgroundOpacity: 0.08,
            ...(cmd.fibOneColor ? { useOneColor: true, oneColor: cmd.fibOneColor } : {}),
          },
        }
      : {}),
    points: finalPoints,
  };
}

/**
 * Pure AI-driven chart drawing builder.
 * NO built-in/preset setups, NO heuristic swing/zone/arrow fallbacks:
 * returns ONLY the strokes explicitly emitted by the AI model's ```chart-draw``` commands.
 */
/**
 * Expands any legacy/LLM-emitted `ai_sandbox` command into individual, 100% real,
 * editable/draggable/resizable official PenStroke objects from DRAWING_TOOLS_LIST.
 */
function expandSandboxCommandToOfficialStrokes(
  cmd: RawAiChartDrawingCommand,
  symbolId: string,
  startIdx: number,
  candles: Candle[],
  granularity: number,
  referencePrice: number,
  isDark: boolean,
  candleTheme?: AiCandleThemePalette
): PenStroke[] {
  const rawShapes = cmd.shapes || [];
  if (rawShapes.length === 0) return [];
  const defaultTone = cmd.tone || 'neutral';
  const defaultColor = cmd.color || getToneColor(defaultTone, isDark, candleTheme);
  const defaultFill = cmd.fillColor || cmd.color || getToneFillColor(defaultTone, isDark, candleTheme);
  const originTfTag = formatShortGranularityTag(granularity);
  const originMeta = { sourceGranularity: granularity, timeframeTag: originTfTag };
  const results: PenStroke[] = [];

  for (const rawSh of rawShapes) {
    const sh = normalizeSandboxPrimitive(rawSh, candles, granularity, referencePrice, defaultColor, defaultFill);
    if (!sh || sh.points.length === 0) continue;

    const strokeIdx = startIdx + results.length;
    const baseStyle: 'SOLID' | 'DASHED' | 'DOTTED' = sh.style || 'SOLID';
    const labelStr = (sh.label || '').trim();
    const firstPt = sh.points[0];
    const lastPt = sh.points[sh.points.length - 1];
    const t0 = typeof firstPt.time === 'number' ? firstPt.time : findNearestCandleTime(candles, undefined, -16, granularity, firstPt.price);
    const t1 =
      sh.points.length >= 2 && typeof lastPt.time === 'number'
        ? lastPt.time
        : resolveTimeForOffset(candles, granularity, 4);

    if (sh.kind === 'zone' || sh.kind === 'rect') {
      const topP = Math.max(firstPt.price, lastPt.price);
      const botP = Math.min(firstPt.price, lastPt.price);
      const forwardEdgeT = resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS);
      const endT = Math.max(t1 > t0 ? t1 : forwardEdgeT, forwardEdgeT);
      results.push({
        id: makeStrokeId(symbolId, 'rect', strokeIdx),
        type: 'box',
        toolId: 'rectangle',
        ...originMeta,
        color: sh.color || defaultColor,
        width: sh.width || 1,
        lineStyle: baseStyle,
        lineOpacity: 0.92,
        fillEnabled: true,
        fillColor: sh.fillColor || sh.color || defaultFill,
        fillOpacity: typeof sh.fillOpacity === 'number' ? Math.max(0.05, Math.min(0.95, sh.fillOpacity)) : 0.12,
        showBorder: sh.showBorder === true,
        showLabel: Boolean(labelStr),
        labelText: labelStr,
        textColor: sh.textColor || sh.color || defaultColor,
        fontSize: sh.fontSize || 8.5,
        textBold: sh.bold !== false,
        textHAlign: sh.labelAlign || 'left',
        textVAlign: sh.labelVAlign || 'top',
        extendBarsForward: AI_DRAWING_FORWARD_BARS,
        points: [makePoint(Math.min(t0, endT), topP), makePoint(Math.max(t0, endT), botP)],
      });
      if (sh.midline) {
        const midP = (topP + botP) / 2;
        results.push({
          id: makeStrokeId(symbolId, 'midline', strokeIdx),
          type: 'line',
          toolId: 'trendline',
          ...originMeta,
          color: sh.color || defaultColor,
          width: 1,
          lineStyle: 'DASHED',
          lineOpacity: 0.72,
          extendLeft: false,
          extendRight: false,
          showLabel: false,
          labelText: '',
          extendBarsForward: AI_DRAWING_FORWARD_BARS,
          points: [makePoint(Math.min(t0, endT), midP), makePoint(Math.max(t0, endT), midP)],
        });
      }
      continue;
    }

    if (sh.kind === 'level' || sh.kind === 'line' || sh.kind === 'ray') {
      const forwardEdgeT = resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS);
      const isFlatLevel = sh.kind === 'level';
      const rawEndT =
        sh.points.length >= 2 && typeof lastPt.time === 'number' && lastPt.time !== t0
          ? lastPt.time
          : forwardEdgeT;
      const endT = isFlatLevel ? Math.max(rawEndT, forwardEdgeT) : rawEndT;
      const isLevelStruct = sh.kind === 'level' && (STRUCTURE_LEVEL_LABEL_REGEX.test(labelStr) || sh.extendRight !== true);
      const toolId = sh.kind === 'ray' && !isLevelStruct ? 'ray' : 'trendline';
      results.push({
        id: makeStrokeId(symbolId, toolId, strokeIdx),
        type: 'line',
        toolId,
        ...originMeta,
        color: sh.color || defaultColor,
        width: sh.width || 1,
        lineStyle: sh.kind === 'level' && !rawSh.style ? 'DASHED' : baseStyle,
        lineOpacity: 0.94,
        extendLeft: false,
        extendRight: toolId === 'ray' && sh.extendRight === true,
        showPriceLabels: false,
        showLabel: Boolean(labelStr) && !isGenericPlaceholderLabel(labelStr),
        labelText: isGenericPlaceholderLabel(labelStr) ? '' : labelStr,
        textColor: sh.textColor || sh.color || defaultColor,
        fontSize: sh.fontSize || 8.5,
        textBold: sh.bold !== false,
        textHAlign: sh.labelAlign || 'center',
        textVAlign: sh.labelVAlign || 'top',
        ...(isFlatLevel && toolId === 'trendline'
          ? { extendBarsForward: AI_DRAWING_FORWARD_BARS }
          : { aiManuallyBounded: toolId === 'trendline' }),
        points: [
          makePoint(t0, firstPt.price),
          makePoint(endT, sh.kind === 'level' ? firstPt.price : lastPt.price),
        ],
      });
      continue;
    }

    if (sh.kind === 'arrow') {
      const endT = t1 !== t0 ? t1 : resolveTimeForOffset(candles, granularity, 6);
      results.push({
        id: makeStrokeId(symbolId, 'arrow', strokeIdx),
        type: 'arrow',
        toolId: 'arrow',
        ...originMeta,
        color: sh.color || defaultColor,
        width: sh.width || 1,
        lineStyle: baseStyle,
        lineOpacity: 0.95,
        arrowHead: true,
        rightArrow: true,
        showLabel: Boolean(labelStr),
        labelText: labelStr,
        textColor: sh.textColor || sh.color || defaultColor,
        fontSize: sh.fontSize || 8.5,
        textBold: sh.bold !== false,
        points: [makePoint(t0, firstPt.price), makePoint(endT, lastPt.price)],
      });
      continue;
    }

    if (sh.kind === 'polyline' || sh.kind === 'polygon') {
      const isClosedTri = sh.kind === 'polygon' && sh.points.length === 3;
      const ptsBuilt = sh.points.map((a) => makePoint(a.time ?? t0, a.price));
      if (sh.kind === 'polygon' && !isClosedTri && ptsBuilt.length >= 3) {
        ptsBuilt.push({ ...ptsBuilt[0] });
      }
      if (ptsBuilt.length < 2) continue;
      results.push({
        id: makeStrokeId(symbolId, isClosedTri ? 'triangle' : 'polyline', strokeIdx),
        type: isClosedTri ? 'box' : 'free',
        toolId: isClosedTri ? 'triangle' : 'polyline',
        ...originMeta,
        color: sh.color || defaultColor,
        width: sh.width || 1,
        lineStyle: baseStyle,
        lineOpacity: 0.94,
        fillEnabled: sh.kind === 'polygon',
        fillColor: sh.fillColor || sh.color || defaultFill,
        fillOpacity:
          sh.kind === 'polygon'
            ? typeof sh.fillOpacity === 'number'
              ? Math.max(0.05, Math.min(0.95, sh.fillOpacity))
              : 0.12
            : 0,
        showBorder: sh.showBorder !== false,
        showLabel: Boolean(labelStr),
        labelText: labelStr,
        textColor: sh.textColor || sh.color || defaultColor,
        fontSize: sh.fontSize || 8.5,
        textBold: sh.bold !== false,
        points: ptsBuilt,
      });
      continue;
    }

    if (sh.kind === 'circle' || sh.kind === 'ellipse') {
      const endT = t1 !== t0 ? t1 : resolveTimeForOffset(candles, granularity, 6);
      results.push({
        id: makeStrokeId(symbolId, sh.kind, strokeIdx),
        type: 'box',
        toolId: sh.kind,
        ...originMeta,
        color: sh.color || defaultColor,
        width: sh.width || 1,
        lineStyle: baseStyle,
        lineOpacity: 0.94,
        fillEnabled: true,
        fillColor: sh.fillColor || sh.color || defaultFill,
        fillOpacity: typeof sh.fillOpacity === 'number' ? Math.max(0.05, Math.min(0.95, sh.fillOpacity)) : 0.14,
        showBorder: sh.showBorder === true,
        showLabel: Boolean(labelStr),
        labelText: labelStr,
        textColor: sh.textColor || sh.color || defaultColor,
        fontSize: sh.fontSize || 8.5,
        textBold: sh.bold !== false,
        points: [makePoint(t0, firstPt.price), makePoint(endT, lastPt.price)],
      });
      continue;
    }

    if (sh.kind === 'text' || sh.kind === 'badge' || sh.kind === 'callout') {
      if (isGenericPlaceholderLabel(labelStr)) continue;
      const officialTool = sh.kind === 'callout' ? 'callout' : 'text';
      results.push({
        id: makeStrokeId(symbolId, officialTool, strokeIdx),
        type: 'horizontal',
        toolId: officialTool,
        ...originMeta,
        color: sh.color || defaultColor,
        width: 1,
        lineStyle: 'SOLID',
        lineOpacity: 0.95,
        showLabel: Boolean(labelStr),
        labelText: labelStr,
        textColor: sh.textColor || sh.color || defaultColor,
        fontSize: sh.fontSize || 8.5,
        textBold: sh.bold !== false,
        textHAlign: sh.labelAlign || 'center',
        textVAlign: sh.labelVAlign || 'top',
        points:
          officialTool === 'callout'
            ? [makePoint(t0, firstPt.price), makePoint(t0 + Math.max(60, granularity) * 5, firstPt.price)]
            : [makePoint(t0, firstPt.price)],
      });
    }
  }

  return results;
}

export function buildAiChartPenStrokes(params: BuildAiChartDrawingsParams): AiChartDrawingResult {
  const {
    symbolId,
    granularity,
    referencePrice,
    rawCommands = [],
    candles,
    isDarkTheme = true,
    candleTheme,
    existingStrokes,
  } = params;

  if (!Array.isArray(rawCommands) || rawCommands.length === 0) {
    return { strokes: [], source: 'none', summaryLabels: [] };
  }

  const effectivePalette = candleTheme || resolveAiCandleThemePalette(null, isDarkTheme);
  const strokes: PenStroke[] = [];
  const summaryLabels: string[] = [];

  const buildProceduralStroke = (
    sceneSpec: ReturnType<typeof normalizeProceduralSceneSpec>,
    idx: number
  ): PenStroke => {
    const bounds = buildCreativeDrawCanvasBounds(candles, 4);
    const barLeft = bounds ? bounds.barLeft : -44;
    const barRight = bounds ? bounds.barRight : -3;
    const safeSpan = Math.max(referencePrice * 0.008, 1e-4);
    const priceTop = bounds ? bounds.priceTop : referencePrice + safeSpan * 0.5;
    const priceBottom = bounds ? bounds.priceBottom : referencePrice - safeSpan * 0.5;
    const tLeft = resolveTimeForOffset(candles, granularity, barLeft);
    const tRight = resolveTimeForOffset(candles, granularity, barRight);
    return {
      id: makeStrokeId(symbolId, 'scene', idx),
      type: 'box',
      toolId: PROCEDURAL_SCENE_TOOL_ID,
      color: '#d97706',
      width: 1.5,
      lineStyle: 'SOLID',
      lineOpacity: 1,
      fillEnabled: false,
      showBorder: false,
      showLabel: false,
      labelText: sceneSpec.title || 'Procedural Scene',
      aiManuallyBounded: true,
      proceduralScene: sceneSpec,
      points: [
        { x: 0, y: 0, time: Math.min(tLeft, tRight), price: Math.max(priceTop, priceBottom), logical: null },
        { x: 0, y: 0, time: Math.max(tLeft, tRight), price: Math.min(priceTop, priceBottom), logical: null },
      ],
    };
  };

  // Fallback auto-upgrade: if AI emitted only plain creative shapes for a non-chart subject
  // (zero trading keywords), upgrade cleanly to the full 8-layer procedural CGI scene renderer.
  const addCommands = rawCommands.filter((c) => !c.action || c.action === 'add');
  const hasExplicitScene = addCommands.some((c) => c.tool === PROCEDURAL_SCENE_TOOL_ID);
  if (!hasExplicitScene && addCommands.length >= 2) {
    const creativeShapeTools = new Set([
      'rectangle',
      'triangle',
      'circle',
      'ellipse',
      'polyline',
      'path',
      'brush',
      'curve',
      'double_curve',
      'arc',
      'trendline',
      'arrow',
      'text',
    ]);
    const allCreativeTools = addCommands.every((c) => c.tool && creativeShapeTools.has(c.tool));
    const combinedLabels = addCommands
      .map((c) => String(c.label || '').trim())
      .filter(Boolean)
      .join(' ');
    const hasTradingTerms =
      /\b(ob|fvg|ifvg|bos|ibos|choch|ichoch|mss|imss|bsl|ssl|eqh|eql|hh|hl|lh|ll|support|resistance|entry|tp|sl|r:r|rr|supply|demand|fib|fibonacci|liquidity|likuiditas|order\s*block|fair\s*value|swing|break|retest|zone|zona|setup|signal|sinyal|buy|sell|long|short|poi|ote|inducement|idm|breaker|mitigation|sweep|premium|discount|pdh|pdl|pwh|pwl|pmh|pml)\b/i.test(
        combinedLabels
      );
    if (allCreativeTools && !hasTradingTerms && isLandscapeArchitectureSubject(combinedLabels)) {
      const upgradedScene = buildProceduralSceneFromPrompt(combinedLabels);
      const sceneStroke = buildProceduralStroke(upgradedScene, 0);
      return {
        strokes: [sceneStroke],
        source: 'ai',
        summaryLabels: [upgradedScene.title || 'Procedural Scene'],
      };
    }
    // Non-landscape creative shapes (e.g. Donald Trump portrait, character, car, animal, logo):
    // preserve the AI's exact geometry & colors inside an 8-layer procedural artwork scene!
    if (allCreativeTools && !hasTradingTerms && addCommands.length >= 4) {
      let minB = Infinity;
      let maxB = -Infinity;
      let minP = Infinity;
      let maxP = -Infinity;
      const collectPt = (b?: number, p?: number) => {
        if (typeof b === 'number' && Number.isFinite(b)) {
          minB = Math.min(minB, b);
          maxB = Math.max(maxB, b);
        }
        if (typeof p === 'number' && Number.isFinite(p)) {
          minP = Math.min(minP, p);
          maxP = Math.max(maxP, p);
        }
      };
      for (const c of addCommands) {
        collectPt(c.bar1, c.price1);
        collectPt(c.bar2, c.price2);
        if (Array.isArray(c.pts)) {
          for (const pt of c.pts) collectPt(pt.bar, pt.price);
        }
      }
      const spanB = Math.max(1e-4, maxB - minB);
      const spanP = Math.max(1e-6, maxP - minP);
      if (Number.isFinite(minB) && Number.isFinite(minP) && maxB > minB && maxP > minP) {
        const normX = (b: number) => 0.08 + ((b - minB) / spanB) * 0.84;
        const normY = (p: number) => 0.08 + (1 - (p - minP) / spanP) * 0.84;
        const shapes: ProceduralShapeSpec[] = [];
        for (const c of addCommands) {
          const fillCol = c.fillColor || c.color;
          const strokeCol = c.showBorder === false ? undefined : c.color;
          if (c.tool === 'circle' || c.tool === 'ellipse') {
            if (typeof c.bar1 === 'number' && typeof c.price1 === 'number') {
              const cx = normX(c.bar1);
              const cy = normY(c.price1);
              const rx =
                typeof c.bar2 === 'number' ? Math.max(0.015, Math.abs(normX(c.bar2) - cx)) : 0.08;
              const ry =
                typeof c.price2 === 'number' ? Math.max(0.015, Math.abs(normY(c.price2) - cy)) : rx;
              shapes.push({
                kind: c.tool,
                x: cx,
                y: cy,
                r: Math.max(rx, ry),
                rx,
                ry,
                color: fillCol,
                strokeColor: strokeCol,
                opacity: typeof c.fillOpacity === 'number' ? c.fillOpacity : 1,
                material: 'flat',
              });
            }
          } else if (c.tool === 'rectangle') {
            if (
              typeof c.bar1 === 'number' &&
              typeof c.price1 === 'number' &&
              typeof c.bar2 === 'number' &&
              typeof c.price2 === 'number'
            ) {
              const x0 = Math.min(normX(c.bar1), normX(c.bar2));
              const y0 = Math.min(normY(c.price1), normY(c.price2));
              const w0 = Math.max(0.015, Math.abs(normX(c.bar2) - normX(c.bar1)));
              const h0 = Math.max(0.015, Math.abs(normY(c.price2) - normY(c.price1)));
              shapes.push({
                kind: 'rect',
                x: x0,
                y: y0,
                w: w0,
                h: h0,
                color: fillCol,
                strokeColor: strokeCol,
                opacity: typeof c.fillOpacity === 'number' ? c.fillOpacity : 1,
                material: 'flat',
              });
            }
          } else if (Array.isArray(c.pts) && c.pts.length >= 2) {
            const pts = c.pts
              .filter((p) => typeof p.bar === 'number' && typeof p.price === 'number')
              .map((p) => ({ x: normX(p.bar!), y: normY(p.price!) }));
            if (pts.length >= 2) {
              shapes.push({
                kind: c.tool === 'triangle' ? 'polygon' : 'curve',
                points: pts,
                smooth: c.tool === 'curve' || c.tool === 'double_curve' || c.tool === 'arc' || c.tool === 'brush',
                color: c.tool === 'triangle' ? fillCol : undefined,
                strokeColor: c.color || fillCol,
                strokeWidth: c.width || 2,
                fill: c.tool === 'triangle',
                material: 'flat',
              });
            }
          } else if (c.tool === 'trendline' && typeof c.bar1 === 'number' && typeof c.price1 === 'number' && typeof c.bar2 === 'number' && typeof c.price2 === 'number') {
            shapes.push({
              kind: 'line',
              points: [
                { x: normX(c.bar1), y: normY(c.price1) },
                { x: normX(c.bar2), y: normY(c.price2) },
              ],
              strokeColor: c.color || fillCol,
              strokeWidth: c.width || 2,
              fill: false,
            });
          } else if (c.tool === 'text' && c.label && typeof c.bar1 === 'number' && typeof c.price1 === 'number') {
            shapes.push({
              kind: 'circle',
              x: normX(c.bar1),
              y: normY(c.price1),
              r: 0.002,
              fill: false,
              strokeColor: c.textColor || c.color || '#f8fafc',
              label: c.label,
            });
          }
        }
        if (shapes.length >= 3 && isNonChartCreativeSubject(combinedLabels)) {
          const artScene = normalizeProceduralSceneSpec({
            mode: 'artwork',
            title: combinedLabels.slice(0, 36) || 'Karya Prosedural',
            mood: 'daylight',
            skyTop: '#1e293b',
            skyHorizon: '#334155',
            shapes,
          });
          const sceneStroke = buildProceduralStroke(artScene, 0);
          return {
            strokes: [sceneStroke],
            source: 'ai',
            summaryLabels: [artScene.title],
          };
        }
      }
    }
  }

  for (const cmd of rawCommands) {
    if (cmd.action && cmd.action !== 'add') continue;
    if (cmd.tool === PROCEDURAL_SCENE_TOOL_ID) {
      const normalizedScene = normalizeProceduralSceneSpec(
        cmd.scene || (cmd as unknown as Record<string, any>),
        cmd.label || ''
      );
      const sceneStroke = buildProceduralStroke(normalizedScene, strokes.length);
      if (strokes.length < 200) {
        strokes.push(sceneStroke);
        summaryLabels.push(normalizedScene.title || 'Procedural Scene');
      }
      continue;
    }
    // Deconstruct any legacy/LLM-emitted ai_sandbox shapes into real editable official tools
    if (cmd.tool === SANDBOX_TOOL_ID && Array.isArray(cmd.shapes) && cmd.shapes.length > 0) {
      const expanded = expandSandboxCommandToOfficialStrokes(
        cmd,
        symbolId,
        strokes.length,
        candles,
        granularity,
        referencePrice,
        effectivePalette.isDark,
        effectivePalette
      );
      for (const s of expanded) {
        if (strokes.length >= 200) break;
        strokes.push(s);
        const lbl = s.labelText || s.toolId || 'Gambar AI';
        if (lbl) summaryLabels.push(lbl);
      }
      continue;
    }
    const converted = convertCommandToPenStroke(
      cmd,
      symbolId,
      strokes.length,
      candles,
      granularity,
      referencePrice,
      effectivePalette.isDark,
      effectivePalette
    );
    if (converted && strokes.length < 200) {
      strokes.push(converted);
      const lbl = cmd.label || converted.labelText || converted.toolId || 'Gambar AI';
      if (lbl) summaryLabels.push(lbl);
    }
  }

  const organizedStrokes = organizeAiChartDrawingsLayout(
    strokes,
    candles,
    granularity,
    referencePrice,
    existingStrokes
  );

  return {
    strokes: organizedStrokes,
    source: organizedStrokes.length > 0 ? 'ai' : 'none',
    summaryLabels: summaryLabels.slice(0, 24),
  };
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
 * Deterministic fallback parser for direct Indonesian drawing modification/delete commands
 * on drawings already placed on the chart.
 */
export function parseDirectDrawingEditFromUserMessage(
  userMessage: string,
  referencePrice: number
): RawAiChartDrawingCommand[] {
  if (!userMessage || !isExplicitChartEditRequest(userMessage)) return [];
  const lower = userMessage.toLowerCase();

  if (/\b(hapus|bersihkan|buang)\s+semua\s+(?:gambar|alat|coretan|drawing|objek|diagram)\b/.test(lower)) {
    return [{ action: 'clear_all', target: 'all' }];
  }

  let target = 'selected';
  let toolFilter: string | undefined;
  const mentionsAllPrefix = /\b(semua|seluruh)\b/.test(lower);
  if (/\b(semua\s+(?:gambar|objek|coretan|drawing)|semuanya|seluruh\s+gambar)\b/.test(lower)) {
    target = 'all';
  } else if (/\b(yang\s+dipilih|terpilih|selected|aktif)\b/.test(lower)) {
    target = 'selected';
  } else if (/\b(sandbox|diagram)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_trendline' : 'trendline';
    toolFilter = 'trendline';
  } else if (/\b(trend\s*line|garis\s+tren|garis\s+miring|tren|garis\s+break|bos|choch|mss)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_trendline' : 'trendline';
    toolFilter = 'trendline';
  } else if (/\b(horizontal\s*ray|sinar\s+horizontal)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_horizontal_ray' : 'horizontal_ray';
    toolFilter = 'horizontal_ray';
  } else if (/\b(garis\s+horizontal|horizontal|support|resistance|garis\s+datar|garis)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_horizontal' : 'horizontal';
    toolFilter = 'horizontal';
  } else if (/\b(kotak|box|persegi|zona|zone|ob\b|order\s*block|ifvg|fvg|gap|demand|supply)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_rectangle' : 'rectangle';
    toolFilter = 'rectangle';
  } else if (/\b(lingkaran|circle)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_circle' : 'circle';
    toolFilter = 'circle';
  } else if (/\b(elips|ellipse)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_ellipse' : 'ellipse';
    toolFilter = 'ellipse';
  } else if (/\b(segitiga|triangle)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_triangle' : 'triangle';
    toolFilter = 'triangle';
  } else if (/\b(polyline|jalur|path|zig[\s-]*zag)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_polyline' : 'polyline';
    toolFilter = 'polyline';
  } else if (/\b(kanal|channel)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_parallel_channel' : 'parallel_channel';
    toolFilter = 'parallel_channel';
  } else if (/\b(fib\w*|fibonacci|retracement|ote)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_fib_retracement' : 'fib_retracement';
    toolFilter = 'fib_retracement';
  } else if (/\b(posisi\s+buy|long\s+position|setup\s+buy)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_long_position' : 'long_position';
    toolFilter = 'long_position';
  } else if (/\b(posisi\s+sell|short\s+position|setup\s+sell)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_short_position' : 'short_position';
    toolFilter = 'short_position';
  } else if (/\b(box\s*rr|rr\s*box|kotak\s*rr|rr\b|r\s*:\s*r|risk\s*reward|posisi|setup|entry)\b/.test(lower)) {
    target = 'position';
  } else if (/\b(tabel|table)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_table' : 'table';
    toolFilter = 'table';
  } else if (/\b(catatan|note|callout)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_callout' : 'callout';
    toolFilter = 'callout';
  } else if (/\b(teks|text|tulisan)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_text' : 'text';
    toolFilter = 'text';
  } else if (/\b(panah|arrow|proyeksi)\b/.test(lower)) {
    target = mentionsAllPrefix ? 'all_arrow' : 'arrow';
    toolFilter = 'arrow';
  } else if (/\b(terakhir|barusan|last)\b/.test(lower)) {
    target = 'last';
  }

  const mentionsLabelOrText = /\b(label|teks|tulisan|angka|stats|statistik|info)\b/.test(lower);
  const mentionsBgOrBorder = /\b(background|bg|fill|warna|border|isi|arsiran)\b/.test(lower);
  if (/\b(hapus|buang|delete|remove)\b/.test(lower) && !mentionsBgOrBorder && !mentionsLabelOrText) {
    return [{ action: 'delete', target, tool: toolFilter }];
  }

  const cmd: RawAiChartDrawingCommand = { action: 'modify', target, tool: toolFilter };
  let hasAnyChange = false;

  // Hide / show label or stats ("hilangkan label box rr", "tampilkan box rr saja")
  if (
    (/\b(hilangkan|hapus|sembunyi\w*|hide|tanpa|mati\w*|off)\b/.test(lower) && mentionsLabelOrText) ||
    /\b(hanya\s+tampil\w*|tampil\w*\s+saja)\s+(?:box|kotak)\w*/.test(lower) ||
    /\b(box\s*nya\s+saja|box\s+saja|kotaknya\s+saja|kotak\s+saja)\b/.test(lower)
  ) {
    cmd.showLabel = false;
    if (target === 'position' || target === 'long_position' || target === 'short_position') {
      cmd.posAlwaysShowStats = false;
    }
    if (target === 'fib_retracement') {
      cmd.fibShowPrices = false;
      cmd.fibShowLevels = false;
    }
    hasAnyChange = true;
  } else if (/\b(tampilkan|munculkan|nyalakan|show|aktif\w*)\b/.test(lower) && mentionsLabelOrText) {
    cmd.showLabel = true;
    if (target === 'position' || target === 'long_position' || target === 'short_position') {
      cmd.posAlwaysShowStats = true;
    }
    if (target === 'fib_retracement') {
      cmd.fibShowPrices = true;
      cmd.fibShowLevels = true;
    }
    hasAnyChange = true;
  }

  // Only show RR ratio on position box
  if (/\b(hanya|cuma)\b/.test(lower) && /\b(rr|rasio|r\s*:\s*r)\b/.test(lower)) {
    cmd.showLabel = true;
    cmd.posAlwaysShowStats = true;
    cmd.posCompactStats = true;
    cmd.posShowPriceOffset = false;
    cmd.posShowTickOffset = false;
    cmd.posShowPercent = false;
    cmd.posShowPnl = false;
    cmd.posShowQty = false;
    cmd.posShowRr = true;
    hasAnyChange = true;
  }

  // Corner placement for table / callout ("geser tabel ke atas kiri")
  if (target === 'table' || target === 'callout') {
    if (/\b(atas\s+kiri|kiri\s+atas|top[\s-]*left)\b/.test(lower)) {
      cmd.position = 'top-left';
      hasAnyChange = true;
    } else if (/\b(atas\s+kanan|kanan\s+atas|top[\s-]*right)\b/.test(lower)) {
      cmd.position = 'top-right';
      hasAnyChange = true;
    } else if (/\b(bawah\s+kiri|kiri\s+bawah|bottom[\s-]*left)\b/.test(lower)) {
      cmd.position = 'bottom-left';
      hasAnyChange = true;
    } else if (/\b(bawah\s+kanan|kanan\s+bawah|bottom[\s-]*right)\b/.test(lower)) {
      cmd.position = 'bottom-right';
      hasAnyChange = true;
    }
  }

  if (/\b(sembunyi\w*|hide)\b/.test(lower) && !mentionsLabelOrText) {
    cmd.hidden = true;
    hasAnyChange = true;
  } else if (/\b(tampilkan\s+lagi|munculkan|show|unhide)\b/.test(lower) && !mentionsLabelOrText) {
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

  const color = resolveIndonesianColorName(lower);
  if (color) {
    cmd.color = color;
    cmd.fillColor = color;
    cmd.textColor = color;
    if (toolFilter === 'fib_retracement') cmd.fibOneColor = color;
    hasAnyChange = true;
  }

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

  if (/\b(perkecil|kecil\w*)\b/.test(lower) && (mentionsLabelOrText || target === 'position' || target === 'table')) {
    cmd.fontSize = 7.5;
    cmd.posFontSize = 7.5;
    cmd.posCompactStats = true;
    hasAnyChange = true;
  } else if (/\b(perbesar|besar\w*)\b/.test(lower) && (mentionsLabelOrText || target === 'position' || target === 'table')) {
    cmd.fontSize = 11.5;
    cmd.posFontSize = 11.5;
    hasAnyChange = true;
  } else if (/\b(tebal\w*|bold|besar)\b/.test(lower)) {
    cmd.width = 2.8;
    hasAnyChange = true;
  } else if (/\b(tipis\w*|halus|kecil)\b/.test(lower)) {
    cmd.width = 1;
    hasAnyChange = true;
  } else if (/\b(sedang|normal)\b/.test(lower)) {
    cmd.width = 1.75;
    hasAnyChange = true;
  }

  if (/\b(hilangkan|hapus|tanpa|mati\w*|off)\s+(?:background|bg|fill|isi|arsiran)\b/.test(lower)) {
    cmd.fillEnabled = false;
    cmd.fibShowBg = false;
    hasAnyChange = true;
  } else if (/\b(tampilkan|aktifkan|pakai|nyalakan|on)\s+(?:background|bg|fill|isi|arsiran)\b/.test(lower)) {
    cmd.fillEnabled = true;
    cmd.fibShowBg = true;
    hasAnyChange = true;
  }

  if (/\b(pendek\w*|jangan\s+extend|hapus\s+extend|tanpa\s+extend|batasi|potong)\b/.test(lower)) {
    cmd.extendLeft = false;
    cmd.extendRight = false;
    hasAnyChange = true;
  } else if (/\b(perpanjang|extend)\s+(?:ke\s+)?kanan\b/.test(lower)) {
    cmd.extendRight = true;
    hasAnyChange = true;
  } else if (/\b(perpanjang|extend)\s+(?:ke\s+)?kiri\b/.test(lower)) {
    cmd.extendLeft = true;
    hasAnyChange = true;
  } else if (/\b(perpanjang|extend)\b/.test(lower)) {
    cmd.extendRight = true;
    hasAnyChange = true;
  }

  if (/\b(tanpa|hilangkan|hapus)\s+(?:border|garis\s+tepi|bingkai)\b/.test(lower)) {
    cmd.showBorder = false;
    hasAnyChange = true;
  } else if (/\b(pakai|tampilkan|munculkan|dengan)\s+(?:border|garis\s+tepi|bingkai)\b/.test(lower)) {
    cmd.showBorder = true;
    hasAnyChange = true;
  }

  const opacityPctMatch = lower.match(/\b(?:opacity|transparan\w*)\s*(?:jadi|ke|=)?\s*(\d{1,3})\s*%/);
  if (opacityPctMatch?.[1]) {
    const pct = Math.max(0, Math.min(100, Number(opacityPctMatch[1])));
    cmd.fillOpacity = pct / 100;
    hasAnyChange = true;
  }

  const shiftBarMatch = lower.match(/\bgeser\b[^,\d]{0,20}\b(kanan|kiri)\s+(\d{1,3})\s*(?:bar|candle)?\b/);
  if (shiftBarMatch?.[1] && shiftBarMatch?.[2]) {
    const mag = Math.max(1, Math.min(200, Number(shiftBarMatch[2])));
    cmd.shiftBars = shiftBarMatch[1] === 'kiri' ? -mag : mag;
    hasAnyChange = true;
  }

  if (/\b(balik\s+(?:arah\s+)?fib\w*|reverse\s+fib\w*)\b/.test(lower)) {
    cmd.fibReverse = true;
    hasAnyChange = true;
  }

  const labelMatch = userMessage.match(
    /\b(?:label|teks|nama|tulisan)\s+(?:nya\s+)?(?:jadi|menjadi|ke|=)\s*["“']?([^"”',.\n]{1,30})["”']?/i
  );
  if (labelMatch?.[1]?.trim()) {
    cmd.label = labelMatch[1].trim();
    cmd.showLabel = true;
    hasAnyChange = true;
  }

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

  if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:sinar\s+horizontal|horizontal\s+ray)\b/.test(lower)) {
    cmd.newTool = 'horizontal_ray';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:panah|arrow)\b/.test(lower)) {
    cmd.newTool = 'arrow';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:garis\s+info|info\s+line)\b/.test(lower)) {
    cmd.newTool = 'info_line';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:garis\s+tren|trendline)\b/.test(lower)) {
    cmd.newTool = 'trendline';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:sinar|ray)\b/.test(lower)) {
    cmd.newTool = 'ray';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:persegi|kotak|rectangle)\b/.test(lower)) {
    cmd.newTool = 'rectangle';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:lingkaran|circle)\b/.test(lower)) {
    cmd.newTool = 'circle';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:elips|ellipse)\b/.test(lower)) {
    cmd.newTool = 'ellipse';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:segitiga|triangle)\b/.test(lower)) {
    cmd.newTool = 'triangle';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:polyline|jalur|path)\b/.test(lower)) {
    cmd.newTool = 'polyline';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:catatan|note)\b/.test(lower)) {
    cmd.newTool = 'note';
    hasAnyChange = true;
  } else if (/\b(?:jadi|menjadi|ubah\s+ke|ganti\s+ke)\s+(?:teks|text)\b/.test(lower)) {
    cmd.newTool = 'text';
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

  if (rawTarget) {
    const idIdx = strokes.findIndex((s) => s.id.toLowerCase() === rawTarget);
    if (idIdx >= 0) return [idIdx];
  }

  if (rawTarget === 'selected' && selectedStrokeId) {
    const selIdx = strokes.findIndex((s) => s.id === selectedStrokeId);
    if (selIdx >= 0) return [selIdx];
  }

  if (rawTarget === 'last') {
    return [strokes.length - 1];
  }

  if (
    rawTarget === 'position' ||
    rawTarget === 'rr' ||
    rawTarget === 'box_rr' ||
    rawTarget === 'rr_box' ||
    rawTarget === 'risk_reward'
  ) {
    const posIndices = strokes
      .map((s, i) => (s.toolId === 'long_position' || s.toolId === 'short_position' ? i : -1))
      .filter((i) => i >= 0);
    if (posIndices.length > 0) return posIndices;
  }

  if (rawTarget === 'table' || rawTarget === 'tabel') {
    const tblIndices = strokes
      .map((s, i) => (s.toolId === 'table' ? i : -1))
      .filter((i) => i >= 0);
    if (tblIndices.length > 0) return tblIndices;
  }

  const matchAllOfType = rawTarget.startsWith('all_');
  const normalizedRawTarget = matchAllOfType ? rawTarget.slice(4) : rawTarget;

  if (normalizedRawTarget && normalizedRawTarget !== 'selected' && !matchAllOfType) {
    const labelMatches = strokes
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => (s.labelText || '').toLowerCase().includes(normalizedRawTarget))
      .map(({ i }) => i);
    if (labelMatches.length > 0) return labelMatches;
  }

  const toolMatchId = normalizeToolAlias(normalizedRawTarget) || cmd.tool;
  if (toolMatchId) {
    const toolMatches = strokes
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => {
        if (s.toolId === toolMatchId) return true;
        if (toolMatchId === 'horizontal' && (s.toolId === 'horizontal_ray' || (s.toolId === 'trendline' && s.aiManuallyBounded))) return true;
        if (toolMatchId === 'trendline' && (s.toolId === 'info_line' || s.toolId === 'horizontal_ray')) return true;
        if (toolMatchId === 'polyline' && s.toolId === 'path') return true;
        if (toolMatchId === 'text' && (s.toolId === 'anchored_text' || s.toolId === 'callout' || s.toolId === 'note')) return true;
        if (toolMatchId === 'rectangle' && s.type === 'box' && s.toolId !== 'long_position' && s.toolId !== 'short_position') return true;
        return false;
      })
      .map(({ i }) => i);
    if (toolMatches.length > 0) {
      return matchAllOfType ? toolMatches : [toolMatches[toolMatches.length - 1]];
    }
  }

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
  isDark: boolean,
  candleTheme?: AiCandleThemePalette
): PenStroke {
  const next: PenStroke = {
    ...original,
    points: original.points.map((pt) => ({ ...pt })),
    ...(original.fibConfig ? { fibConfig: { ...original.fibConfig } } : {}),
    ...(original.positionConfig ? { positionConfig: { ...original.positionConfig } } : {}),
    ...(original.sandboxShapes
      ? {
          sandboxShapes: original.sandboxShapes.map((sh) => ({
            ...sh,
            points: sh.points.map((p) => ({ ...p })),
          })),
        }
      : {}),
  };

  if (cmd.tone && !cmd.color) {
    next.color = getToneColor(cmd.tone, isDark, candleTheme);
    if (!cmd.fillColor && (next.type === 'box' || next.toolId === 'rectangle')) {
      next.fillColor = getToneFillColor(cmd.tone, isDark, candleTheme);
    }
  }
  if (cmd.color) {
    next.color = cmd.color;
    if (next.sandboxShapes) {
      next.sandboxShapes.forEach((sh) => {
        sh.color = cmd.color;
      });
    }
  }
  if (cmd.fillColor) {
    next.fillColor = cmd.fillColor;
    if (next.sandboxShapes) {
      next.sandboxShapes.forEach((sh) => {
        sh.fillColor = cmd.fillColor;
      });
    }
  }
  if (typeof cmd.fillOpacity === 'number') {
    next.fillOpacity = Math.max(0, Math.min(1, cmd.fillOpacity));
  }
  if (typeof cmd.fillEnabled === 'boolean') next.fillEnabled = cmd.fillEnabled;
  if (typeof cmd.showBorder === 'boolean') {
    next.showBorder = cmd.showBorder;
    if (next.sandboxShapes) {
      next.sandboxShapes.forEach((sh) => {
        if (SANDBOX_FILLED_KIND_SET.has(sh.kind)) {
          sh.showBorder = cmd.showBorder;
        }
      });
    }
  }
  if (typeof cmd.showLabel === 'boolean') next.showLabel = cmd.showLabel;
  if (typeof cmd.showPriceLabels === 'boolean') next.showPriceLabels = cmd.showPriceLabels;
  if (cmd.label !== undefined) {
    next.labelText = cmd.label;
    next.showLabel = cmd.label.length > 0;
  }
  if (cmd.style) {
    next.lineStyle = cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID';
    if (next.sandboxShapes) {
      next.sandboxShapes.forEach((sh) => {
        sh.style = next.lineStyle;
      });
    }
  }
  if (typeof cmd.width === 'number') {
    next.width = Math.max(0.5, Math.min(8, cmd.width));
    if (next.sandboxShapes) {
      next.sandboxShapes.forEach((sh) => {
        sh.width = next.width;
      });
    }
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

  if (cmd.newTool) {
    const newMeta = APP_TOOL_BY_ID.get(cmd.newTool);
    if (newMeta) {
      next.toolId = newMeta.id;
      next.type = newMeta.baseType;
    } else {
      next.toolId = cmd.newTool;
    }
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
    } else if (cmd.newTool === 'trendline' || cmd.newTool === 'info_line') {
      next.type = 'line';
      next.extendLeft = false;
      next.extendRight = false;
      next.arrowHead = false;
      next.rightArrow = false;
      next.aiManuallyBounded = true;
    } else if (cmd.newTool === 'extended_line') {
      next.type = 'line';
      next.extendLeft = true;
      next.extendRight = true;
    } else if (cmd.newTool === 'rectangle' || cmd.newTool === 'circle' || cmd.newTool === 'ellipse' || cmd.newTool === 'triangle') {
      next.type = 'box';
      next.fillEnabled = cmd.fillEnabled !== false;
      next.extendLeft = false;
      next.extendRight = false;
    } else if (cmd.newTool === 'polyline' || cmd.newTool === 'path') {
      next.type = 'free';
      next.extendLeft = false;
      next.extendRight = false;
    }
  }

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
    const basePos = next.positionConfig
      ? {
          ...next.positionConfig,
          statsItems: { ...next.positionConfig.statsItems },
        }
      : buildDefaultAiPositionConfig(isDark, candleTheme);
    const hasPosPatch =
      cmd.showLabel !== undefined ||
      cmd.fontSize !== undefined ||
      cmd.fillOpacity !== undefined ||
      cmd.posAlwaysShowStats !== undefined ||
      cmd.posCompactStats !== undefined ||
      cmd.posFontSize !== undefined ||
      cmd.posShowPriceOffset !== undefined ||
      cmd.posShowTickOffset !== undefined ||
      cmd.posShowPercent !== undefined ||
      cmd.posShowRr !== undefined ||
      cmd.posShowPnl !== undefined ||
      cmd.posShowQty !== undefined ||
      cmd.posTargetColor !== undefined ||
      cmd.posStopColor !== undefined ||
      cmd.posTargetOpacity !== undefined ||
      cmd.posStopOpacity !== undefined;

    if (hasPosPatch) {
      if (cmd.showLabel === false) {
        basePos.alwaysShowStats = false;
        next.alwaysShowStats = false;
        next.statsMode = 'hidden';
      } else if (cmd.showLabel === true) {
        basePos.alwaysShowStats = cmd.posAlwaysShowStats ?? true;
        next.alwaysShowStats = basePos.alwaysShowStats;
        next.statsMode = basePos.alwaysShowStats ? 'show' : 'hidden';
      }
      if (cmd.posAlwaysShowStats !== undefined) {
        basePos.alwaysShowStats = cmd.posAlwaysShowStats;
        next.alwaysShowStats = cmd.posAlwaysShowStats;
        next.showLabel = cmd.posAlwaysShowStats;
        next.statsMode = cmd.posAlwaysShowStats ? 'show' : 'hidden';
      }
      if (cmd.posCompactStats !== undefined) basePos.compactStats = cmd.posCompactStats;
      if (typeof cmd.posFontSize === 'number') {
        basePos.fontSize = Math.max(7, Math.min(18, cmd.posFontSize));
        next.fontSize = basePos.fontSize;
      } else if (typeof cmd.fontSize === 'number') {
        basePos.fontSize = Math.max(7, Math.min(18, cmd.fontSize));
      }
      if (typeof cmd.fillOpacity === 'number') {
        const op = Math.max(0, Math.min(0.85, cmd.fillOpacity));
        basePos.targetFillOpacity = op;
        basePos.stopFillOpacity = op;
      }
      if (typeof cmd.posTargetOpacity === 'number') {
        basePos.targetFillOpacity = Math.max(0, Math.min(0.85, cmd.posTargetOpacity));
      }
      if (typeof cmd.posStopOpacity === 'number') {
        basePos.stopFillOpacity = Math.max(0, Math.min(0.85, cmd.posStopOpacity));
      }
      if (cmd.posTargetColor) basePos.targetFillColor = cmd.posTargetColor;
      if (cmd.posStopColor) basePos.stopFillColor = cmd.posStopColor;
      if (cmd.posShowPriceOffset !== undefined) {
        basePos.statsItems.tpPriceOffset = cmd.posShowPriceOffset;
        basePos.statsItems.slPriceOffset = cmd.posShowPriceOffset;
      }
      if (cmd.posShowTickOffset !== undefined) {
        basePos.statsItems.tpTickOffset = cmd.posShowTickOffset;
        basePos.statsItems.slTickOffset = cmd.posShowTickOffset;
      }
      if (cmd.posShowPercent !== undefined) {
        basePos.statsItems.tpPercentOffset = cmd.posShowPercent;
        basePos.statsItems.slPercentOffset = cmd.posShowPercent;
      }
      if (cmd.posShowRr !== undefined) basePos.statsItems.riskRewardRatio = cmd.posShowRr;
      if (cmd.posShowPnl !== undefined) {
        basePos.statsItems.tpPl = cmd.posShowPnl;
        basePos.statsItems.slPl = cmd.posShowPnl;
        basePos.statsItems.openClosePl = cmd.posShowPnl;
      }
      if (cmd.posShowQty !== undefined) basePos.statsItems.quantity = cmd.posShowQty;
      next.positionConfig = basePos;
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

  if (typeof cmd.bar1 === 'number' && next.points[0]) {
    next.points[0].time = resolveTimeForOffset(candles, granularity, cmd.bar1);
  } else if (typeof cmd.time1 === 'number' && next.points[0]) {
    next.points[0].time = findNearestCandleTime(candles, cmd.time1, -10, granularity);
  }
  if (next.points.length > 1) {
    const isPatchForwardTool =
      next.toolId === 'rectangle' ||
      next.toolId === 'rotated_rectangle' ||
      next.toolId === 'long_position' ||
      next.toolId === 'short_position' ||
      next.toolId === 'fib_retracement' ||
      next.toolId === 'fib_extension';
    if (typeof cmd.bar2 === 'number') {
      next.points[next.points.length - 1].time = resolveTimeForOffset(candles, granularity, cmd.bar2);
      if (isPatchForwardTool) {
        if (cmd.extendRight === false) {
          next.extendBarsForward = 0;
          next.aiManuallyBounded = true;
        } else {
          next.extendBarsForward = Math.max(AI_DRAWING_FORWARD_BARS, Math.round(cmd.bar2));
          next.aiManuallyBounded = false;
        }
      }
    } else if (typeof cmd.time2 === 'number') {
      const nextT2 = findNearestCandleTime(candles, cmd.time2, 0, granularity);
      next.points[next.points.length - 1].time = nextT2;
      if (isPatchForwardTool) {
        if (cmd.extendRight === false) {
          next.extendBarsForward = 0;
          next.aiManuallyBounded = true;
        } else {
          next.extendBarsForward = Math.max(
            AI_DRAWING_FORWARD_BARS,
            typeof next.extendBarsForward === 'number' && next.extendBarsForward > 0
              ? next.extendBarsForward
              : AI_DRAWING_FORWARD_BARS
          );
          next.aiManuallyBounded = false;
        }
      }
    }
    if (cmd.extendRight === false && isPatchForwardTool) {
      next.extendBarsForward = 0;
      next.aiManuallyBounded = true;
    } else if (cmd.extendRight === true && isPatchForwardTool) {
      next.aiManuallyBounded = false;
      next.extendBarsForward =
        typeof next.extendBarsForward === 'number' && next.extendBarsForward > 0
          ? next.extendBarsForward
          : AI_DRAWING_FORWARD_BARS;
    }
  }

  // Convert shortened horizontal / horizontal_ray into bounded 2-point trendline cleanly
  if (
    (next.toolId === 'horizontal' || next.toolId === 'horizontal_ray') &&
    cmd.extendRight === false &&
    next.points.length >= 1
  ) {
    const p0Val = typeof next.points[0].price === 'number' ? next.points[0].price : referencePrice;
    const t0Val = typeof next.points[0].time === 'number' ? next.points[0].time : resolveTimeForOffset(candles, granularity, -14);
    const t1Val =
      typeof cmd.bar2 === 'number'
        ? resolveTimeForOffset(candles, granularity, cmd.bar2)
        : typeof cmd.time2 === 'number'
          ? findNearestCandleTime(candles, cmd.time2, 0, granularity)
          : t0Val + Math.max(60, granularity) * 8;
    next.toolId = 'trendline';
    next.type = 'line';
    next.extendLeft = false;
    next.extendRight = false;
    next.aiManuallyBounded = true;
    next.points = [makePoint(t0Val, p0Val), makePoint(t1Val > t0Val ? t1Val : t0Val + Math.max(60, granularity) * 6, p0Val)];
  }

  // Relative coordinate shifting ("geser kanan/kiri X bar", "shiftPrice")
  if (typeof cmd.shiftBars === 'number' && Number.isFinite(cmd.shiftBars) && cmd.shiftBars !== 0) {
    const deltaSec = Math.round(cmd.shiftBars) * Math.max(60, granularity || 300);
    next.points.forEach((pt) => {
      if (typeof pt.time === 'number' && pt.time > 0) {
        pt.time = pt.time + deltaSec;
      }
    });
  }
  if (typeof cmd.shiftPrice === 'number' && Number.isFinite(cmd.shiftPrice) && cmd.shiftPrice !== 0) {
    next.points.forEach((pt) => {
      if (typeof pt.price === 'number' && Number.isFinite(pt.price)) {
        pt.price = pt.price + cmd.shiftPrice!;
      }
    });
    if (typeof next.tpPrice === 'number') next.tpPrice += cmd.shiftPrice;
    if (typeof next.slPrice === 'number') next.slPrice += cmd.shiftPrice;
  }

  if (next.toolId === 'fib_retracement' || next.type === 'fib') {
    const baseFib = next.fibConfig || { ...DEFAULT_ENGINE_FIB_CONFIG };
    next.fibConfig = {
      ...baseFib,
      ...(cmd.fibShowBg !== undefined ? { showBackground: cmd.fibShowBg } : {}),
      ...(cmd.fibShowPrices !== undefined ? { showPrices: cmd.fibShowPrices } : {}),
      ...(cmd.fibShowLevels !== undefined ? { showLevels: cmd.fibShowLevels } : {}),
      ...(cmd.fibReverse !== undefined ? { reverse: cmd.fibReverse } : {}),
      ...(cmd.fibOneColor ? { useOneColor: true, oneColor: cmd.fibOneColor } : {}),
      ...(cmd.style ? { lineStyle: cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID' } : {}),
      ...(typeof cmd.width === 'number' ? { lineWidth: Math.max(0.5, Math.min(6, cmd.width)) } : {}),
    };
  }

  if (next.toolId === 'table' || cmd.position) {
    if (cmd.position && next.points[0]) {
      const anchor = resolveCornerAnchor(cmd.position, candles, granularity, referencePrice);
      next.points[0].time = anchor.time;
      next.points[0].price = anchor.price;
    }
    if (next.toolId === 'table') {
      const baseAnn = normalizeAnnotationConfig(next.annotationConfig, 'table');
      next.annotationConfig = {
        ...baseAnn,
        ...(typeof cmd.rows === 'number' && cmd.rows >= 1 ? { tableRows: Math.min(8, Math.round(cmd.rows)) } : {}),
        ...(typeof cmd.cols === 'number' && cmd.cols >= 1 ? { tableCols: Math.min(6, Math.round(cmd.cols)) } : {}),
        ...(Array.isArray(cmd.cells) ? { tableCells: cmd.cells.slice(0, 48) } : {}),
        ...(cmd.tableAlign ? { tableAlign: cmd.tableAlign } : {}),
        ...(cmd.tableBgColor ? { textBgColor: cmd.tableBgColor } : {}),
        ...(typeof cmd.tableBgOpacity === 'number' ? { textBgOpacity: Math.max(0.25, Math.min(1, cmd.tableBgOpacity)) } : {}),
        ...(cmd.tableBorderColor ? { textBorderColor: cmd.tableBorderColor } : {}),
      };
    }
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
  candleTheme?: AiCandleThemePalette;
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
    candleTheme,
  } = params;

  const effectivePalette = candleTheme || resolveAiCandleThemePalette(null, isDarkTheme);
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
          effectivePalette.isDark,
          effectivePalette
        );
        nextStrokes[idx] = patched;
        if (!modifiedIds.includes(patched.id)) modifiedIds.push(patched.id);
        summaryLabels.push(`Ubah ${patched.labelText || patched.toolId || 'gambar'}`);
      }
      continue;
    }

    if (cmd.tool === SANDBOX_TOOL_ID && Array.isArray(cmd.shapes) && cmd.shapes.length > 0) {
      const expanded = expandSandboxCommandToOfficialStrokes(
        cmd,
        symbolId,
        nextStrokes.length,
        candles,
        granularity,
        referencePrice,
        effectivePalette.isDark,
        effectivePalette
      );
      const stamp = Date.now().toString(36).slice(-4);
      expanded.forEach((created, expIdx) => {
        const finalStroke = { ...created, id: `${created.id}_${stamp}_${expIdx}` };
        nextStrokes.push(finalStroke);
        addedIds.push(finalStroke.id);
        summaryLabels.push(finalStroke.labelText || finalStroke.toolId || 'Gambar');
      });
      continue;
    }

    if (cmd.tool) {
      const created = convertCommandToPenStroke(
        cmd,
        symbolId,
        nextStrokes.length,
        candles,
        granularity,
        referencePrice,
        effectivePalette.isDark,
        effectivePalette
      );
      if (created) {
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
    summaryLabels: summaryLabels.slice(0, 24),
    changed: modifiedIds.length > 0 || addedIds.length > 0 || deletedCount > 0,
  };
}

export interface AiTimeframeStep {
  granularity: number;
  commands: RawAiChartDrawingCommand[];
  isExplicitSwitch: boolean;
}

const VALID_TIMEFRAME_SECONDS = new Set<number>([
  60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800,
]);

const GRANULARITY_SHORT_LABEL_MAP = new Map<number, string>([
  [60, '1m'],
  [180, '3m'],
  [300, '5m'],
  [900, '15m'],
  [1800, '30m'],
  [3600, '1h'],
  [14400, '4h'],
  [86400, '1d'],
  [604800, '1w'],
]);

/** Maps numeric seconds or human timeframe strings to an official MasterFX chart granularity (or null if unsupported). */
export function parseAiTimeframeToGranularity(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.round(raw);
    if (VALID_TIMEFRAME_SECONDS.has(n)) return n;
    // Accept common TradingView minute integers (60 -> 1h, 240 -> 4h) only via string or exact match above
    if (n === 240) return 14400;
    if (n === 1440) return 86400;
    if (n === 10080) return 604800;
    return null;
  }

  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;

  // Numeric string handling (seconds or common TV minute aliases)
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (VALID_TIMEFRAME_SECONDS.has(n)) return n;
    if (n === 1) return 60;
    if (n === 3) return 180;
    if (n === 5) return 300;
    if (n === 15) return 900;
    if (n === 30) return 1800;
    if (n === 240) return 14400;
    if (n === 1440) return 86400;
    if (n === 10080) return 604800;
    return null;
  }

  const compact = s.replace(/\s+/g, '');

  if (
    compact === '1m' || compact === 'm1' || compact === '1min' ||
    s === '1 menit' || s === '1 minute' || s === '1 minutes'
  ) return 60;

  if (
    compact === '3m' || compact === 'm3' || compact === '3min' ||
    s === '3 menit' || s === '3 minute' || s === '3 minutes'
  ) return 180;

  if (
    compact === '5m' || compact === 'm5' || compact === '5min' ||
    s === '5 menit' || s === '5 minute' || s === '5 minutes'
  ) return 300;

  if (
    compact === '15m' || compact === 'm15' || compact === '15min' ||
    s === '15 menit' || s === '15 minute' || s === '15 minutes'
  ) return 900;

  if (
    compact === '30m' || compact === 'm30' || compact === '30min' ||
    s === '30 menit' || s === '30 minute' || s === '30 minutes'
  ) return 1800;

  if (
    compact === '1h' || compact === 'h1' || compact === '1j' || compact === 'j1' ||
    compact === '1hr' || compact === '1hour' || compact === '60m' || compact === 'm60' ||
    s === '1 jam' || s === '1 hour' || s === '1 hours' || s === '60 menit' || s === 'hourly'
  ) return 3600;

  if (
    compact === '4h' || compact === 'h4' || compact === '4j' || compact === 'j4' ||
    compact === '4hr' || compact === '4hour' || compact === '240m' || compact === 'm240' ||
    s === '4 jam' || s === '4 hour' || s === '4 hours' || s === '240 menit'
  ) return 14400;

  if (
    compact === '1d' || compact === 'd1' || compact === 'd' ||
    compact === 'daily' || compact === 'day' || compact === '1day' ||
    s === '1 hari' || s === 'harian' || s === 'daily'
  ) return 86400;

  if (
    compact === '1w' || compact === 'w1' || compact === 'w' ||
    compact === 'weekly' || compact === 'week' || compact === '1week' ||
    s === '1 minggu' || s === 'mingguan' || s === 'weekly'
  ) return 604800;

  return null;
}

/** Returns the lowercase MasterFX TimeframeModal button label ('1m'..'1w') for a granularity in seconds. */
export function formatGranularityShortLabel(granularity: number): string {
  const exact = GRANULARITY_SHORT_LABEL_MAP.get(Math.round(granularity));
  if (exact) return exact;
  let bestLabel = '15m';
  let bestDiff = Infinity;
  for (const [sec, label] of GRANULARITY_SHORT_LABEL_MAP.entries()) {
    const diff = Math.abs(sec - granularity);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestLabel = label;
    }
  }
  return bestLabel;
}

/** Detects explicit direct user requests like "ganti timeframe ke 15 menit" or "pindah ke H4". */
export function parseDirectTimeframeSwitchFromUserMessage(userMessage: string): number | null {
  const raw = String(userMessage || '').trim();
  if (!raw || raw.length > 96) return null;
  if (/\b(analisa|analisis|mapping|petakan|gambar|gambarkan|draw|setup|sinyal|signal|berita|news|riset|research|lalu|kemudian|dan|then|and)\b/i.test(raw)) {
    return null;
  }

  const m = raw.match(
    /^(?:tolong\s+|coba\s+|silakan\s+)?(?:ganti|ubah|pindah|pindahkan|buka|tampilkan|set|switch|change|open|go)\s*(?:ke\s+|to\s+)?(?:(?:timeframe|time\s*frame|tf|chart|grafik)\s+)?(?:ke\s+|to\s+)?(1\s*(?:menit|minute|minutes|min|m|jam|hour|hours|hr|h|j|hari|day|d|minggu|week|w)|3\s*(?:menit|minute|minutes|min|m)|5\s*(?:menit|minute|minutes|min|m)|15\s*(?:menit|minute|minutes|min|m)|30\s*(?:menit|minute|minutes|min|m)|60\s*(?:menit|min|m)|240\s*(?:menit|min|m)|4\s*(?:jam|hour|hours|hr|h|j)|(?:m(?:1|3|5|15|30|60|240)|h(?:1|4)|j(?:1|4)|d1|w1|daily|weekly|harian|mingguan|d|w))(?:\s*(?:ya|dong|nih|sekarang|pls|please|chart|timeframe|tf))?[!.,?\s]*$/i
  );
  if (!m || !m[1]) return null;
  return parseAiTimeframeToGranularity(m[1]);
}

/** Splits an ordered list of AI chart drawing commands into sequential per-timeframe steps, merging consecutive same-TF commands. */
export function splitCommandsByTimeframe(
  commands: RawAiChartDrawingCommand[],
  currentGranularity: number
): AiTimeframeStep[] {
  const safeDefaultTf = parseAiTimeframeToGranularity(currentGranularity) ?? 900;
  const steps: AiTimeframeStep[] = [];
  let activeTf = safeDefaultTf;

  const pushOrGetStep = (granularity: number, isExplicitSwitch: boolean): AiTimeframeStep => {
    const last = steps[steps.length - 1];
    if (last && last.granularity === granularity) {
      if (isExplicitSwitch) last.isExplicitSwitch = true;
      return last;
    }
    const created: AiTimeframeStep = { granularity, commands: [], isExplicitSwitch };
    steps.push(created);
    return created;
  };

  for (const cmd of commands) {
    if (!cmd) continue;
    const cmdTf = cmd.timeframe !== undefined ? parseAiTimeframeToGranularity(cmd.timeframe) : null;

    if (cmd.action === 'set_timeframe') {
      if (cmdTf !== null) {
        activeTf = cmdTf;
        pushOrGetStep(activeTf, true);
      }
      continue;
    }

    if (cmdTf !== null && cmdTf !== activeTf) {
      activeTf = cmdTf;
      const step = pushOrGetStep(activeTf, true);
      step.commands.push(cmd);
      continue;
    }

    const step = pushOrGetStep(activeTf, false);
    step.commands.push(cmd);
  }

  return steps;
}

/** Returns true when AI commands include an explicit set_timeframe action or target a timeframe different from currentGranularity. */
export function hasAiTimeframeSwitchCommands(
  commands: RawAiChartDrawingCommand[] | undefined,
  currentGranularity: number
): boolean {
  if (!Array.isArray(commands) || commands.length === 0) return false;
  const safeCurrent = parseAiTimeframeToGranularity(currentGranularity) ?? currentGranularity;
  for (const cmd of commands) {
    if (!cmd) continue;
    if (cmd.action === 'set_timeframe') return true;
    if (cmd.timeframe !== undefined) {
      const target = parseAiTimeframeToGranularity(cmd.timeframe);
      if (target !== null && target !== safeCurrent) return true;
    }
  }
  return false;
}

