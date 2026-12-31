import type { Candle } from '../types';
import type { PenStroke } from '../components/MasterFxChart';
import {
  DRAWING_TOOLS_LIST,
  type PenBaseDrawType,
} from '../components/DrawingToolsBottomModal';
import {
  DEFAULT_ENGINE_FIB_CONFIG,
  DEFAULT_STATS_ITEMS_OFF,
  normalizeAnnotationConfig,
  type PositionToolConfig,
} from './drawingToolsEngine';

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

export type AiDrawingAction = 'add' | 'modify' | 'delete' | 'clear_all';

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
}

export interface BuildAiChartDrawingsParams {
  symbolId: string;
  granularity: number;
  referencePrice: number;
  rawCommands?: RawAiChartDrawingCommand[];
  candles: Candle[];
  isDarkTheme?: boolean;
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
const CHART_DRAW_UNCLOSED_REGEX = /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\b[\s\S]*$/i;
const CHART_DRAW_MANGLED_REGEX =
  /(?:^|\n)[ \t]*(?:chart[-_ ]?draw|mfx[-_ ]?draw|-draw|•\s*draw)[ \t]*\n+\s*(\[[\s\S]*\])\s*$/i;
const CHART_DRAW_RAW_TRAILING_REGEX =
  /(?:^|\n)[ \t]*(\[\s*\{[\s\S]*"(?:tool|toolId|action|shapes)"\s*:[\s\S]*\}\s*\])\s*$/i;
const CHART_DRAW_JSON_FENCE_REGEX =
  /```json\s*([\[{][\s\S]*?"(?:tool|toolId|action|shapes|drawings|commands)"\s*:[\s\S]*[\]}])\s*```/gi;

const APP_TOOL_BY_ID = new Map<string, { id: string; label: string; baseType: PenBaseDrawType }>(
  DRAWING_TOOLS_LIST.map((t) => [t.id, { id: t.id, label: t.label, baseType: t.baseType }])
);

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
      return isDark ? '#f97316' : '#ea580c';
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
      return isDark ? '#f97316' : '#ea580c';
  }
}

/**
 * Concise, intent-first prompt instruction empowering the AI to choose ANY tool from
 * the app's drawing menu or build custom declarative diagrams inside `ai_sandbox`.
 * Zero built-in/preset setups exist in the app — only what the AI emits is drawn.
 */
