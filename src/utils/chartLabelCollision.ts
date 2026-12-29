export interface LabelBoxRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type VerticalStackPrefer = 'above' | 'below' | 'auto';

export interface StackedLabelResult {
  x: number;
  y: number;
  rect: LabelBoxRect;
  shifted: boolean;
  shiftSteps: number;
  collided: boolean;
}

export interface ResolveVerticalStackOptions {
  ctx: CanvasRenderingContext2D;
  text: string;
  x: number;
  y: number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  fontSize?: number;
  prefer?: VerticalStackPrefer;
  minY?: number;
  maxY?: number;
  gap?: number;
  padX?: number;
  padY?: number;
  maxSteps?: number;
  skipIfNoSpace?: boolean;
}

export interface ResolveBoxStackOptions {
  left: number;
  top: number;
  width: number;
  height: number;
  prefer?: VerticalStackPrefer;
  minY?: number;
  maxY?: number;
  gap?: number;
  padX?: number;
  padY?: number;
  maxSteps?: number;
}

export interface DrawStackedTextOptions {
  prefer?: VerticalStackPrefer;
  minY?: number;
  maxY?: number;
  gap?: number;
  padX?: number;
  padY?: number;
  maxSteps?: number;
  halo?: 'auto' | 'always' | 'never';
  haloWidth?: number;
  fontSize?: number;
  skipIfNoSpace?: boolean;
  registerOnly?: boolean;
  dpr?: number;
  maxWidth?: number;
}

const FONT_SIZE_RE = /(\d+(?:\.\d+)?)px/i;

