import type { PenStroke } from '../components/MasterFxChart';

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

  const globalScale = strokes.length > 6 ? Math.max(0.24, Math.min(0.85, 6 / strokes.length)) : 1.0;

  for (const stroke of strokes) {
    if (
      stroke.toolId === 'ai_sandbox' &&
      Array.isArray(stroke.sandboxShapes) &&
      stroke.sandboxShapes.length > 0
    ) {
      const shapeCount = stroke.sandboxShapes.length;
      const denseScale =
        shapeCount > 24
          ? Math.min(1, 6800 / (shapeCount * 1100))
          : shapeCount > 8
            ? 0.72
            : shapeCount > 5
              ? 0.85
              : 1.0;
      const scaleFactor = globalScale * denseScale;

      for (let i = 0; i < shapeCount; i++) {
        const sh = stroke.sandboxShapes[i];
        const kind = sh?.kind || 'line';
        const baseDur =
          kind === 'zone' ||
          kind === 'rect' ||
          kind === 'polygon' ||
          kind === 'circle' ||
          kind === 'ellipse'
            ? 1080
            : kind === 'text' || kind === 'badge' || kind === 'callout'
              ? 620
              : kind === 'polyline'
                ? 1150
                : 920;
        const minDur = shapeCount > 40 ? 45 : shapeCount > 18 ? 90 : 180;
        const minPause = shapeCount > 40 ? 15 : shapeCount > 18 ? 30 : 60;
        const durationMs = Math.max(minDur, Math.round(baseDur * scaleFactor));
        const pauseAfterMs = Math.max(minPause, Math.round((kind === 'text' || kind === 'badge' ? 240 : 340) * scaleFactor));

        items.push({
          stroke,
          sandboxShapeIndex: i,
          startDelayMs: cursorMs,
          durationMs,
          shortLabel: deriveSandboxShapeLabel(kind, sh?.label),
          accentColor: sh?.color || stroke.color || '#2dd4bf',
        });
        cursorMs += durationMs + pauseAfterMs;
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
    const durationMs = Math.max(220, Math.round((isComplex ? 1320 : 1020) * globalScale));
    const pauseAfterMs = Math.max(70, Math.round(420 * globalScale));

    items.push({
      stroke,
      startDelayMs: cursorMs,
      durationMs,
      shortLabel: deriveShortToolLabel(stroke),
      accentColor: stroke.color || '#2dd4bf',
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
  let cursorColor = '#2dd4bf';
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
      const tipX = anchor.x0 + (anchor.x1 - anchor.x0) * t;
      const tipY = anchor.y0 + (anchor.y1 - anchor.y0) * t;
      cursorX = tipX;
      cursorY = anchor.isBox ? (anchor.y0 + anchor.y1) / 2 : tipY;
      cursorAngle = Math.atan2(anchor.y1 - anchor.y0, anchor.x1 - anchor.x0);

      if (!anchor.isPoint) {
        ctx.save();
        ctx.strokeStyle = item.accentColor;
        ctx.shadowColor = item.accentColor;
        ctx.shadowBlur = 6;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.78 * fadeAlpha;
        if (anchor.isBox) {
          const yTop = Math.min(anchor.y0, anchor.y1);
          const yBot = Math.max(anchor.y0, anchor.y1);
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

      // Emit tasteful gentle spark particles along the pen tip
      if (particles.length < 22 && Math.random() < 0.45) {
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
    drawAiCursorPointer(
      ctx,
      cursorX,
      cursorY,
      cursorAngle,
      cursorColor,
      cursorLabel,
      fadeAlpha,
      isDark,
      chartDrawWidth,
      chartDrawHeight
    );
  }

  return elapsedTotal < anim.totalDurationMs + anim.fadeOutMs || particles.length > 0;
}