export function buildAiChartDrawPromptInstruction(hasExistingDrawings: boolean = false): string {
  const editHint = hasExistingDrawings
    ? [
        `- EDIT & RAPIKAN GAMBAR YANG ADA: Lihat daftar "Gambar Aktif di Chart" dan "Diagnosa Kekurangan Gambar Saat Ini". Pertahankan gambar lama yang sudah valid; jika trader meminta mengedit, memperbaiki kekurangan, merapikan, menghapus, mengecilkan/menyembunyikan label, atau mengubah box RR/tabel/fib/zona, WAJIB pakai "action":"modify" atau "action":"delete" dengan "target":"<id|label|position|table|fib_retracement|rectangle|horizontal|selected|last|all>".`,
        `  Contoh edit box RR agar hanya tampil box tanpa label: {"action":"modify","target":"position","showLabel":false,"posAlwaysShowStats":false}`,
        `  Contoh kecilkan label box RR & tampilkan rasio saja: {"action":"modify","target":"position","posAlwaysShowStats":true,"posCompactStats":true,"posFontSize":8,"posShowPriceOffset":false,"posShowTickOffset":false,"posShowRr":true}`,
        `  Contoh geser tabel ke ruang kosong: {"action":"modify","target":"table","position":"top-left","fontSize":8.5}`,
        `- KONTINUITAS GAMBAR: JANGAN menghapus atau menggambar ulang seluruh chart jika trader hanya minta koreksi kecil/tambahan. Gunakan "action":"modify" untuk memperbaiki objek yang kurang rapi, dan hanya gunakan "delete"/"clear_all" jika memang diminta trader.`,
      ].join('\n')
    : '';
  return [
    `ALAT GAMBAR CHART (100% memakai SEMUA alat resmi menu "Alat Gambar" aplikasi — TANPA BATASAN JUMLAH):`,
    `- Pahami maksud trader & tata letak chart terlebih dahulu. JANGAN menggambar jika trader hanya menyapa, tanya menu/setting, berita, atau tidak butuh visual di chart.`,
    `- Jika trader meminta mapping/gambar/tandai/setup/pola/analisis chart (mis. "mapping lengkap", "multi-timeframe", "ICT/SMC", "IFVG", "OB", "BOS", "CHoCH", "FVG", "liquidity", "setup buy/sell", "RR", "trendline", "channel", "harmonic", "elliott", "fibo", "gann", "volume profile", dll.), keluarkan TEPAT 1 blok JSON di akhir jawaban: \`\`\`chart-draw [...]\`\`\`.`,
    `- TANPA BATASAN JUMLAH OBJEK: Bebas menggunakan sebanyak mungkin alat yang relevan (zona, garis, kotak, box R:R, multi-timeframe, trendline, channel, Fib, Gann, Harmonic/Elliott, panah proyeksi, anotasi, tabel), NAMUN WAJIB menjaga keterbacaan visual seperti analis institusional (jangan menumpuk label, jangan menutup candle live!).`,
    `- PILIH ALAT YANG PALING TEPAT dari 6 kategori resmi menu Alat Gambar:`,
    `  1) Tren (17): trendline, ray, info_line, extended_line, trend_angle, horizontal, horizontal_ray, vertical, cross_line, parallel_channel (3 pts), regression_trend, flat_top_bottom (3 pts), disjoint_channel (3 pts), pitchfork (3 pts), schiff_pitchfork (3 pts), modified_schiff_pitchfork (3 pts), inside_pitchfork (3 pts)`,
    `  2) Gann & Fibonacci (15): fib_retracement, fib_extension (3 pts), fib_channel (3 pts), fib_timezone, fib_speed_fan, fib_trend_time (3 pts), fib_circles, fib_spiral, fib_arcs, fib_wedge (3 pts), pitchfan (3 pts), gann_box, gann_square_fixed, gann_square, gann_fan`,
    `  3) Motif (14): xabcd (5 pts: X,A,B,C,D), cypher (5 pts), head_shoulders (7 pts), abcd (4 pts), triangle_pattern (4 pts), three_drives (7 pts), elliott_impulse (6 pts: 0..5), elliott_correction (4 pts: 0,A,B,C), elliott_triangle (6 pts), elliott_double_combo (4 pts), elliott_triple_combo (6 pts), cyclic_lines, time_cycles, sine_line`,
    `  4) Proyeksi & Pengukuran (12): long_position (entry,tp,sl), short_position (entry,tp,sl), forecast, bars_pattern, ghost_feed, projection (3 pts), anchored_vwap, fixed_range_vp, anchored_vp, price_range, date_range, date_price_range`,
    `  5) Geometris & Bebas (16): brush, highlighter, arrow_marker, arrow, arrow_up, arrow_down, rectangle, rotated_rectangle (3 pts), path, circle, ellipse, polyline, triangle (3 pts), arc (3 pts), curve, double_curve (3 pts)`,
    `  6) Anotasi (11): text, anchored_text, note, price_note, pin, table (pakai "rows","cols","cells":[...],"position":"top-left"|"bottom-left"|"top-right"|"bottom-right"), callout, comment, price_label, signpost, flag`,
    `- ATURAN TATA LETAK RAPI & ANTI-TUMPUK (WAJIB):`,
    `  * ANTI-HALUSINASI IFVG/FVG/OB: HANYA gambar IFVG, FVG, OB, BOS, CHoCH, EQH/EQL yang BENAR-BENAR ada pada data terverifikasi Full-History/MTF/Indikator! JIKA IFVG kosong atau bertanda HIST-LUAR-LAYAR, JANGAN gambar zona IFVG fiktif. Untuk level dari TF lain, wajib tulis prefix TF (mis. "H4 Bear OB", "H1 Bear FVG").`,
    `  * TABEL SINYAL PROFESIONAL: Taruh di ruang kosong ("position":"top-left"|"bottom-left"), JANGAN taruh di tengah candle atau di atas box R:R. WAJIB isi "rows","cols","cells" dengan baris 0 sebagai HEADER pendek, tiap sel terpisah rapi (DILARANG menggabungkan label & nilai pakai koma dalam 1 sel!), dan TANPA baris/sel kosong. Warna teks otomatis mengikuti tema candle (hijau bull, merah bear, netral label)! Contoh: {"tool":"table","position":"bottom-left","rows":4,"cols":3,"cells":["TF / Info","Arah / Nilai","Status","H1-D1 Bias","Bearish","Kuat","M15 Bias","CHoCH Bull","Counter","Entry Area","3546-3552","Demand"]}.`,
    `  * ANTI-TABRAKAN LABEL & HARGA: Jauhkan label BSL/SSL dari sisi kanan sumbu harga aktif (pakai "hAlign":"left" atau teks singkat seperti "BSL 3579.58"). Jangan taruh teks "Bull FVG" di atas area box R:R — taruh "hAlign":"left" di tepi kiri gap. Letakkan label OB di tepi zona bawah/atas agar tidak tertimpa sumbu wick candle.`,
    `  * BOX R:R (long_position/short_position): Jika area harga padat atau terdapat >1 setup, set "posAlwaysShowStats":false (tampil box saja) atau "posFontSize":8,"posCompactStats":true,"posShowPriceOffset":false,"posShowTickOffset":false,"posShowRr":true agar rapi & tidak menutupi candle. Beri "bar1"/"bar2" berbeda jika lebih dari 1 box R:R agar tidak bertumpuk persis.`,
    `  * HIERARKI LABEL: Label singkat padat (maks 2-4 kata, mis. "H4 Supply", "M15 BOS", "M15 FVG"). Gunakan "fontSize":8-9.5.`,
    `  * ANCHOR CANDLE ASAL AKURAT: Setiap OB/FVG/IFVG/Supply/Demand/BOS/CHoCH/Fib/Channel/Trendline WAJIB memakai "time1" (unix detik asli dari data Full-History/MTF/Indikator) dan/atau "bar1" (-N tepat pada candle asal terjadinya). Zona rectangle aktif otomatis maju +${AI_DRAWING_FORWARD_BARS} bar index ke depan seperti indikator lain.`,
    `  * GAYA VISUAL: Semua garis/trendline/ray/fib/panah WAJIB tipis "width":1. Semua box/zona/rectangle/circle/ellipse/triangle WAJIB "showBorder":false dengan fill transparan halus ("fillOpacity":0.10-0.16). Warna harmonis: "tone":"bull" (hijau/teal), "tone":"bear" (merah/rose), "tone":"gold" (emas HTF/likuiditas), "tone":"violet" (ungu Fib/Harmonic/FVG khusus), "tone":"neutral" (oranye struktur/BOS/info).`,
    `- Pastikan setiap gambar cocok 100% dengan analisa & angka harga pada jawabanmu.`,
    `- ATURAN SANDBOX GAMBAR ("ai_sandbox") — WAJIB DIPATUHI: Jika perintah pengguna TIDAK tersedia di ke-85 alat gambar resmi di atas (misalnya objek nyata, arsitektur seperti rumah joglo, pemandangan dunia/alam, gunung, pohon, matahari, hewan, karakter, logo, ilustrasi bebas, atau lukisan kuas detail), DILARANG menolak atau mengalihkan ke analisa harga! WAJIB buat kode deklaratif di sandbox memakai "tool":"ai_sandbox" dengan array "shapes":[...] langsung di dalam blok \`\`\`chart-draw [...]\`\`\`.`,
    `  Skema primitif "shapes" pada "ai_sandbox" (gambar berurutan dari layer belakang ke depan):`,
    `  * kind: "rect" | "zone" | "polygon" | "polyline" | "circle" | "ellipse" | "line" | "ray" | "arrow" | "level" | "text" | "badge" | "callout"`,
    `  * Koordinat: pakai "bar1","bar2","price1","price2" untuk rect/zone/line/ray/arrow/circle/ellipse (circle: bar1/price1=pusat, bar2/price2=tepi radius); pakai "pts":[{"bar":-40,"price":3500},...] untuk polygon/polyline ("smooth":true untuk kurva kuas halus); pakai "bar","price" untuk text/badge/callout.`,
    `  * Gaya: "color":"#hex", "fillColor":"#hex", "fillOpacity":0.05..1.0, "showBorder":true|false, "width":1..8 (tebal kuas/garis), "style":"solid"|"dashed"|"dotted", "radius":0..20, "extendRight":false (WAJIB false untuk rect/zone ilustrasi non-trading agar tidak tertarik ke kanan!), "label"/"sublabel" (opsional).`,
    `  * Contoh singkat: \`\`\`chart-draw [{"tool":"ai_sandbox","label":"Ilustrasi Custom","extendRight":false,"shapes":[{"kind":"rect","bar1":-50,"bar2":0,"price1":3590,"price2":3560,"fillColor":"#bae6fd","fillOpacity":0.55,"showBorder":false,"extendRight":false},{"kind":"polygon","pts":[{"bar":-38,"price":3570},{"bar":-28,"price":3584},{"bar":-18,"price":3570}],"fillColor":"#8b5a2b","fillOpacity":0.95,"color":"#451a03","width":2,"showBorder":true},{"kind":"polyline","smooth":true,"width":3,"color":"#15803d","pts":[{"bar":-50,"price":3564},{"bar":-35,"price":3567},{"bar":-20,"price":3563},{"bar":-5,"price":3566}]}]}]\`\`\``,
    editHint,
  ]
    .filter(Boolean)
    .join('\n');
}