export function extractFontSizePx(fontStr: string | undefined, fallback = 9): number {
  if (!fontStr) return fallback;
  const m = FONT_SIZE_RE.exec(fontStr);
  if (!m) return fallback;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function snapCoord(coord: number, dpr?: number): number {
  if (!dpr || dpr <= 0 || !Number.isFinite(coord)) return coord;
  return Math.round(coord * dpr) / dpr;
}

export function rectsOverlap(
  a: LabelBoxRect,
  b: LabelBoxRect,
  padX = 2,
  padY = 1.5
): boolean {
  return (
    a.left < b.right + padX &&
    a.right > b.left - padX &&
    a.top < b.bottom + padY &&
    a.bottom > b.top - padY
  );
}

function overlapArea(a: LabelBoxRect, b: LabelBoxRect): number {
  const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (ox <= 0 || oy <= 0) return 0;
  return ox * oy;
}

export function computeLabelBox(
  width: number,
  height: number,
  x: number,
  y: number,
  align: CanvasTextAlign = 'left',
  baseline: CanvasTextBaseline = 'middle'
): LabelBoxRect {
  let left = x;
  if (align === 'center') {
    left = x - width * 0.5;
  } else if (align === 'right' || align === 'end') {
    left = x - width;
  }

  let top = y - height * 0.5;
  if (baseline === 'top' || baseline === 'hanging') {
    top = y;
  } else if (baseline === 'bottom' || baseline === 'ideographic') {
    top = y - height;
  } else if (baseline === 'alphabetic') {
    top = y - height * 0.8;
  }

  return {
    left,
    right: left + width,
    top,
    bottom: top + height,
  };
}

function buildOffsetSequence(
  prefer: VerticalStackPrefer,
  step: number,
  maxSteps: number
): number[] {
  const offsets: number[] = [0];
  if (prefer === 'above') {
    for (let k = 1; k <= maxSteps; k++) offsets.push(-k * step);
    for (let k = 1; k <= maxSteps; k++) offsets.push(k * step);
  } else if (prefer === 'below') {
    for (let k = 1; k <= maxSteps; k++) offsets.push(k * step);
    for (let k = 1; k <= maxSteps; k++) offsets.push(-k * step);
  } else {
    for (let k = 1; k <= maxSteps; k++) {
      offsets.push(-k * step);
      offsets.push(k * step);
    }
  }
  return offsets;
}

export class ChartLabelRegistry {
  public drawWidth: number;
  public height: number;
  public isDarkTheme: boolean;
  public haloColor: string;
  private placed: LabelBoxRect[] = [];

  constructor(drawWidth: number, height: number, isDarkTheme: boolean, haloColor?: string) {
    this.drawWidth = Math.max(0, drawWidth);
    this.height = Math.max(0, height);
    this.isDarkTheme = isDarkTheme;
    this.haloColor =
      haloColor || (isDarkTheme ? 'rgba(13, 17, 23, 0.88)' : 'rgba(255, 255, 255, 0.92)');
  }

  reset(drawWidth: number, height: number, isDarkTheme: boolean, haloColor?: string): void {
    this.drawWidth = Math.max(0, drawWidth);
    this.height = Math.max(0, height);
    this.isDarkTheme = isDarkTheme;
    this.haloColor =
      haloColor || (isDarkTheme ? 'rgba(13, 17, 23, 0.88)' : 'rgba(255, 255, 255, 0.92)');
    this.placed.length = 0;
  }

  seedFrom(rects: ReadonlyArray<LabelBoxRect> | null | undefined): void {
    if (!rects || rects.length === 0) return;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (
        Number.isFinite(r.left) &&
        Number.isFinite(r.right) &&
        Number.isFinite(r.top) &&
        Number.isFinite(r.bottom)
      ) {
        this.placed.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      }
    }
  }

  snapshot(): LabelBoxRect[] {
    return this.placed.map((r) => ({ ...r }));
  }

  registerRect(rect: LabelBoxRect): void {
    if (
      !Number.isFinite(rect.left) ||
      !Number.isFinite(rect.right) ||
      !Number.isFinite(rect.top) ||
      !Number.isFinite(rect.bottom)
    ) {
      return;
    }
    this.placed.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
  }

  hasOverlap(rect: LabelBoxRect, padX = 2, padY = 1.5): boolean {
    for (let i = this.placed.length - 1; i >= 0; i--) {
      if (rectsOverlap(rect, this.placed[i], padX, padY)) {
        return true;
      }
    }
    return false;
  }

  private totalOverlapArea(rect: LabelBoxRect): number {
    let area = 0;
    for (let i = 0; i < this.placed.length; i++) {
      area += overlapArea(rect, this.placed[i]);
    }
    return area;
  }

  resolveBoxStack(opts: ResolveBoxStackOptions): {
    top: number;
    rect: LabelBoxRect;
    shifted: boolean;
    shiftSteps: number;
    collided: boolean;
  } {
    const {
      left,
      top,
      width,
      height,
      prefer = 'auto',
      minY = 4,
      maxY = Math.max(minY + height, this.height - 4),
      gap = 2.5,
      padX = 2,
      padY = 1.5,
      maxSteps = 16,
    } = opts;

    const step = Math.max(6, height + gap);
    const offsets = buildOffsetSequence(prefer, step, maxSteps);
    let bestTop = Math.max(minY, Math.min(maxY - height, top));
    let bestRect: LabelBoxRect = {
      left,
      right: left + width,
      top: bestTop,
      bottom: bestTop + height,
    };
    let bestArea = Infinity;
    let bestShiftSteps = 0;
    let foundClean = false;

    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      const candTop = top + off;
      if (candTop < minY - 0.5 || candTop + height > maxY + 0.5) continue;
      const candRect: LabelBoxRect = {
        left,
        right: left + width,
        top: candTop,
        bottom: candTop + height,
      };
      if (!this.hasOverlap(candRect, padX, padY)) {
        bestTop = candTop;
        bestRect = candRect;
        bestShiftSteps = Math.round(Math.abs(off) / step);
        foundClean = true;
        break;
      }
      const area = this.totalOverlapArea(candRect);
      if (area < bestArea) {
        bestArea = area;
        bestTop = candTop;
        bestRect = candRect;
        bestShiftSteps = Math.round(Math.abs(off) / step);
      }
    }

    this.registerRect(bestRect);
    return {
      top: bestTop,
      rect: bestRect,
      shifted: Math.abs(bestTop - top) > 0.5,
      shiftSteps: bestShiftSteps,
      collided: !foundClean,
    };
  }

  resolveVerticalStack(opts: ResolveVerticalStackOptions): StackedLabelResult {
    const {
      ctx,
      text,
      x,
      y,
      align = ctx.textAlign,
      baseline = ctx.textBaseline,
      fontSize = extractFontSizePx(ctx.font, 9),
      prefer = 'auto',
      minY = 4,
      maxY = Math.max(minY + fontSize + 2, this.height - 4),
      gap = 2.5,
      padX = 2,
      padY = 1.5,
      maxSteps = 16,
    } = opts;

    const textW = Math.max(1, ctx.measureText(text).width);
    const textH = Math.max(7, fontSize + 2);
    const baseRect = computeLabelBox(textW, textH, x, y, align, baseline);
    const boxRes = this.resolveBoxStack({
      left: baseRect.left,
      top: baseRect.top,
      width: textW,
      height: textH,
      prefer,
      minY,
      maxY,
      gap,
      padX,
      padY,
      maxSteps,
    });

    const deltaY = boxRes.top - baseRect.top;
    return {
      x,
      y: y + deltaY,
      rect: boxRes.rect,
      shifted: boxRes.shifted,
      shiftSteps: boxRes.shiftSteps,
      collided: boxRes.collided,
    };
  }
}

