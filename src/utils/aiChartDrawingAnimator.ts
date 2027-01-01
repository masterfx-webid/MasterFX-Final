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

export const AI_DRAWING_STATE_EVENT = 'mfx:ai-drawing-state';

export interface AiDrawingLiveState {
  active: boolean;
  activeWorkers: number;
}

export function emitAiDrawingLiveState(state: AiDrawingLiveState): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent<AiDrawingLiveState>(AI_DRAWING_STATE_EVENT, { detail: state }));
  } catch {
    // ignore environments without CustomEvent
  }
}

const MAX_OCTOPUS_ARMS = 8;

interface TentacleTask {
  workerId: number;
  armIndex: number;
  tipX: number;
  tipY: number;
  color: string;
  alpha: number;
  reach: number; // 0 = retracted inside hub, 1 = touching drawing tip
  isComplete: boolean;
  rawT: number;
  phase: number;
  fanAngleBias: number;
}

/**
 * Evaluates a smooth cubic Bezier point & tangent normal at t in [0..1].
 */
function sampleCubicBezier(
  p0x: number, p0y: number,
  p1x: number, p1y: number,
  p2x: number, p2y: number,
  p3x: number, p3y: number,
  t: number
): { x: number; y: number; dx: number; dy: number } {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const x = mt2 * mt * p0x + 3 * mt2 * t * p1x + 3 * mt * t2 * p2x + t2 * t * p3x;
  const y = mt2 * mt * p0y + 3 * mt2 * t * p1y + 3 * mt * t2 * p2y + t2 * t * p3y;
  const dx =
    3 * mt2 * (p1x - p0x) +
    6 * mt * t * (p2x - p1x) +
    3 * t2 * (p3x - p2x);
  const dy =
    3 * mt2 * (p1y - p0y) +
    6 * mt * t * (p2y - p1y) +
    3 * t2 * (p3y - p2y);
  return { x, y, dx, dy };
}

/**
 * Draws the sculpted glowing central hub collar right around the AI button core
 * with a clean transparent cutout so the active AI model symbol shines straight through.
 */