/** True when user explicitly asks AI to draw/mark/map/illustrate on the chart. */
export function isExplicitChartDrawRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  return /\b(gambar\w*|tandai|tanda\s+di\s+chart|plot|lukis\w*|coret\w*|sketsa|draw|chart\s*draw|mapping|petakan|tarik\s+garis|pasang\s+garis|bikin\s+garis|tampilkan\s+di\s+chart|tunjuk\w*\s+di\s+chart|area\s+di\s+chart|zona\s+di\s+chart|visualisasi\w*|ilustrasi\w*)\b/i.test(
    userMessage
  );
}

/**
 * True when user asks to draw a custom/non-trading object, scene, illustration, or brush artwork
 * (or explicitly asks for sandbox code) that isn't covered by the 85 built-in trading drawing tools.
 */
export function isCustomSandboxDrawRequest(userMessage: string): boolean {
  if (!userMessage || typeof userMessage !== 'string') return false;
  const text = userMessage.trim();
  if (!text) return false;

  const isDrawVerb =
    isExplicitChartDrawRequest(text) ||
    /\b(buat\w*|bikin\w*|design|desain|render|kode\w*)\b/i.test(text);
  const mentionsSandboxExplicit =
    /\b(ai_sandbox|sandbox)\b/i.test(text) && isDrawVerb;
  if (mentionsSandboxExplicit) return true;

  if (!isExplicitChartDrawRequest(text)) return false;

  // Clear non-trading creative subject keywords -> always route to ai_sandbox!
  const mentionsCreativeSubject =
    /\b(rumah|joglo|limasan|pemandangan|panorama|alam|dunia|gunung|bukit|lembah|pohon|hutan|sungai|danau|air\s*terjun|laut|pantai|ombak|pulau|langit|awan|matahari|pelangi|bulan|bintang|senja|sunset|sunrise|bunga|taman|kebun|rumput|sawah|desa|kota|gedung|menara|jembatan|candi|masjid|gereja|pura|kastil|istana|perahu|kapal|mobil|motor|sepeda|kereta|pesawat|roket|hewan|kucing|anjing|burung|elang|ikan|paus|naga|kuda|sapi|kupu|orang|manusia|wajah|mata|tangan|karakter|anime|kartun|robot|superhero|logo|ikon|icon|bendera|peta|hati|love|kaligrafi|potret|karikatur|siluet|abstrak|kuas|cat\s+air|lukisan|diorama)\b/i.test(
      text
    );
  if (mentionsCreativeSubject) return true;

  // Otherwise, if it's an explicit draw request with NO trading/chart-analysis keywords, treat as custom sandbox draw
  const mentionsTradingKeyword =
    /\b(smc|ict|fvg|ifvg|ob\b|order\s*block|bos\b|choch|mss\b|snr|s\s*&\s*r|support|resistance|supply|demand|fib\w*|gann|elliott|harmonic|xabcd|cypher|abcd|head\s*(?:and|&)\s*shoulders|triangle|liquidity|likuiditas|bsl|ssl|eqh|eql|sweep|setup|entry|sl\b|tp\b|rr\b|r\s*:\s*r|risk\s*reward|buy|sell|long|short|mapping|channel|kanal|pitchfork|vwap|volume\s*profile|ema|sma|ma\b|bbma|killzone|sesi|candlestick|struktur|xau\w*|eur\w*|gbp\w*|usd\w*|jpy\w*|btc\w*|eth\w*|gold|emas|scalp\w*|swing|breakout|retest|reversal|bullish|bearish|tabel|table|trend\s*line|horizontal|vertical|ray|sinar)\b/i.test(
      text
    );
  return !mentionsTradingKeyword;
}

/**
 * Compact coordinate frame describing the visible chart canvas so the AI can compose
 * centered, well-proportioned `ai_sandbox` illustrations with real `bar` and `price` anchors.
 */