const ACTIVE_REGISTRY_MAP = new WeakMap<CanvasRenderingContext2D, ChartLabelRegistry>();

export function attachLabelRegistry(
  ctx: CanvasRenderingContext2D,
  registry: ChartLabelRegistry
): ChartLabelRegistry | undefined {
  const prev = ACTIVE_REGISTRY_MAP.get(ctx);
  ACTIVE_REGISTRY_MAP.set(ctx, registry);
  return prev;
}

export function detachLabelRegistry(
  ctx: CanvasRenderingContext2D,
  restorePrev?: ChartLabelRegistry
): void {
  if (restorePrev) {
    ACTIVE_REGISTRY_MAP.set(ctx, restorePrev);
  } else {
    ACTIVE_REGISTRY_MAP.delete(ctx);
  }
}

export function getActiveLabelRegistry(
  ctx: CanvasRenderingContext2D
): ChartLabelRegistry | undefined {
  return ACTIVE_REGISTRY_MAP.get(ctx);
}

/**
 * Draw text while stacking vertically (atas-bawah) against all previously placed
 * labels on the same canvas frame. Falls back cleanly to native fillText when no
 * ChartLabelRegistry is attached to `ctx`.
 */
export function drawStackedFillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts?: DrawStackedTextOptions
): StackedLabelResult | null {
  if (!text || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const reg = getActiveLabelRegistry(ctx);
  if (!reg) {
    const sx = snapCoord(x, opts?.dpr);
    const sy = snapCoord(y, opts?.dpr);
    if (opts?.maxWidth !== undefined) {
      ctx.fillText(text, sx, sy, opts.maxWidth);
    } else {
      ctx.fillText(text, sx, sy);
    }
    return null;
  }

  const fontSize = opts?.fontSize ?? extractFontSizePx(ctx.font, 9);
  const res = reg.resolveVerticalStack({
    ctx,
    text,
    x,
    y,
    align: ctx.textAlign,
    baseline: ctx.textBaseline,
    fontSize,
    prefer: opts?.prefer ?? 'auto',
    minY: opts?.minY,
    maxY: opts?.maxY,
    gap: opts?.gap ?? 2.5,
    padX: opts?.padX ?? 2,
    padY: opts?.padY ?? 1.5,
    maxSteps: opts?.maxSteps ?? 16,
  });

  if (opts?.skipIfNoSpace && res.collided) {
    return res;
  }

  if (opts?.registerOnly) {
    return res;
  }

  const sx = snapCoord(res.x, opts?.dpr);
  const sy = snapCoord(res.y, opts?.dpr);

  const haloMode = opts?.halo ?? 'auto';
  const drawHalo = haloMode === 'always' || (haloMode === 'auto' && res.shifted);
  if (drawHalo) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = opts?.haloWidth ?? 2.4;
    ctx.strokeStyle = reg.haloColor;
    if (opts?.maxWidth !== undefined) {
      ctx.strokeText(text, sx, sy, opts.maxWidth);
    } else {
      ctx.strokeText(text, sx, sy);
    }
    ctx.restore();
  }

  if (opts?.maxWidth !== undefined) {
    ctx.fillText(text, sx, sy, opts.maxWidth);
  } else {
    ctx.fillText(text, sx, sy);
  }
  return res;
}

