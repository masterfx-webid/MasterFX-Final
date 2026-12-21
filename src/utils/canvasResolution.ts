export interface CanvasSurfaceMetrics {
  cssWidth: number;
  cssHeight: number;
  targetW: number;
  targetH: number;
  scaleX: number;
  scaleY: number;
  dpr: number;
  resized: boolean;
}

export interface DevicePixelBoxSize {
  inlineSize: number;
  blockSize: number;
}

const MAX_CANVAS_DIMENSION = 8192;

/**
 * Computes an adaptive Device Pixel Ratio (DPR) tailored to the current screen
 * and device memory budget:
 * - Preserves full native DPR (including 2.625x, 2.75x, 3x mobile OLED and 1.25x/1.5x/2x/3x desktop)
 *   so overlays never suffer low-res upscaling blur.
 * - Adaptively caps DPR only when viewport area * DPR^2 would exceed safe mobile RAM/GPU framebuffer limits.
 */
export function getAdaptiveChartDpr(cssWidth: number, cssHeight: number): number {
  if (typeof window === 'undefined') return 1;

  const rawDpr =
    Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;

  // Never drop below 1x so text and hairlines remain crisp even during browser zoom-out
  const minCrispDpr = Math.max(1, rawDpr);

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const isTouchDevice = Boolean(
    nav && (nav.maxTouchPoints > 0 || 'ontouchstart' in window)
  );
  const deviceMemory = typeof nav?.deviceMemory === 'number' && nav.deviceMemory > 0
    ? nav.deviceMemory
    : undefined;

  // Ceiling prevents extreme 4x+ synthetic multipliers while preserving sharp native 3x OLED screens
  const maxDprCeiling = isTouchDevice ? 3.5 : 4.0;
  let effectiveDpr = Math.min(minCrispDpr, maxDprCeiling);

  const w = Math.max(1, cssWidth);
  const h = Math.max(1, cssHeight);
  const area = w * h;

  // Safe per-canvas pixel budget to protect GPU/RAM on constrained mobile devices
  let maxPixelBudget = 16_500_000; // Desktop / high-RAM workstation
  if (isTouchDevice) {
    if (deviceMemory !== undefined && deviceMemory <= 2) {
      maxPixelBudget = 3_600_000; // ~14 MB RGBA per canvas
    } else if (deviceMemory !== undefined && deviceMemory <= 4) {
      maxPixelBudget = 5_400_000; // ~21 MB RGBA per canvas
    } else {
      maxPixelBudget = 6_500_000; // Flagship mobile / iPad / tablet (keeps native 3x on iPhone Pro Max)
    }
  }

  if (area * effectiveDpr * effectiveDpr > maxPixelBudget) {
    const budgetDpr = Math.sqrt(maxPixelBudget / area);
    // Quantize cleanly to 0.25 DPR increments (never below 1.0)
    effectiveDpr = Math.max(1, Math.min(effectiveDpr, Math.floor(budgetDpr * 4) / 4));
  }

  // Respect hard browser canvas dimension limits
  if (w * effectiveDpr > MAX_CANVAS_DIMENSION) {
    effectiveDpr = Math.max(1, MAX_CANVAS_DIMENSION / w);
  }
  if (h * effectiveDpr > MAX_CANVAS_DIMENSION) {
    effectiveDpr = Math.max(1, MAX_CANVAS_DIMENSION / h);
  }

  return effectiveDpr;
}

/**
 * Synchronizes canvas internal backing store dimensions and CSS dimensions 1:1
 * without recreating the canvas element or triggering unnecessary GPU reallocations.
 */
export function syncCanvasBackingStore(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  adaptiveDpr?: number,
  devicePixelBox?: DevicePixelBoxSize | null
): CanvasSurfaceMetrics {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const dpr = adaptiveDpr && adaptiveDpr > 0 ? adaptiveDpr : getAdaptiveChartDpr(safeW, safeH);

  const nativeDpr =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;

  // When adaptive DPR matches native hardware DPR and ResizeObserver reports
  // devicePixelContentBoxSize, lock directly to exact OS hardware pixels
  // (matching lightweight-charts fancy-canvas pixel-for-pixel).
  const useHardwareBox = Boolean(
    devicePixelBox &&
      devicePixelBox.inlineSize > 0 &&
      devicePixelBox.blockSize > 0 &&
      Math.abs(dpr - Math.max(1, nativeDpr)) < 0.02
  );

  const rawTargetW = useHardwareBox && devicePixelBox
    ? Math.round(devicePixelBox.inlineSize)
    : Math.round(safeW * dpr);
  const rawTargetH = useHardwareBox && devicePixelBox
    ? Math.round(devicePixelBox.blockSize)
    : Math.round(safeH * dpr);

  const targetW = Math.max(1, Math.min(MAX_CANVAS_DIMENSION, rawTargetW));
  const targetH = Math.max(1, Math.min(MAX_CANVAS_DIMENSION, rawTargetH));

  let resized = false;
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
    resized = true;
  }

  const styleW = `${safeW}px`;
  const styleH = `${safeH}px`;
  if (canvas.style.width !== styleW) {
    canvas.style.width = styleW;
  }
  if (canvas.style.height !== styleH) {
    canvas.style.height = styleH;
  }

  const scaleX = targetW / safeW;
  const scaleY = targetH / safeH;

  return {
    cssWidth: safeW,
    cssHeight: safeH,
    targetW,
    targetH,
    scaleX,
    scaleY,
    dpr: (scaleX + scaleY) * 0.5,
    resized,
  };
}

