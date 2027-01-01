import type { PenStroke } from '../components/MasterFxChart';

export interface AiDrawingAnimationItem {
  stroke: PenStroke;
  /** Defined only for individual shapes inside an ai_sandbox stroke */
  sandboxShapeIndex?: number;
  /** Dedicated worker slot so every label, line, zone, and polyline animates in parallel */
  workerId: number;
  startDelayMs: number;
  durationMs: number;
  /** Brief calm hold at the finished endpoint before the worker fades out */
  holdAfterMs: number;
  shortLabel: string;
  accentColor: string;
}

export interface AiDrawingAnimationState {
  active: boolean;
  symbolId: string;
  startedAtMs: number;
  lastFrameMs?: number;
  totalDurationMs: number;
  fadeOutMs: number;
  workerCount: number;
  items: AiDrawingAnimationItem[];
}

export interface AiSparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface AiScreenAnchor {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  isBox: boolean;
  isPoint?: boolean;
  /** Full screen vertex path for multi-segment polylines/polygons/patterns */
  pathPoints?: Array<{ x: number; y: number }>;
  /** Exact ellipse geometry for circle/ellipse arc tracing */
  ellipse?: { cx: number; cy: number; rx: number; ry: number };
}

export interface AiCameraBounds {
  fromLogical: number;
  toLogical: number;
  minPrice: number;
  maxPrice: number;
}

export type AiCameraActionLabel =
  | 'Geser Kiri'
  | 'Geser Kanan'
  | 'Zoom In'
  | 'Zoom Out'
  | 'Skala'
  | 'Overview';

export interface AiCameraKeyframe {
  startMs: number;
  endMs: number;
  fromLogical: number;
  toLogical: number;
  minPrice: number;
  maxPrice: number;
  actionLabel: AiCameraActionLabel;
  isOverview?: boolean;
}

export interface AiCameraPlan {
  active: boolean;
  cancelled: boolean;
  symbolId: string;
  initialFromLogical: number;
  initialToLogical: number;
  initialMinPrice: number;
  initialMaxPrice: number;
  keyframes: AiCameraKeyframe[];
  overviewBounds: AiCameraBounds;
  totalCameraDurationMs: number;
}

export interface AiCameraSample {
  fromLogical: number;
  toLogical: number;
  minPrice: number;
  maxPrice: number;
  actionLabel: AiCameraActionLabel | null;
  isOverview: boolean;
  isDone: boolean;
}

const MAX_PARALLEL_WORKERS = 16;
const MAX_SPARK_PARTICLES = 48;
const WORKER_FADE_IN_MS = 120;
const WORKER_FADE_OUT_MS = 320;

function padPriceBounds(minP: number, maxP: number, topPadRatio = 0.24, bottomPadRatio = 0.17) {
  const safeMin = Number.isFinite(minP) ? minP : 0;
  const safeMax = Number.isFinite(maxP) ? maxP : safeMin + 1;
  const rawSpan = Math.max(Math.abs(safeMax - safeMin), Math.abs(safeMax) * 0.0012, 1e-6);
  return {
    minPrice: safeMin - rawSpan * bottomPadRatio,
    maxPrice: safeMax + rawSpan * topPadRatio,
  };
}

function classifyCameraAction(
  prevFrom: number,
  prevTo: number,
  nextFrom: number,
  nextTo: number,
  isOverview: boolean
): AiCameraActionLabel {
  if (isOverview) return 'Overview';
  const prevSpan = Math.max(1, prevTo - prevFrom);
  const nextSpan = Math.max(1, nextTo - nextFrom);
  const prevCenter = (prevFrom + prevTo) / 2;
  const nextCenter = (nextFrom + nextTo) / 2;
  const shift = nextCenter - prevCenter;
  const ratio = nextSpan / prevSpan;

  if (Math.abs(shift) > prevSpan * 0.22) {
    return shift < 0 ? 'Geser Kiri' : 'Geser Kanan';
  }
  if (ratio < 0.78) return 'Zoom In';
  if (ratio > 1.28) return 'Zoom Out';
  return 'Skala';
}

/**
 * Builds a smooth camera choreography synchronized with the AI drawing timeline.
 * - For multi-worker parallel diagrams (2+ items), smoothly frames the full overview
 *   right away so every AI worker (labels, lines, zones, polylines) is visible together.
 * - For a single standalone stroke, gently focuses/tracks the stroke then settles on Overview.
 */