const NATIVE_FILL_TEXT_MAP = new WeakMap<
  CanvasRenderingContext2D,
  CanvasRenderingContext2D['fillText']
>();

/**
 * Draw text at its exact anchor (e.g., centered inside a pre-drawn pill/box or
 * part of a horizontal multi-color token strip) while still registering its
 * bounding box into the active ChartLabelRegistry so other labels stack away.
 */
export function rawFillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth?: number
): void {
  const nativeFn = NATIVE_FILL_TEXT_MAP.get(ctx);
  if (nativeFn) {
    if (maxWidth !== undefined) nativeFn.call(ctx, text, x, y, maxWidth);
    else nativeFn.call(ctx, text, x, y);
  } else {
    if (maxWidth !== undefined) ctx.fillText(text, x, y, maxWidth);
    else ctx.fillText(text, x, y);
  }

  const reg = getActiveLabelRegistry(ctx);
  if (reg && text && Number.isFinite(x) && Number.isFinite(y)) {
    const fontSize = extractFontSizePx(ctx.font, 9);
    const textW = Math.max(1, ctx.measureText(text).width);
    const textH = Math.max(7, fontSize + 2);
    reg.registerRect(computeLabelBox(textW, textH, x, y, ctx.textAlign, ctx.textBaseline));
  }
}

/**
 * Execute a canvas drawing callback with `ctx.fillText` transparently routed
 * through the shared vertical label stacker (`atas-bawah`). Guaranteed to
 * restore `ctx.fillText` and the previous registry even on early returns or throws.
 */
export function withStackedCanvasText<T>(
  ctx: CanvasRenderingContext2D,
  registry: ChartLabelRegistry,
  fn: () => T,
  defaultOpts?: DrawStackedTextOptions
): T {
  const prevReg = attachLabelRegistry(ctx, registry);
  const alreadyWrapped = NATIVE_FILL_TEXT_MAP.has(ctx);
  const origFillText = alreadyWrapped ? NATIVE_FILL_TEXT_MAP.get(ctx)! : ctx.fillText;
  if (!alreadyWrapped) {
    NATIVE_FILL_TEXT_MAP.set(ctx, origFillText);
    ctx.fillText = ((text: string, x: number, y: number, maxWidth?: number) => {
      if (!text || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const activeReg = getActiveLabelRegistry(ctx);
      if (!activeReg) {
        if (maxWidth !== undefined) origFillText.call(ctx, text, x, y, maxWidth);
        else origFillText.call(ctx, text, x, y);
        return;
      }
      const fontSize = extractFontSizePx(ctx.font, 9);
      const prefer =
        ctx.textBaseline === 'top' || ctx.textBaseline === 'hanging'
          ? 'below'
          : ctx.textBaseline === 'bottom' || ctx.textBaseline === 'ideographic'
            ? 'above'
            : (defaultOpts?.prefer ?? 'auto');
      const res = activeReg.resolveVerticalStack({
        ctx,
        text,
        x,
        y,
        align: ctx.textAlign,
        baseline: ctx.textBaseline,
        fontSize,
        prefer,
        minY: defaultOpts?.minY,
        maxY: defaultOpts?.maxY,
        gap: defaultOpts?.gap ?? 2.5,
        padX: defaultOpts?.padX ?? 2,
        padY: defaultOpts?.padY ?? 1.5,
        maxSteps: defaultOpts?.maxSteps ?? 14,
      });
      if (res.shifted && (defaultOpts?.halo ?? 'auto') !== 'never') {
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.lineWidth = defaultOpts?.haloWidth ?? 2.4;
        ctx.strokeStyle = activeReg.haloColor;
        if (maxWidth !== undefined) ctx.strokeText(text, res.x, res.y, maxWidth);
        else ctx.strokeText(text, res.x, res.y);
        ctx.restore();
      }
      if (maxWidth !== undefined) origFillText.call(ctx, text, res.x, res.y, maxWidth);
      else origFillText.call(ctx, text, res.x, res.y);
    }) as CanvasRenderingContext2D['fillText'];
  }
  try {
    return fn();
  } finally {
    if (!alreadyWrapped) {
      ctx.fillText = origFillText;
      NATIVE_FILL_TEXT_MAP.delete(ctx);
    }
    detachLabelRegistry(ctx, prevReg);
  }
}