export function buildAiCanvasBoundsSummary(
  candles: Candle[],
  referencePrice: number,
  decimals: number
): string {
  const dec = Math.max(0, Math.min(8, decimals || 2));
  const slice = Array.isArray(candles) ? candles.slice(-56) : [];
  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const c of slice) {
    if (Number.isFinite(c.low) && c.low < minLow) minLow = c.low;
    if (Number.isFinite(c.high) && c.high > maxHigh) maxHigh = c.high;
  }
  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || maxHigh <= minLow) {
    const ref = Number.isFinite(referencePrice) && referencePrice > 0 ? referencePrice : 100;
    const pad = ref * 0.01;
    minLow = ref - pad;
    maxHigh = ref + pad;
  }
  const span = maxHigh - minLow;
  const barMin = slice.length > 0 ? -Math.min(52, Math.max(24, slice.length - 2)) : -48;
  const barMax = -2;
  const barMid = Math.round((barMin + barMax) / 2);
  const p = (ratio: number) => (minLow + span * ratio).toFixed(dec);
  return [
    `• Sumbu X (bar): kiri=${barMin}, tengah=${barMid}, kanan=${barMax} (rentang penuh ~${Math.abs(barMax - barMin)} bar; selalu pakai extendRight:false agar tidak tertarik keluar layar).`,
    `• Sumbu Y (price): bawah/tanah=${p(0.05)}..${p(0.28)}, cakrawala/tengah=${p(0.30)}..${p(0.58)}, atap/bukit/gunung=${p(0.52)}..${p(0.84)}, langit/awan/matahari=${p(0.76)}..${p(0.98)}.`,
    `• Rentang aman valid: ${(minLow - span * 0.1).toFixed(dec)} s/d ${(maxHigh + span * 0.1).toFixed(dec)}.`,
  ].join('\n');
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
    return `- id=${s.id} | tool=${s.toolId || s.type || 'line'} | label=${lbl} | ${posStr}${t0Str ? ` @ ${t0Str}` : ''} | fs=${s.fontSize ?? 9} | warna=${s.color} | style=${s.lineStyle || 'SOLID'} | w=${s.width}${flags.length ? ` [${flags.join(',')}]` : ''}`;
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
      if (s.toolId === 'table' && s.annotationConfig) {
        const tc = Math.max(1, s.annotationConfig.tableCols || 2);
        const tr = Math.max(1, s.annotationConfig.tableRows || 2);
        const cells = Array.isArray(s.annotationConfig.tableCells) ? s.annotationConfig.tableCells : [];
        let emptyRows = 0;
        let commaPacked = 0;
        for (let r = 0; r < tr; r++) {
          const rowSlice = cells.slice(r * tc, r * tc + tc).map((v) => String(v || '').trim());
          if (rowSlice.every((v) => !v)) emptyRows++;
          else if (rowSlice.some((v) => /^[^,|]{2,18},[^,|]{2,}$/.test(v))) commaPacked++;
        }
        if (emptyRows > 0 || commaPacked > 0) {
          issues.push(
            `Tabel "${s.labelText || s.id}" kurang rapi (${emptyRows > 0 ? `${emptyRows} baris kosong` : ''}${emptyRows > 0 && commaPacked > 0 ? ', ' : ''}${commaPacked > 0 ? 'ada sel tergabung koma' : ''}) — perbaiki dengan "action":"modify"`
          );
        }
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
    bos: 'horizontal_ray',
    choch: 'horizontal_ray',
    break: 'horizontal_ray',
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
    liquidity: 'horizontal_ray',
    bsl: 'horizontal_ray',
    ssl: 'horizontal_ray',
    eqh: 'horizontal_ray',
    eql: 'horizontal_ray',
    mss: 'horizontal_ray',
    sweep: 'horizontal_ray',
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
  if (/\b(coklat|cokelat|brown|kayu|wood|jati|teak)\b/.test(s)) return '#8b5a2b';
  if (/\b(krem|cream|beige|pasir|sand)\b/.test(s)) return '#f5deb3';
  if (/\b(terakota|terracotta|genteng|bata)\b/.test(s)) return '#b45309';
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
      label: typeof obj.label === 'string' ? obj.label.trim().slice(0, 140) : undefined,
      sublabel: typeof obj.sublabel === 'string' ? obj.sublabel.trim().slice(0, 140) : undefined,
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
    if (out.length >= 320) break;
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
              Array.isArray((parsed as Record<string, unknown>).shapes))
          ? [parsed]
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
    const shapes = parseSandboxShapes(obj.shapes);
    const rawTool = normalizeToolAlias(obj.tool ?? obj.toolId ?? obj.type);
    const tool = rawTool || (shapes && shapes.length > 0 ? SANDBOX_TOOL_ID : null);
    const newTool = normalizeToolAlias(obj.newTool ?? obj.convertTo);
    if (action === 'add' && !tool) continue;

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
      target: typeof obj.target === 'string' ? obj.target.trim().slice(0, 80) : undefined,
      tool: tool ?? undefined,
      newTool: newTool ?? undefined,
      label: typeof obj.label === 'string' ? obj.label.trim().slice(0, 140) : undefined,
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
      rows: toNum(obj.rows ?? obj.tableRows),
      cols: toNum(obj.cols ?? obj.tableCols),
      cells: Array.isArray(obj.cells ?? obj.tableCells)
        ? ((obj.cells ?? obj.tableCells) as unknown[]).map((c) => String(c ?? '').trim().slice(0, 48)).slice(0, 48)
        : undefined,
      pts: parsePointsArray(obj.pts ?? obj.points),
      shapes,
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

/**
 * Scan the entire loaded candle history to locate the real origin candle matching a price level or zone,
 * preventing drawings without explicit time1/bar1 from collapsing onto the last few candles.
 */