export function buildAiCameraPlan(params: {
  anim: AiDrawingAnimationState;
  initialRange: { from: number; to: number };
  initialPriceBounds: { minPrice: number; maxPrice: number };
  itemBoundsList: Array<AiCameraBounds | null>;
  candleCount: number;
  containerWidth: number;
  getCandlePriceBounds: (fromLogical: number, toLogical: number) => { minPrice: number; maxPrice: number } | null;
}): AiCameraPlan | null {
  const {
    anim,
    initialRange,
    initialPriceBounds,
    itemBoundsList,
    candleCount,
    containerWidth,
    getCandlePriceBounds,
  } = params;

  const validBounds = itemBoundsList.filter((b): b is AiCameraBounds => b !== null);
  if (validBounds.length === 0 || anim.items.length === 0) return null;

  const boundsMaxTo = Math.max(candleCount + 26, ...validBounds.map((b) => b.toLogical + 8));
  const maxRight = Math.min(candleCount + 120, Math.ceil(boundsMaxTo));
  const minBars = containerWidth < 480 ? 22 : 30;
  const maxBars = Math.max(minBars + 10, Math.min(maxRight + 10, containerWidth < 480 ? 150 : 220));
  const clampLogicalWindow = (rawFrom: number, rawTo: number) => {
    let from = rawFrom;
    let to = rawTo;
    let span = Math.max(minBars, Math.min(maxBars, to - from));
    const center = (from + to) / 2;
    from = center - span / 2;
    to = center + span / 2;
    const minLeft = -6;
    if (to > maxRight) {
      from -= to - maxRight;
      to = maxRight;
    }
    if (from < minLeft) {
      to += minLeft - from;
      from = minLeft;
    }
    if (to > maxRight) to = maxRight;
    span = Math.max(minBars, to - from);
    return { from, to: from + span };
  };

  const mergeWithCandles = (from: number, to: number, dMin: number, dMax: number) => {
    const cBounds = getCandlePriceBounds(Math.floor(from), Math.ceil(to));
    const mergedMin = cBounds ? Math.min(dMin, cBounds.minPrice) : dMin;
    const mergedMax = cBounds ? Math.max(dMax, cBounds.maxPrice) : dMax;
    return padPriceBounds(mergedMin, mergedMax);
  };

  let ovFrom = Infinity;
  let ovTo = -Infinity;
  let ovMinP = Infinity;
  let ovMaxP = -Infinity;
  for (const b of validBounds) {
    ovFrom = Math.min(ovFrom, b.fromLogical);
    ovTo = Math.max(ovTo, b.toLogical);
    ovMinP = Math.min(ovMinP, b.minPrice);
    ovMaxP = Math.max(ovMaxP, b.maxPrice);
  }
  const ovRawSpan = Math.max(14, ovTo - ovFrom);
  // True when drawing was shifted into empty space strictly past the latest candle
  const isEmptyAreaDrawing = ovFrom >= candleCount + 2;
  const ovFinalWindow = isEmptyAreaDrawing
    ? clampLogicalWindow(
        ovFrom - Math.max(4, ovRawSpan * 0.14),
        ovTo + Math.max(6, ovRawSpan * 0.16)
      )
    : ovTo < candleCount - 35
      ? clampLogicalWindow(ovFrom - Math.max(4, ovRawSpan * 0.16), ovTo + Math.max(8, ovRawSpan * 0.22))
      : clampLogicalWindow(
          ovFrom - Math.max(4, ovRawSpan * 0.14),
          Math.max(ovTo + Math.max(6, ovRawSpan * 0.2), candleCount + 4)
        );
  const ovPrices = isEmptyAreaDrawing
    ? padPriceBounds(ovMinP, ovMaxP)
    : mergeWithCandles(ovFinalWindow.from, ovFinalWindow.to, ovMinP, ovMaxP);

  const overviewBounds: AiCameraBounds = {
    fromLogical: ovFinalWindow.from,
    toLogical: ovFinalWindow.to,
    minPrice: ovPrices.minPrice,
    maxPrice: ovPrices.maxPrice,
  };

  const keyframes: AiCameraKeyframe[] = [];

  // Multi-worker mode: smoothly frame the whole scene immediately so every worker is visible in parallel
  if (anim.items.length >= 2) {
    const spanDiff =
      Math.abs(overviewBounds.fromLogical - initialRange.from) +
      Math.abs(overviewBounds.toLogical - initialRange.to);
    const priceSpan = Math.max(1e-6, initialPriceBounds.maxPrice - initialPriceBounds.minPrice);
    const priceDiff =
      Math.abs(overviewBounds.minPrice - initialPriceBounds.minPrice) +
      Math.abs(overviewBounds.maxPrice - initialPriceBounds.maxPrice);
    const needsFraming = spanDiff > 2.5 || priceDiff > priceSpan * 0.14;

    const frameDur = needsFraming ? 860 : 360;
    const actionLabel = needsFraming
      ? classifyCameraAction(
          initialRange.from,
          initialRange.to,
          overviewBounds.fromLogical,
          overviewBounds.toLogical,
          false
        )
      : 'Overview';

    keyframes.push({
      startMs: needsFraming ? 80 : 0,
      endMs: (needsFraming ? 80 : 0) + frameDur,
      fromLogical: overviewBounds.fromLogical,
      toLogical: overviewBounds.toLogical,
      minPrice: overviewBounds.minPrice,
      maxPrice: overviewBounds.maxPrice,
      actionLabel,
      isOverview: !needsFraming,
    });

    return {
      active: true,
      cancelled: false,
      symbolId: anim.symbolId,
      initialFromLogical: initialRange.from,
      initialToLogical: initialRange.to,
      initialMinPrice: initialPriceBounds.minPrice,
      initialMaxPrice: initialPriceBounds.maxPrice,
      keyframes,
      overviewBounds,
      totalCameraDurationMs: (needsFraming ? 80 : 0) + frameDur,
    };
  }

  // Single-item mode: keep calm follow-hand focus + final Overview
  const item = anim.items[0];
  const b = itemBoundsList[0];
  let prevFrom = initialRange.from;
  let prevTo = initialRange.to;

  if (b) {
    const itemSpan = Math.max(1, b.toLogical - b.fromLogical);
    const currentSpan = Math.max(1, prevTo - prevFrom);
    const isFarOutHoriz = b.fromLogical < prevFrom || b.toLogical > prevTo;
    const isTooWide = itemSpan > currentSpan * 0.86;
    if (isFarOutHoriz || isTooWide) {
      const endWin = clampLogicalWindow(
        b.toLogical - Math.max(minBars * 0.72, 18),
        b.toLogical + Math.max(10, minBars * 0.38)
      );
      const endPrices = mergeWithCandles(endWin.from, endWin.to, b.minPrice, b.maxPrice);
      keyframes.push({
        startMs: 0,
        endMs: Math.max(420, Math.round(item.durationMs * 0.8)),
        fromLogical: endWin.from,
        toLogical: endWin.to,
        minPrice: endPrices.minPrice,
        maxPrice: endPrices.maxPrice,
        actionLabel: classifyCameraAction(prevFrom, prevTo, endWin.from, endWin.to, false),
      });
      prevFrom = endWin.from;
      prevTo = endWin.to;
    }
  }

  const overviewStart = Math.max(
    keyframes.length > 0 ? keyframes[keyframes.length - 1].endMs + 40 : anim.totalDurationMs,
    anim.totalDurationMs + 40
  );
  const overviewDuration = 680;
  keyframes.push({
    startMs: overviewStart,
    endMs: overviewStart + overviewDuration,
    fromLogical: overviewBounds.fromLogical,
    toLogical: overviewBounds.toLogical,
    minPrice: overviewBounds.minPrice,
    maxPrice: overviewBounds.maxPrice,
    actionLabel: 'Overview',
    isOverview: true,
  });

  return {
    active: true,
    cancelled: false,
    symbolId: anim.symbolId,
    initialFromLogical: initialRange.from,
    initialToLogical: initialRange.to,
    initialMinPrice: initialPriceBounds.minPrice,
    initialMaxPrice: initialPriceBounds.maxPrice,
    keyframes,
    overviewBounds,
    totalCameraDurationMs: overviewStart + overviewDuration,
  };
}

