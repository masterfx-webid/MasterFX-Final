import { IChartApi } from 'lightweight-charts';
import { SymbolInfo } from '../types';
import { TIMEFRAMES } from '../constants/symbols';
import { formatPrice, isColorLight } from './formatters';

let preloadedBullBearImg: HTMLImageElement | null = null;
if (typeof window !== 'undefined') {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = '/bull_bear_chart_bg.webp';
  img.onload = () => {
    preloadedBullBearImg = img;
  };
  if (img.complete) {
    preloadedBullBearImg = img;
  }
}

export type CapturedOrderTone = 'profit' | 'loss' | 'neutral';

export interface CapturedOrderOverlayItem {
  id: string;
  sideLabel: string;
  entryPriceText: string;
  entryY: number | null;
  entryColor: string;
  entryRightText?: string;
  entryRightTone?: CapturedOrderTone;
  tpPriceText?: string;
  tpY?: number | null;
  tpRightText?: string;
  tpRightTone?: CapturedOrderTone;
  slPriceText?: string;
  slY?: number | null;
  slRightText?: string;
  slRightTone?: CapturedOrderTone;
  orderLineStyle?: 'solid' | 'dashed' | 'dotted';
  isSelected?: boolean;
}

export interface CapturedLivePriceBadge {
  y: number | null;
  priceText: string;
  countdownText?: string | null;
  badgeColor: string;
}

export interface CapturedEconomicMarker {
  x: number;
  label: string;
  isCluster: boolean;
  showVerticalLine: boolean;
  verticalLineStyle: 'dotted' | 'dashed' | 'solid';
  verticalLineColor: string;
}

export interface CapturedFocusedSignalStrip {
  side: 'BUY' | 'SELL';
  detailText: string;
}

export interface ChartCaptureOptions {
  includeHeader?: boolean;
  includeWatermark?: boolean;
  includeSmc?: boolean;
  symbolInfo?: SymbolInfo;
  granularity?: number;
  livePrice?: number | null;
  openPrice?: number | null;
  theme?: 'dark' | 'light' | 'black' | 'cream' | 'sand' | 'warm_light' | string;
  backgroundColor?: string;
  preset?: 'mobile' | 'desktop';
  targetWidth?: number;
  targetHeight?: number;
  overlayScale?: number;
  priceScaleWidthPx?: number;
  baseCanvasOverride?: HTMLCanvasElement | null;
  kramatFlowCanvasOverride?: HTMLCanvasElement | null;
  penCanvasOverride?: HTMLCanvasElement | null;
  activeIndicatorTitles?: string[];
  showBullBearBg?: boolean;
  bullBearOpacity?: number;
  customBgImageEl?: HTMLImageElement | null;
  customBgFit?: 'cover' | 'contain';
  orderOverlays?: CapturedOrderOverlayItem[];
  livePriceBadge?: CapturedLivePriceBadge | null;
  economicMarkers?: CapturedEconomicMarker[];
  focusedSignalStrip?: CapturedFocusedSignalStrip | null;
}

/**
 * Generates a clean, professional filename for the chart image
 */
export function getFormattedSnapshotFilename(
  symbolCode: string = 'CHART',
  granularity: number = 900
): string {
  const tf =
    TIMEFRAMES.find((t) => t.value === granularity)?.label ||
    (granularity < 60
      ? `${granularity}s`
      : granularity < 3600
      ? `${Math.round(granularity / 60)}m`
      : granularity < 86400
      ? `${Math.round(granularity / 3600)}h`
      : granularity < 604800
      ? '1d'
      : '1w');

  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');

  const cleanSymbol = symbolCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `Chart_${cleanSymbol}_${tf}_${yyyy}${mm}${dd}_${hh}${min}.png`;
}

/**
 * Composites the base lightweight chart canvas, the SMC overlay canvas,
 * pen drawings, and compact boxless metadata into a single Ultra HD 4K image canvas.
 */