/**
 * Snaps a CSS stroke width to an exact integer number of physical device pixels
 * so lines never fall on fractional pixel boundaries.
 */
export function snapLineWidth(
  cssWidth: number,
  dpr: number,
  minPhysicalPx = 1
): { width: number; physicalPx: number } {
  const safeDpr = dpr > 0 ? dpr : 1;
  const physicalPx = Math.max(minPhysicalPx, Math.round(cssWidth * safeDpr));
  return {
    width: physicalPx / safeDpr,
    physicalPx,
  };
}

/**
 * Snaps thin hairline strokes (e.g. 0.75px Fib hairlines) cleanly to integer
 * physical pixels while keeping hairlines thinner than 1.0px strokes on HiDPI.
 */
export function snapHairlineWidth(
  cssWidth: number,
  dpr: number
): { width: number; physicalPx: number } {
  const safeDpr = dpr > 0 ? dpr : 1;
  if (cssWidth < 1 && safeDpr >= 2) {
    const physicalPx = Math.max(1, Math.round(cssWidth * safeDpr - 0.1));
    return {
      width: physicalPx / safeDpr,
      physicalPx,
    };
  }
  return snapLineWidth(cssWidth, safeDpr, 1);
}

/**
 * Aligns a stroke center coordinate (X for vertical lines, Y for horizontal lines)
 * to physical device pixel boundaries based on odd vs even physical line width.
 */
export function snapStrokeCoord(
  coord: number,
  dpr: number,
  physicalLineWidth = 1
): number {
  const safeDpr = dpr > 0 ? dpr : 1;
  const physWidth = Math.max(1, Math.round(physicalLineWidth));
  if (physWidth % 2 === 1) {
    return (Math.round(coord * safeDpr - 0.5) + 0.5) / safeDpr;
  }
  return Math.round(coord * safeDpr) / safeDpr;
}

/**
 * Aligns rectangle fill edges cleanly to integer physical device pixels so
 * zone boxes (OB, FVG, Liquidity, Killzones, Pen Box) render with crisp edges.
 */
export function snapFillRect(
  x: number,
  y: number,
  w: number,
  h: number,
  dpr: number
): { x: number; y: number; w: number; h: number } {
  const safeDpr = dpr > 0 ? dpr : 1;
  const x1 = Math.round(x * safeDpr);
  const y1 = Math.round(y * safeDpr);
  const x2 = Math.max(x1 + 1, Math.round((x + w) * safeDpr));
  const y2 = Math.max(y1 + 1, Math.round((y + h) * safeDpr));
  return {
    x: x1 / safeDpr,
    y: y1 / safeDpr,
    w: (x2 - x1) / safeDpr,
    h: (y2 - y1) / safeDpr,
  };
}

/**
 * Snaps a text anchor coordinate to physical pixels for sharp glyph rasterization.
 */
export function snapTextCoord(coord: number, dpr: number): number {
  const safeDpr = dpr > 0 ? dpr : 1;
  return Math.round(coord * safeDpr) / safeDpr;
}

/**
 * Subscribes to dynamic DPR changes (browser zoom, moving window across monitors),
 * visualViewport resizes (mobile browser bars / pinch), window resize, and orientation changes.
 */
export function subscribeViewportAndDprChanges(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  let disposed = false;
  let cleanupDprMedia: (() => void) | null = null;
  let orientationTimer: number | null = null;

  const notify = () => {
    if (!disposed) {
      onChange();
    }
  };

  const listenDprChange = () => {
    if (disposed || typeof window.matchMedia !== 'function') return;
    if (cleanupDprMedia) {
      cleanupDprMedia();
      cleanupDprMedia = null;
    }
    const dpr = window.devicePixelRatio || 1;
    const mql = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const handleDprChange = () => {
      listenDprChange();
      notify();
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleDprChange);
      cleanupDprMedia = () => mql.removeEventListener('change', handleDprChange);
    } else if (typeof (mql as MediaQueryList).addListener === 'function') {
      (mql as MediaQueryList).addListener(handleDprChange);
      cleanupDprMedia = () => (mql as MediaQueryList).removeListener(handleDprChange);
    }
  };

  listenDprChange();

  const handleOrientationChange = () => {
    notify();
    // Mobile browsers sometimes settle final layout height 1-2 frames after orientationchange
    if (orientationTimer !== null) {
      window.clearTimeout(orientationTimer);
    }
    orientationTimer = window.setTimeout(() => {
      orientationTimer = null;
      notify();
    }, 120);
  };

  window.addEventListener('resize', notify, { passive: true });
  window.addEventListener('orientationchange', handleOrientationChange, { passive: true });

  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', notify, { passive: true });
  }

  return () => {
    disposed = true;
    if (cleanupDprMedia) {
      cleanupDprMedia();
      cleanupDprMedia = null;
    }
    if (orientationTimer !== null) {
      window.clearTimeout(orientationTimer);
      orientationTimer = null;
    }
    window.removeEventListener('resize', notify);
    window.removeEventListener('orientationchange', handleOrientationChange);
    if (vv) {
      vv.removeEventListener('resize', notify);
    }
  };
}