/**
 * Evaluates the smoothly interpolated chart camera frame at `nowMs`.
 */
export function evaluateAiCameraFrame(
  plan: AiCameraPlan,
  nowMs: number,
  startedAtMs: number
): AiCameraSample | null {
  if (!plan.active || plan.cancelled || plan.keyframes.length === 0) return null;
  const elapsed = Math.max(0, nowMs - startedAtMs);

  let fromA = plan.initialFromLogical;
  let toA = plan.initialToLogical;
  let minPA = plan.initialMinPrice;
  let maxPA = plan.initialMaxPrice;

  for (let i = 0; i < plan.keyframes.length; i++) {
    const kf = plan.keyframes[i];
    if (elapsed < kf.startMs) {
      return {
        fromLogical: fromA,
        toLogical: toA,
        minPrice: minPA,
        maxPrice: maxPA,
        actionLabel: null,
        isOverview: false,
        isDone: false,
      };
    }
    if (elapsed <= kf.endMs) {
      const t = easeInOutQuart((elapsed - kf.startMs) / Math.max(1, kf.endMs - kf.startMs));
      return {
        fromLogical: fromA + (kf.fromLogical - fromA) * t,
        toLogical: toA + (kf.toLogical - toA) * t,
        minPrice: minPA + (kf.minPrice - minPA) * t,
        maxPrice: maxPA + (kf.maxPrice - maxPA) * t,
        actionLabel: kf.actionLabel,
        isOverview: Boolean(kf.isOverview),
        isDone: false,
      };
    }
    fromA = kf.fromLogical;
    toA = kf.toLogical;
    minPA = kf.minPrice;
    maxPA = kf.maxPrice;
  }

  return {
    fromLogical: fromA,
    toLogical: toA,
    minPrice: minPA,
    maxPrice: maxPA,
    actionLabel: 'Overview',
    isOverview: true,
    isDone: true,
  };
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeInOutQuart(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 8 * c * c * c * c : 1 - Math.pow(-2 * c + 2, 4) / 2;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function trimLabel(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim();
  if (!clean) return fallback;
  return clean.length > 16 ? clean.slice(0, 15).trimEnd() + '…' : clean;
}

function deriveShortToolLabel(stroke: PenStroke): string {
  const raw = (stroke.labelText || '').trim();
  if (raw) return trimLabel(raw, 'AI');
  switch (stroke.toolId) {
    case 'trendline':
      return 'Trend';
    case 'ray':
      return 'Ray';
    case 'info_line':
      return 'Info';
    case 'extended_line':
      return 'Ext Line';
    case 'trend_angle':
      return 'Angle';
    case 'horizontal_ray':
      return 'Break';
    case 'horizontal':
      return 'Level';
    case 'vertical':
      return 'Waktu';
    case 'parallel_channel':
    case 'disjoint_channel':
    case 'flat_top_bottom':
    case 'regression_trend':
      return 'Channel';
    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'modified_schiff_pitchfork':
    case 'inside_pitchfork':
      return 'Pitchfork';
    case 'rectangle':
    case 'rotated_rectangle':
      return 'Zone';
    case 'fib_retracement':
      return 'Fib';
    case 'fib_extension':
      return 'Fib Ext';
    case 'fib_channel':
    case 'fib_timezone':
    case 'fib_speed_fan':
    case 'fib_trend_time':
    case 'fib_circles':
    case 'fib_spiral':
    case 'fib_arcs':
    case 'fib_wedge':
    case 'pitchfan':
      return 'Fib';
    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed':
    case 'gann_fan':
      return 'Gann';
    case 'xabcd':
    case 'cypher':
    case 'abcd':
    case 'three_drives':
      return 'Harmonic';
    case 'head_shoulders':
      return 'H&S';
    case 'triangle_pattern':
    case 'triangle':
      return 'Triangle';
    case 'elliott_impulse':
    case 'elliott_correction':
    case 'elliott_triangle':
    case 'elliott_double_combo':
    case 'elliott_triple_combo':
      return 'Elliott';
    case 'long_position':
      return 'BUY RR';
    case 'short_position':
      return 'SELL RR';
    case 'forecast':
      return 'Forecast';
    case 'bars_pattern':
    case 'ghost_feed':
    case 'projection':
      return 'Proyeksi';
    case 'anchored_vwap':
      return 'VWAP';
    case 'fixed_range_vp':
    case 'anchored_vp':
      return 'VP';
    case 'price_range':
    case 'date_range':
    case 'date_price_range':
      return 'Range';
    case 'arrow':
    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
      return 'Target';
    case 'table':
      return 'Tabel';
    case 'callout':
    case 'note':
    case 'price_note':
    case 'comment':
    case 'price_label':
    case 'text':
    case 'anchored_text':
      return 'Label';
    case 'ai_sandbox':
      return 'Diagram';
    default:
      return 'AI';
  }
}

function deriveSandboxShapeLabel(kind: string, label?: string): string {
  if (label && label.trim()) return trimLabel(label, 'AI');
  switch (kind) {
    case 'zone':
    case 'rect':
      return 'Zona';
    case 'level':
      return 'Level';
    case 'line':
    case 'ray':
      return 'Garis';
    case 'arrow':
      return 'Proyeksi';
    case 'polyline':
    case 'polygon':
      return 'Struktur';
    case 'circle':
    case 'ellipse':
      return 'Area';
    case 'badge':
    case 'callout':
    case 'text':
      return 'Label';
    default:
      return 'Diagram';
  }
}

interface RawScheduledTask {
  stroke: PenStroke;
  sandboxShapeIndex?: number;
  durationMs: number;
  holdAfterMs: number;
  shortLabel: string;
  accentColor: string;
  /** Lower tier starts slightly earlier in the wave (structure/zones -> lines -> labels) */
  waveTier: number;
  orderIndex: number;
}

/**
 * Builds a multi-worker parallel drawing timeline so EVERY label, line, zone,
 * polyline, and chart tool is animated concurrently by its own AI worker cursor.
 */
export function createAiDrawingAnimationState(
  symbolId: string,
  strokes: PenStroke[],
  nowMs: number = performance.now()
): AiDrawingAnimationState {
  const tasks: RawScheduledTask[] = [];
  let orderIndex = 0;

  for (const stroke of strokes) {
    if (
      stroke.toolId === 'ai_sandbox' &&
      Array.isArray(stroke.sandboxShapes) &&
      stroke.sandboxShapes.length > 0
    ) {
      for (let i = 0; i < stroke.sandboxShapes.length; i++) {
        const sh = stroke.sandboxShapes[i];
        const kind = sh?.kind || 'line';
        const isTextual = kind === 'text' || kind === 'badge' || kind === 'callout';
        const isZone = kind === 'zone' || kind === 'rect' || kind === 'polygon' || kind === 'circle' || kind === 'ellipse';
        const isPolyline = kind === 'polyline';

        const durationMs = isPolyline
          ? 1520
          : isZone
            ? 1280
            : isTextual
              ? 880
              : 1180;
        const holdAfterMs = isTextual ? 420 : 300;
        const waveTier = isZone || isPolyline ? 0 : isTextual ? 2 : 1;

        tasks.push({
          stroke,
          sandboxShapeIndex: i,
          durationMs,
          holdAfterMs,
          shortLabel: deriveSandboxShapeLabel(kind, sh?.label),
          accentColor: sh?.color || stroke.color || '#089981',
          waveTier,
          orderIndex: orderIndex++,
        });
      }
      continue;
    }

    const isComplex =
      stroke.toolId === 'long_position' ||
      stroke.toolId === 'short_position' ||
      stroke.toolId === 'fib_retracement' ||
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'parallel_channel' ||
      (stroke.points && stroke.points.length >= 3);
    const isTextTool =
      stroke.toolId === 'callout' ||
      stroke.toolId === 'note' ||
      stroke.toolId === 'price_note' ||
      stroke.toolId === 'comment' ||
      stroke.toolId === 'price_label' ||
      stroke.toolId === 'text' ||
      stroke.toolId === 'anchored_text';

    tasks.push({
      stroke,
      durationMs: isTextTool ? 880 : isComplex ? 1420 : 1200,
      holdAfterMs: isTextTool ? 400 : 300,
      shortLabel: deriveShortToolLabel(stroke),
      accentColor: stroke.color || '#089981',
      waveTier: isTextTool ? 2 : isComplex ? 0 : 1,
      orderIndex: orderIndex++,
    });
  }

  // Sort gently by wave tier while preserving original order inside each tier
  const ordered = [...tasks].sort((a, b) =>
    a.waveTier !== b.waveTier ? a.waveTier - b.waveTier : a.orderIndex - b.orderIndex
  );

  const workerCount = Math.min(Math.max(ordered.length, 0), MAX_PARALLEL_WORKERS);
  const workerFreeAtMs = new Array<number>(workerCount).fill(80);
  // Subtle natural cascade stagger so the team fans out visibly right away
  const staggerMs =
    ordered.length <= 4
      ? 110
      : ordered.length <= 10
        ? 85
        : Math.max(45, Math.round(820 / ordered.length));

  const items: AiDrawingAnimationItem[] = [];

  for (let i = 0; i < ordered.length; i++) {
    const task = ordered[i];
    let assignedWorker = i;
    let startDelayMs = 80 + i * staggerMs;

    if (i >= MAX_PARALLEL_WORKERS) {
      // Recycle whichever worker finishes earliest when a diagram has >16 elements
      let bestSlot = 0;
      let bestTime = workerFreeAtMs[0];
      for (let w = 1; w < workerCount; w++) {
        if (workerFreeAtMs[w] < bestTime) {
          bestTime = workerFreeAtMs[w];
          bestSlot = w;
        }
      }
      assignedWorker = bestSlot;
      startDelayMs = Math.max(startDelayMs, bestTime + 60);
    }

    workerFreeAtMs[assignedWorker] = startDelayMs + task.durationMs + task.holdAfterMs;

    items.push({
      stroke: task.stroke,
      sandboxShapeIndex: task.sandboxShapeIndex,
      workerId: assignedWorker,
      startDelayMs,
      durationMs: task.durationMs,
      holdAfterMs: task.holdAfterMs,
      shortLabel: task.shortLabel,
      accentColor: task.accentColor,
    });
  }

  const lastEnd =
    items.length > 0
      ? Math.max(...items.map((it) => it.startDelayMs + it.durationMs + it.holdAfterMs))
      : 0;

  return {
    active: items.length > 0,
    symbolId,
    startedAtMs: nowMs,
    totalDurationMs: lastEnd,
    fadeOutMs: WORKER_FADE_OUT_MS + 180,
    workerCount,
    items,
  };
}

export function getAiAnimStrokeProgress(
  anim: AiDrawingAnimationState | null,
  strokeId: string,
  nowMs: number
): number {
  if (!anim || !anim.active) return 1;
  const item = anim.items.find(
    (it) => it.stroke.id === strokeId && it.sandboxShapeIndex === undefined
  );
  if (!item) return 1;
  const elapsed = nowMs - anim.startedAtMs - item.startDelayMs;
  if (elapsed <= 0) return 0;
  if (elapsed >= item.durationMs) return 1;
  return easeInOutCubic(elapsed / item.durationMs);
}

/**
 * Returns the individual eased drawing progress (0..1) for a single shape inside an ai_sandbox stroke.
 */
export function getAiAnimSandboxShapeProgress(
  anim: AiDrawingAnimationState | null,
  strokeId: string,
  shapeIndex: number,
  nowMs: number
): number {
  if (!anim || !anim.active) return 1;
  const item = anim.items.find(
    (it) => it.stroke.id === strokeId && it.sandboxShapeIndex === shapeIndex
  );
  if (!item) return 1;
  const elapsed = nowMs - anim.startedAtMs - item.startDelayMs;
  if (elapsed <= 0) return 0;
  if (elapsed >= item.durationMs) return 1;
  return easeInOutCubic(elapsed / item.durationMs);
}

/**
 * Evaluates a point & tangent angle along a multi-vertex polyline at normalized progress t (0..1).
 */
function samplePolylinePath(
  pts: Array<{ x: number; y: number }>,
  t: number
): { tipX: number; tipY: number; angleRad: number; fullSegs: number; frac: number } {
  const segCount = Math.max(1, pts.length - 1);
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * segCount;
  const fullSegs = Math.min(segCount - 1, Math.floor(scaled));
  const frac = clamped >= 1 ? 1 : scaled - fullSegs;
  const a = pts[fullSegs];
  const b = pts[fullSegs + 1] || a;
  return {
    tipX: a.x + (b.x - a.x) * frac,
    tipY: a.y + (b.y - a.y) * frac,
    angleRad: Math.atan2(b.y - a.y, b.x - a.x),
    fullSegs,
    frac,
  };
}

interface WorkerBadgeRenderTask {
  workerId: number;
  cx: number;
  cy: number;
  angleRad: number;
  color: string;
  label: string;
  alpha: number;
  pillW: number;
  pillH: number;
  bx: number;
  by: number;
  isComplete: boolean;
  isMulti: boolean;
}

/**
 * Lightweight vertical nudge so neighboring worker pills never pile on top of each other.
 */
function resolveWorkerPillCollisions(
  tasks: WorkerBadgeRenderTask[],
  chartDrawWidth: number,
  chartDrawHeight: number
) {
  if (tasks.length <= 1) return;
  const gap = 3;
  const minY = chartDrawWidth < 520 ? 112 : 12;
  const maxY = Math.max(minY + 40, chartDrawHeight - 54);
  const sorted = [...tasks].sort((a, b) => a.by - b.by || a.bx - b.bx);

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        const overlapX = a.bx < b.bx + b.pillW + gap && a.bx + a.pillW + gap > b.bx;
        const overlapY = a.by < b.by + b.pillH + gap && a.by + a.pillH + gap > b.by;
        if (!overlapX || !overlapY) continue;

        const pushNeeded = a.by + a.pillH + gap - b.by;
        if (pushNeeded > 0) {
          const half = pushNeeded * 0.52;
          if (a.by - half >= minY) {
            a.by -= half;
            b.by = Math.min(maxY - b.pillH, b.by + pushNeeded - half);
          } else {
            b.by = Math.min(maxY - b.pillH, a.by + a.pillH + gap);
          }
          a.by = Math.max(minY, Math.min(maxY - a.pillH, a.by));
          a.bx = Math.max(4, Math.min(chartDrawWidth - a.pillW - 4, a.bx));
          b.bx = Math.max(4, Math.min(chartDrawWidth - b.pillW - 4, b.bx));
        }
      }
    }
  }
}

