import type { PenStroke } from '../components/MasterFxChart';

export interface AiDrawingAnimationItem {
  stroke: PenStroke;
  /** Defined only for individual shapes inside an ai_sandbox stroke */
  sandboxShapeIndex?: number;
  startDelayMs: number;
  durationMs: number;
  shortLabel: string;
  accentColor: string;
  stepIndex: number;
  totalSteps: number;
  phaseLabel: string;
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

    // Wide multi-bar stroke: track smoothly from left origin -> right completion like a manual hand
    if (itemSpan > Math.max(24, minBars * 0.85) && item.durationMs >= 500) {
      const originWin = clampLogicalWindow(
        b.fromLogical - Math.max(6, minBars * 0.28),
        b.fromLogical + Math.max(minBars * 1.15, 28)
      );
      const originPrices = mergeWithCandles(originWin.from, originWin.to, b.minPrice, b.maxPrice);
      const startMove = Math.max(0, item.startDelayMs - 220);
      const midMs = item.startDelayMs + Math.round(item.durationMs * 0.34);

      if (midMs > startMove + 120) {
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
      if (panEnd > midMs + 140) {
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
  const overviewStart = Math.max(
    keyframes.length > 0 ? keyframes[keyframes.length - 1].endMs + 40 : anim.totalDurationMs,
    anim.totalDurationMs + 40
  );
  const overviewDuration = 760;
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

function getMappingPhaseMeta(toolId?: string): { order: number; label: string } {
  switch (toolId) {
    case 'vertical':
    case 'date_range':
    case 'parallel_channel':
    case 'disjoint_channel':
    case 'flat_top_bottom':
    case 'regression_trend':
    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'modified_schiff_pitchfork':
    case 'inside_pitchfork':
    case 'anchored_vwap':
    case 'fixed_range_vp':
    case 'anchored_vp':
      return { order: 1, label: 'Frame' };
    case 'polyline':
    case 'trendline':
    case 'ray':
    case 'extended_line':
    case 'trend_angle':
    case 'info_line':
      return { order: 2, label: 'Struktur' };
    case 'horizontal':
    case 'horizontal_ray':
    case 'cross_line':
      return { order: 3, label: 'Level' };
    case 'rectangle':
    case 'rotated_rectangle':
    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed':
    case 'price_range':
    case 'date_price_range':
      return { order: 4, label: 'Zona' };
    case 'fib_retracement':
    case 'fib_extension':
    case 'fib_channel':
    case 'fib_timezone':
    case 'fib_speed_fan':
    case 'fib_trend_time':
    case 'fib_circles':
    case 'fib_spiral':
    case 'fib_arcs':
    case 'fib_wedge':
    case 'pitchfan':
    case 'gann_fan':
    case 'xabcd':
    case 'cypher':
    case 'abcd':
    case 'three_drives':
    case 'head_shoulders':
    case 'triangle_pattern':
    case 'elliott_impulse':
    case 'elliott_correction':
    case 'elliott_triangle':
    case 'elliott_double_combo':
    case 'elliott_triple_combo':
    case 'cyclic_lines':
    case 'time_cycles':
    case 'sine_line':
    case 'circle':
    case 'ellipse':
    case 'triangle':
    case 'arc':
    case 'curve':
    case 'double_curve':
      return { order: 5, label: 'Fib & Pola' };
    case 'arrow':
    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'path':
    case 'forecast':
    case 'bars_pattern':
    case 'ghost_feed':
    case 'projection':
      return { order: 6, label: 'Proyeksi' };
    case 'text':
    case 'anchored_text':
    case 'note':
    case 'price_note':
    case 'callout':
    case 'comment':
    case 'price_label':
    case 'pin':
    case 'flag':
    case 'signpost':
      return { order: 7, label: 'Label' };
    case 'long_position':
    case 'short_position':
      return { order: 8, label: 'Setup RR' };
    case 'table':
      return { order: 9, label: 'Ringkas' };
    case 'ai_sandbox':
      return { order: 4, label: 'Diagram' };
    default:
      return { order: 5, label: 'Gambar' };
  }
}

/**
 * Orders AI drawing strokes in authentic manual-trader mapping sequence:
 * Frame/Channels -> Structure/Trendlines/Polyline -> Key Levels -> Zones/OB/FVG ->
 * Fib & Patterns -> Projection Arrows -> Labels/Annotations -> RR Box -> Summary Table.
 */
export function sortStrokesForManualMappingOrder(strokes: PenStroke[]): PenStroke[] {
  return [...strokes]
    .map((stroke, originalIdx) => ({
      stroke,
      originalIdx,
      order: getMappingPhaseMeta(stroke.toolId).order,
    }))
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.originalIdx - b.originalIdx))
    .map((entry) => entry.stroke);
}

/**
 * Builds a calm, strictly sequential manual-mapping timeline — ZERO overlapping strokes —
 * so the AI sketches carefully one tool (and one sandbox shape) at a time like a pro trader.
 */
export function createAiDrawingAnimationState(
  symbolId: string,
  strokes: PenStroke[],
  nowMs: number = performance.now()
): AiDrawingAnimationState {
  const orderedStrokes = sortStrokesForManualMappingOrder(strokes);
  const rawItems: Array<Omit<AiDrawingAnimationItem, 'stepIndex' | 'totalSteps'>> = [];
  let cursorMs = 160; // gentle breath before the pen touches the chart

  // Keep methodical detail even for complex multi-tool mappings (never rush below ~0.46x)
  const globalScale =
    orderedStrokes.length > 8
      ? Math.max(0.46, Math.min(0.88, 7.5 / orderedStrokes.length))
      : 1.0;

  for (const stroke of orderedStrokes) {
    const phaseMeta = getMappingPhaseMeta(stroke.toolId);
    if (
      stroke.toolId === 'ai_sandbox' &&
      Array.isArray(stroke.sandboxShapes) &&
      stroke.sandboxShapes.length > 0
    ) {
      const shapeCount = stroke.sandboxShapes.length;
      const scaleFactor =
        globalScale * (shapeCount > 10 ? 0.72 : shapeCount > 6 ? 0.85 : 1.0);

      for (let i = 0; i < shapeCount; i++) {
        const sh = stroke.sandboxShapes[i];
        const kind = sh?.kind || 'line';
        const baseDur =
          kind === 'zone' ||
          kind === 'rect' ||
          kind === 'polygon' ||
          kind === 'circle' ||
          kind === 'ellipse'
            ? 1050
            : kind === 'text' || kind === 'badge' || kind === 'callout'
              ? 640
              : kind === 'polyline'
                ? 1180
                : 900;
        const durationMs = Math.max(300, Math.round(baseDur * scaleFactor));
        const pauseAfterMs = Math.max(
          110,
          Math.round((kind === 'text' || kind === 'badge' ? 260 : 340) * scaleFactor)
        );

        rawItems.push({
          stroke,
          sandboxShapeIndex: i,
          startDelayMs: cursorMs,
          durationMs,
          shortLabel: deriveSandboxShapeLabel(kind, sh?.label),
          accentColor: sh?.color || stroke.color || '#089981',
          phaseLabel: phaseMeta.label,
        });
        cursorMs += durationMs + pauseAfterMs;
      }
      continue;
    }

    const ptCount = stroke.points?.length || 1;
    const isPositionBox = stroke.toolId === 'long_position' || stroke.toolId === 'short_position';
    const isMultiPattern = ptCount >= 3;
    const isZoneOrFib =
      stroke.toolId === 'fib_retracement' ||
      stroke.toolId === 'fib_extension' ||
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'gann_box' ||
      stroke.toolId === 'parallel_channel' ||
      stroke.toolId === 'price_range' ||
      stroke.toolId === 'date_price_range';
    const isLabel =
      stroke.toolId === 'text' ||
      stroke.toolId === 'anchored_text' ||
      stroke.toolId === 'note' ||
      stroke.toolId === 'price_label' ||
      stroke.toolId === 'callout';

    const baseDur = isPositionBox
      ? 1480
      : isMultiPattern
        ? Math.min(1850, 920 + ptCount * 180)
        : isZoneOrFib
          ? 1260
          : isLabel
            ? 680
            : 960;
    const durationMs = Math.max(isLabel ? 320 : 480, Math.round(baseDur * globalScale));
    const pauseAfterMs = Math.max(140, Math.round((isPositionBox ? 520 : isLabel ? 260 : 380) * globalScale));

    rawItems.push({
      stroke,
      startDelayMs: cursorMs,
      durationMs,
      shortLabel: deriveShortToolLabel(stroke),
      accentColor: stroke.color || '#089981',
      phaseLabel: phaseMeta.label,
    });
    cursorMs += durationMs + pauseAfterMs;
  }

  const totalSteps = rawItems.length;
  const items: AiDrawingAnimationItem[] = rawItems.map((it, idx) => ({
    ...it,
    stepIndex: idx + 1,
    totalSteps,
  }));

  const lastEnd =
    items.length > 0
      ? Math.max(...items.map((it) => it.startDelayMs + it.durationMs))
      : 0;

  return {
    active: items.length > 0,
    symbolId,
    startedAtMs: nowMs,
    totalDurationMs: lastEnd,
    fadeOutMs: 750,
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
    resolvePointScreen,
    resolvePriceY,
    resolveSandboxShapeAnchor,
  } = params;

  const elapsedTotal = nowMs - anim.startedAtMs;
  const isFadingOut = elapsedTotal > anim.totalDurationMs;
  const fadeAlpha = isFadingOut
    ? Math.max(0, 1 - (elapsedTotal - anim.totalDurationMs) / anim.fadeOutMs)
    : 1;

  if (fadeAlpha <= 0 && particles.length === 0) {
    return false;
  }

  // Update & render subtle spark particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += 16;
    if (p.life >= p.maxLife) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.025;
    const pAlpha = Math.max(0, 1 - p.life / p.maxLife) * 0.8;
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
  let activeStepBadge = '';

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

  const drawAnchorSnapDot = (ax: number, ay: number, col: string, ringAlpha: number) => {
    ctx.save();
    ctx.globalAlpha = ringAlpha * fadeAlpha;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(ax, ay, 5.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ax, ay, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Draw subtle glowing trace edge, magnet crosshair & anchor snap rings for the active tool/shape
  if (activeIdx >= 0) {
    const item = anim.items[activeIdx];
    const anchor = itemAnchors[activeIdx];
    const rawT = (elapsedTotal - item.startDelayMs) / item.durationMs;
    const t = easeInOutCubic(rawT);
    cursorColor = item.accentColor;
    cursorLabel = item.shortLabel;
    activeStepBadge = `${item.stepIndex}/${item.totalSteps} · ${item.phaseLabel}`;

    // Multi-point vertex-by-vertex traversal for native polyline/pattern/channel/harmonic/elliott tools
    const s = item.stroke;
    let multiPts: Array<{ x: number; y: number }> | null = null;
    if (typeof item.sandboxShapeIndex !== 'number' && s.points && s.points.length >= 3) {
      const resolved: Array<{ x: number; y: number }> = [];
      for (let pi = 0; pi < s.points.length; pi++) {
        const pt = resolvePointScreen(s, pi);
        if (pt) resolved.push({ x: clampX(pt.x), y: clampY(pt.y) });
      }
      if (resolved.length >= 3) multiPts = resolved;
    }

    if (multiPts) {
      const segCount = multiPts.length - 1;
      const scaled = Math.min(segCount, Math.max(0, t * segCount));
      const segIdx = Math.min(segCount - 1, Math.floor(scaled));
      const localT = scaled - segIdx;
      const pA = multiPts[segIdx];
      const pB = multiPts[segIdx + 1];
      cursorX = pA.x + (pB.x - pA.x) * localT;
      cursorY = pA.y + (pB.y - pA.y) * localT;
      cursorAngle = Math.atan2(pB.y - pA.y, pB.x - pA.x);

      // Draw anchor snap dots for every reached vertex + active trail segment
      for (let pi = 0; pi <= segIdx; pi++) {
        drawAnchorSnapDot(multiPts[pi].x, multiPts[pi].y, item.accentColor, 0.72);
      }
      ctx.save();
      ctx.strokeStyle = item.accentColor;
      ctx.shadowColor = item.accentColor;
      ctx.shadowBlur = 7;
      ctx.lineWidth = 1.4;
      ctx.globalAlpha = 0.85 * fadeAlpha;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(cursorX, cursorY);
      ctx.stroke();
      ctx.restore();
    } else if (anchor) {
      const tipX = anchor.x0 + (anchor.x1 - anchor.x0) * t;
      const tipY = anchor.y0 + (anchor.y1 - anchor.y0) * t;
      cursorX = tipX;
      cursorY = anchor.isBox ? (anchor.y0 + anchor.y1) / 2 : tipY;
      cursorAngle = Math.atan2(anchor.y1 - anchor.y0, anchor.x1 - anchor.x0);

      // Origin anchor snap ring
      drawAnchorSnapDot(anchor.x0, anchor.y0, item.accentColor, 0.78);
      if (t > 0.9 && !anchor.isPoint) {
        drawAnchorSnapDot(anchor.x1, anchor.y1, item.accentColor, 0.75);
      }

      if (!anchor.isPoint) {
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.shadowColor = item.accentColor;
        ctx.shadowBlur = 6;
        ctx.lineWidth = 1.15;
        ctx.globalAlpha = 0.82 * fadeAlpha;
        if (anchor.isBox) {
          const yTop = Math.min(anchor.y0, anchor.y1);
          const yBot = Math.max(anchor.y0, anchor.y1);
          ctx.beginPath();
          ctx.moveTo(tipX, yTop);
          ctx.lineTo(tipX, yBot);
          ctx.stroke();
        } else {
          const tailT = Math.max(0, t - 0.32);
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

    if (cursorX !== null && cursorY !== null) {
      // Subtle magnet crosshair guide lines simulating manual precision placement
      ctx.save();
      ctx.strokeStyle = item.accentColor;
      ctx.globalAlpha = 0.22 * fadeAlpha;
      ctx.lineWidth = 0.85;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(cursorX, 0);
      ctx.lineTo(cursorX, chartDrawHeight);
      ctx.moveTo(0, cursorY);
      ctx.lineTo(chartDrawWidth, cursorY);
      ctx.stroke();
      ctx.restore();

      // Emit tasteful gentle spark particles along the pen tip
      if (particles.length < 24 && Math.random() < 0.42) {
        particles.push({
          x: cursorX,
          y: cursorY,
          vx: (Math.random() - 0.5) * 1.1,
          vy: -0.35 - Math.random() * 0.85,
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
    activeStepBadge = `${toItem.stepIndex}/${toItem.totalSteps} · ${toItem.phaseLabel}`;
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
    const firstItem = anim.items[0];
    const firstAnchor = itemAnchors[0];
    cursorColor = firstItem.accentColor;
    cursorLabel = firstItem.shortLabel;
    activeStepBadge = `${firstItem.stepIndex}/${firstItem.totalSteps} · ${firstItem.phaseLabel}`;
    if (firstAnchor) {
      cursorX = firstAnchor.x0;
      cursorY = firstAnchor.isBox ? (firstAnchor.y0 + firstAnchor.y1) / 2 : firstAnchor.y0;
      drawAnchorSnapDot(cursorX, cursorY, cursorColor, 0.72);
    }
  } else if (lastFinishedIdx >= 0) {
    // Hold gently at final tip while fading out
    const lastItem = anim.items[lastFinishedIdx];
    const lastAnchor = itemAnchors[lastFinishedIdx];
    cursorColor = lastItem.accentColor;
    cursorLabel = 'Selesai';
    activeStepBadge = `${lastItem.totalSteps}/${lastItem.totalSteps}`;
    if (lastAnchor) {
      cursorX = lastAnchor.x1;
      cursorY = lastAnchor.isBox ? (lastAnchor.y0 + lastAnchor.y1) / 2 : lastAnchor.y1;
    }
  }

  if (cursorX !== null && cursorY !== null) {
    const coreLabel = activeStepBadge ? `${activeStepBadge} · ${cursorLabel}` : cursorLabel;
    const displayLabel =
      cameraActionLabel && cameraActionLabel !== 'Overview'
        ? cameraActionLabel === 'Geser Kiri' ||
          cameraActionLabel === 'Geser Kanan' ||
          cameraActionLabel === 'Zoom In' ||
          cameraActionLabel === 'Zoom Out'
          ? `${cameraActionLabel} · ${coreLabel}`
          : coreLabel
        : cameraActionLabel === 'Overview' && isFadingOut
          ? `Overview · ${cursorLabel}`
          : coreLabel;
    drawAiCursorPointer(
      ctx,
      cursorX,
      cursorY,
      cursorAngle,
      cursorColor,
      displayLabel,
      fadeAlpha,
      isDark,
      chartDrawWidth,
      chartDrawHeight
    );
  }

  return elapsedTotal < anim.totalDurationMs + anim.fadeOutMs || particles.length > 0;
}