function findOriginCandleTimeByPrice(
  candles: Candle[],
  price1: number,
  price2?: number
): number | undefined {
  const n = candles.length;
  if (n === 0) return undefined;

  if (typeof price2 === 'number' && Number.isFinite(price2) && Math.abs(price1 - price2) > 1e-8) {
    const lo = Math.min(price1, price2);
    const hi = Math.max(price1, price2);
    const zoneSpan = hi - lo;
    // Scan from newest back, excluding only the very live bar unless it's the sole match
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = n - 2; i >= 0; i--) {
      const c = candles[i];
      const overlap = Math.min(c.high, hi) - Math.max(c.low, lo);
      if (overlap > 0) {
        const edgeErr = Math.abs(c.high - hi) + Math.abs(c.low - lo);
        const bodyRatio = overlap / Math.max(1e-9, Math.max(zoneSpan, c.high - c.low));
        if (edgeErr <= zoneSpan * 0.45 || bodyRatio >= 0.7) {
          bestIdx = i;
          break;
        }
        if (edgeErr < bestScore) {
          bestScore = edgeErr;
          bestIdx = i;
        }
      }
    }
    if (bestIdx >= 0) return Number(candles[bestIdx].time);
  }

  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = n - 2; i >= 0; i--) {
    const c = candles[i];
    const dist = Math.min(
      Math.abs(c.high - price1),
      Math.abs(c.low - price1),
      Math.abs(c.open - price1),
      Math.abs(c.close - price1)
    );
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      if (dist <= Math.max(Math.abs(price1) * 0.00012, 1e-7)) {
        break;
      }
    }
  }
  return bestIdx >= 0 ? Number(candles[bestIdx].time) : undefined;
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
  }
  // If AI omitted explicit time1/bar1 (caller passes NaN fallbackOffset sentinel), snap via full-history price match
  if (Number.isNaN(fallbackOffset) && typeof originPrice1 === 'number' && Number.isFinite(originPrice1)) {
    const matched = findOriginCandleTimeByPrice(candles, originPrice1, originPrice2);
    if (matched !== undefined) return matched;
  }
  const safeOffset = Number.isFinite(fallbackOffset) ? fallbackOffset : -24;
  return resolveTimeForOffset(candles, granularity, safeOffset);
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
    targetFillOpacity: isDark ? 0.15 : 0.12,
    stopFillColor: isDark ? '#f43f5e' : '#f23645',
    stopFillOpacity: isDark ? 0.15 : 0.12,
    textColor: '#ffffff',
    fontSize: 8.5,
    alwaysShowStats: true,
    compactStats: true,
    statsItems: {
      tpPriceOffset: true,
      tpPercentOffset: false,
      tpTickOffset: false,
      tpAmount: false,
      tpPl: false,
      openClosePl: false,
      quantity: false,
      riskRewardRatio: true,
      slPriceOffset: true,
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
      : (recentMin + recentMax) / 2 >= (minLow + maxHigh) / 2
        ? 'bottom-left'
        : 'top-left';

  const leftBarOff = -Math.min(44, Math.max(18, Math.floor(recent.length * 0.72)));
  const rightBarOff = 4;
  const barOff = resolvedCorner.endsWith('right') ? rightBarOff : leftBarOff;
  const price = resolvedCorner.startsWith('top')
    ? maxHigh + span * 0.14
    : minLow - span * 0.04;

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
  let horizIdx = 0;

  return strokes.map((raw, idx) => {
    const s: PenStroke = {
      ...raw,
      points: raw.points.map((p) => ({ ...p })),
      ...(raw.positionConfig ? { positionConfig: { ...raw.positionConfig, statsItems: { ...raw.positionConfig.statsItems } } } : {}),
    };

    // 1. Keep table strictly outside the active candle zone (prefer open whitespace corner)
    if (s.toolId === 'table' && s.points[0]) {
      const p0 = s.points[0];
      const lastT = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
      const nearActiveCandles =
        lastT > 0 && typeof p0.time === 'number' && Math.abs(lastT - p0.time) < granSec * 22;
      const insidePriceBody =
        typeof p0.price === 'number' &&
        p0.price >= recentMin - span * 0.08 &&
        p0.price <= recentMax + span * 0.08;
      if (nearActiveCandles || insidePriceBody) {
        const anchor = resolveCornerAnchor('auto', candles, granularity, referencePrice);
        s.points[0].time = anchor.time;
        s.points[0].price = anchor.price;
      }
      if (!s.fontSize || s.fontSize > 9.5) s.fontSize = 8.5;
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
      }
      return s;
    }

    // 3. De-collide overlapping text/note/callout labels vertically
    if ((s.toolId === 'text' || s.toolId === 'anchored_text' || s.toolId === 'note' || s.toolId === 'callout') && s.points[0]) {
      const pt = s.points[0];
      const tVal = typeof pt.time === 'number' ? pt.time : 0;
      let pVal = typeof pt.price === 'number' ? pt.price : referencePrice;
      const collideThresholdP = span * 0.055;
      const collideThresholdT = granSec * 12;
      let attempts = 0;
      while (
        attempts < 6 &&
        usedNoteAnchors.some(
          (a) => Math.abs(a.time - tVal) < collideThresholdT && Math.abs(a.price - pVal) < collideThresholdP
        )
      ) {
        pVal += (attempts % 2 === 0 ? 1 : -1) * collideThresholdP * Math.ceil((attempts + 1) / 2);
        attempts += 1;
      }
      pt.price = pVal;
      usedNoteAnchors.push({ time: tVal, price: pVal });
      if (!s.fontSize || s.fontSize > 9.5) s.fontSize = 8.5;
      return s;
    }

    // 4. Separate horizontal & horizontal_ray labels cleanly from left-aligned zone labels
    if (s.toolId === 'horizontal' || s.toolId === 'horizontal_ray') {
      if (!s.textHAlign) s.textHAlign = 'right';
      s.textVAlign = horizIdx % 2 === 0 ? 'top' : 'bottom';
      if (!s.fontSize || s.fontSize > 9.5) s.fontSize = 8.5;
      horizIdx += 1;
      return s;
    }

    // 5. Keep active rectangle/zone labels compact & non-bloated
    if (s.toolId === 'rectangle' || s.toolId === 'rotated_rectangle') {
      if (!s.textHAlign) s.textHAlign = 'left';
      if (!s.fontSize || s.fontSize > 9.5) s.fontSize = 8.5;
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
    const t =
      raw.time !== undefined || raw.time1 !== undefined || raw.bar !== undefined || raw.bar1 !== undefined
        ? findNearestCandleTime(candles, raw.time ?? raw.time1, raw.bar ?? raw.bar1 ?? -18, granularity)
        : null;
    anchors.push({ time: t, price: px });
  } else if (resolvedKind === 'text' || resolvedKind === 'badge' || resolvedKind === 'callout') {
    const px = isValidPrice(raw.price, referencePrice)
      ? raw.price
      : isValidPrice(raw.price1, referencePrice)
        ? raw.price1
        : null;
    if (px === null) return null;
    const t = findNearestCandleTime(candles, raw.time ?? raw.time1, raw.bar ?? raw.bar1 ?? -4, granularity);
    anchors.push({ time: t, price: px });
  } else {
    const p1 = raw.price1 ?? raw.price;
    const p2 = raw.price2 ?? raw.price1 ?? raw.price;
    if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;
    const t1 = findNearestCandleTime(candles, raw.time1 ?? raw.time, raw.bar1 ?? raw.bar ?? -20, granularity);
    const isForwardShape = resolvedKind === 'zone' || (resolvedKind === 'rect' && raw.extendRight === true);
    const hasExplicitHistEnd =
      (typeof raw.bar2 === 'number' && raw.bar2 < -2) ||
      (candles.length > 0 &&
        typeof normalizeUnixSec(raw.time2) === 'number' &&
        normalizeUnixSec(raw.time2)! < Number(candles[candles.length - 1].time) - Math.max(60, granularity || 300) * 2);
    const rawT2 = findNearestCandleTime(
      candles,
      raw.time2,
      raw.bar2 ?? (isForwardShape ? AI_DRAWING_FORWARD_BARS : 6),
      granularity
    );
    const forwardEdgeT = resolveTimeForOffset(
      candles,
      granularity,
      Math.max(AI_DRAWING_FORWARD_BARS, typeof raw.bar2 === 'number' ? raw.bar2 : AI_DRAWING_FORWARD_BARS)
    );
    const t2 = isForwardShape && !hasExplicitHistEnd && raw.extendRight !== false
      ? Math.max(rawT2, forwardEdgeT)
      : rawT2;
    anchors.push({ time: t1, price: p1 });
    anchors.push({ time: t2, price: p2 });
  }

  if (anchors.length === 0) return null;

  const isFilledShape = SANDBOX_FILLED_KIND_SET.has(resolvedKind);
  const resolvedExtendRight =
    typeof raw.extendRight === 'boolean'
      ? raw.extendRight
      : resolvedKind === 'rect'
        ? false
        : undefined;

  return {
    kind: resolvedKind,
    color: raw.color || defaultColor,
    fillColor: raw.fillColor || raw.color || defaultFillColor,
    fillOpacity:
      typeof raw.fillOpacity === 'number'
        ? raw.fillOpacity <= 0
          ? 0
          : Math.max(0.04, Math.min(1, raw.fillOpacity))
        : isFilledShape
          ? 0.16
          : 0,
    width: typeof raw.width === 'number' && Number.isFinite(raw.width)
      ? Math.max(0.75, Math.min(8, raw.width))
      : 1,
    style: lineStyle,
    showBorder:
      typeof raw.showBorder === 'boolean'
        ? raw.showBorder
        : isFilledShape
          ? false
          : undefined,
    label: raw.label,
    sublabel: raw.sublabel,
    textColor: raw.textColor,
    fontSize: typeof raw.fontSize === 'number' ? Math.max(8, Math.min(18, raw.fontSize)) : 9.5,
    bold: raw.bold !== false,
    labelAlign: raw.labelAlign,
    labelVAlign: raw.labelVAlign,
    extendLeft: raw.extendLeft,
    extendRight: resolvedExtendRight,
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
  isDark: boolean
): PenStroke | null {
  const toolId = cmd.tool;
  if (!toolId) return null;

  const tone =
    cmd.tone ||
    (toolId === 'long_position'
      ? 'bull'
      : toolId === 'short_position'
        ? 'bear'
        : 'neutral');
  const color = cmd.color || getToneColor(tone, isDark);
  const fillColor = cmd.fillColor || cmd.color || getToneFillColor(tone, isDark);
  const lineStyle = cmd.style === 'dotted' ? 'DOTTED' : cmd.style === 'dashed' ? 'DASHED' : 'SOLID';
  const labelText = cmd.label?.trim() || '';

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

    return {
      id: makeStrokeId(symbolId, 'sandbox', idx),
      type: 'free',
      toolId: SANDBOX_TOOL_ID,
      color,
      width: 1,
      lineStyle,
      lineOpacity: typeof cmd.opacity === 'number' ? Math.max(0.1, Math.min(1, cmd.opacity)) : 1,
      fillColor,
      fillOpacity: typeof cmd.fillOpacity === 'number' && cmd.fillOpacity > 0 ? Math.max(0.06, Math.min(0.85, cmd.fillOpacity)) : 0.16,
      showBorder: false,
      showLabel: Boolean(labelText),
      labelText: labelText || 'AI Diagram',
      textColor: cmd.textColor || color,
      fontSize: typeof cmd.fontSize === 'number' ? Math.max(8, Math.min(18, cmd.fontSize)) : 9.5,
      textBold: cmd.bold !== false,
      points: boundingPoints,
      extendBarsForward:
        cmd.extendRight === false || normalizedShapes.every((sh) => sh.extendRight === false)
          ? 0
          : typeof cmd.bar2 === 'number' && cmd.bar2 < -2
            ? 0
            : Math.max(AI_DRAWING_FORWARD_BARS, typeof cmd.bar2 === 'number' ? Math.round(cmd.bar2) : AI_DRAWING_FORWARD_BARS),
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
    const rawPosEnd = findNearestCandleTime(candles, cmd.time2, cmd.bar2 ?? Math.max(AI_DRAWING_FORWARD_BARS, 14), granularity);
    const minPosEnd = resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS);
    const tEnd = cmd.bar2 !== undefined && cmd.bar2 < -2 ? rawPosEnd : Math.max(rawPosEnd, minPosEnd);

    const basePosCfg = buildDefaultAiPositionConfig(isDark);
    const hidePosStats = cmd.showLabel === false || cmd.posAlwaysShowStats === false;
    const posFontSize =
      typeof cmd.posFontSize === 'number'
        ? Math.max(7, Math.min(18, cmd.posFontSize))
        : typeof cmd.fontSize === 'number'
          ? Math.max(7, Math.min(18, cmd.fontSize))
          : basePosCfg.fontSize;
    const posOpacity =
      typeof cmd.fillOpacity === 'number' ? Math.max(0, Math.min(0.85, cmd.fillOpacity)) : 0.14;

    return {
      id: makeStrokeId(symbolId, isLong ? 'pos_long' : 'pos_short', idx),
      type: 'box',
      toolId,
      color: cmd.color || (isLong ? (isDark ? '#34d399' : '#089981') : isDark ? '#fb7185' : '#f23645'),
      width: 1,
      lineStyle: cmd.style ? lineStyle : 'DASHED',
      lineOpacity: 0.9,
      fillEnabled: cmd.fillEnabled !== false,
      fillColor,
      fillOpacity: posOpacity,
      showBorder: false,
      showLabel: !hidePosStats,
      labelText: labelText || (isLong ? 'Setup BUY' : 'Setup SELL'),
      textColor: cmd.textColor || color,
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
      tpPrice: tp,
      slPrice: sl,
      points: [makePoint(tStart, entry), makePoint(tEnd > tStart ? tEnd : resolveTimeForOffset(candles, granularity, 14), tp)],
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
  if (toolId === 'horizontal' || toolId === 'horizontal_ray' || toolId === 'cross_line') {
    const px = isValidPrice(cmd.price, referencePrice)
      ? cmd.price
      : isValidPrice(cmd.price1, referencePrice)
        ? cmd.price1
        : null;
    if (px === null) return null;
    const t1 = findNearestCandleTime(
      candles,
      cmd.time1,
      cmd.bar1 !== undefined ? cmd.bar1 : Number.NaN,
      granularity,
      px
    );
    return {
      id: makeStrokeId(symbolId, toolId === 'horizontal_ray' ? 'hray' : toolId, idx),
      type: 'horizontal',
      toolId,
      color,
      width: 1,
      lineStyle: cmd.style ? lineStyle : 'DASHED',
      lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.95,
      extendLeft: typeof cmd.extendLeft === 'boolean' ? cmd.extendLeft : toolId === 'horizontal',
      extendRight: typeof cmd.extendRight === 'boolean' ? cmd.extendRight : true,
      showPriceLabels: cmd.showPriceLabels !== false,
      showLabel: cmd.showLabel !== undefined ? cmd.showLabel : Boolean(labelText),
      labelText,
      textColor: cmd.textColor || color,
      fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 9.5,
      textBold: cmd.bold !== false,
      textHAlign: cmd.hAlign || (toolId === 'horizontal_ray' ? 'left' : 'right'),
      textVAlign: cmd.vAlign || 'top',
      points: [makePoint(toolId === 'horizontal' ? null : t1, px)],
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
      : findNearestCandleTime(candles, cmd.time1, cmd.bar1 ?? -4, granularity);
    const isTwoPointAnnotation = toolId === 'price_note' || toolId === 'callout';

    // Build clean, normalized table annotation config (no blank rows, splits comma-packed cells)
    let annotationConfig = undefined;
    if (toolId === 'table') {
      let tableRows = typeof cmd.rows === 'number' && cmd.rows >= 1 ? Math.min(8, Math.round(cmd.rows)) : 0;
      let tableCols = typeof cmd.cols === 'number' && cmd.cols >= 1 ? Math.min(6, Math.round(cmd.cols)) : 0;
      let rawCells: string[] = Array.isArray(cmd.cells)
        ? cmd.cells.slice(0, 48).map((c) => String(c ?? '').trim())
        : [];

      let matrix: string[][] = [];
      if (rawCells.length > 0) {
        const declaredCols = tableCols > 0 ? tableCols : 2;
        const declaredRows = tableRows > 0 ? tableRows : Math.ceil(rawCells.length / declaredCols);
        for (let r = 0; r < declaredRows; r++) {
          const row: string[] = [];
          for (let c = 0; c < declaredCols; c++) {
            row.push(rawCells[r * declaredCols + c] ?? '');
          }
          matrix.push(row);
        }
      } else if (labelText) {
        matrix = labelText
          .split(/\n|;/)
          .map((line) => line.split('|').map((c) => c.trim()))
          .filter((row) => row.some(Boolean));
      }

      // Auto-repair comma-packed cells like ["M15 Bias,CHoCH Bull", "HTF Bias,Bear H1-D1"]
      const isKvCommaCell = (val: string) => {
        if (!val.includes(',')) return false;
        const idx = val.indexOf(',');
        const left = val.slice(0, idx).trim();
        const right = val.slice(idx + 1).trim();
        if (!left || !right || left.length > 22) return false;
        // Skip formatted decimal/thousands numbers like "3,568.20"
        if (/^\d+$/.test(left) && /^\d/.test(right)) return false;
        return true;
      };

      const nonEmptyMatrix = matrix.filter((r) => r.some((cell) => cell.trim().length > 0));
      if (nonEmptyMatrix.length > 0) {
        const kvExpanded: string[][] = [];
        let allKvPairs = true;
        let sawAnyComma = false;
        for (const row of nonEmptyMatrix) {
          const filled = row.map((v) => v.trim()).filter(Boolean);
          if (filled.every((v) => isKvCommaCell(v))) {
            sawAnyComma = true;
            for (const v of filled) {
              const idx = v.indexOf(',');
              kvExpanded.push([v.slice(0, idx).trim(), v.slice(idx + 1).trim()]);
            }
          } else {
            allKvPairs = false;
            break;
          }
        }
        if (allKvPairs && sawAnyComma && kvExpanded.length > 0) {
          matrix = [['Parameter', 'Nilai'], ...kvExpanded];
        } else {
          // Handle single row cells where column 1 is empty and column 0 contains "Label,Value"
          matrix = nonEmptyMatrix.map((row) => {
            const filledCount = row.filter((v) => v.trim().length > 0).length;
            if (filledCount === 1 && row.length >= 2 && isKvCommaCell(row[0])) {
              const idx = row[0].indexOf(',');
              return [row[0].slice(0, idx).trim(), row[0].slice(idx + 1).trim(), ...row.slice(2)];
            }
            return row;
          });
        }
      } else {
        matrix = [];
      }

      // Drop completely empty rows & empty trailing columns
      matrix = matrix.filter((row) => row.some((v) => v.trim().length > 0));
      let maxUsedCol = 0;
      for (const row of matrix) {
        for (let c = row.length - 1; c >= 0; c--) {
          if (row[c] && row[c].trim().length > 0) {
            maxUsedCol = Math.max(maxUsedCol, c + 1);
            break;
          }
        }
      }

      if (matrix.length > 0) {
        tableRows = Math.min(8, matrix.length);
        tableCols = Math.min(6, Math.max(2, maxUsedCol || tableCols || 2));
        const flat: string[] = [];
        for (let r = 0; r < tableRows; r++) {
          for (let c = 0; c < tableCols; c++) {
            flat.push((matrix[r]?.[c] || '').trim());
          }
        }
        rawCells = flat;
      } else {
        tableRows = 1;
        tableCols = 2;
        rawCells = ['Status', 'Siap'];
      }

      annotationConfig = normalizeAnnotationConfig(
        {
          tableRows,
          tableCols,
          tableCells: rawCells,
          ...(cmd.tableAlign ? { tableAlign: cmd.tableAlign } : {}),
          textBgEnabled: true,
          textBgColor: cmd.tableBgColor || (isDark ? '#111827' : '#ffffff'),
          textBgOpacity: typeof cmd.tableBgOpacity === 'number' ? Math.max(0.45, Math.min(1, cmd.tableBgOpacity)) : 0.96,
          textBorderColor: cmd.tableBorderColor || (isDark ? '#334155' : '#cbd5e1'),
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

    return {
      id: makeStrokeId(symbolId, toolId, idx),
      type: toolId === 'anchored_vwap' ? 'line' : toolId === 'anchored_vp' ? 'box' : 'horizontal',
      toolId,
      color,
      width: 1,
      lineStyle,
      lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.95,
      showLabel: Boolean(labelText) || toolId === 'price_label' || toolId === 'table',
      labelText,
      textColor:
        cmd.textColor ||
        (toolId === 'table'
          ? isDark
            ? '#e2e8f0'
            : '#0f172a'
          : toolId === 'price_label' || toolId === 'price_note' || toolId === 'comment' || toolId === 'signpost'
            ? '#ffffff'
            : color),
      fillColor,
      fillOpacity: typeof cmd.fillOpacity === 'number' ? cmd.fillOpacity : 0.16,
      fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : toolId === 'table' ? 9 : 9.5,
      textBold: cmd.bold !== false,
      ...(annotationConfig ? { annotationConfig } : {}),
      points: isTwoPointAnnotation
        ? [makePoint(t1, px), makePoint(t2Annotation, p2Annotation)]
        : [makePoint(t1, px)],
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
      return {
        id: makeStrokeId(symbolId, toolId, idx),
        type: toolMeta.baseType,
        toolId,
        color,
        width: 1,
        lineStyle: cmd.style ? lineStyle : 'SOLID',
        lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.94,
        fillEnabled: cmd.fillEnabled !== false,
        fillColor,
        fillOpacity:
          typeof cmd.fillOpacity === 'number' && cmd.fillOpacity > 0
            ? Math.max(0.06, Math.min(0.85, cmd.fillOpacity))
            : isDark
              ? 0.18
              : 0.15,
        showBorder: isBorderlessMulti ? false : true,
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
  const p2 = cmd.price2;
  if (!isValidPrice(p1, referencePrice) || !isValidPrice(p2, referencePrice)) return null;

  const isBoxLike = toolMeta.baseType === 'box';
  if (isBoxLike && Math.abs(p1 - p2) < 1e-10) return null;

  const isForwardZone = toolId === 'rectangle' || toolId === 'rotated_rectangle';
  const granSec = Math.max(60, granularity || 300);
  const lastBarTime = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
  const normTime2 = normalizeUnixSec(cmd.time2);
  const hasExplicitHistoricalEnd =
    isForwardZone &&
    ((typeof cmd.bar2 === 'number' && cmd.bar2 < -2) ||
      (normTime2 !== undefined && lastBarTime > 0 && normTime2 < lastBarTime - granSec * 2));

  const t1 = findNearestCandleTime(
    candles,
    cmd.time1,
    cmd.bar1 !== undefined ? cmd.bar1 : Number.NaN,
    granularity,
    p1,
    isBoxLike ? p2 : undefined
  );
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

  const forwardTargetBars = Math.max(
    AI_DRAWING_FORWARD_BARS,
    typeof cmd.bar2 === 'number' && cmd.bar2 > 0 ? Math.round(cmd.bar2) : AI_DRAWING_FORWARD_BARS
  );
  const forwardTargetTime = resolveTimeForOffset(candles, granularity, forwardTargetBars);
  const t2 = isForwardZone && !hasExplicitHistoricalEnd
    ? Math.max(rawT2, forwardTargetTime)
    : rawT2;

  const ptFirst = isBoxLike
    ? makePoint(Math.min(t1, t2), Math.max(p1, p2))
    : makePoint(t1, p1);
  const ptSecond = isBoxLike
    ? makePoint(
        Math.max(t1, t2) > Math.min(t1, t2) ? Math.max(t1, t2) : forwardTargetTime,
        Math.min(p1, p2)
      )
    : makePoint(t2 !== t1 ? t2 : resolveTimeForOffset(candles, granularity, AI_DRAWING_FORWARD_BARS), p2);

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

  return {
    id: makeStrokeId(symbolId, toolId, idx),
    type: toolMeta.baseType,
    toolId,
    color,
    width: 1,
    lineStyle: cmd.style ? lineStyle : 'SOLID',
    lineOpacity: typeof cmd.opacity === 'number' ? cmd.opacity : 0.94,
    fillEnabled: cmd.fillEnabled !== false,
    fillColor,
    fillOpacity:
      typeof cmd.fillOpacity === 'number' && cmd.fillOpacity > 0
        ? Math.max(0.06, Math.min(0.85, cmd.fillOpacity))
        : isDark
          ? 0.18
          : 0.15,
    showBorder: isBorderless2Pt ? false : true,
    showLabel: Boolean(labelText),
    labelText,
    textColor: cmd.textColor || color,
    fontSize: typeof cmd.fontSize === 'number' ? cmd.fontSize : 9.5,
    textBold: cmd.bold !== false,
    textHAlign: cmd.hAlign || (isBoxLike ? 'left' : 'center'),
    textVAlign: cmd.vAlign || 'top',
    extendLeft: typeof cmd.extendLeft === 'boolean' ? cmd.extendLeft : toolId === 'extended_line',
    extendRight: typeof cmd.extendRight === 'boolean' ? cmd.extendRight : toolId === 'ray' || toolId === 'extended_line',
    ...(isForwardZone
      ? { extendBarsForward: hasExplicitHistoricalEnd ? 0 : forwardTargetBars }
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
export function buildAiChartPenStrokes(params: BuildAiChartDrawingsParams): AiChartDrawingResult {
  const {
    symbolId,
    granularity,
    referencePrice,
    rawCommands = [],
    candles,
    isDarkTheme = true,
    existingStrokes,
  } = params;

  if (!Array.isArray(rawCommands) || rawCommands.length === 0) {
    return { strokes: [], source: 'none', summaryLabels: [] };
  }

  const strokes: PenStroke[] = [];
  const summaryLabels: string[] = [];

  for (const cmd of rawCommands) {
    if (cmd.action && cmd.action !== 'add') continue;
    const converted = convertCommandToPenStroke(
      cmd,
      symbolId,
      strokes.length,
      candles,
      granularity,
      referencePrice,
      isDarkTheme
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

  if (/\b(hapus|bersihkan|buang)\s+semua\s+(?:gambar|alat|garis|coretan|drawing|objek|diagram)\b/.test(lower)) {
    return [{ action: 'clear_all', target: 'all' }];
  }

  let target = 'selected';
  let toolFilter: string | undefined;
  if (/\b(semua\s+(?:gambar|garis|objek|kotak|zona|diagram)|semuanya|seluruh\s+gambar)\b/.test(lower)) {
    target = 'all';
  } else if (/\b(yang\s+dipilih|terpilih|selected|aktif)\b/.test(lower)) {
    target = 'selected';
  } else if (/\b(sandbox|diagram)\b/.test(lower)) {
    target = SANDBOX_TOOL_ID;
    toolFilter = SANDBOX_TOOL_ID;
  } else if (/\b(trend\s*line|garis\s+tren|garis\s+miring|tren)\b/.test(lower)) {
    target = 'trendline';
    toolFilter = 'trendline';
  } else if (/\b(horizontal\s*ray|sinar\s+horizontal|garis\s+break|bos|choch)\b/.test(lower)) {
    target = 'horizontal_ray';
    toolFilter = 'horizontal_ray';
  } else if (/\b(garis\s+horizontal|horizontal|support|resistance|garis\s+datar)\b/.test(lower)) {
    target = 'horizontal';
    toolFilter = 'horizontal';
  } else if (/\b(kotak|box|persegi|zona|zone|ob\b|order\s*block|ifvg|fvg|gap|demand|supply)\b/.test(lower)) {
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
  } else if (/\b(box\s*rr|rr\s*box|kotak\s*rr|rr\b|r\s*:\s*r|risk\s*reward|posisi|setup|entry)\b/.test(lower)) {
    target = 'position';
  } else if (/\b(tabel|table)\b/.test(lower)) {
    target = 'table';
    toolFilter = 'table';
  } else if (/\b(catatan|note|callout)\b/.test(lower)) {
    target = 'callout';
    toolFilter = 'callout';
  } else if (/\b(panah|arrow|proyeksi)\b/.test(lower)) {
    target = 'arrow';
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

  if (rawTarget && rawTarget !== 'selected') {
    const labelMatches = strokes
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => (s.labelText || '').toLowerCase().includes(rawTarget))
      .map(({ i }) => i);
    if (labelMatches.length > 0) return labelMatches;
  }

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
      return [toolMatches[toolMatches.length - 1]];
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
  isDark: boolean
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
    next.color = getToneColor(cmd.tone, isDark);
    if (!cmd.fillColor && (next.type === 'box' || next.toolId === 'rectangle')) {
      next.fillColor = getToneFillColor(cmd.tone, isDark);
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
    } else if (cmd.newTool === 'trendline') {
      next.type = 'line';
      next.extendRight = false;
      next.arrowHead = false;
      next.rightArrow = false;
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
      : buildDefaultAiPositionConfig(isDark);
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
    if (typeof cmd.bar2 === 'number') {
      next.points[next.points.length - 1].time = resolveTimeForOffset(candles, granularity, cmd.bar2);
      if (next.toolId === 'rectangle' || next.toolId === 'rotated_rectangle') {
        next.extendBarsForward = cmd.bar2 < -2 ? 0 : Math.max(AI_DRAWING_FORWARD_BARS, Math.round(cmd.bar2));
      }
    } else if (typeof cmd.time2 === 'number') {
      const nextT2 = findNearestCandleTime(candles, cmd.time2, 0, granularity);
      next.points[next.points.length - 1].time = nextT2;
      if (next.toolId === 'rectangle' || next.toolId === 'rotated_rectangle') {
        const lastT = candles.length > 0 ? Number(candles[candles.length - 1].time) : 0;
        const g = Math.max(60, granularity || 300);
        next.extendBarsForward = lastT > 0 && nextT2 < lastT - g * 2 ? 0 : AI_DRAWING_FORWARD_BARS;
      }
    }
  }

  if (next.toolId === 'fib_retracement' || next.type === 'fib') {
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