/**
 * Draw a crisp glowing MasterFX AI worker cursor arrow with a compact rounded pill badge.
 */
function drawAiWorkerCursor(
  ctx: CanvasRenderingContext2D,
  task: WorkerBadgeRenderTask,
  isDark: boolean,
  chartDrawWidth: number,
  chartDrawHeight: number
) {
  const { cx, cy, angleRad, color, label, alpha, pillW, pillH, bx, by, isComplete, isMulti } = task;
  if (alpha <= 0.01) return;

  const px = Math.max(6, Math.min(chartDrawWidth - 6, cx));
  const py = Math.max(6, Math.min(chartDrawHeight - 6, cy));

  ctx.save();
  ctx.globalAlpha = alpha;

  // Soft outer glow halo around the active pen tip
  const haloR = isMulti ? (isComplete ? 14 : 18) : 24;
  const haloGrad = ctx.createRadialGradient(px, py, 0, px, py, haloR);
  haloGrad.addColorStop(0, `${color}${isComplete ? '66' : '99'}`);
  haloGrad.addColorStop(0.5, `${color}2b`);
  haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(px, py, haloR, 0, Math.PI * 2);
  ctx.fill();

  // Crisp glowing tip dot
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = color;
  ctx.shadowBlur = isMulti ? 8 : 12;
  ctx.beginPath();
  ctx.arc(px, py, isMulti ? 2.5 : 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Directional cursor arrow trailing behind the pen tip
  ctx.save();
  ctx.translate(px + (isMulti ? 5 : 8), py + (isMulti ? 5 : 8));
  const clampedAngle = Number.isFinite(angleRad)
    ? Math.atan2(Math.sin(angleRad), Math.cos(angleRad))
    : -Math.PI * 0.75;
  ctx.rotate(clampedAngle * 0.14 - 0.18);
  const scale = isMulti ? 0.84 : 1;
  ctx.scale(scale, scale);
  ctx.shadowColor = color;
  ctx.shadowBlur = isMulti ? 7 : 10;
  ctx.fillStyle = isDark ? '#f8fafc' : '#131722';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(13, 5.5);
  ctx.lineTo(7.4, 7.6);
  ctx.lineTo(5.2, 13.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Sleek rounded badge pill beside the cursor
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = isMulti ? 7 : 12;
  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(bx, by, pillW, pillH, 999);
  } else {
    ctx.rect(bx, by, pillW, pillH);
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  if (isMulti) {
    // Tiny colored worker dot inside pill for crisp scanning
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(bx + 8.5, by + pillH / 2, 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 9px "Plus Jakarta Sans", "JetBrains Mono", sans-serif';
    ctx.fillStyle = isDark ? '#f8fafc' : '#131722';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 14.5, by + pillH / 2 + 0.4);
  } else {
    ctx.font = '700 10px "Plus Jakarta Sans", "JetBrains Mono", sans-serif';
    ctx.fillStyle = isDark ? '#f8fafc' : '#131722';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + pillW / 2, by + pillH / 2 + 0.5);
  }

  ctx.restore();
}

/**
 * Renders one subtle floating top-center camera pill during pan/zoom/overview moves,
 * completely separate from individual worker cursors so labels stay clean.
 */
function drawCameraHudPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  activeWorkers: number,
  alpha: number,
  isDark: boolean,
  chartDrawWidth: number,
  chartDrawHeight: number
) {
  if (alpha <= 0.01) return;
  const label = activeWorkers >= 2 ? `${text} · ${activeWorkers} pekerja` : text;
  ctx.save();
  ctx.globalAlpha = Math.min(0.95, alpha);
  ctx.font = '700 9.5px "Plus Jakarta Sans", "JetBrains Mono", sans-serif';
  const tw = ctx.measureText(label).width;
  const pillW = tw + 24;
  const pillH = 22;
  const isCompactMobile = chartDrawWidth < 520;
  const bx = Math.max(8, Math.min(chartDrawWidth - pillW - 8, (chartDrawWidth - pillW) / 2));
  // On mobile, sit cleanly above the bottom time axis so it never collides with SELL/BUY/SPREAD headers
  const by = isCompactMobile
    ? Math.max(120, chartDrawHeight - 66)
    : 14;

  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.9)';
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(19, 23, 34, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(bx, by, pillW, pillH, 999);
  } else {
    ctx.rect(bx, by, pillW, pillH);
  }
  ctx.fill();
  ctx.stroke();

  // Subtle live dot
  ctx.fillStyle = '#089981';
  ctx.beginPath();
  ctx.arc(bx + 9.5, by + pillH / 2, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isDark ? '#e2e8f0' : '#131722';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, bx + 16, by + pillH / 2 + 0.4);
  ctx.restore();
}