function drawOctopusCoreHub(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  radius: number,
  pulsePhase: number,
  alpha: number,
  activeArmCount: number
) {
  if (alpha <= 0.01) return;
  const pulse = 0.5 + 0.5 * Math.sin(pulsePhase * 3.4);
  const outerGlowR = radius * (2.25 + pulse * 0.35 + Math.min(0.45, activeArmCount * 0.05));

  ctx.save();
  ctx.globalAlpha = alpha;

  // Atmospheric amber-gold halo radiating outward behind the tentacles
  const halo = ctx.createRadialGradient(ox, oy, radius * 0.72, ox, oy, outerGlowR);
  halo.addColorStop(0, 'rgba(253, 224, 71, 0.58)');
  halo.addColorStop(0.32, 'rgba(245, 158, 11, 0.34)');
  halo.addColorStop(0.68, 'rgba(217, 119, 6, 0.12)');
  halo.addColorStop(1, 'rgba(217, 119, 6, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(ox, oy, outerGlowR, 0, Math.PI * 2);
  ctx.fill();

  // Concentric glowing golden mantle collar ring
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 14 + pulse * 6;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(ox, oy, radius + 2.2, 0, Math.PI * 2);
  ctx.stroke();

  // Outer rotating delicate dashed energy arc
  ctx.shadowBlur = 6;
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([6, 7]);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(pulsePhase * 0.9);
  ctx.beginPath();
  ctx.arc(0, 0, radius + 6.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.setLineDash([]);

  ctx.restore();
}

/**
 * Cuts a crisp circular hole at the AI button center so BottomBar's live
 * active model symbol medallion remains sharp and unobstructed.
 */
function cutoutCoreHubCenter(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  radius: number
) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(ox, oy, Math.max(12, radius - 1.5), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws one sculpted, luminous golden-amber octopus tentacle growing organically
 * out of the AI button hub and latching its glowing tip onto the live drawing head.
 */
function drawOctopusTentacle(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  hubRadius: number,
  task: TentacleTask,
  timeSec: number,
  totalArms: number,
  isCompactViewport: boolean
) {
  const { tipX, tipY, alpha, reach, isComplete, phase, fanAngleBias } = task;
  if (alpha <= 0.015 || reach <= 0.02) return;

  const dxAll = tipX - originX;
  const dyAll = tipY - originY;
  const distAll = Math.hypot(dxAll, dyAll);
  if (distAll < 6) return;

  // Base direction from hub towards target, subtly fanned out so parallel arms spread organically
  const baseDirAngle = Math.atan2(dyAll, dxAll);
  const spreadFactor = totalArms > 1 ? fanAngleBias : 0;
  const exitAngle = baseDirAngle + spreadFactor * (Math.abs(dyAll) > 40 ? 0.34 : 0.18);

  const startX = originX + Math.cos(exitAngle) * (hubRadius * 0.88);
  const startY = originY + Math.sin(exitAngle) * (hubRadius * 0.88);

  // Full target bezier control points creating natural S-curve octopus sweep
  const totalLen = Math.hypot(tipX - startX, tipY - startY);
  const perpX = -(tipY - startY) / Math.max(1, totalLen);
  const perpY = (tipX - startX) / Math.max(1, totalLen);

  const waveSign = task.armIndex % 2 === 0 ? 1 : -1;
  const bendMag = Math.min(92, Math.max(20, totalLen * 0.24));
  const sway1 = Math.sin(timeSec * 2.4 + phase) * Math.min(18, totalLen * 0.085);
  const sway2 = Math.cos(timeSec * 2.1 + phase * 1.3) * Math.min(15, totalLen * 0.075);

  const c1x =
    startX +
    Math.cos(exitAngle) * Math.min(110, totalLen * 0.36) +
    perpX * (waveSign * bendMag * 0.72 + sway1);
  const c1y =
    startY +
    Math.sin(exitAngle) * Math.min(110, totalLen * 0.36) +
    perpY * (waveSign * bendMag * 0.72 + sway1);

  const c2x =
    startX +
    (tipX - startX) * 0.68 -
    perpX * (waveSign * bendMag * 0.56 - sway2);
  const c2y =
    startY +
    (tipY - startY) * 0.68 -
    perpY * (waveSign * bendMag * 0.56 - sway2);

  // Build spine samples up to current extend/retract `reach` (0..1)
  const SAMPLES = 24;
  const maxU = Math.max(0.06, Math.min(1, reach));
  const spine: Array<{ x: number; y: number; nx: number; ny: number; s: number }> = [];

  for (let i = 0; i <= SAMPLES; i++) {
    const frac = i / SAMPLES; // normalized along visible arm (0=root, 1=current tip)
    const u = frac * maxU;
    const bz = sampleCubicBezier(startX, startY, c1x, c1y, c2x, c2y, tipX, tipY, u);
    const tangLen = Math.hypot(bz.dx, bz.dy) || 1;
    const nx = -bz.dy / tangLen;
    const ny = bz.dx / tangLen;

    // Living undulating ripple — pinned to 0 at both hub root (frac=0) and active drawing tip (frac=1)
    const envelope = Math.sin(frac * Math.PI);
    const rippleAmp = Math.min(12, totalLen * 0.045) * (isComplete ? 0.6 : 1) * maxU;
    const ripple =
      Math.sin(timeSec * 4.2 + phase - frac * 5.6) * rippleAmp * envelope +
      Math.sin(timeSec * 2.5 + phase * 0.7 + frac * 3.1) * rippleAmp * 0.38 * envelope;

    spine.push({
      x: bz.x + nx * ripple,
      y: bz.y + ny * ripple,
      nx,
      ny,
      s: frac,
    });
  }

  // Tapered muscular half-width: thick amber base tapering smoothly to slender luminous tip
  const densityScale = totalArms >= 6 ? 0.78 : totalArms >= 4 ? 0.88 : 1;
  const baseHalfW = (isCompactViewport ? 7.6 : 9.4) * densityScale * (0.45 + 0.55 * maxU);
  const tipHalfW = isComplete ? 1.15 : 1.75;

  const halfWidthAt = (s: number) => {
    const flare = s < 0.14 ? (1 - s / 0.14) * 2.6 * densityScale : 0;
    return Math.max(tipHalfW, tipHalfW + (baseHalfW - tipHalfW) * Math.pow(1 - s, 0.74) + flare);
  };

  const leftPts: Array<{ x: number; y: number }> = [];
  const rightPts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < spine.length; i++) {
    const sp = spine[i];
    const hw = halfWidthAt(sp.s);
    leftPts.push({ x: sp.x + sp.nx * hw, y: sp.y + sp.ny * hw });
    rightPts.push({ x: sp.x - sp.nx * hw, y: sp.y - sp.ny * hw });
  }

  const endPt = spine[spine.length - 1];

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Soft atmospheric golden bloom glow behind the tentacle
  ctx.save();
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = isCompactViewport ? 14 : 20;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(6, baseHalfW * 1.45);
  ctx.beginPath();
  ctx.moveTo(spine[0].x, spine[0].y);
  for (let i = 1; i < spine.length; i++) ctx.lineTo(spine[i].x, spine[i].y);
  ctx.stroke();
  ctx.restore();

  // 2. Sculpted tapered organic body gradient (bronze root -> amber -> warm gold -> incandescent tip)
  const bodyGrad = ctx.createLinearGradient(spine[0].x, spine[0].y, endPt.x, endPt.y);
  bodyGrad.addColorStop(0, '#92400e');
  bodyGrad.addColorStop(0.24, '#d97706');
  bodyGrad.addColorStop(0.58, '#f59e0b');
  bodyGrad.addColorStop(0.86, '#fde047');
  bodyGrad.addColorStop(1, '#fefce8');

  ctx.beginPath();
  ctx.moveTo(leftPts[0].x, leftPts[0].y);
  for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
  for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
  ctx.closePath();

  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Crisp subtle bronze-amber contour for contrast on both light and dark chart backgrounds
  ctx.strokeStyle = 'rgba(120, 53, 15, 0.42)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // 3. Glossy golden-cream specular ridge filament running along the upper arm
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 251, 235, 0.65)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(0.8, baseHalfW * 0.2);
  ctx.beginPath();
  for (let i = 0; i < spine.length; i++) {
    const sp = spine[i];
    const hw = halfWidthAt(sp.s) * 0.34;
    const hx = sp.x + sp.nx * hw;
    const hy = sp.y + sp.ny * hw;
    if (i === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.stroke();
  ctx.restore();

  // 4. Organic luminous suction-cup / neural pearl nodes along the inner edge
  const sideSign = -waveSign;
  const nodeCount = Math.min(9, Math.max(4, Math.floor((totalLen * maxU) / 36)));
  for (let ni = 1; ni <= nodeCount; ni++) {
    const ns = 0.12 + (ni / (nodeCount + 1)) * 0.76;
    const idx = Math.min(spine.length - 1, Math.round(ns * (spine.length - 1)));
    const sp = spine[idx];
    const hw = halfWidthAt(sp.s);
    const nodeR = Math.max(0.95, Math.min(2.6, hw * 0.33));
    const cx = sp.x + sp.nx * sideSign * (hw * 0.76);
    const cy = sp.y + sp.ny * sideSign * (hw * 0.76);

    ctx.fillStyle = 'rgba(146, 64, 14, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, nodeR + 0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(cx, cy, nodeR * 0.72, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Incandescent luminous tip orb right at the live drawing head (NO pointer arrow!)
  const orbR = isComplete ? 9 : 14;
  const tipHalo = ctx.createRadialGradient(endPt.x, endPt.y, 0, endPt.x, endPt.y, orbR);
  tipHalo.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  tipHalo.addColorStop(0.28, 'rgba(254, 240, 138, 0.85)');
  tipHalo.addColorStop(0.62, 'rgba(245, 158, 11, 0.32)');
  tipHalo.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = tipHalo;
  ctx.beginPath();
  ctx.arc(endPt.x, endPt.y, orbR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#fde047';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(endPt.x, endPt.y, isComplete ? 2.1 : 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Renders one subtle floating pill ONLY during active pan/zoom camera moves.
 */
function drawCameraHudPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  alpha: number,
  isDark: boolean,
  chartDrawWidth: number,
  chartDrawHeight: number
) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(0.92, alpha);
  ctx.font = '700 9.5px "Plus Jakarta Sans", "JetBrains Mono", sans-serif';
  const tw = ctx.measureText(text).width;
  const pillW = tw + 24;
  const pillH = 22;
  const isCompactMobile = chartDrawWidth < 520;
  const bx = Math.max(8, Math.min(chartDrawWidth - pillW - 8, (chartDrawWidth - pillW) / 2));
  const by = isCompactMobile
    ? Math.max(120, chartDrawHeight - 66)
    : 14;

  ctx.fillStyle = isDark ? 'rgba(18, 14, 7, 0.88)' : 'rgba(255, 251, 235, 0.94)';
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(bx, by, pillW, pillH, 999);
  } else {
    ctx.rect(bx, by, pillW, pillH);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(bx + 9.5, by + pillH / 2, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isDark ? '#fef3c7' : '#78350f';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 16, by + pillH / 2 + 0.4);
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
  /** Optional viewport-wide canvas context so octopus tentacles emerge cleanly from the AI button without chart clipping. */
  octopusCtx?: CanvasRenderingContext2D | null;
  /** Offset from viewport origin (0,0) to chart canvas origin (0,0). */
  octopusOffset?: { x: number; y: number };
  /** Exact viewport coordinates & radius of the AI button core medallion. */
  coreOrigin?: { x: number; y: number; radius: number } | null;
  resolvePointScreen: (stroke: PenStroke, ptIndex: number) => { x: number; y: number } | null;
  resolvePriceY: (price: number) => number | null;
  resolveSandboxShapeAnchor?: (
    stroke: PenStroke,
    shapeIndex: number
  ) => AiScreenAnchor | null;
}

/**
 * Renders luminous organic golden octopus tentacles emerging straight out of the AI button
 * (with its active model symbol) and smoothly sketching every chart label, line, zone,
 * polyline, and brush stroke in parallel — NO mouse pointer arrows.
 * Returns `true` while any tentacle or spark particle is still active.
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
    octopusCtx,
    octopusOffset = { x: 0, y: 0 },
    coreOrigin,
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

  // Delta-time scaling for silky consistent physics across 60Hz/90Hz/120Hz displays
  const prevMs = typeof anim.lastFrameMs === 'number' ? anim.lastFrameMs : nowMs - 16.67;
  const dtMs = Math.max(4, Math.min(48, nowMs - prevMs));
  const dtScale = dtMs / 16.67;
  anim.lastFrameMs = nowMs;
  const timeSec = nowMs * 0.001;

  // Update & render warm golden spark particles along chart canvas
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dtMs;
    if (p.life >= p.maxLife) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dtScale;
    p.y += p.vy * dtScale;
    p.vy += 0.022 * dtScale;
    const lifeRatio = p.life / p.maxLife;
    const pAlpha = Math.max(0, (1 - lifeRatio) * (1 - lifeRatio)) * 0.85;
    ctx.save();
    ctx.globalAlpha = pAlpha;
    ctx.fillStyle = p.color;
    ctx.shadowColor = '#f59e0b';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const clampX = (v: number) => Math.max(10, Math.min(chartDrawWidth - 14, v));
  const clampY = (v: number) => Math.max(14, Math.min(chartDrawHeight - 28, v));

  const tentacleTasks: TentacleTask[] = [];
  let activeDrawingWorkers = 0;

  // Compute anchor and render trail for every active/holding element
  for (let i = 0; i < anim.items.length; i++) {
    const item = anim.items[i];
    const localElapsed = elapsedTotal - item.startDelayMs;
    const finishMs = item.durationMs + item.holdAfterMs;
    const exitEndMs = finishMs + WORKER_FADE_OUT_MS;

    if (localElapsed < 0 || localElapsed > exitEndMs) continue;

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

    // Tentacle organic extend/retract reach (shoots out from button -> draws -> curls back into button)
    const extendMs = Math.min(280, Math.max(120, item.durationMs * 0.24));
    const extendFrac = Math.min(1, localElapsed / extendMs);
    const retractWindow = Math.max(160, item.holdAfterMs + WORKER_FADE_OUT_MS);
    const retractFrac = isComplete
      ? Math.max(0, Math.min(1, (localElapsed - item.durationMs) / retractWindow))
      : 0;
    const reach = isComplete
      ? Math.max(0.05, 1 - easeInOutCubic(retractFrac) * 0.92)
      : easeOutCubic(extendFrac);

    // Resolve screen anchor for this element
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

    if (anchor.ellipse) {
      const { cx, cy, rx, ry } = anchor.ellipse;
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * t;
      tipX = clampX(cx + rx * Math.cos(endAngle));
      tipY = clampY(cy + ry * Math.sin(endAngle));

      if (!isComplete) {
        const tailStart = Math.max(startAngle, endAngle - Math.PI * 0.45);
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.9;
        ctx.globalAlpha = 0.85 * workerAlpha;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, tailStart, endAngle);
        ctx.stroke();
        ctx.restore();
      }
    } else if (anchor.pathPoints && anchor.pathPoints.length >= 2) {
      const sampled = samplePolylinePath(anchor.pathPoints, t);
      tipX = sampled.tipX;
      tipY = sampled.tipY;

      if (!isComplete) {
        const segCount = anchor.pathPoints.length - 1;
        const tailT = Math.max(0, t - Math.min(0.28, 0.9 / segCount));
        const tailSample = samplePolylinePath(anchor.pathPoints, tailT);
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.9;
        ctx.globalAlpha = 0.85 * workerAlpha;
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
      tipX = clampX(anchor.x0);
      tipY = clampY(anchor.y0);

      if (!isComplete) {
        const ringT = easeOutCubic(Math.max(0, (rawT - 0.12) / 0.88));
        if (ringT > 0) {
          const radius = 3 + ringT * 16;
          ctx.save();
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.35;
          ctx.globalAlpha = Math.max(0, (1 - ringT) * 0.82) * workerAlpha;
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

      if (!isComplete) {
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 7;
        ctx.lineWidth = anchor.isBox ? 1.5 : 1.7;
        ctx.globalAlpha = 0.84 * workerAlpha;
        if (anchor.isBox) {
          const yTop = Math.min(anchor.y0, anchor.y1);
          const yBot = Math.max(anchor.y0, anchor.y1);
          const sweepW = Math.min(30, Math.max(8, Math.abs(tipX - anchor.x0)));
          const grad = ctx.createLinearGradient(tipX - sweepW, 0, tipX, 0);
          grad.addColorStop(0, 'rgba(245, 158, 11, 0)');
          grad.addColorStop(1, 'rgba(251, 191, 36, 0.25)');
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

    // Subtle golden confirmation ripple right when an element finishes drawing
    if (isComplete && !anchor.isPoint) {
      const doneElapsed = localElapsed - item.durationMs;
      if (doneElapsed >= 0 && doneElapsed <= 320) {
        const sr = easeOutCubic(doneElapsed / 320);
        ctx.save();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = Math.max(0, (1 - sr) * 0.72) * workerAlpha;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3 + sr * 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Warm golden energy sparks along active drawing tips
    const sparkChance = activeDrawingWorkers > 6 ? 0.18 : activeDrawingWorkers > 3 ? 0.3 : 0.44;
    if (!isComplete && particles.length < MAX_SPARK_PARTICLES && Math.random() < sparkChance) {
      particles.push({
        x: tipX,
        y: tipY,
        vx: (Math.random() - 0.5) * 1.2,
        vy: -0.35 - Math.random() * 0.9,
        life: 0,
        maxLife: 280 + Math.random() * 240,
        color: Math.random() > 0.45 ? '#fde047' : '#f59e0b',
        size: 0.9 + Math.random() * 1.35,
      });
    }

    tentacleTasks.push({
      workerId: item.workerId,
      armIndex: i,
      tipX,
      tipY,
      color: item.accentColor,
      alpha: workerAlpha,
      reach,
      isComplete,
      rawT,
      phase: (item.workerId * 1.37 + i * 0.93) % (Math.PI * 2),
      fanAngleBias: 0,
    });
  }

  // Prioritize up to 8 majestic octopus arms (actively drawing tips first)
  tentacleTasks.sort((a, b) => {
    if (a.isComplete !== b.isComplete) return a.isComplete ? 1 : -1;
    return b.alpha - a.alpha;
  });
  const armsToDraw = tentacleTasks.slice(0, MAX_OCTOPUS_ARMS);

  // Assign natural fan-out angles across the upper arc of the AI button hub
  const armCount = armsToDraw.length;
  for (let ai = 0; ai < armCount; ai++) {
    armsToDraw[ai].armIndex = ai;
    armsToDraw[ai].fanAngleBias =
      armCount <= 1 ? 0 : (ai / (armCount - 1)) * 2 - 1;
  }

  // Draw octopus tentacles + hub onto viewport-wide portal canvas (zero bottom clipping!)
  const usePortal = Boolean(octopusCtx && coreOrigin);
  const tCtx = usePortal ? octopusCtx! : ctx;
  const offX = usePortal ? octopusOffset.x : 0;
  const offY = usePortal ? octopusOffset.y : 0;
  const hubX = usePortal ? coreOrigin!.x : chartDrawWidth * 0.5;
  const hubY = usePortal ? coreOrigin!.y : chartDrawHeight - 10;
  const hubR = usePortal ? Math.max(16, coreOrigin!.radius) : 20;
  const isCompactViewport = chartDrawWidth < 520;

  if (armsToDraw.length > 0 || globalFadeAlpha > 0.02) {
    // Soft glowing collar behind the emerging tentacle roots
    drawOctopusCoreHub(tCtx, hubX, hubY, hubR, timeSec, globalFadeAlpha, activeDrawingWorkers);

    // Draw each organic golden octopus tentacle from button rim straight to drawing tip
    for (let ai = 0; ai < armsToDraw.length; ai++) {
      const arm = armsToDraw[ai];
      drawOctopusTentacle(
        tCtx,
        hubX,
        hubY,
        hubR,
        {
          ...arm,
          tipX: arm.tipX + offX,
          tipY: arm.tipY + offY,
        },
        timeSec,
        armCount,
        isCompactViewport
      );
    }

    // Punch a crisp clean cutout inside the AI button center so its active model symbol shines unobstructed
    if (usePortal) {
      cutoutCoreHubCenter(tCtx, hubX, hubY, hubR);
    }
  }

  // Only show a sleek minimal top pill during active camera pan/zoom movements
  if (cameraActionLabel && cameraActionLabel !== 'Overview') {
    drawCameraHudPill(
      ctx,
      `AI · ${cameraActionLabel}`,
      globalFadeAlpha,
      isDark,
      chartDrawWidth,
      chartDrawHeight
    );
  }

  return elapsedTotal < anim.totalDurationMs + anim.fadeOutMs || particles.length > 0;
}