export function captureChartComposite(
  chart: IChartApi | null,
  containerEl: HTMLElement | null,
  smcCanvas: HTMLCanvasElement | null,
  options: ChartCaptureOptions = {}
): HTMLCanvasElement | null {
  const {
    includeHeader = true,
    includeWatermark = true,
    includeSmc = true,
    symbolInfo,
    granularity = 900,
    livePrice = null,
    openPrice = null,
    theme = 'light',
    backgroundColor,
    targetWidth,
    targetHeight,
    overlayScale,
    priceScaleWidthPx,
    baseCanvasOverride = null,
    kramatFlowCanvasOverride = null,
    penCanvasOverride = null,
    activeIndicatorTitles = [],
    showBullBearBg = true,
    bullBearOpacity = 4,
    customBgImageEl = null,
    customBgFit = 'cover',
    orderOverlays = [],
    livePriceBadge = null,
    economicMarkers = [],
    focusedSignalStrip = null,
  } = options;

  let baseCanvas: HTMLCanvasElement | null = baseCanvasOverride;

  // 1. Primary method: Lightweight Charts built-in takeScreenshot
  if (!baseCanvas && chart && typeof chart.takeScreenshot === 'function') {
    try {
      baseCanvas = chart.takeScreenshot(true, false);
    } catch (err) {
      console.warn('chart.takeScreenshot error, falling back to DOM canvas query:', err);
    }
  }

  // 2. Fallback method: Composite internal canvas elements inside container
  if (!baseCanvas && containerEl) {
    const internalCanvases = Array.from(containerEl.querySelectorAll('canvas')).filter(
      (c) => c !== smcCanvas && c.width > 0 && c.height > 0
    );

    if (internalCanvases.length > 0) {
      const first = internalCanvases[0];
      const fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.width = first.width;
      fallbackCanvas.height = first.height;
      const fCtx = fallbackCanvas.getContext('2d');
      if (fCtx) {
        internalCanvases.forEach((c) => {
          fCtx.drawImage(c, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
        });
        baseCanvas = fallbackCanvas;
      }
    }
  }

  if (!baseCanvas || baseCanvas.width === 0 || baseCanvas.height === 0) {
    return null;
  }

  const totalW = targetWidth && targetWidth > 0 ? Math.round(targetWidth) : baseCanvas.width;
  const totalH = targetHeight && targetHeight > 0 ? Math.round(targetHeight) : baseCanvas.height;

  // Match the chart's physical scale so overlay typography scales cleanly with chart labels
  const cssWidth = containerEl && containerEl.clientWidth > 0 ? containerEl.clientWidth : 0;
  const dprScale = cssWidth > 0
    ? totalW / cssWidth
    : (typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
  const scale = overlayScale && overlayScale > 0
    ? overlayScale
    : Math.max(dprScale, totalW / 1280, 1);

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = totalW;
  finalCanvas.height = totalH;
  const ctx = finalCanvas.getContext('2d');
  if (!ctx) return null;

  const isDark = theme === 'dark' || theme === 'black';
  const normalizedLightBg =
    backgroundColor && !['#f8f8f6', '#f3f5f8', '#eef2f6'].includes(backgroundColor.toLowerCase()) && backgroundColor.toLowerCase() !== '#faf7ef'
      ? (backgroundColor.toLowerCase() === '#f4efe4' ? '#f4efe4' : '#f6f2e9')
      : '#f6f2e9';
  const bgColor = isDark
    ? (backgroundColor || (theme === 'black' ? '#000000' : '#0e1117'))
    : normalizedLightBg;
  const textColor = isDark ? '#fbfaf6' : '#121110';
  const subTextColor = isDark ? '#cbd5e1' : '#57534e';
  const resolvedPriceScaleW =
    typeof priceScaleWidthPx === 'number' && priceScaleWidthPx > 0
      ? Math.round(priceScaleWidthPx)
      : Math.round(76 * scale);

  // Fill master background
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, totalW, totalH);

  // Draw Bull & Bear or custom uploaded background artwork (excluding right price scale)
  const activeBgImg = customBgImageEl && customBgImageEl.naturalWidth > 0 ? customBgImageEl : preloadedBullBearImg;
  const isCustomBg = Boolean(customBgImageEl && customBgImageEl.naturalWidth > 0);
  if (showBullBearBg !== false && activeBgImg && activeBgImg.naturalWidth > 0) {
    try {
      const activeW = Math.max(100, totalW - resolvedPriceScaleW);
      const activeH = Math.max(100, totalH - Math.round(26 * scale));
      const useContain = isCustomBg && customBgFit === 'contain';
      const scaleFactor = useContain
        ? Math.min(activeW / activeBgImg.naturalWidth, activeH / activeBgImg.naturalHeight)
        : Math.max(activeW / activeBgImg.naturalWidth, activeH / activeBgImg.naturalHeight) * (isCustomBg ? 1 : 1.06);
      const drawW = activeBgImg.naturalWidth * scaleFactor;
      const drawH = activeBgImg.naturalHeight * scaleFactor;
      const drawX = (activeW - drawW) / 2;
      const drawY = (activeH - drawH) / 2;
      const clampedOpacity =
        typeof bullBearOpacity === 'number' && bullBearOpacity >= 0 && bullBearOpacity <= 100
          ? bullBearOpacity
          : 4;

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.beginPath();
      ctx.rect(0, 0, activeW, activeH);
      ctx.clip();
      ctx.globalAlpha = (clampedOpacity / 100) * (!isCustomBg && isDark ? 0.45 : 1);
      if (!isCustomBg) {
        if (isDark) {
          ctx.filter = 'brightness(1.05) invert(1) hue-rotate(180deg) contrast(1.25)';
          ctx.globalCompositeOperation = 'screen';
        } else {
          ctx.globalCompositeOperation = 'multiply';
        }
      } else if (!isDark) {
        ctx.globalCompositeOperation = 'multiply';
      }
      ctx.drawImage(activeBgImg, drawX, drawY, drawW, drawH);
      ctx.restore();
    } catch {
      // ignore
    }
  }

  // Composite chart layers cleanly: disable resampling blur when physical dimensions match 1:1
  const drawLayerSharp = (layer: HTMLCanvasElement, destW: number, destH: number) => {
    const isOneToOne = layer.width === destW && layer.height === destH;
    ctx.save();
    ctx.imageSmoothingEnabled = !isOneToOne;
    if (!isOneToOne) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(layer, 0, 0, destW, destH);
    ctx.restore();
  };

  // Draw Base Lightweight Chart Canvas
  drawLayerSharp(baseCanvas, totalW, totalH);

  // Draw Kramat Flow layer (rendered directly under SMC overlay)
  if (includeSmc && kramatFlowCanvasOverride && kramatFlowCanvasOverride.width > 0 && kramatFlowCanvasOverride.height > 0) {
    drawLayerSharp(kramatFlowCanvasOverride, totalW, totalH);
  }

  // Draw SMC MTF Canvas overlay if enabled & exists
  if (includeSmc && smcCanvas && smcCanvas.width > 0 && smcCanvas.height > 0) {
    drawLayerSharp(smcCanvas, totalW, totalH);
  }

  // Draw Pen / Doodle canvas (prefer 4K override if provided)
  if (penCanvasOverride && penCanvasOverride.width > 0 && penCanvasOverride.height > 0) {
    drawLayerSharp(penCanvasOverride, totalW, totalH);
  } else if (containerEl) {
    const penCanvas = containerEl.querySelector('#chart_pen_doodle_canvas') as HTMLCanvasElement | null;
    if (penCanvas && penCanvas.width > 0 && penCanvas.height > 0) {
      const containerRect = containerEl.getBoundingClientRect();
      const containerW = containerRect.width || containerEl.clientWidth || 1;
      const penCssW = parseFloat(penCanvas.style.width) || containerW;
      const destW = penCanvas.style.width && penCssW < containerW - 10
        ? Math.round(totalW * (penCssW / containerW))
        : totalW;
      drawLayerSharp(penCanvas, destW, totalH);
    }
  }

  // Draw Economic Calendar Vertical Lines & Bottom Chips
  const timeScaleH = Math.round(28 * scale);
  const plotW = Math.max(100, totalW - resolvedPriceScaleW);
  const plotH = Math.max(100, totalH - timeScaleH);
  const refPlotH = plotH / Math.max(0.01, scale);

  const traceRoundedRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    radii: [number, number, number, number]
  ) => {
    const [tl, tr, br, bl] = radii;
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    if (tr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
    else ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - br);
    if (br > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    else ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + bl, y + h);
    if (bl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
    else ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + tl);
    if (tl > 0) ctx.quadraticCurveTo(x, y, x + tl, y);
    else ctx.lineTo(x, y);
    ctx.closePath();
  };

  const resolveVerticalNonOverlap = (
    items: Array<{ id: string; y: number; locked: boolean }>,
    minGap: number,
    minY: number,
    maxY: number
  ): Record<string, number> => {
    const out: Record<string, number> = {};
    if (items.length === 0) return out;
    if (items.length === 1) {
      out[items[0].id] = items[0].locked
        ? items[0].y
        : Math.max(minY, Math.min(maxY, items[0].y));
      return out;
    }
    const sorted = [...items]
      .map((it) => ({
        ...it,
        y: it.locked ? it.y : Math.max(minY, Math.min(maxY, it.y)),
      }))
      .sort((a, b) => a.y - b.y);
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        const gap = b.y - a.y;
        if (gap < minGap) {
          const needed = minGap - gap;
          if (a.locked && !b.locked) b.y = Math.min(maxY, b.y + needed);
          else if (!a.locked && b.locked) a.y = Math.max(minY, a.y - needed);
          else if (!a.locked && !b.locked) {
            a.y = Math.max(minY, a.y - needed * 0.5);
            b.y = Math.min(maxY, b.y + needed * 0.5);
          }
        }
      }
      for (let i = sorted.length - 1; i > 0; i--) {
        const a = sorted[i - 1];
        const b = sorted[i];
        const gap = b.y - a.y;
        if (gap < minGap) {
          const needed = minGap - gap;
          if (b.locked && !a.locked) a.y = Math.max(minY, a.y - needed);
          else if (!a.locked && !b.locked) a.y = Math.max(minY, a.y - needed);
        }
      }
    }
    for (const it of sorted) {
      out[it.id] = it.y;
    }
    return out;
  };

  if (economicMarkers && economicMarkers.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();

    const chipH = Math.round(20 * scale);
    const chipBottomGap = Math.round(5 * scale);
    const chipY = plotH - chipBottomGap - chipH;
    const lineBottomY = chipY - Math.round(3 * scale);

    for (const marker of economicMarkers) {
      const mx = marker.x * scale;
      if (!Number.isFinite(mx) || mx < -20 * scale || mx > plotW + 20 * scale) continue;

      if (marker.showVerticalLine && lineBottomY > 0) {
        ctx.save();
        ctx.strokeStyle = marker.verticalLineColor || '#ea580c';
        ctx.lineWidth = Math.max(1, 1 * scale);
        ctx.globalAlpha = 0.52;
        if (marker.verticalLineStyle === 'dashed') {
          ctx.setLineDash([5 * scale, 4 * scale]);
        } else if (marker.verticalLineStyle === 'dotted') {
          ctx.setLineDash([1.5 * scale, 3 * scale]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(mx, 0);
        ctx.lineTo(mx, lineBottomY);
        ctx.stroke();
        ctx.restore();
      }

      // Skip bottom chip only if directly overlapping bottom-left watermark
      if (includeWatermark && mx < Math.round(122 * scale)) continue;

      ctx.save();
      ctx.font = `800 ${Math.round((marker.isCluster ? 10 : 8.5) * scale)}px "JetBrains Mono", 'Plus Jakarta Sans', monospace`;
      const labelW = ctx.measureText(marker.label).width;
      const chipW = Math.max(Math.round(24 * scale), labelW + Math.round(10 * scale));
      const chipX = mx - chipW / 2;

      ctx.fillStyle = isDark ? 'rgba(26, 23, 20, 0.92)' : 'rgba(255, 253, 248, 0.94)';
      ctx.strokeStyle = isDark ? 'rgba(72, 65, 58, 0.9)' : 'rgba(214, 204, 186, 0.95)';
      ctx.lineWidth = Math.max(1, 1 * scale);
      const r = Math.round(5 * scale);
      traceRoundedRect(chipX, chipY, chipW, chipH, [r, r, r, r]);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = marker.isCluster
        ? '#ea580c'
        : isDark
        ? '#f5f2eb'
        : '#121110';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(marker.label, mx, chipY + chipH / 2 + 0.5 * scale);
      ctx.restore();
    }

    ctx.restore();
  }

  // Draw Order Horizontal Lines, Selected Connector/Dots & Bold Two-Segment Order/TP/SL PnL Badges
  const rightAxisOrderBadges: Array<{
    id: string;
    y: number;
    color: string;
    text: string;
    locked: boolean;
  }> = [];

  if (orderOverlays && orderOverlays.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();

    const applyOrderDash = (style?: 'solid' | 'dashed' | 'dotted') => {
      if (style === 'dashed') ctx.setLineDash([6 * scale, 4 * scale]);
      else if (style === 'dotted') ctx.setLineDash([2 * scale, 3 * scale]);
      else ctx.setLineDash([]);
    };

    // 1. Horizontal lines + Selected vertical connector & anchor dots
    for (const ord of orderOverlays) {
      const hasEntryY = typeof ord.entryY === 'number' && Number.isFinite(ord.entryY) && ord.entryY >= 0 && ord.entryY <= refPlotH;
      const hasTpY = typeof ord.tpY === 'number' && Number.isFinite(ord.tpY) && ord.tpY >= 0 && ord.tpY <= refPlotH;
      const hasSlY = typeof ord.slY === 'number' && Number.isFinite(ord.slY) && ord.slY >= 0 && ord.slY <= refPlotH;

      if (ord.isSelected && typeof ord.entryY === 'number' && Number.isFinite(ord.entryY)) {
        const anchorYs = [ord.entryY];
        if (typeof ord.tpY === 'number' && Number.isFinite(ord.tpY)) anchorYs.push(ord.tpY);
        if (typeof ord.slY === 'number' && Number.isFinite(ord.slY)) anchorYs.push(ord.slY);
        if (anchorYs.length > 1) {
          const cTop = Math.max(0, Math.min(...anchorYs) * scale);
          const cBot = Math.min(plotH, Math.max(...anchorYs) * scale);
          if (cBot - cTop > 2) {
            ctx.save();
            ctx.strokeStyle = isDark ? 'rgba(222, 214, 197, 0.4)' : 'rgba(18, 17, 16, 0.28)';
            ctx.lineWidth = Math.max(1, 1 * scale);
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(plotW - 14 * scale, cTop);
            ctx.lineTo(plotW - 14 * scale, cBot);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      if (hasEntryY && ord.entryY !== null) {
        const yPx = Math.round(ord.entryY * scale);
        ctx.save();
        ctx.strokeStyle = ord.entryColor;
        ctx.lineWidth = Math.max(1, 1 * scale);
        ctx.globalAlpha = 0.88;
        applyOrderDash(ord.orderLineStyle);
        ctx.beginPath();
        ctx.moveTo(0, yPx);
        ctx.lineTo(plotW, yPx);
        ctx.stroke();
        ctx.restore();

        if (ord.isSelected) {
          ctx.save();
          ctx.fillStyle = ord.entryColor;
          ctx.beginPath();
          ctx.arc(plotW - 14 * scale, yPx, 4.5 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      if (hasTpY && ord.tpY !== null) {
        const yPx = Math.round(ord.tpY * scale);
        ctx.save();
        ctx.strokeStyle = '#089981';
        ctx.lineWidth = Math.max(1, 1 * scale);
        ctx.globalAlpha = 0.78;
        applyOrderDash(ord.orderLineStyle);
        ctx.beginPath();
        ctx.moveTo(0, yPx);
        ctx.lineTo(plotW, yPx);
        ctx.stroke();
        ctx.restore();

        if (ord.isSelected) {
          ctx.save();
          ctx.fillStyle = '#faf7ef';
          ctx.strokeStyle = '#089981';
          ctx.lineWidth = Math.max(1.5, 2 * scale);
          ctx.beginPath();
          ctx.arc(plotW - 14 * scale, yPx, 4.5 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      if (hasSlY && ord.slY !== null) {
        const yPx = Math.round(ord.slY * scale);
        ctx.save();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = Math.max(1, 1 * scale);
        ctx.globalAlpha = 0.78;
        applyOrderDash(ord.orderLineStyle);
        ctx.beginPath();
        ctx.moveTo(0, yPx);
        ctx.lineTo(plotW, yPx);
        ctx.stroke();
        ctx.restore();

        if (ord.isSelected) {
          ctx.save();
          ctx.fillStyle = '#faf7ef';
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = Math.max(1.5, 2 * scale);
          ctx.beginPath();
          ctx.arc(plotW - 14 * scale, yPx, 4.5 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      if (ord.isSelected) {
        if (hasEntryY && ord.entryY !== null && ord.entryPriceText) {
          rightAxisOrderBadges.push({
            id: `ord_ps:${ord.id}:entry`,
            y: ord.entryY,
            color: ord.entryColor,
            text: ord.entryPriceText,
            locked: true,
          });
        }
        if (hasTpY && ord.tpY !== null && ord.tpPriceText) {
          rightAxisOrderBadges.push({
            id: `ord_ps:${ord.id}:tp`,
            y: ord.tpY,
            color: '#089981',
            text: ord.tpPriceText,
            locked: false,
          });
        }
        if (hasSlY && ord.slY !== null && ord.slPriceText) {
          rightAxisOrderBadges.push({
            id: `ord_ps:${ord.id}:sl`,
            y: ord.slY,
            color: '#dc2626',
            text: ord.slPriceText,
            locked: false,
          });
        }
      }
    }

    // 2. Collect all left-side PnL badges and resolve non-overlapping vertical positions
    interface LeftBadgeSpec {
      id: string;
      rawY: number;
      locked: boolean;
      kind: 'entry' | 'tp' | 'sl';
      accentColor: string;
      leftText: string;
      rightText?: string;
      rightTone: CapturedOrderTone;
    }

    const leftBadges: LeftBadgeSpec[] = [];
    for (const ord of orderOverlays) {
      if (typeof ord.entryY === 'number' && Number.isFinite(ord.entryY) && ord.entryY >= 14 && ord.entryY <= refPlotH - 4) {
        leftBadges.push({
          id: `${ord.id}:entry`,
          rawY: ord.entryY,
          locked: Boolean(ord.isSelected),
          kind: 'entry',
          accentColor: ord.entryColor,
          leftText: ord.sideLabel,
          rightText: ord.entryRightText,
          rightTone: ord.entryRightTone || 'neutral',
        });
      }
      if (typeof ord.tpY === 'number' && Number.isFinite(ord.tpY) && ord.tpY >= 14 && ord.tpY <= refPlotH - 4) {
        leftBadges.push({
          id: `${ord.id}:tp`,
          rawY: ord.tpY,
          locked: false,
          kind: 'tp',
          accentColor: '#089981',
          leftText: 'TP',
          rightText: ord.tpRightText,
          rightTone: ord.tpRightTone || 'profit',
        });
      }
      if (typeof ord.slY === 'number' && Number.isFinite(ord.slY) && ord.slY >= 14 && ord.slY <= refPlotH - 4) {
        leftBadges.push({
          id: `${ord.id}:sl`,
          rawY: ord.slY,
          locked: false,
          kind: 'sl',
          accentColor: '#dc2626',
          leftText: 'SL',
          rightText: ord.slRightText,
          rightTone: ord.slRightTone || 'loss',
        });
      }
    }

    const resolvedLeftY = resolveVerticalNonOverlap(
      leftBadges.map((b) => ({ id: b.id, y: b.rawY, locked: b.locked })),
      23,
      24,
      Math.max(28, refPlotH - 6)
    );

    const chipBorderCol = isDark ? 'rgba(56, 50, 44, 0.95)' : 'rgba(217, 208, 192, 0.95)';
    const chipDividerCol = isDark ? '#38322c' : '#d9d0c0';
    const neutralInk = isDark ? '#f5f2eb' : '#121110';
    const profitInk = isDark ? '#34d399' : '#047857';
    const lossInk = isDark ? '#f87171' : '#c81e1e';

    for (const badge of leftBadges) {
      const anchorY = (resolvedLeftY[badge.id] ?? badge.rawY) * scale;
      const isEntry = badge.kind === 'entry';
      const badgeH = Math.round((isEntry ? 20 : 18) * scale);
      const radius = Math.round((isEntry ? 8 : 6) * scale);
      const borderW = Math.max(1, 1 * scale);
      const leftFontPx = Math.round((isEntry ? 10.5 : 10) * scale);
      const rightFontPx = Math.round((isEntry ? 11 : 10.5) * scale);
      const leftPadX = Math.round((isEntry ? 8 : 6) * scale);
      const rightPadX = Math.round((isEntry ? 8 : 6) * scale);

      ctx.save();
      ctx.font = `700 ${leftFontPx}px 'Plus Jakarta Sans', system-ui, sans-serif`;
      const leftTextW = ctx.measureText(badge.leftText).width;
      const leftSegW = Math.ceil(leftTextW + leftPadX * 2);

      let rightSegW = 0;
      const hasRight = Boolean(badge.rightText && badge.rightText.trim().length > 0);
      if (hasRight && badge.rightText) {
        ctx.font = `800 ${rightFontPx}px "JetBrains Mono", monospace`;
        rightSegW = Math.ceil(ctx.measureText(badge.rightText).width + rightPadX * 2);
      }

      const totalBadgeW = Math.min(plotW - Math.round(16 * scale), leftSegW + rightSegW);
      const bx = Math.round(8 * scale);
      const by = Math.max(
        Math.round(4 * scale),
        Math.round(anchorY - 3 * scale - badgeH)
      );

      // Warm Light / Dark fintech-chip base + soft shadow
      ctx.save();
      ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(18, 17, 16, 0.11)';
      ctx.shadowBlur = Math.round(8 * scale);
      ctx.shadowOffsetY = Math.round(2 * scale);
      if (typeof ctx.createLinearGradient === 'function') {
        const grad = ctx.createLinearGradient(0, by, 0, by + badgeH);
        if (theme === 'black') {
          grad.addColorStop(0, 'rgba(22, 20, 18, 0.95)');
          grad.addColorStop(1, 'rgba(12, 11, 10, 0.92)');
        } else if (isDark) {
          grad.addColorStop(0, 'rgba(34, 30, 26, 0.95)');
          grad.addColorStop(1, 'rgba(24, 21, 18, 0.92)');
        } else {
          grad.addColorStop(0, 'rgba(255, 254, 251, 0.96)');
          grad.addColorStop(1, 'rgba(246, 241, 232, 0.93)');
        }
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = isDark ? 'rgba(29, 25, 22, 0.94)' : 'rgba(250, 247, 239, 0.95)';
      }
      traceRoundedRect(bx, by, totalBadgeW, badgeH, [radius, radius, radius, radius]);
      ctx.fill();
      ctx.restore();

      // Green / Red / Orange left tag segment
      ctx.save();
      ctx.fillStyle = badge.accentColor;
      traceRoundedRect(
        bx,
        by,
        Math.min(leftSegW, totalBadgeW),
        badgeH,
        hasRight ? [radius, 0, 0, radius] : [radius, radius, radius, radius]
      );
      ctx.fill();
      ctx.restore();

      // Subtle 1px divider & Warm Light outer border
      if (hasRight && totalBadgeW > leftSegW) {
        ctx.save();
        ctx.strokeStyle = chipDividerCol;
        ctx.lineWidth = borderW;
        ctx.beginPath();
        ctx.moveTo(bx + leftSegW, by);
        ctx.lineTo(bx + leftSegW, by + badgeH);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = chipBorderCol;
      ctx.lineWidth = borderW;
      traceRoundedRect(bx, by, totalBadgeW, badgeH, [radius, radius, radius, radius]);
      ctx.stroke();
      ctx.restore();

      // Bold white label inside green/red tag
      ctx.save();
      ctx.font = `700 ${leftFontPx}px 'Plus Jakarta Sans', system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge.leftText, bx + leftPadX, by + badgeH / 2 + 0.5 * scale);
      ctx.restore();

      // Crisp tabular PnL on Warm Light fintech-chip background
      if (hasRight && badge.rightText && totalBadgeW > leftSegW) {
        ctx.save();
        ctx.font = `${isEntry ? 800 : 700} ${rightFontPx}px "JetBrains Mono", monospace`;
        ctx.fillStyle =
          badge.rightTone === 'profit'
            ? profitInk
            : badge.rightTone === 'loss'
            ? lossInk
            : neutralInk;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge.rightText, bx + leftSegW + rightPadX, by + badgeH / 2 + 0.5 * scale);
        ctx.restore();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  // Draw Right Price-Scale Badges (Live Price + Countdown, and Selected Order Entry/TP/SL Tags)
  if (livePriceBadge && typeof livePriceBadge.y === 'number' && Number.isFinite(livePriceBadge.y)) {
    const rawY = livePriceBadge.y;
    if (rawY >= -4 && rawY <= refPlotH + 4) {
      const badgeColor = livePriceBadge.badgeColor || '#089981';
      const isLightBg = isColorLight(badgeColor);
      const priceTextCol = isLightBg ? '#121110' : '#faf7ef';
      const cdTextCol = isLightBg ? '#121110' : 'rgba(250, 247, 239, 0.94)';
      const borderCol = isLightBg ? 'rgba(18, 17, 16, 0.45)' : 'rgba(245, 242, 235, 0.2)';
      const dividerCol = isLightBg ? 'rgba(18, 17, 16, 0.25)' : 'rgba(250, 247, 239, 0.22)';

      const hasCountdown = Boolean(livePriceBadge.countdownText && livePriceBadge.countdownText.trim().length > 0);
      const row1H = Math.round(18 * scale);
      const row2H = hasCountdown ? Math.round(14 * scale) : 0;
      const badgeH = row1H + row2H;
      const badgeX = plotW;
      const badgeW = resolvedPriceScaleW;
      const badgeY = Math.max(
        Math.round(2 * scale),
        Math.min(plotH - badgeH - Math.round(2 * scale), Math.round(rawY * scale - badgeH / 2))
      );
      const rad = Math.round(6 * scale);

      ctx.save();
      ctx.fillStyle = badgeColor;
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = Math.max(1, 1 * scale);
      traceRoundedRect(badgeX, badgeY, badgeW, badgeH, [rad, 0, 0, rad]);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = priceTextCol;
      ctx.fillText(
        livePriceBadge.priceText,
        badgeX + badgeW - Math.round(6 * scale),
        badgeY + row1H / 2 + (hasCountdown ? 0.5 * scale : 0)
      );

      if (hasCountdown && livePriceBadge.countdownText) {
        ctx.strokeStyle = dividerCol;
        ctx.lineWidth = Math.max(1, 1 * scale);
        ctx.beginPath();
        ctx.moveTo(badgeX, badgeY + row1H);
        ctx.lineTo(badgeX + badgeW, badgeY + row1H);
        ctx.stroke();

        const isClosed = livePriceBadge.countdownText === 'TUTUP';
        ctx.font = `600 ${Math.round((isClosed ? 9 : 10) * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = cdTextCol;
        ctx.fillText(
          livePriceBadge.countdownText,
          badgeX + badgeW - Math.round(6 * scale),
          badgeY + row1H + row2H / 2
        );
      }

      ctx.restore();
    }
  }

  if (rightAxisOrderBadges.length > 0) {
    const resolvedAxisOrderY = resolveVerticalNonOverlap(
      rightAxisOrderBadges.map((b) => ({ id: b.id, y: b.y, locked: b.locked })),
      20,
      10,
      Math.max(20, refPlotH - 10)
    );
    const axisTagH = Math.round(19 * scale);
    const axisTagR = Math.round(5 * scale);

    for (const tag of rightAxisOrderBadges) {
      const cy = (resolvedAxisOrderY[tag.id] ?? tag.y) * scale;
      const ty = Math.max(
        Math.round(2 * scale),
        Math.min(plotH - axisTagH - Math.round(2 * scale), Math.round(cy - axisTagH / 2))
      );
      ctx.save();
      ctx.fillStyle = tag.color;
      traceRoundedRect(plotW, ty, resolvedPriceScaleW, axisTagH, [axisTagR, 0, 0, axisTagR]);
      ctx.fill();

      ctx.fillStyle = '#faf7ef';
      ctx.font = `800 ${Math.round(9.5 * scale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.text, plotW + resolvedPriceScaleW - Math.round(6 * scale), ty + axisTagH / 2 + 0.5 * scale);
      ctx.restore();
    }
  }

  // Focused Auto Signal Strip (bottom-left above watermark if present)
  if (focusedSignalStrip) {
    ctx.save();
    const padX = Math.round(12 * scale);
    const stripH = Math.round(22 * scale);
    const stripBottom = includeWatermark ? timeScaleH + Math.round(34 * scale) : timeScaleH + Math.round(10 * scale);
    const stripY = Math.max(Math.round(48 * scale), totalH - stripBottom - stripH);
    const sideText = focusedSignalStrip.side;
    const detailText = focusedSignalStrip.detailText;
    const fontPx = Math.round(10 * scale);
    ctx.font = `800 ${fontPx}px "JetBrains Mono", monospace`;
    const sideW = ctx.measureText(sideText).width;
    ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
    const detailW = ctx.measureText(detailText).width;
    const gapW = Math.round(8 * scale);
    const innerPad = Math.round(10 * scale);
    const stripW = Math.min(plotW - padX * 2, Math.ceil(innerPad * 2 + sideW + gapW + detailW));
    const r = Math.round(7 * scale);

    ctx.fillStyle = isDark ? 'rgba(23, 21, 19, 0.95)' : 'rgba(250, 247, 239, 0.95)';
    ctx.strokeStyle = isDark ? '#302b26' : '#ded6c5';
    ctx.lineWidth = Math.max(1, 1 * scale);
    traceRoundedRect(padX, stripY, stripW, stripH, [r, r, r, r]);
    ctx.fill();
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `800 ${fontPx}px "JetBrains Mono", monospace`;
    ctx.fillStyle = sideText === 'BUY' ? (isDark ? '#34d399' : '#089981') : (isDark ? '#fb7185' : '#f23645');
    ctx.fillText(sideText, padX + innerPad, stripY + stripH / 2);

    ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
    ctx.fillStyle = isDark ? '#a69e91' : '#716d66';
    ctx.fillText(detailText, padX + innerPad + sideW + gapW, stripY + stripH / 2);
    ctx.restore();
  }

  // Helper to draw clean text directly without any outline/box behind it
  const drawCleanText = (text: string, x: number, y: number, fillStyle: string) => {
    ctx.fillStyle = fillStyle;
    ctx.fillText(text, x, y);
  };

  // Top-left compact info overlay directly on chart (no box, no outline, never stretches to price scale)
  if (includeHeader) {
    const maxOverlayRight = Math.max(Math.round(140 * scale), totalW - resolvedPriceScaleW - Math.round(16 * scale));
    const padX = Math.round(12 * scale);
    const row1Y = Math.round(16 * scale);
    const row2Y = Math.round(31 * scale);

    const symbolCode = symbolInfo ? symbolInfo.code : 'CHART';

    const tfLabel =
      TIMEFRAMES.find((t) => t.value === granularity)?.label ||
      (granularity < 60
        ? `${granularity}s`
        : granularity < 3600
        ? `${Math.round(granularity / 60)}m`
        : granularity < 86400
        ? `${Math.round(granularity / 3600)}h`
        : granularity < 604800
        ? '1d'
        : '1w');

    const now = new Date();
    const dateFormatted = now.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const timeFormatted = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const stampText = `${dateFormatted}, ${timeFormatted}`;

    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    let curX = padX;

    // 1. Symbol
    ctx.font = `800 ${Math.round(12 * scale)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
    drawCleanText(symbolCode, curX, row1Y, textColor);
    curX += ctx.measureText(symbolCode).width + Math.round(6 * scale);

    // 2. Timeframe (plain text accent, no box)
    ctx.font = `800 ${Math.round(11 * scale)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
    drawCleanText(tfLabel, curX, row1Y, '#eb440f');
    curX += ctx.measureText(tfLabel).width;

    // 3. Live Price & % Change (if fits cleanly within chart plot area before price scale)
    if (typeof livePrice === 'number' && livePrice > 0) {
      const decimals = symbolInfo?.decimals ?? 2;
      const formattedPrice = formatPrice(livePrice, decimals);
      let pctStr = '';
      let isUp = true;
      if (typeof openPrice === 'number' && openPrice > 0) {
        const diff = livePrice - openPrice;
        const pct = (diff / openPrice) * 100;
        isUp = diff >= 0;
        pctStr = ` (${isUp ? '+' : ''}${pct.toFixed(2)}%)`;
      }
      const priceText = `${formattedPrice}${pctStr}`;
      const sepText = ' • ';

      ctx.font = `700 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
      const sepW = ctx.measureText(sepText).width;
      const priceW = ctx.measureText(priceText).width;

      if (curX + sepW + priceW <= maxOverlayRight) {
        drawCleanText(sepText, curX, row1Y, subTextColor);
        curX += sepW;
        drawCleanText(priceText, curX, row1Y, isUp ? '#059669' : '#e11d48');
      }
    }

    // 4. Timestamp on compact 2nd line
    ctx.font = `600 ${Math.round(9.5 * scale)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
    if (padX + ctx.measureText(stampText).width <= maxOverlayRight) {
      drawCleanText(stampText, padX, row2Y, subTextColor);
    }

    // 5. Active indicator titles (max 3 visible + overflow indicator, matching live chart screen)
    if (activeIndicatorTitles && activeIndicatorTitles.length > 0) {
      const visibleTitles = activeIndicatorTitles.slice(0, 3);
      const overflowCount = activeIndicatorTitles.length - visibleTitles.length;
      const lineStep = Math.round(14 * scale);
      let indY = row2Y + Math.round(16 * scale);
      ctx.font = `600 ${Math.round(9.5 * scale)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
      for (const title of visibleTitles) {
        if (padX + ctx.measureText(title).width <= maxOverlayRight) {
          drawCleanText(title, padX, indY, textColor);
        }
        indY += lineStep;
      }
      if (overflowCount > 0) {
        const moreText = `+${overflowCount} indikator`;
        ctx.font = `600 ${Math.round(8.5 * scale)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        if (padX + ctx.measureText(moreText).width <= maxOverlayRight) {
          drawCleanText(moreText, padX, indY, subTextColor);
        }
      }
    }

    ctx.restore();
  }

  // Bottom-left MasterFX vector symbol & wordmark (above time scale)
  if (includeWatermark) {
    const padX = Math.round(12 * scale);
    const timeScaleH = Math.round(28 * scale);
    const logoH = Math.round(15 * scale);
    const logoW = logoH * 2; // Authentic MFX symbol spans x:76..436 (360) and y:166..346 (180) => 2:1 ratio
    const logoX = padX;
    const logoY = Math.max(Math.round(10 * scale), totalH - timeScaleH - logoH - Math.round(10 * scale));

    const drawMfxPoly = (pts: Array<[number, number]>, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      pts.forEach(([vx, vy], idx) => {
        const px = logoX + ((vx - 76) / 360) * logoW;
        const py = logoY + ((vy - 166) / 180) * logoH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    };

    ctx.save();
    ctx.globalAlpha = 0.85;
    const inkColor = isDark ? '#f6f2e9' : '#0a0a0a';
    const accentColor = '#eb440f';

    // 1. M Left Vertical Stem
    ctx.fillStyle = inkColor;
    ctx.fillRect(
      logoX + ((76 - 76) / 360) * logoW,
      logoY + ((166 - 166) / 180) * logoH,
      (43 / 360) * logoW,
      (180 / 180) * logoH
    );

    // 2. M Center V Shape
    drawMfxPoly(
      [[118, 166], [174, 232], [230, 166], [230, 248], [174, 314], [118, 248]],
      inkColor
    );

    // 3. F Vertical Stem (Upper)
    ctx.fillStyle = inkColor;
    ctx.fillRect(
      logoX + ((229 - 76) / 360) * logoW,
      logoY + ((166 - 166) / 180) * logoH,
      (43 / 360) * logoW,
      (69 / 180) * logoH
    );

    // 4. F Top Horizontal Bar
    drawMfxPoly(
      [[229, 166], [378, 166], [352, 208], [229, 208]],
      inkColor
    );

    // 5. F Vertical Stem (Lower)
    drawMfxPoly(
      [[229, 277], [272, 277], [272, 304], [229, 346]],
      inkColor
    );

    // 6. F Middle Orange Arrow Bar
    drawMfxPoly(
      [[229, 234], [302, 234], [322, 256], [302, 278], [229, 278]],
      accentColor
    );

    // 7. Letter X (Vermilion Orange)
    drawMfxPoly(
      [[388, 166], [436, 166], [387, 256], [436, 346], [388, 346], [357, 301], [326, 346], [278, 346]],
      accentColor
    );

    // Wordmark "MasterFX" next to symbol
    ctx.font = `800 ${Math.round(11 * scale)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    drawCleanText('MasterFX', logoX + logoW + Math.round(6 * scale), logoY + logoH / 2, inkColor);

    ctx.restore();
  }

  return finalCanvas;
}

/**
 * Synchronously converts a data URL to a Blob (preserves user gesture activation)
 */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const base64 = dataUrl.slice(commaIdx + 1);
    const binaryStr = atob(base64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Encodes canvas to a PNG Blob asynchronously with synchronous toDataURL fallback
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              try {
                resolve(dataUrlToBlob(canvas.toDataURL('image/png', 1.0)));
              } catch {
                resolve(null);
              }
            }
          },
          'image/png',
          1.0
        );
        return;
      }
      resolve(dataUrlToBlob(canvas.toDataURL('image/png', 1.0)));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Triggers direct browser download of the canvas as a high-resolution 4K UHD PNG file.
 * Prioritizes synchronous Blob URL download to preserve browser user-gesture activation
 * across mobile browsers and embedded iframes.
 */
export function downloadCanvasAsPng(
  canvas: HTMLCanvasElement,
  filename: string,
  prebuiltBlobUrl?: string | null
): boolean {
  const triggerDownload = (href: string, revokeDelayMs = 0): boolean => {
    try {
      const link = document.createElement('a');
      link.download = filename;
      link.href = href;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        try {
          if (link.parentNode) {
            link.parentNode.removeChild(link);
          }
        } catch {
          // ignore
        }
      }, 2000);
      if (revokeDelayMs > 0) {
        setTimeout(() => {
          try {
            URL.revokeObjectURL(href);
          } catch {
            // ignore
          }
        }, revokeDelayMs);
      }
      return true;
    } catch {
      return false;
    }
  };

  try {
    // 1. Fastest & safest: use pre-encoded Blob URL synchronously inside the click gesture
    if (prebuiltBlobUrl) {
      return triggerDownload(prebuiltBlobUrl, 0);
    }

    // 2. Synchronous fallback via toDataURL -> Blob -> ObjectURL (preserves user gesture)
    try {
      const dataUrl = canvas.toDataURL('image/png', 1.0);
      const syncBlob = dataUrlToBlob(dataUrl);
      if (syncBlob) {
        const objUrl = URL.createObjectURL(syncBlob);
        return triggerDownload(objUrl, 60000);
      }
      return triggerDownload(dataUrl, 0);
    } catch {
      // Fall back to async toBlob if synchronous encode fails
    }

    // 3. Last-resort async toBlob fallback
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            const url = URL.createObjectURL(blob);
            triggerDownload(url, 60000);
          }
        },
        'image/png',
        1.0
      );
      return true;
    }
    return false;
  } catch (err) {
    console.error('Failed to download chart PNG:', err);
    return false;
  }
}

/**
 * Copies the canvas PNG image directly to the user's system clipboard.
 * Calls navigator.clipboard.write synchronously inside the click handler so
 * Chrome/Safari user-gesture checks succeed.
 */
export async function copyCanvasToClipboard(
  canvas: HTMLCanvasElement,
  prebuiltBlob?: Blob | null
): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.clipboard || !window.ClipboardItem) {
    return false;
  }

  try {
    const blobSource: Blob | Promise<Blob> =
      prebuiltBlob ||
      canvasToPngBlob(canvas).then((b) => {
        if (!b) throw new Error('PNG encoding failed');
        return b;
      });
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blobSource as any }),
    ]);
    return true;
  } catch (err) {
    console.warn('Failed to write image to clipboard:', err);
    return false;
  }
}