export interface RenderAiAnimationFrameParams {
  ctx: CanvasRenderingContext2D;
  anim: AiDrawingAnimationState;
  nowMs: number;
  chartDrawWidth: number;
  chartDrawHeight: number;
  isDark: boolean;
  particles: AiSparkParticle[];
  cameraActionLabel?: AiCameraActionLabel | null;
  resolvePointScreen: (stroke: PenStroke, ptIndex: number) => { x: number; y: number } | null;
  resolvePriceY: (price: number) => number | null;
  resolveSandboxShapeAnchor?: (
    stroke: PenStroke,
    shapeIndex: number
  ) => AiScreenAnchor | null;
}

/**
 * Renders ALL concurrent AI drawing workers (each label, line, zone, polyline, and tool),
 * glowing pen trails, point-pulse rings, subtle sparks, and optional top camera pill.
 * Returns `true` while any worker or particle is still active (needs another rAF frame).
 */
export function renderAiDrawingAnimationOverlay(params: RenderAiAnimationFrameParams): boolean {
  const {
    ctx,
    anim,
    nowMs,
    chartDrawWidth,
    chartDrawHeight,
    isDark,
    particles,
    cameraActionLabel,
    resolvePointScreen,
    resolvePriceY,
    resolveSandboxShapeAnchor,
  } = params;

  const elapsedTotal = nowMs - anim.startedAtMs;
  const globalFadeOutStart = anim.totalDurationMs;
  const globalFadeAlpha =
    elapsedTotal > globalFadeOutStart
      ? Math.max(0, 1 - (elapsedTotal - globalFadeOutStart) / Math.max(1, anim.fadeOutMs))
      : 1;

  if (globalFadeAlpha <= 0 && particles.length === 0) {
    return false;
  }

  // Delta-time scaling for silky consistent particle physics across 60Hz/90Hz/120Hz screens
  const prevMs = typeof anim.lastFrameMs === 'number' ? anim.lastFrameMs : nowMs - 16.67;
  const dtMs = Math.max(4, Math.min(48, nowMs - prevMs));
  const dtScale = dtMs / 16.67;
  anim.lastFrameMs = nowMs;

  // Update & render subtle spark particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dtMs;
    if (p.life >= p.maxLife) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dtScale;
    p.y += p.vy * dtScale;
    p.vy += 0.024 * dtScale;
    const lifeRatio = p.life / p.maxLife;
    const pAlpha = Math.max(0, (1 - lifeRatio) * (1 - lifeRatio)) * 0.78;
    ctx.save();
    ctx.globalAlpha = pAlpha;
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const clampX = (v: number) => Math.max(10, Math.min(chartDrawWidth - 14, v));
  const clampY = (v: number) => Math.max(14, Math.min(chartDrawHeight - 28, v));

  const isMultiMode = anim.items.length >= 2;
  const badgeTasks: WorkerBadgeRenderTask[] = [];
  let activeDrawingWorkers = 0;

  // Compute anchor and render trail for EVERY active/holding worker simultaneously
  for (let i = 0; i < anim.items.length; i++) {
    const item = anim.items[i];
    const localElapsed = elapsedTotal - item.startDelayMs;
    const finishMs = item.durationMs + item.holdAfterMs;
    const exitEndMs = finishMs + WORKER_FADE_OUT_MS;

    // Not started yet, or completely faded out after finishing
    if (localElapsed < 0 || localElapsed > exitEndMs) continue;

    // Per-worker fade-in & fade-out lifecycle
    const fadeIn = localElapsed < WORKER_FADE_IN_MS ? easeOutCubic(localElapsed / WORKER_FADE_IN_MS) : 1;
    const fadeOut =
      localElapsed > finishMs
        ? Math.max(0, 1 - (localElapsed - finishMs) / WORKER_FADE_OUT_MS)
        : 1;
    const workerAlpha = fadeIn * fadeOut * globalFadeAlpha;
    if (workerAlpha <= 0.015) continue;

    const isComplete = localElapsed >= item.durationMs;
    if (!isComplete) activeDrawingWorkers += 1;

    const rawT = Math.max(0, Math.min(1, localElapsed / Math.max(1, item.durationMs)));
    const t = easeInOutCubic(rawT);

    // Resolve screen anchor for this specific item (sandbox shape or standard tool stroke)
    const s = item.stroke;
    let anchor: AiScreenAnchor | null = null;

    if (typeof item.sandboxShapeIndex === 'number' && resolveSandboxShapeAnchor) {
      const shAnchor = resolveSandboxShapeAnchor(s, item.sandboxShapeIndex);
      if (shAnchor) {
        anchor = {
          x0: clampX(shAnchor.x0),
          y0: clampY(shAnchor.y0),
          x1: clampX(shAnchor.x1),
          y1: clampY(shAnchor.y1),
          isBox: shAnchor.isBox,
          isPoint: shAnchor.isPoint,
          pathPoints: shAnchor.pathPoints?.map((pt) => ({ x: clampX(pt.x), y: clampY(pt.y) })),
          ellipse: shAnchor.ellipse,
        };
      }
    } else {
      const p0 = resolvePointScreen(s, 0);
      const p1 = s.points.length > 1 ? resolvePointScreen(s, s.points.length - 1) : null;
      const toolId = s.toolId || '';

      if (toolId === 'horizontal') {
        const y = p0?.y ?? (typeof s.points[0]?.price === 'number' ? resolvePriceY(s.points[0].price) : null);
        if (y !== null) {
          anchor = {
            x0: 16,
            y0: clampY(y),
            x1: Math.max(60, chartDrawWidth - 20),
            y1: clampY(y),
            isBox: false,
          };
        }
      } else if (toolId === 'horizontal_ray') {
        const y = p0?.y ?? (typeof s.points[0]?.price === 'number' ? resolvePriceY(s.points[0].price) : null);
        if (y !== null) {
          const sx = p0 ? clampX(p0.x) : chartDrawWidth * 0.35;
          anchor = {
            x0: sx,
            y0: clampY(y),
            x1: Math.max(sx + 40, chartDrawWidth - 18),
            y1: clampY(y),
            isBox: false,
          };
        }
      } else if (s.points.length >= 3) {
        const resolvedPath: Array<{ x: number; y: number }> = [];
        for (let pi = 0; pi < s.points.length; pi++) {
          const rp = resolvePointScreen(s, pi);
          if (rp) resolvedPath.push({ x: clampX(rp.x), y: clampY(rp.y) });
        }
        if (resolvedPath.length >= 2) {
          const first = resolvedPath[0];
          const last = resolvedPath[resolvedPath.length - 1];
          anchor = {
            x0: first.x,
            y0: first.y,
            x1: last.x,
            y1: last.y,
            isBox: false,
            pathPoints: resolvedPath,
          };
        }
      } else if (p0 && p1) {
        anchor = {
          x0: clampX(p0.x),
          y0: clampY(p0.y),
          x1: clampX(p1.x),
          y1: clampY(p1.y),
          isBox: toolId === 'rectangle' || toolId === 'long_position' || toolId === 'short_position',
        };
      } else if (p0) {
        anchor = {
          x0: clampX(p0.x),
          y0: clampY(p0.y),
          x1: clampX(p0.x),
          y1: clampY(p0.y),
          isBox: false,
          isPoint: true,
        };
      }
    }

    if (!anchor) continue;

    let tipX = anchor.x0;
    let tipY = anchor.y0;
    let cursorAngle = 0;

    if (anchor.ellipse) {
      const { cx, cy, rx, ry } = anchor.ellipse;
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * t;
      tipX = clampX(cx + rx * Math.cos(endAngle));
      tipY = clampY(cy + ry * Math.sin(endAngle));
      cursorAngle = endAngle + Math.PI / 2;

      if (!isComplete) {
        const tailStart = Math.max(startAngle, endAngle - Math.PI * 0.45);
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.shadowColor = item.accentColor;
        ctx.shadowBlur = 7;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.8 * workerAlpha;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, tailStart, endAngle);
        ctx.stroke();
        ctx.restore();
      }
    } else if (anchor.pathPoints && anchor.pathPoints.length >= 2) {
      const sampled = samplePolylinePath(anchor.pathPoints, t);
      tipX = sampled.tipX;
      tipY = sampled.tipY;
      cursorAngle = sampled.angleRad;

      if (!isComplete) {
        const segCount = anchor.pathPoints.length - 1;
        const tailT = Math.max(0, t - Math.min(0.28, 0.9 / segCount));
        const tailSample = samplePolylinePath(anchor.pathPoints, tailT);
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.shadowColor = item.accentColor;
        ctx.shadowBlur = 7;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.82 * workerAlpha;
        ctx.beginPath();
        ctx.moveTo(tailSample.tipX, tailSample.tipY);
        for (let si = tailSample.fullSegs + 1; si <= sampled.fullSegs; si++) {
          const vp = anchor.pathPoints[si];
          if (vp) ctx.lineTo(vp.x, vp.y);
        }
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        ctx.restore();
      }
    } else if (anchor.isPoint) {
      // Smooth organic hand-approach glide into the label anchor before settling
      const approachT = easeOutCubic(Math.min(1, rawT / 0.35));
      const glideOffset = (1 - approachT) * 14;
      const curveLift = Math.sin(approachT * Math.PI) * 3;
      tipX = clampX(anchor.x0 + glideOffset * 0.65);
      tipY = clampY(anchor.y0 - glideOffset - curveLift);
      cursorAngle = -Math.PI * 0.75 + (1 - approachT) * 0.28;

      // Crisp expanding pulse ring as each text/badge/callout label settles in
      if (!isComplete) {
        const ringT = easeOutCubic(Math.max(0, (rawT - 0.15) / 0.85));
        if (ringT > 0) {
          const radius = 3 + ringT * 15;
          ctx.save();
          ctx.strokeStyle = item.accentColor;
          ctx.lineWidth = 1.25;
          ctx.globalAlpha = Math.max(0, (1 - ringT) * 0.75) * workerAlpha;
          ctx.beginPath();
          ctx.arc(anchor.x0, anchor.y0, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    } else {
      tipX = anchor.x0 + (anchor.x1 - anchor.x0) * t;
      const midY = (anchor.y0 + anchor.y1) / 2;
      tipY = anchor.isBox ? midY : anchor.y0 + (anchor.y1 - anchor.y0) * t;
      cursorAngle = Math.atan2(anchor.y1 - anchor.y0, anchor.x1 - anchor.x0);

      if (!isComplete) {
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.shadowColor = item.accentColor;
        ctx.shadowBlur = 6;
        ctx.lineWidth = anchor.isBox ? 1.4 : 1.5;
        ctx.globalAlpha = 0.8 * workerAlpha;
        if (anchor.isBox) {
          const yTop = Math.min(anchor.y0, anchor.y1);
          const yBot = Math.max(anchor.y0, anchor.y1);
          // Soft manual-drag highlighter sweep behind the moving box edge
          const sweepW = Math.min(28, Math.max(8, Math.abs(tipX - anchor.x0)));
          const grad = ctx.createLinearGradient(tipX - sweepW, 0, tipX, 0);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, `${item.accentColor}2e`);
          ctx.fillStyle = grad;
          ctx.fillRect(tipX - sweepW, yTop, sweepW, Math.max(2, yBot - yTop));

          ctx.beginPath();
          ctx.moveTo(tipX, yTop);
          ctx.lineTo(tipX, yBot);
          ctx.stroke();
        } else {
          const tailT = Math.max(0, t - 0.3);
          ctx.beginPath();
          ctx.moveTo(
            anchor.x0 + (anchor.x1 - anchor.x0) * tailT,
            anchor.y0 + (anchor.y1 - anchor.y0) * tailT
          );
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Subtle confirmation pulse ring right when a worker finishes sketching its line/zone/polyline
    if (isComplete && !anchor.isPoint) {
      const doneElapsed = localElapsed - item.durationMs;
      if (doneElapsed >= 0 && doneElapsed <= 280) {
        const sr = easeOutCubic(doneElapsed / 280);
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = Math.max(0, (1 - sr) * 0.65) * workerAlpha;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3 + sr * 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Subtle spark emission per active worker (capped globally for smooth 60fps on mobile)
    const sparkChance = activeDrawingWorkers > 6 ? 0.16 : activeDrawingWorkers > 3 ? 0.28 : 0.42;
    if (!isComplete && particles.length < MAX_SPARK_PARTICLES && Math.random() < sparkChance) {
      particles.push({
        x: tipX,
        y: tipY,
        vx: (Math.random() - 0.5) * 1.15,
        vy: -0.35 - Math.random() * 0.85,
        life: 0,
        maxLife: 280 + Math.random() * 220,
        color: item.accentColor,
        size: 0.8 + Math.random() * 1.2,
      });
    }

    // Prepare compact badge geometry for collision resolution
    const pillLabel = isMultiMode
      ? item.shortLabel
      : item.shortLabel
        ? `AI · ${item.shortLabel}`
        : 'AI';
    ctx.font = isMultiMode
      ? '700 9px "Plus Jakarta Sans", "JetBrains Mono", sans-serif'
      : '700 10px "Plus Jakarta Sans", "JetBrains Mono", sans-serif';
    const tw = ctx.measureText(pillLabel).width;
    const pillW = isMultiMode ? tw + 22 : tw + 18;
    const pillH = isMultiMode ? 18 : 22;
    const offsetX = isMultiMode ? 14 : 22;
    const flipLeft = tipX + offsetX + pillW > chartDrawWidth - 6;
    const bx = flipLeft ? Math.max(4, tipX - pillW - (isMultiMode ? 8 : 14)) : Math.min(chartDrawWidth - pillW - 4, tipX + offsetX);
    const minPillY = chartDrawWidth < 520 ? 112 : 6;
    const by = Math.max(minPillY, Math.min(chartDrawHeight - pillH - 48, tipY + (isMultiMode ? 10 : 16)));

    badgeTasks.push({
      workerId: item.workerId,
      cx: tipX,
      cy: tipY,
      angleRad: cursorAngle,
      color: item.accentColor,
      label: pillLabel,
      alpha: workerAlpha,
      pillW,
      pillH,
      bx,
      by,
      isComplete,
      isMulti: isMultiMode,
    });
  }

  // Gently nudge overlapping worker pills apart so every label stays legible
  resolveWorkerPillCollisions(badgeTasks, chartDrawWidth, chartDrawHeight);

  // Draw active workers last so actively sketching tips stay crisp above fading ones
  badgeTasks.sort((a, b) => (a.isComplete === b.isComplete ? a.workerId - b.workerId : a.isComplete ? -1 : 1));
  for (const task of badgeTasks) {
    drawAiWorkerCursor(ctx, task, isDark, chartDrawWidth, chartDrawHeight);
  }

  // Subtle single camera/team status pill (never cluttering individual worker cursors or mobile headers)
  if (cameraActionLabel || activeDrawingWorkers >= 2) {
    const hudText =
      cameraActionLabel && cameraActionLabel !== 'Overview'
        ? `AI · ${cameraActionLabel}`
        : activeDrawingWorkers >= 2
          ? 'AI · Menggambar'
          : 'AI · Overview';
    drawCameraHudPill(
      ctx,
      hudText,
      activeDrawingWorkers,
      globalFadeAlpha,
      isDark,
      chartDrawWidth,
      chartDrawHeight
    );
  }

  return elapsedTotal < anim.totalDurationMs + anim.fadeOutMs || particles.length > 0;
}
