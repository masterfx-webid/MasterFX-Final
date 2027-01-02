import type { PenStroke } from '../components/MasterFxChart';
import {
  PROCEDURAL_SCENE_TOOL_ID,
  getProceduralPipelineStageLabel,
} from './aiProceduralSceneEngine';

export interface AiDrawingAnimationItem {
  stroke: PenStroke;
  /** Defined only for individual shapes inside an ai_sandbox stroke */
  sandboxShapeIndex?: number;
  startDelayMs: number;
  durationMs: number;
  shortLabel: string;
  accentColor: string;
}

export interface AiDrawingAnimationState {
  active: boolean;
  symbolId: string;
  startedAtMs: number;
  totalDurationMs: number;
  fadeOutMs: number;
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
 * Builds a smooth, pro-trader camera choreography synchronized with the AI drawing timeline:
 * - Pans left/right to reach distant off-screen swing anchors
 * - Tracks wide strokes (polylines, channels, BOS levels) from origin to completion
 * - Zooms in on tight zones/breaks and zooms out smoothly to frame the full structure
 * - Adapts vertical price scale cleanly so distant highs/lows & labels clear mobile headers
 * - Ends with a calm zoom-to-fit Overview shot showing the entire completed mapping
 */
export function buildAiCameraPlan(params: {
  anim: AiDrawingAnimationState;
  initialRange: { from: number; to: number };
  initialPriceBounds: { minPrice: number; maxPrice: number };
  itemBoundsList: Array<AiCameraBounds | null>;
  candleCount: number;
  containerWidth: number;
  includeOverview?: boolean;
  getCandlePriceBounds: (fromLogical: number, toLogical: number) => { minPrice: number; maxPrice: number } | null;
}): AiCameraPlan | null {
  const {
    anim,
    initialRange,
    initialPriceBounds,
    itemBoundsList,
    candleCount,
    containerWidth,
    includeOverview = true,
    getCandlePriceBounds,
  } = params;

  const validBounds = itemBoundsList.filter((b): b is AiCameraBounds => b !== null);
  if (validBounds.length === 0 || anim.items.length === 0) return null;

  const minBars = containerWidth < 480 ? 22 : 30;
  const maxBars = Math.max(minBars + 10, Math.min(candleCount + 28, containerWidth < 480 ? 135 : 210));
  const clampLogicalWindow = (rawFrom: number, rawTo: number) => {
    let from = rawFrom;
    let to = rawTo;
    let span = Math.max(minBars, Math.min(maxBars, to - from));
    const center = (from + to) / 2;
    from = center - span / 2;
    to = center + span / 2;
    // Keep within reasonable candle + projection bounds
    const maxRight = candleCount + 26;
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

  // Full mapping overview bounds across all drawing anchors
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
  const ovWindow = clampLogicalWindow(
    ovFrom - Math.max(4, ovRawSpan * 0.14),
    Math.max(ovTo + Math.max(6, ovRawSpan * 0.2), candleCount + 4)
  );
  // Keep full right margin reasonable if drawing is purely historical
  const ovFinalWindow =
    ovTo < candleCount - 35
      ? clampLogicalWindow(ovFrom - Math.max(4, ovRawSpan * 0.16), ovTo + Math.max(8, ovRawSpan * 0.22))
      : ovWindow;
  const ovPrices = mergeWithCandles(ovFinalWindow.from, ovFinalWindow.to, ovMinP, ovMaxP);

  const overviewBounds: AiCameraBounds = {
    fromLogical: ovFinalWindow.from,
    toLogical: ovFinalWindow.to,
    minPrice: ovPrices.minPrice,
    maxPrice: ovPrices.maxPrice,
  };

  const keyframes: AiCameraKeyframe[] = [];
  let prevFrom = initialRange.from;
  let prevTo = initialRange.to;
  let prevMinP = initialPriceBounds.minPrice;
  let prevMaxP = initialPriceBounds.maxPrice;

  // Step through drawing items and generate smooth follow-hand camera moves
  for (let i = 0; i < anim.items.length; i++) {
    const item = anim.items[i];
    const b = itemBoundsList[i];
    if (!b) continue;

    const itemSpan = Math.max(1, b.toLogical - b.fromLogical);
    const currentSpan = Math.max(1, prevTo - prevFrom);
    const leftMargin = currentSpan * 0.1;
    const rightMargin = currentSpan * 0.12;
    const isFarOutHoriz =
      b.fromLogical < prevFrom + leftMargin * 0.4 ||
      b.toLogical > prevTo - rightMargin * 0.4 ||
      b.fromLogical < prevFrom ||
      b.toLogical > prevTo;
    const currentPSpan = Math.max(1e-6, prevMaxP - prevMinP);
    const isFarOutVert =
      b.minPrice < prevMinP + currentPSpan * 0.08 ||
      b.maxPrice > prevMaxP - currentPSpan * 0.12;
    const isTooWide = itemSpan > currentSpan * 0.86;
    const isTightFocusCandidate =
      i > 0 && itemSpan < currentSpan * 0.28 && (item.stroke.toolId !== 'ai_sandbox' || itemSpan >= 3);

    // Moderate or wide multi-bar stroke (or distant left origin): pan to origin candle FIRST,
    // then glide smoothly forward to the break/projection point like a human trader drawing.
    const needsOriginToForwardTrack =
      (itemSpan > Math.max(14, minBars * 0.48) && item.durationMs >= 480) ||
      (b.fromLogical < prevFrom && itemSpan >= 5);
    if (needsOriginToForwardTrack) {
      const originWin = clampLogicalWindow(
        b.fromLogical - Math.max(6, minBars * 0.25),
        b.fromLogical + Math.max(minBars * 1.1, 26)
      );
      const originPrices = mergeWithCandles(originWin.from, originWin.to, b.minPrice, b.maxPrice);
      const startMove = Math.max(0, item.startDelayMs - 280);
      const midMs = item.startDelayMs + Math.round(item.durationMs * 0.36);

      if (midMs > startMove + 140) {
        keyframes.push({
          startMs: startMove,
          endMs: midMs,
          fromLogical: originWin.from,
          toLogical: originWin.to,
          minPrice: originPrices.minPrice,
          maxPrice: originPrices.maxPrice,
          actionLabel: classifyCameraAction(prevFrom, prevTo, originWin.from, originWin.to, false),
        });
        prevFrom = originWin.from;
        prevTo = originWin.to;
        prevMinP = originPrices.minPrice;
        prevMaxP = originPrices.maxPrice;
      }

      const endWin = clampLogicalWindow(
        b.toLogical - Math.max(minBars * 0.72, 18),
        b.toLogical + Math.max(10, minBars * 0.38)
      );
      const endPrices = mergeWithCandles(endWin.from, endWin.to, b.minPrice, b.maxPrice);
      const panEnd = item.startDelayMs + item.durationMs;
      if (panEnd > midMs + 160) {
        keyframes.push({
          startMs: midMs,
          endMs: panEnd,
          fromLogical: endWin.from,
          toLogical: endWin.to,
          minPrice: endPrices.minPrice,
          maxPrice: endPrices.maxPrice,
          actionLabel: classifyCameraAction(prevFrom, prevTo, endWin.from, endWin.to, false),
        });
        prevFrom = endWin.from;
        prevTo = endWin.to;
        prevMinP = endPrices.minPrice;
        prevMaxP = endPrices.maxPrice;
      }
      continue;
    }

    if (!isFarOutHoriz && !isFarOutVert && !isTooWide && !isTightFocusCandidate) {
      continue;
    }

    // Focus comfortably around this anchor / zone / break
    const desiredSpan = isTooWide
      ? Math.max(minBars, itemSpan * 1.42)
      : isTightFocusCandidate
        ? Math.max(minBars, Math.min(currentSpan * 0.72, itemSpan * 2.8 + 14))
        : Math.max(minBars, Math.min(maxBars, Math.max(currentSpan, itemSpan * 1.55)));
    const center = (b.fromLogical + b.toLogical) / 2;
    const focusWin = clampLogicalWindow(center - desiredSpan / 2, center + desiredSpan / 2);
    const focusPrices = mergeWithCandles(focusWin.from, focusWin.to, b.minPrice, b.maxPrice);

    const kfStart = Math.max(
      keyframes.length > 0 ? keyframes[keyframes.length - 1].endMs : 0,
      Math.max(0, item.startDelayMs - 240)
    );
    const kfEnd = Math.max(kfStart + 360, item.startDelayMs + Math.min(item.durationMs * 0.65, 620));

    keyframes.push({
      startMs: kfStart,
      endMs: kfEnd,
      fromLogical: focusWin.from,
      toLogical: focusWin.to,
      minPrice: focusPrices.minPrice,
      maxPrice: focusPrices.maxPrice,
      actionLabel: classifyCameraAction(prevFrom, prevTo, focusWin.from, focusWin.to, false),
    });
    prevFrom = focusWin.from;
    prevTo = focusWin.to;
    prevMinP = focusPrices.minPrice;
    prevMaxP = focusPrices.maxPrice;
  }

  // Grand finale: smooth Zoom-to-Fit Overview showing the ENTIRE completed mapping cleanly
  // (skipped for intermediate single-tool strokes so the camera flows seamlessly tool-to-tool)
  let totalCameraDurationMs = keyframes.length > 0 ? keyframes[keyframes.length - 1].endMs : anim.totalDurationMs;
  if (includeOverview) {
    const overviewStart = Math.max(
      keyframes.length > 0 ? keyframes[keyframes.length - 1].endMs + 40 : anim.totalDurationMs,
      anim.totalDurationMs + 40
    );
    const overviewDuration = 950;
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
    totalCameraDurationMs = overviewStart + overviewDuration;
  } else if (keyframes.length === 0) {
    // Still adjust vertical price scale smoothly even if the stroke fits horizontally
    const firstB = validBounds[0];
    const focusPrices = mergeWithCandles(initialRange.from, initialRange.to, firstB.minPrice, firstB.maxPrice);
    const prevSpanP = Math.max(1e-6, initialPriceBounds.maxPrice - initialPriceBounds.minPrice);
    if (
      firstB.minPrice < initialPriceBounds.minPrice + prevSpanP * 0.08 ||
      firstB.maxPrice > initialPriceBounds.maxPrice - prevSpanP * 0.12
    ) {
      const endMs = Math.max(360, Math.min(anim.totalDurationMs, 680));
      keyframes.push({
        startMs: 0,
        endMs,
        fromLogical: initialRange.from,
        toLogical: initialRange.to,
        minPrice: focusPrices.minPrice,
        maxPrice: focusPrices.maxPrice,
        actionLabel: 'Skala',
      });
      totalCameraDurationMs = endMs;
    }
  }

  return {
    active: keyframes.length > 0,
    cancelled: false,
    symbolId: anim.symbolId,
    initialFromLogical: initialRange.from,
    initialToLogical: initialRange.to,
    initialMinPrice: initialPriceBounds.minPrice,
    initialMaxPrice: initialPriceBounds.maxPrice,
    keyframes,
    overviewBounds,
    totalCameraDurationMs,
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
      const t = easeInOutCubic((elapsed - kf.startMs) / Math.max(1, kf.endMs - kf.startMs));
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

function trimLabel(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim();
  if (!clean) return fallback;
  return clean.length > 18 ? clean.slice(0, 17).trimEnd() + '…' : clean;
}

function deriveShortToolLabel(stroke: PenStroke): string {
  const raw = (stroke.labelText || '').trim();
  if (raw) return trimLabel(raw, 'AI');
  switch (stroke.toolId) {
    case 'trendline':
      return 'Garis Tren';
    case 'ray':
      return 'Sinar';
    case 'info_line':
      return 'Garis Info';
    case 'extended_line':
      return 'Perpanjangan';
    case 'trend_angle':
      return 'Sudut Tren';
    case 'horizontal_ray':
      return 'Sinar Horiz.';
    case 'horizontal':
      return 'Horizontal';
    case 'vertical':
      return 'Vertikal';
    case 'parallel_channel':
    case 'disjoint_channel':
    case 'flat_top_bottom':
    case 'regression_trend':
      return 'Kanal';
    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'modified_schiff_pitchfork':
    case 'inside_pitchfork':
      return 'Pitchfork';
    case 'rectangle':
    case 'rotated_rectangle':
      return 'Persegi';
    case 'circle':
      return 'Lingkaran';
    case 'ellipse':
      return 'Elips';
    case 'polyline':
      return 'Polyline';
    case 'path':
      return 'Jalur';
    case 'brush':
      return 'Kuas';
    case 'fib_retracement':
      return 'Fib Retrace';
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
    case PROCEDURAL_SCENE_TOOL_ID:
      return 'Scene';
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
      return 'Pola';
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

/**
 * Builds a calm, strictly sequential drawing timeline — ZERO overlapping strokes —
 * so the AI sketches slowly one tool (and one sandbox shape) at a time like a human trader.
 */
export function createAiDrawingAnimationState(
  symbolId: string,
  strokes: PenStroke[],
  nowMs: number = performance.now()
): AiDrawingAnimationState {
  const items: AiDrawingAnimationItem[] = [];
  let cursorMs = 120; // brief breath before the pen touches the chart

  const globalScale = strokes.length > 7 ? Math.max(0.55, Math.min(1.0, 7 / strokes.length)) : 1.0;

  for (const stroke of strokes) {
    if (
      stroke.toolId === 'ai_sandbox' &&
      Array.isArray(stroke.sandboxShapes) &&
      stroke.sandboxShapes.length > 0
    ) {
      const shapeCount = stroke.sandboxShapes.length;
      const scaleFactor =
        globalScale * (shapeCount > 8 ? 0.72 : shapeCount > 5 ? 0.85 : 1.0);

      for (let i = 0; i < shapeCount; i++) {
        const sh = stroke.sandboxShapes[i];
        const kind = sh?.kind || 'line';
        const baseDur =
          kind === 'zone' ||
          kind === 'rect' ||
          kind === 'polygon' ||
          kind === 'circle' ||
          kind === 'ellipse'
            ? 1240
            : kind === 'text' || kind === 'badge' || kind === 'callout'
              ? 680
              : kind === 'polyline'
                ? 1480
                : 1180;
        const durationMs = Math.max(260, Math.round(baseDur * scaleFactor));
        const pauseAfterMs = Math.max(90, Math.round((kind === 'text' || kind === 'badge' ? 280 : 380) * scaleFactor));

        items.push({
          stroke,
          sandboxShapeIndex: i,
          startDelayMs: cursorMs,
          durationMs,
          shortLabel: deriveSandboxShapeLabel(kind, sh?.label),
          accentColor: sh?.color || stroke.color || '#089981',
        });
        cursorMs += durationMs + pauseAfterMs;
      }
      continue;
    }

    const isSinglePoint =
      stroke.toolId === 'text' ||
      stroke.toolId === 'anchored_text' ||
      stroke.toolId === 'note' ||
      stroke.toolId === 'price_label' ||
      stroke.toolId === 'pin' ||
      stroke.toolId === 'flag' ||
      stroke.toolId === 'signpost' ||
      stroke.toolId === 'table' ||
      stroke.toolId === 'comment' ||
      stroke.toolId === 'arrow_up' ||
      stroke.toolId === 'arrow_down';
    const isMultiLeg =
      stroke.toolId === 'polyline' ||
      stroke.toolId === 'path' ||
      stroke.toolId === 'elliott_impulse' ||
      stroke.toolId === 'elliott_correction' ||
      stroke.toolId === 'elliott_triangle' ||
      stroke.toolId === 'xabcd' ||
      stroke.toolId === 'cypher' ||
      stroke.toolId === 'head_shoulders' ||
      stroke.toolId === 'abcd' ||
      stroke.toolId === 'three_drives' ||
      (stroke.points && stroke.points.length >= 3);
    const isComplex =
      isMultiLeg ||
      stroke.toolId === 'long_position' ||
      stroke.toolId === 'short_position' ||
      stroke.toolId === 'fib_retracement' ||
      stroke.toolId === 'fib_extension' ||
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'parallel_channel' ||
      stroke.toolId === 'circle' ||
      stroke.toolId === 'ellipse' ||
      stroke.toolId === 'triangle';
    const textLen = (stroke.labelText || '').trim().length;
    const textTypingMs = textLen > 0 ? Math.min(1400, Math.max(380, textLen * 48)) : 0;
    const isProceduralScene = stroke.toolId === PROCEDURAL_SCENE_TOOL_ID;
    const baseMs = isProceduralScene
      ? 3400
      : isSinglePoint
        ? Math.max(780, textTypingMs + 280)
        : isMultiLeg
          ? 1950 + Math.round(textTypingMs * 0.45)
          : isComplex
            ? 1580 + Math.round(textTypingMs * 0.5)
            : 1360 + Math.round(textTypingMs * 0.55);
    const basePauseMs = isProceduralScene ? 220 : isSinglePoint ? 240 : 340;
    const durationMs = Math.max(360, Math.round(baseMs * (isProceduralScene ? 1 : globalScale)));
    const pauseAfterMs = Math.max(100, Math.round(basePauseMs * globalScale));

    items.push({
      stroke,
      startDelayMs: cursorMs,
      durationMs,
      shortLabel: deriveShortToolLabel(stroke),
      accentColor: stroke.color || '#089981',
    });
    cursorMs += durationMs + pauseAfterMs;
  }

  const lastEnd =
    items.length > 0
      ? Math.max(...items.map((it) => it.startDelayMs + it.durationMs))
      : 0;

  return {
    active: items.length > 0,
    symbolId,
    startedAtMs: nowMs,
    totalDurationMs: lastEnd,
    fadeOutMs: 650,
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
 * Slices a drawing label character-by-character so AI annotations type live like manual input.
 */
export function sliceAiTypedText(fullText: string, typingProgress: number, showCursor = true): string {
  const clean = fullText || '';
  if (!clean) return '';
  if (typingProgress >= 0.99) return clean;
  if (typingProgress <= 0.01) return '';
  const charCount = Math.max(1, Math.min(clean.length, Math.ceil(clean.length * typingProgress)));
  const partial = clean.slice(0, charCount);
  if (!showCursor) return partial;
  const blinkOn = Math.floor(performance.now() / 240) % 2 === 0;
  return blinkOn ? `${partial}|` : partial;
}

const SINGLE_POINT_ANIM_TOOL_IDS = new Set([
  'text',
  'anchored_text',
  'note',
  'callout',
  'comment',
  'price_label',
  'table',
  'pin',
  'flag',
  'signpost',
  'arrow_up',
  'arrow_down',
]);

/**
 * Builds an interpolated clone of `stroke` at animation `progress` (0..1) so every tool
 * genuinely draws point-to-point (P1 -> P2 -> P3...) and types any label text manually.
 */
export function buildAiInterpolatedStroke(stroke: PenStroke, progress: number): PenStroke | null {
  if (progress <= 0.015) return null;
  if (progress >= 0.992) return stroke;

  const toolId = stroke.toolId || '';
  if (toolId === PROCEDURAL_SCENE_TOOL_ID) {
    return {
      ...stroke,
      proceduralProgress: Math.max(0.02, Math.min(1, progress)),
    };
  }
  const rawLabel = (stroke.labelText || '').trim();
  const hasLabel = rawLabel.length > 0 && stroke.showLabel !== false;
  const isSingle = SINGLE_POINT_ANIM_TOOL_IDS.has(toolId) || stroke.points.length < 2;

  // Geometry finishes first (0..0.68 when text exists), then text types smoothly like manual keyboard entry
  const geomEnd = hasLabel ? (isSingle ? 0.14 : 0.68) : 1.0;
  const geomT = Math.max(0, Math.min(1, progress / geomEnd));
  const textT = hasLabel
    ? isSingle
      ? Math.max(0, Math.min(1, (progress - 0.12) / 0.84))
      : Math.max(0, Math.min(1, (progress - 0.56) / 0.42))
    : 1;

  const typedLabel = hasLabel ? sliceAiTypedText(rawLabel, textT, textT > 0.01 && textT < 0.99) : stroke.labelText;

  if (isSingle || toolId === 'horizontal' || toolId === 'horizontal_ray' || toolId === 'vertical') {
    return {
      ...stroke,
      ...(hasLabel ? { labelText: typedLabel, showLabel: typedLabel.length > 0 } : {}),
    };
  }

  const pts = stroke.points;
  const lerpNum = (a: number, b: number, t: number) => a + (b - a) * t;
  const lerpPt = (a: PenStroke['points'][number], b: PenStroke['points'][number], t: number) => ({
    ...a,
    x: lerpNum(a.x, b.x, t),
    y: lerpNum(a.y, b.y, t),
    time:
      typeof a.time === 'number' && typeof b.time === 'number'
        ? lerpNum(a.time, b.time, t)
        : t < 0.5
          ? a.time
          : b.time,
    price:
      typeof a.price === 'number' && typeof b.price === 'number'
        ? lerpNum(a.price, b.price, t)
        : t < 0.5
          ? a.price
          : b.price,
    logical:
      typeof a.logical === 'number' && typeof b.logical === 'number'
        ? lerpNum(a.logical, b.logical, t)
        : null,
  });

  // 2-point tools (trendline, ray, arrow, rectangle, circle, ellipse, fib_retracement, long/short RR, etc.)
  if (pts.length === 2) {
    const p0 = pts[0];
    const p1 = pts[1];
    const curP1 = lerpPt(p0, p1, Math.max(0.02, geomT));
    const isRR = toolId === 'long_position' || toolId === 'short_position';
    return {
      ...stroke,
      extendBarsForward: 0,
      points: [p0, curP1],
      ...(isRR && typeof stroke.tpPrice === 'number' && typeof p0.price === 'number'
        ? { tpPrice: lerpNum(p0.price, stroke.tpPrice, Math.max(0.04, geomT)) }
        : {}),
      ...(isRR && typeof stroke.slPrice === 'number' && typeof p0.price === 'number'
        ? { slPrice: lerpNum(p0.price, stroke.slPrice, Math.max(0.04, geomT)) }
        : {}),
      ...(hasLabel
        ? {
            labelText: typedLabel,
            showLabel: textT > 0.01 && typedLabel.length > 0,
          }
        : {}),
    };
  }

  // Multi-point tools (polyline, path, triangle, parallel_channel, harmonic, H&S, Elliott): place vertex-by-vertex!
  const legCount = pts.length - 1;
  const scaled = geomT * legCount;
  const activeLeg = Math.min(legCount - 1, Math.floor(scaled));
  const legFrac = Math.max(0, Math.min(1, scaled - activeLeg));
  const nextPts = pts.slice(0, activeLeg + 1);
  nextPts.push(lerpPt(pts[activeLeg], pts[activeLeg + 1], Math.max(0.02, legFrac)));

  return {
    ...stroke,
    extendBarsForward: 0,
    points: nextPts,
    ...(hasLabel
      ? {
          labelText: typedLabel,
          showLabel: textT > 0.01 && typedLabel.length > 0,
        }
      : {}),
  };
}

/**
 * Draw a crisp glowing MasterFX AI cursor arrow with a compact rounded pill badge
 * and trailing spark halo — gliding step-by-step across the chart like a manual hand.
 */
function drawAiCursorPointer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angleRad: number,
  color: string,
  label: string,
  alpha: number,
  isDark: boolean,
  chartDrawWidth: number,
  chartDrawHeight: number
) {
  if (alpha <= 0.01) return;
  const cx = Math.max(8, Math.min(chartDrawWidth - 8, x));
  const cy = Math.max(8, Math.min(chartDrawHeight - 8, y));

  ctx.save();
  ctx.globalAlpha = alpha;

  // Soft outer glow halo around the active pen tip
  const haloGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 24);
  haloGrad.addColorStop(0, `${color}aa`);
  haloGrad.addColorStop(0.45, `${color}36`);
  haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fill();

  // Crisp glowing tip dot
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Directional cursor arrow trailing right behind the pen tip
  ctx.save();
  ctx.translate(cx + 8, cy + 8);
  const clampedAngle = Number.isFinite(angleRad)
    ? Math.atan2(Math.sin(angleRad), Math.cos(angleRad))
    : -Math.PI * 0.75;
  ctx.rotate(clampedAngle * 0.12 - 0.18);
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = isDark ? '#f8fafc' : '#131722';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(13, 5.5);
  ctx.lineTo(7.4, 7.6);
  ctx.lineTo(5.2, 13.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Compact AI badge pill beside the cursor
  const badgeText = label ? `AI · ${label}` : 'AI';
  ctx.font = '700 10px "Plus Jakarta Sans", "JetBrains Mono", sans-serif';
  const tw = ctx.measureText(badgeText).width;
  const pillW = tw + 18;
  const pillH = 22;
  const flipLeft = cx + 22 + pillW > chartDrawWidth - 6;
  const bx = flipLeft ? Math.max(6, cx - pillW - 14) : cx + 22;
  const by = Math.max(6, Math.min(chartDrawHeight - pillH - 6, cy + 16));

  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)';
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

  ctx.fillStyle = isDark ? '#f8fafc' : '#131722';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, bx + pillW / 2, by + pillH / 2 + 0.5);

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
  paused?: boolean;
  resolvePointScreen: (stroke: PenStroke, ptIndex: number) => { x: number; y: number } | null;
  resolvePriceY: (price: number) => number | null;
  resolveSandboxShapeAnchor?: (
    stroke: PenStroke,
    shapeIndex: number
  ) => AiScreenAnchor | null;
}

/**
 * Renders the animated drawing trails, glowing pen tips, subtle particles, and gliding AI cursor.
 * Returns `true` while the animation is still active (needs another rAF frame).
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
    paused = false,
    resolvePointScreen,
    resolvePriceY,
    resolveSandboxShapeAnchor,
  } = params;

  const elapsedTotal = nowMs - anim.startedAtMs;
  const isFadingOut = !paused && elapsedTotal > anim.totalDurationMs;
  const fadeAlpha = isFadingOut
    ? Math.max(0, 1 - (elapsedTotal - anim.totalDurationMs) / anim.fadeOutMs)
    : 1;

  if (!paused && fadeAlpha <= 0 && particles.length === 0) {
    return false;
  }

  // Update & render subtle spark particles (frozen while user holds the chart)
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (!paused) {
      p.life += 16;
      if (p.life >= p.maxLife) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.025;
    }
    const pAlpha = Math.max(0, 1 - p.life / p.maxLife) * (paused ? 0.45 : 0.8);
    ctx.save();
    ctx.globalAlpha = pAlpha;
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Compute screen segment start -> end for each item so the cursor glides naturally step-by-step
  const clampX = (v: number) => Math.max(10, Math.min(chartDrawWidth - 14, v));
  const clampY = (v: number) => Math.max(14, Math.min(chartDrawHeight - 28, v));

  const itemAnchors: Array<AiScreenAnchor | null> = anim.items.map((item) => {
    const s = item.stroke;
    if (typeof item.sandboxShapeIndex === 'number' && resolveSandboxShapeAnchor) {
      const shAnchor = resolveSandboxShapeAnchor(s, item.sandboxShapeIndex);
      if (shAnchor) {
        return {
          x0: clampX(shAnchor.x0),
          y0: clampY(shAnchor.y0),
          x1: clampX(shAnchor.x1),
          y1: clampY(shAnchor.y1),
          isBox: shAnchor.isBox,
          isPoint: shAnchor.isPoint,
        };
      }
      return null;
    }

    const p0 = resolvePointScreen(s, 0);
    const p1 = s.points.length > 1 ? resolvePointScreen(s, s.points.length - 1) : null;
    const toolId = s.toolId || '';

    if (toolId === 'horizontal') {
      const y = p0?.y ?? (typeof s.points[0]?.price === 'number' ? resolvePriceY(s.points[0].price) : null);
      if (y === null) return null;
      return {
        x0: 16,
        y0: clampY(y),
        x1: Math.max(60, chartDrawWidth - 20),
        y1: clampY(y),
        isBox: false,
      };
    }
    if (toolId === 'horizontal_ray') {
      const y = p0?.y ?? (typeof s.points[0]?.price === 'number' ? resolvePriceY(s.points[0].price) : null);
      if (y === null) return null;
      const sx = p0 ? clampX(p0.x) : chartDrawWidth * 0.35;
      return {
        x0: sx,
        y0: clampY(y),
        x1: Math.max(sx + 40, chartDrawWidth - 18),
        y1: clampY(y),
        isBox: false,
      };
    }
    if (!p0) return null;
    if (p1) {
      return {
        x0: clampX(p0.x),
        y0: clampY(p0.y),
        x1: clampX(p1.x),
        y1: clampY(p1.y),
        isBox: toolId === 'rectangle' || toolId === 'long_position' || toolId === 'short_position',
      };
    }
    return {
      x0: clampX(p0.x),
      y0: clampY(p0.y),
      x1: clampX(p0.x),
      y1: clampY(p0.y),
      isBox: false,
      isPoint: true,
    };
  });

  // Determine the currently active drawing item for cursor positioning
  let cursorX: number | null = null;
  let cursorY: number | null = null;
  let cursorAngle = 0;
  let cursorColor = anim.items[0]?.accentColor || '#089981';
  let cursorLabel = 'AI';

  let lastFinishedIdx = -1;
  let activeIdx = -1;

  for (let i = 0; i < anim.items.length; i++) {
    const item = anim.items[i];
    const localElapsed = elapsedTotal - item.startDelayMs;
    if (localElapsed >= 0 && localElapsed <= item.durationMs) {
      activeIdx = i;
    } else if (localElapsed > item.durationMs) {
      lastFinishedIdx = i;
    }
  }

  // Draw subtle glowing trace edge for the active tool/shape being sketched
  if (activeIdx >= 0) {
    const item = anim.items[activeIdx];
    const anchor = itemAnchors[activeIdx];
    const rawT = (elapsedTotal - item.startDelayMs) / item.durationMs;
    const t = easeInOutCubic(rawT);
    cursorColor = item.accentColor;
    cursorLabel = item.shortLabel;

    if (anchor) {
      let tipX = anchor.x0 + (anchor.x1 - anchor.x0) * t;
      let tipY = anchor.y0 + (anchor.y1 - anchor.y0) * t;
      let segAngle = Math.atan2(anchor.y1 - anchor.y0, anchor.x1 - anchor.x0);

      // Trace multi-point tools (polyline, path, Elliott, Harmonic, H&S) leg-by-leg along exact vertices
      const sPts = item.stroke.points || [];
      if (!anchor.isBox && !anchor.isPoint && item.sandboxShapeIndex === undefined && sPts.length >= 3) {
        const screenPts: Array<{ x: number; y: number }> = [];
        for (let pi = 0; pi < sPts.length; pi++) {
          const sp = resolvePointScreen(item.stroke, pi);
          if (sp && Number.isFinite(sp.x) && Number.isFinite(sp.y)) {
            screenPts.push({ x: clampX(sp.x), y: clampY(sp.y) });
          }
        }
        if (screenPts.length >= 3) {
          let totalLen = 0;
          const segLens: number[] = [];
          for (let pi = 1; pi < screenPts.length; pi++) {
            const dx = screenPts[pi].x - screenPts[pi - 1].x;
            const dy = screenPts[pi].y - screenPts[pi - 1].y;
            const len = Math.max(1, Math.hypot(dx, dy));
            segLens.push(len);
            totalLen += len;
          }
          let targetDist = totalLen * t;
          for (let pi = 0; pi < segLens.length; pi++) {
            if (targetDist <= segLens[pi] || pi === segLens.length - 1) {
              const frac = Math.max(0, Math.min(1, targetDist / segLens[pi]));
              const a = screenPts[pi];
              const b = screenPts[pi + 1];
              tipX = a.x + (b.x - a.x) * frac;
              tipY = a.y + (b.y - a.y) * frac;
              segAngle = Math.atan2(b.y - a.y, b.x - a.x);
              break;
            }
            targetDist -= segLens[pi];
          }
        }
      }

      cursorX = tipX;
      cursorY = anchor.isBox ? (anchor.y0 + anchor.y1) / 2 : tipY;
      cursorAngle = segAngle;

      if (!anchor.isPoint) {
        // Placed anchor dot(s) so manual point-to-point clicks are clearly visible
        ctx.save();
        ctx.globalAlpha = 0.92 * fadeAlpha;
        const drawAnchorDot = (ax: number, ay: number) => {
          ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
          ctx.strokeStyle = item.accentColor;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(ax, ay, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        };
        drawAnchorDot(anchor.x0, anchor.y0);
        if (item.sandboxShapeIndex === undefined && sPts.length >= 3) {
          const legCount = sPts.length - 1;
          const placedCount = Math.min(sPts.length - 1, Math.floor(t * legCount) + 1);
          for (let vi = 1; vi < placedCount; vi++) {
            const sp = resolvePointScreen(item.stroke, vi);
            if (sp && Number.isFinite(sp.x) && Number.isFinite(sp.y)) {
              drawAnchorDot(clampX(sp.x), clampY(sp.y));
            }
          }
        }
        ctx.restore();

        // Subtle glowing trail leading directly into the cursor pen tip
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.shadowColor = item.accentColor;
        ctx.shadowBlur = 6;
        ctx.lineWidth = 1.1;
        ctx.globalAlpha = 0.72 * fadeAlpha;
        if (anchor.isBox) {
          const yTop = Math.min(anchor.y0, anchor.y1);
          const yBot = Math.max(anchor.y0, anchor.y1);
          const curY = anchor.y0 + (anchor.y1 - anchor.y0) * t;
          ctx.beginPath();
          ctx.arc(tipX, Math.max(yTop, Math.min(yBot, curY)), 4.5, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(tipX, tipY, 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Pulsing anchor dot on single-point text/marker placement while typing
        ctx.save();
        ctx.globalAlpha = 0.85 * fadeAlpha;
        ctx.fillStyle = item.accentColor;
        ctx.beginPath();
        ctx.arc(anchor.x0, anchor.y0, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Emit tasteful gentle spark particles along the pen tip (only while actively running)
      if (!paused && particles.length < 22 && Math.random() < 0.45) {
        particles.push({
          x: cursorX,
          y: cursorY,
          vx: (Math.random() - 0.5) * 1.1,
          vy: -0.4 - Math.random() * 0.9,
          life: 0,
          maxLife: 320 + Math.random() * 240,
          color: item.accentColor,
          size: 0.9 + Math.random() * 1.4,
        });
      }
    }
  } else if (lastFinishedIdx >= 0 && lastFinishedIdx < anim.items.length - 1) {
    // Smooth manual hand glide from finished anchor to the next shape/tool starting point
    const fromAnchor = itemAnchors[lastFinishedIdx];
    const toItem = anim.items[lastFinishedIdx + 1];
    const toAnchor = itemAnchors[lastFinishedIdx + 1];
    const prevEnd =
      anim.items[lastFinishedIdx].startDelayMs + anim.items[lastFinishedIdx].durationMs;
    const gapDur = Math.max(1, toItem.startDelayMs - prevEnd);
    const gt = easeInOutCubic((elapsedTotal - prevEnd) / gapDur);
    cursorColor = toItem.accentColor;
    cursorLabel = toItem.shortLabel;
    if (fromAnchor && toAnchor) {
      const fx = fromAnchor.x1;
      const fy = fromAnchor.isBox ? (fromAnchor.y0 + fromAnchor.y1) / 2 : fromAnchor.y1;
      const tx = toAnchor.x0;
      const ty = toAnchor.isBox ? (toAnchor.y0 + toAnchor.y1) / 2 : toAnchor.y0;
      cursorX = fx + (tx - fx) * gt;
      cursorY = fy + (ty - fy) * gt;
      cursorAngle = Math.atan2(ty - fy, tx - fx);
    }
  } else if (lastFinishedIdx < 0 && anim.items.length > 0) {
    // Initial gentle hover right at the first anchor before drawing begins
    const firstAnchor = itemAnchors[0];
    cursorColor = anim.items[0].accentColor;
    cursorLabel = anim.items[0].shortLabel;
    if (firstAnchor) {
      cursorX = firstAnchor.x0;
      cursorY = firstAnchor.isBox ? (firstAnchor.y0 + firstAnchor.y1) / 2 : firstAnchor.y0;
    }
  } else if (lastFinishedIdx >= 0) {
    // Hold gently at final tip while fading out
    const lastAnchor = itemAnchors[lastFinishedIdx];
    cursorColor = anim.items[lastFinishedIdx].accentColor;
    cursorLabel = anim.items[lastFinishedIdx].shortLabel;
    if (lastAnchor) {
      cursorX = lastAnchor.x1;
      cursorY = lastAnchor.isBox ? (lastAnchor.y0 + lastAnchor.y1) / 2 : lastAnchor.y1;
    }
  }

  if (cursorX !== null && cursorY !== null) {
    const activeProceduralItem =
      activeIdx >= 0 && anim.items[activeIdx]?.stroke.toolId === PROCEDURAL_SCENE_TOOL_ID
        ? anim.items[activeIdx]
        : null;
    const activeProceduralStage = activeProceduralItem
      ? getProceduralPipelineStageLabel(
          Math.max(
            0,
            Math.min(1, (elapsedTotal - activeProceduralItem.startDelayMs) / Math.max(1, activeProceduralItem.durationMs))
          )
        )
      : null;
    const displayLabel = paused
      ? 'Dijeda'
      : activeProceduralStage
        ? activeProceduralStage
        : cameraActionLabel && cameraActionLabel !== 'Overview'
          ? cameraActionLabel === 'Geser Kiri' ||
            cameraActionLabel === 'Geser Kanan' ||
            cameraActionLabel === 'Zoom In' ||
            cameraActionLabel === 'Zoom Out' ||
            cameraActionLabel === 'Skala'
            ? `${cameraActionLabel === 'Skala' ? 'Skala Harga' : cameraActionLabel} · ${cursorLabel}`
            : cursorLabel
          : cameraActionLabel === 'Overview' && isFadingOut
            ? 'Overview'
            : cursorLabel;
    drawAiCursorPointer(
      ctx,
      cursorX,
      cursorY,
      cursorAngle,
      paused ? '#f59e0b' : cursorColor,
      displayLabel,
      paused ? Math.max(0.55, fadeAlpha * 0.85) : fadeAlpha,
      isDark,
      chartDrawWidth,
      chartDrawHeight
    );
  }

  return paused || elapsedTotal < anim.totalDurationMs + anim.fadeOutMs || particles.length > 0;
}
