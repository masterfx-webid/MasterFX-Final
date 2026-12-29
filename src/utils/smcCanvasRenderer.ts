import { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import {
  Candle,
  ChartSettings,
  SmcMtfSettings,
  SmcCalculatedOutput,
  SmcFibonacciState,
  SmcBbmaBarPoint,
} from '../types';
import {
  snapLineWidth,
  snapHairlineWidth,
  snapStrokeCoord,
  snapFillRect,
  snapTextCoord,
} from './canvasResolution';
import {
  DEFAULT_SMC_LAYER_ORDER_TOP_TO_BOTTOM,
  normalizeSmcLayerId,
  SmcLayerId,
} from './objectLayerOrder';
import {
  isChartMtfIndicatorActive,
  resolveIndicatorTfColor,
  resolveIndicatorTfFontSize,
  resolveIndicatorTimeframeSlots,
} from './chartTimeframeUtils';
import { formatPrice } from './formatters';
import { RSI_DIV_COLORS } from '../services/patternEngine';
import {
  ChartLabelRegistry,
  attachLabelRegistry,
  detachLabelRegistry,
  drawStackedFillText,
  getActiveLabelRegistry,
} from './chartLabelCollision';

export function hexToRgba(hex: string, alpha: number): string {
  if (!hex) return `rgba(128, 128, 128, ${alpha})`;
  const rgbaMatch = hex.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]);
    const g = Number(rgbaMatch[2]);
    const b = Number(rgbaMatch[3]);
    const baseA = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, baseA * alpha))})`;
  }
  let c = hex.replace('#', '');
  if (c.length === 3) {
    c = c.split('').map((char) => char + char).join('');
  }
  if (c.length === 8) {
    c = c.slice(0, 6);
  }
  const num = parseInt(c, 16);
  if (isNaN(num)) return `rgba(128, 128, 128, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function parseColorRgb(hex: string): [number, number, number] {
  if (!hex) return [128, 128, 128];
  const rgbaMatch = hex.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbaMatch) {
    return [Number(rgbaMatch[1]), Number(rgbaMatch[2]), Number(rgbaMatch[3])];
  }
  let c = hex.replace('#', '');
  if (c.length === 3) {
    c = c.split('').map((char) => char + char).join('');
  }
  if (c.length === 8) {
    c = c.slice(0, 6);
  }
  const num = parseInt(c, 16);
  if (isNaN(num)) return [128, 128, 128];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function getRelativeLuminance(hex: string): number {
  const [r, g, b] = parseColorRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgbColorDistance(c1: string, c2: string): number {
  const [r1, g1, b1] = parseColorRgb(c1);
  const [r2, g2, b2] = parseColorRgb(c2);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

function mixRgbHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = parseColorRgb(hexA);
  const [r2, g2, b2] = parseColorRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(r1 * (1 - w) + r2 * w);
  const g = Math.round(g1 * (1 - w) + g2 * w);
  const b = Math.round(b1 * (1 - w) + b2 * w);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export interface ChartThemePalette {
  effectiveDark: boolean;
  canvasBg: string;
  isMonochrome: boolean;
  neutralInk: string;
  subtleInk: string;
  mutedInk: string;
  bullInk: string;
  bearInk: string;
  bullSoftInk: string;
  bearSoftInk: string;
  bullTF2Ink: string;
  bearTF2Ink: string;
  bullTF3Ink: string;
  bearTF3Ink: string;
  invalidInk: string;
  amdAccInk: string;
  amdManipInk: string;
  kzColors: [string, string, string, string];
  tpFill: string;
  tpStroke: string;
  subTpStroke: string;
  slFill: string;
  slStroke: string;
  entryStroke: string;
}

// Built-in minimalist preset hexes that automatically track the active Chart Theme
const THEME_SYNC_DEFAULT_HEXES = new Set<string>([
  '#64748b',
  '#52796f',
  '#a85c60',
  '#475569',
  '#787b86',
  '#334155',
  '#787b86',
  '#94a3b8',
  '#52525b',
  '#178e61',
  '#1848cc',
  '#c82d39',
  '#7c3aed',
  '#3b82f6',
  '#60a5fa',
  '#a78bfa',
  '#b07d4f',
  '#c9986b',
]);

function resolveIctInk(col: string, isDarkTheme: boolean): string {
  if (!col) return isDarkTheme ? '#cbd5e1' : '#475569';
  const [r, g, b] = parseColorRgb(col);
  const lum = getRelativeLuminance(col);
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (isDarkTheme && lum < 0.14) {
    return sat < 35 ? mixRgbHex(col, '#e2e8f0', 0.62) : mixRgbHex(col, '#f1f5f9', 0.45);
  }
  if (!isDarkTheme && lum > 0.72) {
    return mixRgbHex(col, '#1e293b', 0.58);
  }
  return col;
}

export function resolveChartThemePalette(
  chartSettings: ChartSettings | undefined,
  isDarkTheme: boolean
): ChartThemePalette {
  const themeIsDark =
    isDarkTheme || chartSettings?.theme === 'dark' || chartSettings?.theme === 'black';
  const fallbackBg = themeIsDark
    ? chartSettings?.theme === 'black'
      ? '#000000'
      : '#131722'
    : '#ffffff';
  const canvasBg =
    chartSettings?.backgroundColor && chartSettings.backgroundColor.trim()
      ? chartSettings.backgroundColor.trim()
      : fallbackBg;
  const bgLum = getRelativeLuminance(canvasBg);
  const effectiveDark = bgLum < 0.42 || (!chartSettings?.backgroundColor && themeIsDark);

  const neutralInk = effectiveDark ? '#d1d4dc' : '#131722';
  const subtleInk = effectiveDark ? '#868993' : '#434651';
  const mutedInk = '#787b86';

  const rawBullBody = chartSettings?.bullishBodyColor || '#089981';
  const rawBullFallback =
    chartSettings?.bullishBorderColor || chartSettings?.bullishWickColor || '#089981';
  const rawBearBody = chartSettings?.bearishBodyColor || '#f23645';
  const rawBearFallback =
    chartSettings?.bearishBorderColor || chartSettings?.bearishWickColor || '#f23645';

  const bullIsHollow =
    Math.abs(getRelativeLuminance(rawBullBody) - bgLum) < 0.08 &&
    rgbColorDistance(rawBullBody, canvasBg) < 42;
  const bearIsHollow =
    Math.abs(getRelativeLuminance(rawBearBody) - bgLum) < 0.08 &&
    rgbColorDistance(rawBearBody, canvasBg) < 42;

  const resolvedBull = bullIsHollow ? rawBullFallback : rawBullBody;
  const resolvedBear = bearIsHollow ? rawBearFallback : rawBearBody;
  const [bR, bG, bB] = parseColorRgb(resolvedBull);
  const [sR, sG, sB] = parseColorRgb(resolvedBear);
  const bullSat = Math.max(bR, bG, bB) - Math.min(bR, bG, bB);
  const bearSat = Math.max(sR, sG, sB) - Math.min(sR, sG, sB);

  const isMonochrome =
    rgbColorDistance(resolvedBull, resolvedBear) < 38 ||
    (bullSat < 20 && bearSat < 20);

  let bullInk: string;
  let bearInk: string;
  let bullSoftInk: string;
  let bearSoftInk: string;
  let bullTF2Ink: string;
  let bearTF2Ink: string;
  let bullTF3Ink: string;
  let bearTF3Ink: string;
  let invalidInk: string;
  let amdAccInk: string;
  let amdManipInk: string;
  let kzColors: [string, string, string, string];

  if (isMonochrome) {
    bullInk = effectiveDark ? '#e0e3eb' : '#434651';
    bearInk = effectiveDark ? '#868993' : '#1e222d';
    bullSoftInk = effectiveDark ? '#cbd5e1' : '#434651';
    bearSoftInk = effectiveDark ? '#9ca3af' : '#2a2e39';
    bullTF2Ink = effectiveDark ? '#9ca3af' : '#787b86';
    bearTF2Ink = effectiveDark ? '#787b86' : '#434651';
    bullTF3Ink = effectiveDark ? '#f0f3fa' : '#2a2e39';
    bearTF3Ink = effectiveDark ? '#868993' : '#434651';
    invalidInk = effectiveDark ? '#e0e3eb' : '#2a2e39';
    amdAccInk = subtleInk;
    amdManipInk = neutralInk;
    kzColors = [subtleInk, neutralInk, bearInk, bullInk];
  } else {
    const refineAccent = (hex: string, target: string, softenWeight: number): string => {
      const [r, g, b] = parseColorRgb(hex);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const adaptiveW = sat > 170 ? Math.min(0.42, softenWeight + 0.14) : softenWeight;
      return resolveIctInk(mixRgbHex(hex, target, adaptiveW), effectiveDark);
    };

    bullInk = refineAccent(resolvedBull, neutralInk, 0.24);
    bearInk = refineAccent(resolvedBear, neutralInk, 0.24);
    bullSoftInk = resolveIctInk(mixRgbHex(resolvedBull, neutralInk, 0.45), effectiveDark);
    bearSoftInk = resolveIctInk(mixRgbHex(resolvedBear, neutralInk, 0.45), effectiveDark);
    bullTF2Ink = resolveIctInk(mixRgbHex(bullInk, subtleInk, 0.46), effectiveDark);
    bearTF2Ink = resolveIctInk(mixRgbHex(bearInk, subtleInk, 0.46), effectiveDark);
    bullTF3Ink = resolveIctInk(mixRgbHex(bullInk, neutralInk, 0.56), effectiveDark);
    bearTF3Ink = resolveIctInk(mixRgbHex(bearInk, neutralInk, 0.56), effectiveDark);
    invalidInk = bearInk;
    amdAccInk = effectiveDark ? '#94a3b8' : '#64748b';
    amdManipInk = effectiveDark ? '#c9986b' : '#b07d4f';
    kzColors = [amdAccInk, amdManipInk, bearInk, bullInk];
  }

  return {
    effectiveDark,
    canvasBg,
    isMonochrome,
    neutralInk,
    subtleInk,
    mutedInk,
    bullInk,
    bearInk,
    bullSoftInk,
    bearSoftInk,
    bullTF2Ink,
    bearTF2Ink,
    bullTF3Ink,
    bearTF3Ink,
    invalidInk,
    amdAccInk,
    amdManipInk,
    kzColors,
    tpFill: hexToRgba(bullInk, effectiveDark ? 0.12 : 0.10),
    tpStroke: hexToRgba(bullInk, 0.86),
    subTpStroke: hexToRgba(bullInk, 0.64),
    slFill: hexToRgba(bearInk, effectiveDark ? 0.12 : 0.10),
    slStroke: hexToRgba(bearInk, 0.86),
    entryStroke: subtleInk,
  };
}

function resolveThemeLayerColor(
  settingColor: string | undefined,
  themeColor: string,
  effectiveDark: boolean
): string {
  const cleaned = settingColor?.trim();
  if (!cleaned || THEME_SYNC_DEFAULT_HEXES.has(cleaned.toLowerCase())) {
    return themeColor;
  }
  return resolveIctInk(cleaned, effectiveDark);
}

function drawIctCleanLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  centerY: number,
  align: 'left' | 'center' | 'right',
  col: string,
  dpr: number,
  alpha: number = 0.9,
  skipStack: boolean = false
): void {
  ctx.save();
  ctx.fillStyle = hexToRgba(col, alpha);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (skipStack) {
    const sx = snapTextCoord(anchorX, dpr);
    const sy = snapTextCoord(centerY, dpr);
    ctx.fillText(text, sx, sy);
    const reg = getActiveLabelRegistry(ctx);
    if (reg) {
      const tw = ctx.measureText(text).width;
      const left = align === 'left' ? sx : align === 'right' ? sx - tw : sx - tw * 0.5;
      reg.registerRect({ left, right: left + tw, top: sy - 5, bottom: sy + 5 });
    }
  } else {
    drawStackedFillText(ctx, text, anchorX, centerY, {
      dpr,
      prefer: 'auto',
      halo: 'auto',
      gap: 2.5,
      padX: 2,
      padY: 1.5,
      maxSteps: 14,
    });
  }
  ctx.restore();
}

export function resolveThemeVolumeProfileColors(
  chartSettings: ChartSettings | undefined,
  isDarkTheme: boolean,
  settings: SmcMtfSettings | undefined,
  isTF2: boolean,
  tfStr?: string
): {
  buyColor: string;
  sellColor: string;
  boxBgColor: string;
  pocColor: string;
  buyTextColor: string;
  sellTextColor: string;
  sepTextColor: string;
  barAlpha: number;
  bgAlpha: number;
  effectiveDark: boolean;
} {
  const themePalette = resolveChartThemePalette(chartSettings, isDarkTheme);
  const { effectiveDark, canvasBg } = themePalette;
  const bgLum = getRelativeLuminance(canvasBg);

  if (settings?.vpSyncCandleTheme === false) {
    const slot: 1 | 2 = isTF2 ? 2 : 1;
    const buyColor = resolveIctInk(
      resolveIndicatorTfColor(settings, 'vp', tfStr, 'buy', slot),
      effectiveDark
    );
    const sellColor = resolveIctInk(
      resolveIndicatorTfColor(settings, 'vp', tfStr, 'sell', slot),
      effectiveDark
    );
    const boxBgColor = resolveIctInk(
      resolveIndicatorTfColor(settings, 'vp', tfStr, 'box', slot),
      effectiveDark
    );
    const rawPocColor = resolveIndicatorTfColor(settings, 'vp', tfStr, 'poc', slot);
    const pocColor = resolveIctInk(rawPocColor, effectiveDark);
    return {
      buyColor,
      sellColor,
      boxBgColor,
      pocColor,
      buyTextColor: buyColor,
      sellTextColor: sellColor,
      sepTextColor: effectiveDark ? 'rgba(209, 213, 219, 0.65)' : 'rgba(100, 116, 139, 0.78)',
      barAlpha: isTF2 ? 0.26 : 0.44,
      bgAlpha: isTF2 ? (effectiveDark ? 0.065 : 0.045) : (effectiveDark ? 0.085 : 0.065),
      effectiveDark,
    };
  }

  // Synchronize dynamically with active chart candle colors & theme
  const rawBullBody = chartSettings?.bullishBodyColor || (effectiveDark ? '#00e676' : '#089981');
  const rawBullFallback =
    chartSettings?.bullishBorderColor ||
    chartSettings?.bullishWickColor ||
    (effectiveDark ? '#00e676' : '#089981');
  const rawBearBody = chartSettings?.bearishBodyColor || (effectiveDark ? '#ff1744' : '#f23645');
  const rawBearFallback =
    chartSettings?.bearishBorderColor ||
    chartSettings?.bearishWickColor ||
    (effectiveDark ? '#ff1744' : '#f23645');

  const bullIsHollowOrLowContrast =
    Math.abs(getRelativeLuminance(rawBullBody) - bgLum) < 0.08 &&
    rgbColorDistance(rawBullBody, canvasBg) < 42;
  const bearIsHollowOrLowContrast =
    Math.abs(getRelativeLuminance(rawBearBody) - bgLum) < 0.08 &&
    rgbColorDistance(rawBearBody, canvasBg) < 42;

  let buyColor = bullIsHollowOrLowContrast ? rawBullFallback : rawBullBody;
  const sellColor = bearIsHollowOrLowContrast ? rawBearFallback : rawBearBody;

  // Monochrome / identical candle border fallback (e.g. Monokrom Bersih where bull outline & bear body are both #1a1918):
  // Keep Buyer distinct in a harmonized monochrome shade so stacked Buy/Sell bars & percentages remain clear.
  if (rgbColorDistance(buyColor, sellColor) < 38) {
    buyColor = effectiveDark
      ? mixRgbHex(sellColor, '#131722', 0.42)
      : mixRgbHex(sellColor, canvasBg, 0.44);
  }

  const buyLum = getRelativeLuminance(buyColor);
  const sellLum = getRelativeLuminance(sellColor);

  const buyTextColor =
    !effectiveDark && buyLum > 0.45
      ? mixRgbHex(buyColor, '#0f172a', 0.24)
      : effectiveDark && buyLum < 0.18
        ? mixRgbHex(buyColor, '#f8fafc', 0.35)
        : buyColor;
  const sellTextColor =
    !effectiveDark && sellLum > 0.45
      ? mixRgbHex(sellColor, '#0f172a', 0.22)
      : effectiveDark && sellLum < 0.18
        ? mixRgbHex(sellColor, '#f8fafc', 0.35)
        : sellColor;

  const boxBgColor = effectiveDark
    ? mixRgbHex(canvasBg, '#94a3b8', 0.45)
    : mixRgbHex(canvasBg, '#787b86', 0.42);

  const pocColor = effectiveDark
    ? (isTF2 ? '#868993' : '#d1d4dc')
    : (isTF2 ? '#434651' : '#131722');

  const sepTextColor = effectiveDark
    ? 'rgba(209, 212, 220, 0.65)'
    : 'rgba(120, 123, 134, 0.78)';

  return {
    buyColor,
    sellColor,
    boxBgColor,
    pocColor,
    buyTextColor,
    sellTextColor,
    sepTextColor,
    barAlpha: isTF2 ? (effectiveDark ? 0.24 : 0.22) : (effectiveDark ? 0.45 : 0.42),
    bgAlpha: isTF2 ? (effectiveDark ? 0.08 : 0.055) : (effectiveDark ? 0.12 : 0.075),
    effectiveDark,
  };
}

function resolveThemeKramatColors(
  chartSettings: ChartSettings | undefined,
  isDarkTheme: boolean,
  settings: SmcMtfSettings,
  isTF2: boolean,
  tfStr?: string
): {
  upColor: string;
  dnColor: string;
  fillAlpha: number;
  streamPeakAlpha: number;
} {
  const themePalette = resolveChartThemePalette(chartSettings, isDarkTheme);
  const { effectiveDark, canvasBg } = themePalette;
  const bgLum = getRelativeLuminance(canvasBg);

  if (settings.kramatSyncCandleTheme === false) {
    const slot: 1 | 2 = isTF2 ? 2 : 1;
    return {
      upColor: resolveIctInk(
        resolveIndicatorTfColor(settings, 'kramat', tfStr, 'up', slot),
        effectiveDark
      ),
      dnColor: resolveIctInk(
        resolveIndicatorTfColor(settings, 'kramat', tfStr, 'dn', slot),
        effectiveDark
      ),
      fillAlpha: isTF2 ? 0.065 : 0.095,
      streamPeakAlpha: isTF2 ? 0.055 : 0.085,
    };
  }

  const rawBullBody = chartSettings?.bullishBodyColor || (effectiveDark ? '#00e676' : '#089981');
  const rawBullFallback =
    chartSettings?.bullishBorderColor ||
    chartSettings?.bullishWickColor ||
    (effectiveDark ? '#00e676' : '#089981');
  const rawBearBody = chartSettings?.bearishBodyColor || (effectiveDark ? '#ff1744' : '#f23645');
  const rawBearFallback =
    chartSettings?.bearishBorderColor ||
    chartSettings?.bearishWickColor ||
    (effectiveDark ? '#ff1744' : '#f23645');

  const bullIsHollowOrLowContrast =
    Math.abs(getRelativeLuminance(rawBullBody) - bgLum) < 0.08 &&
    rgbColorDistance(rawBullBody, canvasBg) < 42;
  const bearIsHollowOrLowContrast =
    Math.abs(getRelativeLuminance(rawBearBody) - bgLum) < 0.08 &&
    rgbColorDistance(rawBearBody, canvasBg) < 42;

  let upColor = bullIsHollowOrLowContrast ? rawBullFallback : rawBullBody;
  const dnColor = bearIsHollowOrLowContrast ? rawBearFallback : rawBearBody;

  // Monochrome theme safeguard (e.g. Monokrom Bersih where bull outline & bear body are identical)
  if (rgbColorDistance(upColor, dnColor) < 38) {
    upColor = effectiveDark
      ? mixRgbHex(dnColor, '#131722', 0.42)
      : mixRgbHex(dnColor, canvasBg, 0.44);
  }

  return {
    upColor,
    dnColor,
    fillAlpha: isTF2
      ? (effectiveDark ? 0.105 : 0.09)
      : (effectiveDark ? 0.16 : 0.14),
    streamPeakAlpha: isTF2
      ? (effectiveDark ? 0.095 : 0.085)
      : (effectiveDark ? 0.135 : 0.125),
  };
}

const KRAMAT_STREAM_TILE_W = 128;
const KRAMAT_STREAM_TILE_H = 64;
const kramatStreamTileCache = new Map<string, HTMLCanvasElement>();

function getKramatStreamTile(colorHex: string, peakAlpha: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${colorHex}_${peakAlpha.toFixed(3)}`;
  const cached = kramatStreamTileCache.get(key);
  if (cached) return cached;

  const tile = document.createElement('canvas');
  tile.width = KRAMAT_STREAM_TILE_W;
  tile.height = KRAMAT_STREAM_TILE_H;
  const tCtx = tile.getContext('2d');
  if (!tCtx) return null;

  const [r, g, b] = parseColorRgb(colorHex);
  const img = tCtx.createImageData(KRAMAT_STREAM_TILE_W, KRAMAT_STREAM_TILE_H);
  const data = img.data;

  for (let y = 0; y < KRAMAT_STREAM_TILE_H; y++) {
    const v = y / KRAMAT_STREAM_TILE_H;
    for (let x = 0; x < KRAMAT_STREAM_TILE_W; x++) {
      const u = x / KRAMAT_STREAM_TILE_W;
      // Seamless periodic two-harmonic wave for smooth flowing current look
      const w1 = 0.5 + 0.5 * Math.cos(Math.PI * 2 * (u - v));
      const w2 = 0.5 + 0.5 * Math.cos(Math.PI * 2 * (2 * u + v));
      const intensity = Math.pow(w1, 1.8) * 0.78 + Math.pow(w2, 2.2) * 0.22;
      const idx = (y * KRAMAT_STREAM_TILE_W + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = Math.round(Math.max(0, Math.min(255, peakAlpha * 255 * intensity)));
    }
  }

  tCtx.putImageData(img, 0, 0);
  if (kramatStreamTileCache.size >= 24) {
    const oldestKey = kramatStreamTileCache.keys().next().value;
    if (oldestKey !== undefined) {
      kramatStreamTileCache.delete(oldestKey);
    }
  }
  kramatStreamTileCache.set(key, tile);
  return tile;
}

const kramatPatternCacheByCtx = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

function getCachedKramatPattern(
  ctx: CanvasRenderingContext2D,
  colorHex: string,
  peakAlpha: number
): CanvasPattern | null {
  let ctxMap = kramatPatternCacheByCtx.get(ctx);
  const key = `${colorHex}_${peakAlpha.toFixed(3)}`;
  if (ctxMap) {
    const existing = ctxMap.get(key);
    if (existing) return existing;
  }
  const tile = getKramatStreamTile(colorHex, peakAlpha);
  if (!tile) return null;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return null;
  if (!ctxMap) {
    ctxMap = new Map<string, CanvasPattern>();
    kramatPatternCacheByCtx.set(ctx, ctxMap);
  }
  if (ctxMap.size >= 24) {
    const oldestKey = ctxMap.keys().next().value;
    if (oldestKey !== undefined) {
      ctxMap.delete(oldestKey);
    }
  }
  ctxMap.set(key, pattern);
  return pattern;
}

export interface KramatFlowPolygonBatch {
  baseRgba: string;
  col: string;
  streamPeakAlpha: number;
  isBull: boolean;
  path: Path2D;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function paintKramatFlowBatch(
  ctx: CanvasRenderingContext2D,
  batch: KramatFlowPolygonBatch,
  nowSec: number,
  maxXLimit: number,
  maxYLimit: number
): void {
  const clipMinX = Math.max(0, batch.minX - 1);
  const clipMaxX = Math.min(maxXLimit, batch.maxX + 1);
  const clipMinY = Math.max(0, batch.minY - 1);
  const clipMaxY = Math.min(maxYLimit, batch.maxY + 1);
  const clipW = clipMaxX - clipMinX;
  const clipH = clipMaxY - clipMinY;
  if (clipW <= 0 || clipH <= 0) return;

  ctx.save();
  ctx.clip(batch.path);

  // Subtle base fill preserving exact existing tint
  ctx.fillStyle = batch.baseRgba;
  ctx.fillRect(clipMinX, clipMinY, clipW, clipH);

  // Animated flowing current wave layered smoothly inside the same clipped ribbon
  const pattern = getCachedKramatPattern(ctx, batch.col, batch.streamPeakAlpha);
  if (pattern) {
    const phaseX = ((nowSec * 40) % KRAMAT_STREAM_TILE_W + KRAMAT_STREAM_TILE_W) % KRAMAT_STREAM_TILE_W;
    const phaseYRaw = (nowSec * 13) % KRAMAT_STREAM_TILE_H;
    const phaseY = batch.isBull
      ? (KRAMAT_STREAM_TILE_H - phaseYRaw) % KRAMAT_STREAM_TILE_H
      : phaseYRaw;

    ctx.translate(phaseX, phaseY);
    ctx.fillStyle = pattern;
    ctx.fillRect(clipMinX - phaseX, clipMinY - phaseY, clipW, clipH);
  }
  ctx.restore();
}

export function renderKramatFlowLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  batches: KramatFlowPolygonBatch[],
  animTimeMs?: number
): void {
  ctx.clearRect(0, 0, width + 2, height + 2);
  if (!batches || batches.length === 0) return;

  const nowSec = (animTimeMs ?? (typeof performance !== 'undefined' ? performance.now() : 0)) / 1000;
  for (let i = 0; i < batches.length; i++) {
    paintKramatFlowBatch(ctx, batches[i], nowSec, width, height);
  }
}

export interface SmcTopHudClearance {
  totalHeightPx: number;
  row1BottomPx: number;
  leftHudRightPx: number;
}

export interface RenderSmcOverlayOptions {
  animTimeMs?: number;
  outFlowBatches?: KramatFlowPolygonBatch[];
  chartSettings?: ChartSettings;
  renderOrder?: string[];
  onRenderStroke?: (strokeId: string, ctx: CanvasRenderingContext2D) => void;
  skipClear?: boolean;
  topHudClearance?: SmcTopHudClearance;
  labelRegistry?: ChartLabelRegistry;
}

const smcTextWidthCache = new Map<string, number>();
const MAX_SMC_TEXT_WIDTH_CACHE = 2400;

export function renderSmcOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  chart: IChartApi,
  series: ISeriesApi<any>,
  candles: Candle[],
  granularity: number,
  settings: SmcMtfSettings,
  data: SmcCalculatedOutput,
  isDarkTheme: boolean,
  dpr: number = 1,
  animTimeMsOrOptions?: number | RenderSmcOverlayOptions
): void {
  const activeDpr = dpr > 0 ? dpr : 1;
  const optsObj =
    typeof animTimeMsOrOptions === 'object' && animTimeMsOrOptions !== null
      ? animTimeMsOrOptions
      : undefined;
  const chartSettingsFromOpts = optsObj?.chartSettings;
  const themePalette = resolveChartThemePalette(chartSettingsFromOpts, isDarkTheme);
  const effectiveDark = themePalette.effectiveDark;
  if (!optsObj?.skipClear) {
    ctx.clearRect(0, 0, width + 2, height + 2);
  }

  const hiddenLayerSet = new Set<string>(
    (settings.hiddenLayerIds || []).map((id) => normalizeSmcLayerId(id) || id)
  );

  const isObActive = Boolean(
    !hiddenLayerSet.has('ob') &&
    isChartMtfIndicatorActive(settings, 'ob', { ignoreMasterEnabled: true })
  );

  const isLiqActive = Boolean(
    !hiddenLayerSet.has('liq') &&
    isChartMtfIndicatorActive(settings, 'liq', { ignoreMasterEnabled: true })
  );

  const isFvgActive = Boolean(
    !hiddenLayerSet.has('fvg') &&
    isChartMtfIndicatorActive(settings, 'fvg', { ignoreMasterEnabled: true })
  );

  const isTlActive = Boolean(
    !hiddenLayerSet.has('tl') &&
    isChartMtfIndicatorActive(settings, 'tl', { ignoreMasterEnabled: true })
  );

  const isFibActive = Boolean(
    !hiddenLayerSet.has('fib') &&
    isChartMtfIndicatorActive(settings, 'fib', { ignoreMasterEnabled: true })
  );

  const isSrActive = Boolean(
    !hiddenLayerSet.has('sr') &&
    isChartMtfIndicatorActive(settings, 'sr', { ignoreMasterEnabled: true })
  );

  const isKramatActive = Boolean(
    !hiddenLayerSet.has('kramat') &&
    isChartMtfIndicatorActive(settings, 'kramat', { ignoreMasterEnabled: true })
  );

  const isVpActive = Boolean(
    !hiddenLayerSet.has('vp') &&
    isChartMtfIndicatorActive(settings, 'vp', { ignoreMasterEnabled: true })
  );

  const isObOsActive = Boolean(
    !hiddenLayerSet.has('obos') &&
    isChartMtfIndicatorActive(settings, 'obos', { ignoreMasterEnabled: true })
  );

  const isButterflyActive = Boolean(
    !hiddenLayerSet.has('butterfly') &&
    isChartMtfIndicatorActive(settings, 'butterfly', { ignoreMasterEnabled: true })
  );

  const isOclActive = Boolean(
    !hiddenLayerSet.has('ocl') &&
    isChartMtfIndicatorActive(settings, 'ocl', { ignoreMasterEnabled: true })
  );

  const isDailyBiasActive = Boolean(
    !hiddenLayerSet.has('daily_bias') &&
    isChartMtfIndicatorActive(settings, 'daily_bias', { ignoreMasterEnabled: true })
  );

  const isCandlePatternsActive = Boolean(
    !hiddenLayerSet.has('candle_patterns') &&
    isChartMtfIndicatorActive(settings, 'candle_patterns', { ignoreMasterEnabled: true })
  );

  const isBbmaActive = Boolean(
    !hiddenLayerSet.has('bbma') &&
    isChartMtfIndicatorActive(settings, 'bbma', { ignoreMasterEnabled: true })
  );

  const isMaActive = Boolean(
    !hiddenLayerSet.has('ma') &&
    isChartMtfIndicatorActive(settings, 'ma', { ignoreMasterEnabled: true })
  );

  const isRallySmcActive = Boolean(
    !hiddenLayerSet.has('rally_smc') &&
    settings.showRallySmc
  );

  const isMarketStructureActive = Boolean(
    !hiddenLayerSet.has('market_structure') &&
    isChartMtfIndicatorActive(settings, 'market_structure', { ignoreMasterEnabled: true })
  );

  const hasVisibleOrderStrokes = Boolean(
    optsObj?.renderOrder?.some((t) => t.startsWith('stroke:')) && optsObj?.onRenderStroke
  );

  const hasAnyIndicator =
    isObActive ||
    isLiqActive ||
    isFvgActive ||
    isTlActive ||
    isFibActive ||
    Boolean(!hiddenLayerSet.has('session') && settings.showSessions) ||
    isCandlePatternsActive ||
    isBbmaActive ||
    isMaActive ||
    isRallySmcActive ||
    isMarketStructureActive ||
    isSrActive ||
    isKramatActive ||
    isVpActive ||
    isObOsActive ||
    isButterflyActive ||
    isOclActive ||
    isDailyBiasActive;

  if ((!settings.enabled || !hasAnyIndicator) && !hasVisibleOrderStrokes) return;
  if (!candles || candles.length === 0) return;

  const timeScale = chart.timeScale();
  const firstCandle = candles[0];
  const lastCandle = candles[candles.length - 1];
  const gran = granularity > 0 ? granularity : 60;

  const formatChartTfLabel = (sec: number): string => {
    if (sec < 60) return `${sec}s`;
    if (sec < 3600) return `m${Math.round(sec / 60)}`;
    if (sec < 86400) return `h${Math.round(sec / 3600)}`;
    if (sec < 604800) return `d${Math.round(sec / 86400)}`;
    return `w${Math.round(sec / 604800)}`;
  };
  const currentChartTfLabel = formatChartTfLabel(gran).toLowerCase();
  const isSameChartTf = (tfStr?: string): boolean => {
    if (!tfStr || !tfStr.trim()) return true;
    return tfStr.trim().toLowerCase() === currentChartTfLabel;
  };
  const parseTfLabelToSeconds = (tfLabel?: string): number | null => {
    if (!tfLabel || !tfLabel.trim()) return null;
    const parts = tfLabel
      .split('&')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    let maxSec = 0;
    for (const part of parts) {
      const match = part.match(/^(\d+)\s*([smhdw])$|^([smhdw])\s*(\d+)$/i);
      if (!match) continue;
      const num = Number(match[1] || match[4]);
      const unit = (match[2] || match[3]).toLowerCase();
      if (!Number.isFinite(num) || num <= 0) continue;
      const mul =
        unit === 's'
          ? 1
          : unit === 'm'
            ? 60
            : unit === 'h'
              ? 3600
              : unit === 'd'
                ? 86400
                : 604800;
      const sec = num * mul;
      if (sec > maxSec) maxSec = sec;
    }
    return maxSec > 0 ? maxSec : null;
  };
  const parseSettingTfSeconds = (tfStr?: string): number => {
    if (!tfStr || !tfStr.trim()) return gran;
    const s = tfStr.trim().toLowerCase();
    if (s === 'd' || s === '1d' || s === '1440') return 86400;
    if (s === 'w' || s === '1w') return 604800;
    if (s === 'm' || s === '1mon') return 2592000;
    if (/^\d+$/.test(s)) return Math.max(60, Number(s) * 60);
    return parseTfLabelToSeconds(s) ?? gran;
  };
  const getMtfFontSize = (rawFontSize: number | undefined, tfStr?: string): number => {
    const baseSize = Math.max(4, Math.min(24, Number(rawFontSize) || 9));
    const tfSec = parseTfLabelToSeconds(tfStr);
    if (tfSec !== null && tfSec < gran) {
      const octavesSmaller = Math.log2(gran / tfSec);
      const scale = Math.max(0.55, 1 - 0.12 * octavesSmaller);
      return Math.max(4, Number((baseSize * scale).toFixed(1)));
    }
    return baseSize;
  };

  // Continuous affine fallback for Lightweight Charts timeScale so off-screen coordinates
  // (left or right of viewport) never collapse to null during drag/scroll/zoom.
  const computeTimeAffine = (): { i0: number; x0: number; barSpacing: number } | null => {
    try {
      const vr = (timeScale as any).getVisibleLogicalRange?.();
      if (vr && typeof vr.from === 'number' && typeof vr.to === 'number') {
        const span = vr.to - vr.from;
        if (span >= 1) {
          const i0 = Math.floor(vr.from + span * 0.2);
          const i1 = Math.floor(vr.from + span * 0.8);
          if (i1 > i0) {
            const x0 = timeScale.logicalToCoordinate(i0 as any);
            const x1 = timeScale.logicalToCoordinate(i1 as any);
            if (typeof x0 === 'number' && !isNaN(x0) && typeof x1 === 'number' && !isNaN(x1)) {
              const bs = (x1 - x0) / (i1 - i0);
              if (Math.abs(bs) > 0.0001) return { i0, x0, barSpacing: bs };
            }
          }
        }
        const i0 = Math.floor(vr.from);
        const x0 = timeScale.logicalToCoordinate(i0 as any);
        const x1 = timeScale.logicalToCoordinate((i0 + 1) as any);
        if (typeof x0 === 'number' && !isNaN(x0) && typeof x1 === 'number' && !isNaN(x1)) {
          const bs = x1 - x0;
          if (Math.abs(bs) > 0.0001) return { i0, x0, barSpacing: bs };
        }
      }
      const fb0 = timeScale.logicalToCoordinate(0 as any);
      const fb1 = timeScale.logicalToCoordinate(1 as any);
      if (typeof fb0 === 'number' && !isNaN(fb0) && typeof fb1 === 'number' && !isNaN(fb1)) {
        const bs = fb1 - fb0;
        if (Math.abs(bs) > 0.0001) return { i0: 0, x0: fb0, barSpacing: bs };
      }
    } catch {
      // ignore
    }
    return null;
  };
  const timeAffine = computeTimeAffine();
  const logicalToX = (logical: number): number | null => {
    if (timeAffine) {
      return timeAffine.x0 + (logical - timeAffine.i0) * timeAffine.barSpacing;
    }
    try {
      const native = timeScale.logicalToCoordinate(logical as any);
      if (native !== null && typeof native === 'number' && !isNaN(native)) {
        return native;
      }
    } catch {
      // ignore
    }
    return null;
  };

  // Bar index + 10 / + 50 logical coordinate calculation for forward-projecting indicators
  const lastBarIndex = candles.length - 1;
  const barIndexPlus10Logical = lastBarIndex + 10;
  const barIndexPlus10X = logicalToX(barIndexPlus10Logical);
  const barIndexPlus50X = logicalToX(lastBarIndex + 50);

  // Per-frame cache & monotonic candle cursor: O(1) amortized projection for sorted HTF/LTF series
  const xCache = new Map<number, number | null>();
  let lastCandleSearchIdx = Math.max(0, lastBarIndex);
  const firstTime = firstCandle.time;
  const lastTime = lastCandle.time;

  // Authoritative O(1) affine + monotonic search coordinate converter locked to Lightweight Charts TimeScale
  const getX = (time: number): number | null => {
    const cached = xCache.get(time);
    if (cached !== undefined) {
      return cached;
    }
    const result = computeX(time);
    xCache.set(time, result);
    return result;
  };

  const computeX = (time: number): number | null => {
    try {
      const len = candles.length;
      if (len === 0) return null;

      // Fast path with linear timeScale affine (eliminates 3x internal binary searches per MTF point)
      if (timeAffine) {
        if (time > lastTime) {
          return timeAffine.x0 + (lastBarIndex + (time - lastTime) / gran - timeAffine.i0) * timeAffine.barSpacing;
        }
        if (time < firstTime) {
          return timeAffine.x0 + (-(firstTime - time) / gran - timeAffine.i0) * timeAffine.barSpacing;
        }
        if (time === lastTime) {
          return timeAffine.x0 + (lastBarIndex - timeAffine.i0) * timeAffine.barSpacing;
        }
        if (time === firstTime) {
          return timeAffine.x0 + (0 - timeAffine.i0) * timeAffine.barSpacing;
        }

        // Monotonic cursor fast check (O(1) for sequential BBMA / MA / Kramat / ObOs / Rally points)
        let leftIdx = -1;
        let hint = lastCandleSearchIdx;
        if (hint >= 0 && hint < len) {
          if (candles[hint].time === time) {
            leftIdx = hint;
          } else if (hint + 1 < len && candles[hint].time < time && candles[hint + 1].time > time) {
            leftIdx = hint;
          } else if (hint + 1 < len && candles[hint + 1].time === time) {
            leftIdx = hint + 1;
          } else if (hint + 2 < len && candles[hint + 1].time < time && candles[hint + 2].time >= time) {
            leftIdx = candles[hint + 2].time === time ? hint + 2 : hint + 1;
          } else if (hint > 0 && candles[hint - 1].time === time) {
            leftIdx = hint - 1;
          } else if (hint > 0 && candles[hint - 1].time < time && candles[hint].time > time) {
            leftIdx = hint - 1;
          }
        }

        if (leftIdx === -1) {
          let low = 0;
          let high = len - 1;
          leftIdx = 0;
          while (low <= high) {
            const mid = (low + high) >> 1;
            if (candles[mid].time <= time) {
              leftIdx = mid;
              low = mid + 1;
            } else {
              high = mid - 1;
            }
          }
        }
        lastCandleSearchIdx = leftIdx;

        const c1 = candles[leftIdx];
        let logical = leftIdx;
        if (c1.time !== time && leftIdx < len - 1) {
          const c2 = candles[leftIdx + 1];
          const span = c2.time - c1.time;
          if (span > 0) {
            const frac =
              span <= gran * 1.5
                ? Math.max(0, Math.min(1, (time - c1.time) / span))
                : Math.max(0, Math.min(1, (time - c1.time) / gran));
            logical = leftIdx + frac;
          }
        }
        return timeAffine.x0 + (logical - timeAffine.i0) * timeAffine.barSpacing;
      }

      // Fallback to native API when affine cannot be computed
      const direct = timeScale.timeToCoordinate(time as UTCTimestamp);
      if (direct !== null && typeof direct === 'number' && !isNaN(direct)) {
        return direct;
      }
      return null;
    } catch {
      return null;
    }
  };

  // Verified linear price affine for O(1) price -> Y conversion (falls back cleanly in log/percent scale)
  let priceAffine: { p0: number; y0: number; slope: number } | null = null;
  try {
    const pRef1 = lastCandle.high;
    const pRef2 = lastCandle.low !== pRef1 ? lastCandle.low : pRef1 * 1.001 + 0.0001;
    const yRef1 = series.priceToCoordinate(pRef1);
    const yRef2 = series.priceToCoordinate(pRef2);
    if (
      typeof yRef1 === 'number' &&
      typeof yRef2 === 'number' &&
      Number.isFinite(yRef1) &&
      Number.isFinite(yRef2) &&
      Math.abs(pRef2 - pRef1) > 1e-12
    ) {
      const slope = (yRef2 - yRef1) / (pRef2 - pRef1);
      const pCheck = (pRef1 + pRef2) * 0.5 + (pRef2 - pRef1) * 0.37;
      const yCheck = series.priceToCoordinate(pCheck);
      const yPred = yRef1 + (pCheck - pRef1) * slope;
      if (
        typeof yCheck === 'number' &&
        Number.isFinite(yCheck) &&
        Math.abs(yCheck - yPred) < 0.15
      ) {
        priceAffine = { p0: pRef1, y0: yRef1, slope };
      }
    }
  } catch {
    priceAffine = null;
  }

  const yCache = priceAffine ? null : new Map<number, number | null>();

  // Helper to convert price to Y coordinate (O(1) arithmetic when linear scale is active)
  const getY = (price: number): number | null => {
    if (!Number.isFinite(price)) return null;
    if (priceAffine) {
      return priceAffine.y0 + (price - priceAffine.p0) * priceAffine.slope;
    }
    const cached = yCache!.get(price);
    if (cached !== undefined) return cached;
    try {
      const v = series.priceToCoordinate(price);
      yCache!.set(price, v);
      return v;
    } catch {
      yCache!.set(price, null);
      return null;
    }
  };

  // Dynamically sync right boundary to exact price scale width
  let rightMargin = 74;
  try {
    const scaleWidth = (chart as any).priceScale?.('right')?.width?.();
    if (typeof scaleWidth === 'number' && scaleWidth > 20) {
      rightMargin = scaleWidth;
    }
  } catch {
    rightMargin = 74;
  }
  const maxRenderX = width - rightMargin;

  const nativeMeasureText = ctx.measureText.bind(ctx);
  ctx.measureText = ((text: string): TextMetrics => {
    const cacheKey = `${ctx.font}|${text}`;
    let w = smcTextWidthCache.get(cacheKey);
    if (w === undefined) {
      w = nativeMeasureText(text).width;
      if (smcTextWidthCache.size >= MAX_SMC_TEXT_WIDTH_CACHE) {
        smcTextWidthCache.clear();
      }
      smcTextWidthCache.set(cacheKey, w);
    }
    return { width: w } as TextMetrics;
  }) as typeof ctx.measureText;

  const activeLabelRegistry =
    optsObj?.labelRegistry ??
    getActiveLabelRegistry(ctx) ??
    new ChartLabelRegistry(maxRenderX, height, effectiveDark, themePalette.canvasBg);
  if (optsObj?.labelRegistry) {
    activeLabelRegistry.drawWidth = maxRenderX;
    activeLabelRegistry.height = height;
    activeLabelRegistry.isDarkTheme = effectiveDark;
    if (themePalette.canvasBg) {
      activeLabelRegistry.haloColor = hexToRgba(themePalette.canvasBg, effectiveDark ? 0.88 : 0.94);
    }
  } else if (themePalette.canvasBg) {
    activeLabelRegistry.haloColor = hexToRgba(themePalette.canvasBg, effectiveDark ? 0.88 : 0.94);
  }
  const prevLabelRegistry = attachLabelRegistry(ctx, activeLabelRegistry);

  ctx.save();
  try {
    // Clip viewport to chart drawing area (never overlaps the right price scale)
    ctx.beginPath();
    ctx.rect(0, 0, maxRenderX, height);
    ctx.clip();

    ctx.font = 'bold 9px "Plus Jakarta Sans", system-ui, sans-serif';

    const hudTotalH = Math.max(0, optsObj?.topHudClearance?.totalHeightPx ?? 0);
    const hudRow1Bottom = Math.max(0, optsObj?.topHudClearance?.row1BottomPx ?? 0);
    const hudLeftRight = Math.max(0, optsObj?.topHudClearance?.leftHudRightPx ?? 0);
    let topRightSummaryNextY = 0;

    const resolveTopRightSummaryOrigin = (estimatedMaxWidth: number): {
      startY: number;
      minSafeX: number;
    } => {
      // Always clear Row 1 (Pair/TF/Donasi + Quick Trade Buy/Sell bar)
      const baseRow1Y = hudRow1Bottom > 0 ? Math.max(50, hudRow1Bottom + 8) : 50;
      const baseFullHudY = hudTotalH > 0 ? Math.max(baseRow1Y, hudTotalH + 6) : baseRow1Y;

      const anchorX = maxRenderX - 8;
      const hasLeftLowerHud = hudLeftRight > 0 && baseFullHudY > baseRow1Y;
      const minSafeAsideX = hasLeftLowerHud ? hudLeftRight + 20 : 76;
      const canSitBesideLeftHud =
        !hasLeftLowerHud ||
        (maxRenderX - hudLeftRight >= 180 && anchorX - estimatedMaxWidth >= minSafeAsideX);

      const hudClearedY = canSitBesideLeftHud ? baseRow1Y : baseFullHudY;
      const startY =
        topRightSummaryNextY > 0
          ? Math.max(hudClearedY, topRightSummaryNextY)
          : hudClearedY;
      const minSafeX = startY < baseFullHudY ? minSafeAsideX : 12;
      return { startY, minSafeX };
    };

    const renderLayerSession = () => {
      // 0. RENDER SESI KILLZONE (Box Sesi Asia, London, NY & Garis Pivot/Titik Tengah)
      if (!hiddenLayerSet.has('session') && settings.showSessions && data.ictKillzones && data.ictKillzones.activeOnTimeframe) {
      const kzData = data.ictKillzones;

      let estBarSpacing = 8;
      if (candles && candles.length >= 2) {
        const lastIdx = candles.length - 1;
        const c1 = timeScale.logicalToCoordinate(lastIdx as any) ??
          timeScale.timeToCoordinate(candles[lastIdx].time as UTCTimestamp);
        const c0 = timeScale.logicalToCoordinate((lastIdx - 1) as any) ??
          timeScale.timeToCoordinate(candles[lastIdx - 1].time as UTCTimestamp);
        if (c1 !== null && c0 !== null && typeof c1 === 'number' && typeof c0 === 'number') {
          estBarSpacing = Math.max(0.5, Math.abs(c1 - c0));
        }
      }

      const applyKzLineStyle = (style: 'Solid' | 'Dotted' | 'Dashed') => {
        if (style === 'Solid') ctx.setLineDash([]);
        else if (style === 'Dotted') ctx.setLineDash([2, 3]);
        else ctx.setLineDash([5, 4]);
      };

      const kzFontSize = 9.5;

      const resolveContrastColor = (col: string, kzIdx?: number): string => {
        const idx = typeof kzIdx === 'number' && kzIdx >= 1 && kzIdx <= 4 ? kzIdx - 1 : 0;
        return resolveThemeLayerColor(col, themePalette.kzColors[idx], effectiveDark);
      };

      // 0a. Killzone Boxes (Minimalist flat wash + crisp dashed hairlines + clean borderless title)
      if (settings.kz_show_boxes !== false && kzData.boxes && kzData.boxes.length > 0) {
        const opacity = Math.max(0.03, Math.min(0.45, Number(settings.kz_box_opacity ?? 0.08)));
        const halfBar = estBarSpacing * 0.5;
        for (const b of kzData.boxes) {
          const rawYHigh = getY(b.high);
          const rawYLow = getY(b.low);
          if (rawYHigh === null || rawYLow === null) continue;

          let x1 = getX(b.startTime);
          if (x1 === null && b.startBarIndex >= 0 && b.startBarIndex < candles.length) {
            x1 = timeScale.logicalToCoordinate(b.startBarIndex as any);
          }
          let x2 = getX(b.endTime);
          if (x2 === null && b.endBarIndex >= 0 && b.endBarIndex < candles.length) {
            x2 = timeScale.logicalToCoordinate((b.endBarIndex + 1) as any) ??
              timeScale.logicalToCoordinate(b.endBarIndex as any);
          }
          if (x1 === null || x2 === null || isNaN(x1) || isNaN(x2)) continue;

          const leftX = x1 - halfBar;
          const rightX = Math.max(leftX + 4, x2 - halfBar);
          if (rightX < 0 || leftX > maxRenderX) continue;

          const yTop = Math.min(rawYHigh, rawYLow);
          const yBtm = Math.max(rawYHigh, rawYLow);
          const boxH = Math.max(2, yBtm - yTop);
          const boxW = Math.max(4, rightX - leftX);
          const boxColor = resolveContrastColor(b.color, b.kzIndex);
          const crispBox = snapFillRect(leftX, yTop, boxW, boxH, activeDpr);

          ctx.fillStyle = hexToRgba(boxColor, opacity);
          ctx.fillRect(crispBox.x, crispBox.y, crispBox.w, crispBox.h);

          if (settings.kz_show_labels !== false && b.title && crispBox.w >= 34 && crispBox.h >= 16) {
            ctx.save();
            const titleTxt = b.title.trim().toUpperCase();
            ctx.font = `600 ${Math.max(7.5, kzFontSize - 1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            const tw = ctx.measureText(titleTxt).width;
            if (crispBox.w >= tw + 10) {
              ctx.fillStyle = hexToRgba(boxColor, 0.85);
              ctx.textAlign = 'left';
              ctx.textBaseline = 'top';
              drawStackedFillText(ctx, titleTxt, crispBox.x + 5, crispBox.y + 4, {
                dpr: activeDpr,
                prefer: 'below',
                halo: 'auto',
                maxSteps: 6,
              });
            }
            ctx.restore();
          }
        }
      }

      // 0b. Horizontal Lines (Session Pivots & Midpoints — crisp line + tiny start tick + borderless text)
      if (kzData.lines && kzData.lines.length > 0) {
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.font = `600 ${kzFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

        for (const l of kzData.lines) {
          const y = getY(l.price);
          if (y === null || isNaN(y) || y < -20 || y > height + 20) continue;

          const rawX1 = getX(l.startTime);
          const rawX2 = getX(l.endTime);
          if (rawX1 === null || rawX2 === null || isNaN(rawX1) || isNaN(rawX2)) continue;

          const x1 = rawX1;
          const minSpan = l.startTime === l.endTime ? Math.max(14, estBarSpacing) : 4;
          const x2 = Math.max(x1 + minSpan, rawX2);
          const tw = l.labelText ? ctx.measureText(l.labelText).width : 0;
          const rightExtent = l.labelText
            ? (l.labelAlign === 'left' ? Math.max(x2, x1 + 3 + tw) : Math.max(x2, x2 + 4 + tw))
            : x2;
          if (rightExtent < 0 || x1 > maxRenderX) continue;

          const drawX1 = snapTextCoord(x1, activeDpr);
          const drawX2 = snapTextCoord(x2, activeDpr);
          const lw = snapHairlineWidth(Math.max(0.75, Math.min(1.1, l.width || 0.85)), activeDpr);
          const crispY = snapStrokeCoord(y, activeDpr, lw.physicalPx);
          const idKzMatch = l.id ? l.id.match(/^kz[hlm]_(\d+)_/) : null;
          const lineKzIdx = idKzMatch ? Number(idKzMatch[1]) : 1;
          const lineColor = resolveContrastColor(l.color, lineKzIdx);

          ctx.globalAlpha = 0.82;
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = lw.width;
          applyKzLineStyle(l.style || 'Solid');
          ctx.beginPath();
          ctx.moveTo(drawX1, crispY);
          ctx.lineTo(drawX2, crispY);
          ctx.stroke();

          if (drawX1 >= -6 && drawX1 <= maxRenderX + 6) {
            ctx.save();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(drawX1, crispY - 2.5);
            ctx.lineTo(drawX1, crispY + 2.5);
            ctx.stroke();
            ctx.restore();
          }

          if (l.labelText) {
            ctx.globalAlpha = 0.9;
            ctx.fillStyle = lineColor;
            if (l.labelAlign === 'left') {
              const lx = snapTextCoord(x1 + 5, activeDpr);
              ctx.textAlign = 'left';
              if (l.labelPosition === 'above') {
                ctx.textBaseline = 'bottom';
                drawStackedFillText(ctx, l.labelText, lx, crispY - 3, {
                  dpr: activeDpr,
                  prefer: 'above',
                  halo: 'auto',
                  maxSteps: 10,
                });
              } else {
                ctx.textBaseline = 'top';
                drawStackedFillText(ctx, l.labelText, lx, crispY + 3, {
                  dpr: activeDpr,
                  prefer: 'below',
                  halo: 'auto',
                  maxSteps: 10,
                });
              }
            } else {
              drawIctCleanLabel(ctx, l.labelText, x2 + 5, crispY, 'left', lineColor, activeDpr, 0.9);
            }
          }
        }
        ctx.restore();
      }

    }
    };

    const renderLayerVp = () => {
      // 0.3 RENDER VOLUME TRANSAKSI (DUO MULTI-TIMEFRAME PROFILE & POC)
      if (isVpActive && data.volumeProfileBoxes && data.volumeProfileBoxes.length > 0) {
      // Draw TF #2 first, TF #1 second so primary TF profile sits crisp in front
      const orderedVpBoxes = [...data.volumeProfileBoxes].sort(
        (a, b) => b.tfSlot - a.tfSlot || a.startTime - b.startTime
      );
      const placedVpLabels: Array<{ left: number; right: number; top: number; bottom: number }> = [];
      const hasLabelCollision = (left: number, right: number, top: number, bottom: number): boolean =>
        placedVpLabels.some((p) => left < p.right && right > p.left && top < p.bottom && bottom > p.top);

      orderedVpBoxes.forEach((box) => {
        if (box.startTime > lastCandle.time) return;
        const rawX1 = getX(box.startTime);
        const rawX2 = getX(Math.min(box.endTime, lastCandle.time));
        const rawYHigh = getY(box.highLevel);
        const rawYLow = getY(box.lowLevel);

        if (rawX1 === null || rawX2 === null || rawYHigh === null || rawYLow === null) return;

        const x1 = rawX1;
        const x2 = Math.max(x1 + 4, rawX2);
        const rawPocEndX =
          box.pocBroken === false
            ? (barIndexPlus10X ?? getX(lastCandle.time + 10 * gran))
            : box.pocEndTime && box.pocEndTime > box.endTime
              ? getX(box.pocEndTime)
              : rawX2;
        const pocX2 = Math.max(x2, rawPocEndX ?? x2);

        if (Math.max(x2, pocX2) < 0 || x1 > maxRenderX) return;

        const yTop = Math.min(rawYHigh, rawYLow);
        const yBtm = Math.max(rawYHigh, rawYLow);
        const boxW = x2 - x1;
        const boxH = Math.max(2, yBtm - yTop);
        if (boxW < 4 || boxH < 4) return;

        const isTF2 = box.tfSlot === 2;
        const {
          buyColor,
          sellColor,
          boxBgColor,
          pocColor,
          buyTextColor,
          sellTextColor,
          sepTextColor,
          barAlpha,
          bgAlpha,
        } = resolveThemeVolumeProfileColors(
          chartSettingsFromOpts,
          isDarkTheme,
          settings,
          isTF2,
          box.timeframeStr
        );

        const isBoxOnScreen = x2 >= 0;

        // 1. Quiet flat borderless background box
        if (isBoxOnScreen && settings.vpShowBoxBg !== false) {
          const vpRect = snapFillRect(x1, yTop, boxW, boxH, activeDpr);
          ctx.fillStyle = hexToRgba(boxBgColor, bgAlpha);
          ctx.fillRect(vpRect.x, vpRect.y, vpRect.w, vpRect.h);
        }

        // 2. Horizontal Stacked Buy (left) + Sell (right) Volume Histogram Rows along left edge
        if (isBoxOnScreen && box.maxRowVol > 0 && box.rows && box.rows.length > 0 && boxW >= 8) {
          const maxHistWidth = Math.max(4, Math.min(boxW - 2, Math.min(boxW * 0.46, 168)));

          for (let r = 0; r < box.rows.length; r++) {
            const row = box.rows[r];
            if (row.totalVol <= 0) continue;

            const rY1 = getY(row.priceHigh);
            const rY2 = getY(row.priceLow);
            if (rY1 === null || rY2 === null) continue;

            const rowTop = Math.min(rY1, rY2);
            const rowBtm = Math.max(rY1, rY2);
            const rawRowH = rowBtm - rowTop;
            if (rawRowH <= 0.3) continue;

            const gap = rawRowH >= 3.5 ? 0.85 : rawRowH >= 2 ? 0.4 : 0;
            const drawTop = rowTop + gap * 0.5;
            const drawH = Math.max(0.8, rawRowH - gap);

            const totalBarW = (row.totalVol / box.maxRowVol) * maxHistWidth;
            if (totalBarW < 0.6) continue;

            const buyFrac = row.buyVol / row.totalVol;
            const buyW = totalBarW * buyFrac;
            const sellW = Math.max(0, totalBarW - buyW);
            const isPocRow = box.pocPrice >= row.priceLow && box.pocPrice <= row.priceHigh;
            const rowBoost = isPocRow ? Math.min(0.75, barAlpha * 1.35) : barAlpha;

            if (buyW >= 0.4) {
              const buyRect = snapFillRect(x1, drawTop, buyW, drawH, activeDpr);
              ctx.fillStyle = hexToRgba(buyColor, rowBoost);
              ctx.fillRect(buyRect.x, buyRect.y, buyRect.w, buyRect.h);
            }

            if (sellW >= 0.4) {
              const sellRect = snapFillRect(x1 + buyW, drawTop, sellW, drawH, activeDpr);
              ctx.fillStyle = hexToRgba(sellColor, rowBoost);
              ctx.fillRect(sellRect.x, sellRect.y, sellRect.w, sellRect.h);
            }
          }
        }

        const rawVpFont = resolveIndicatorTfFontSize(
          settings,
          'vp',
          box.timeframeStr,
          isTF2 ? 2 : 1
        );
        const vpFontSize = getMtfFontSize(rawVpFont, box.timeframeStr);
        const visLeft = Math.max(0, x1);
        const visRight = Math.min(maxRenderX, x2);
        const visW = visRight - visLeft;
        const pocVisLeft = Math.max(0, x1);
        const pocVisRight = Math.min(maxRenderX, pocX2);
        const pocVisW = pocVisRight - pocVisLeft;
        let crispPocY: number | null = null;

        // 3. Point of Control (POC) Clean Line + Tiny Start Tick + Borderless POC Text
        if (settings.vpShowPoc !== false && pocX2 >= 0) {
          const rawPocY = getY(box.pocPrice);
          if (rawPocY !== null) {
            const pocLw = snapLineWidth(isTF2 ? 1 : 1.25, activeDpr);
            crispPocY = snapStrokeCoord(rawPocY, activeDpr, pocLw.physicalPx);
            const crispX1 = snapTextCoord(x1, activeDpr);
            const crispX2 = snapTextCoord(pocX2, activeDpr);

            ctx.save();
            ctx.lineCap = 'butt';
            ctx.lineWidth = pocLw.width;
            ctx.strokeStyle = pocColor;
            ctx.globalAlpha = isTF2 ? 0.72 : 0.88;
            ctx.setLineDash(box.pocBroken ? [4, 3] : []);
            ctx.beginPath();
            ctx.moveTo(crispX1, crispPocY);
            ctx.lineTo(crispX2, crispPocY);
            ctx.stroke();

            if (crispX1 >= -6 && crispX1 <= maxRenderX + 6) {
              ctx.setLineDash([]);
              ctx.beginPath();
              ctx.moveTo(crispX1, crispPocY - 2.5);
              ctx.lineTo(crispX1, crispPocY + 2.5);
              ctx.stroke();
            }

            if (settings.vpShowPocLabel !== false && pocVisW >= 34) {
              const tfSuffix =
                !isSameChartTf(box.timeframeStr) && box.timeframeStr ? ` ${box.timeframeStr}` : '';
              const pocLabel = `POC${tfSuffix}`;
              ctx.font = `600 ${vpFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
              const tw = ctx.measureText(pocLabel).width;
              if (pocVisW >= tw + 14) {
                const labelRight = pocVisRight - 4;
                const labelLeft = labelRight - tw - 4;
                const labelH = vpFontSize + 2;
                const preferAbove = crispPocY - yTop >= labelH + 4;
                const candidateYs = preferAbove
                  ? [
                      { cy: crispPocY - labelH * 0.5 - 2.5, top: crispPocY - labelH - 2.5, btm: crispPocY - 2.5 },
                      { cy: crispPocY + labelH * 0.5 + 2.5, top: crispPocY + 2.5, btm: crispPocY + labelH + 2.5 },
                    ]
                  : [
                      { cy: crispPocY + labelH * 0.5 + 2.5, top: crispPocY + 2.5, btm: crispPocY + labelH + 2.5 },
                      { cy: crispPocY - labelH * 0.5 - 2.5, top: crispPocY - labelH - 2.5, btm: crispPocY - 2.5 },
                    ];

                let chosen = candidateYs[0];
                let canDrawPocLabel = true;
                if (hasLabelCollision(labelLeft - 2, labelRight + 2, chosen.top, chosen.btm)) {
                  if (!hasLabelCollision(labelLeft - 2, labelRight + 2, candidateYs[1].top, candidateYs[1].btm)) {
                    chosen = candidateYs[1];
                  } else {
                    canDrawPocLabel = false;
                  }
                }

                if (canDrawPocLabel) {
                  placedVpLabels.push({ left: labelLeft - 2, right: labelRight + 2, top: chosen.top, bottom: chosen.btm });
                  drawIctCleanLabel(ctx, pocLabel, labelRight, chosen.cy, 'right', pocColor, activeDpr, isTF2 ? 0.78 : 0.92);
                }
              }
            }
            ctx.restore();
          }
        }

        // 4. Buyer & Seller Percentage Summary inside Box (top-right / bottom-right fallback)
        if (settings.vpShowPercent !== false && boxW >= 44 && boxH >= 16 && visW >= 42) {
          const totalVol = box.totalBuyVol + box.totalSellVol;
          if (totalVol > 0) {
            const buyPct = Math.round((box.totalBuyVol / totalVol) * 100);
            const sellPct = Math.max(0, 100 - buyPct);

            ctx.save();
            const pctFontSize = Math.max(7.5, vpFontSize);
            ctx.font = `600 ${pctFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

            const fullPair = {
              buyText: `Buyer ${buyPct}%`,
              sepText: ' · ',
              sellText: `Seller ${sellPct}%`,
            };
            const medPair = {
              buyText: `Buy ${buyPct}%`,
              sepText: ' · ',
              sellText: `Sell ${sellPct}%`,
            };
            const shortPair = {
              buyText: `B ${buyPct}%`,
              sepText: ' ',
              sellText: `S ${sellPct}%`,
            };

            const measurePairWidth = (p: { buyText: string; sepText: string; sellText: string }) =>
              ctx.measureText(p.buyText).width +
              ctx.measureText(p.sepText).width +
              ctx.measureText(p.sellText).width;

            const maxAvailW = visW - 10;
            let chosenPair: { buyText: string; sepText: string; sellText: string } | null = null;
            let pairW = 0;

            for (const candidate of [fullPair, medPair, shortPair]) {
              const w = measurePairWidth(candidate);
              if (w <= maxAvailW) {
                chosenPair = candidate;
                pairW = w;
                break;
              }
            }

            if (chosenPair) {
              const rightAnchor = visRight - 5;
              const leftBound = rightAnchor - pairW;

              // Candidate vertical anchors inside box, avoiding POC line & existing labels
              const topCandY = yTop + 4;
              const btmCandY = yBtm - 4;
              const candidates = [
                { y: topCandY, base: 'top' as CanvasTextBaseline, top: topCandY - 1, btm: topCandY + pctFontSize + 2 },
                { y: btmCandY, base: 'bottom' as CanvasTextBaseline, top: btmCandY - pctFontSize - 2, btm: btmCandY + 1 },
                { y: topCandY + pctFontSize + 5, base: 'top' as CanvasTextBaseline, top: topCandY + pctFontSize + 4, btm: topCandY + pctFontSize * 2 + 7 },
                { y: btmCandY - pctFontSize - 5, base: 'bottom' as CanvasTextBaseline, top: btmCandY - pctFontSize * 2 - 7, btm: btmCandY - pctFontSize - 4 },
              ];

              const validCand = candidates.find((c) => {
                if (c.top < yTop || c.btm > yBtm) return false;
                if (crispPocY !== null && crispPocY >= c.top - 2 && crispPocY <= c.btm + 2) return false;
                if (hasLabelCollision(leftBound - 3, rightAnchor + 3, c.top, c.btm)) return false;
                return true;
              }) || (yBtm - yTop >= pctFontSize + 6 ? candidates[0] : null);

              if (validCand) {
                placedVpLabels.push({
                  left: leftBound - 3,
                  right: rightAnchor + 3,
                  top: validCand.top,
                  bottom: validCand.btm,
                });

                const buyW = ctx.measureText(chosenPair.buyText).width;
                const sepW = ctx.measureText(chosenPair.sepText).width;
                const sellW = ctx.measureText(chosenPair.sellText).width;
                const startX = rightAnchor - (buyW + sepW + sellW);
                const textY = snapTextCoord(validCand.y, activeDpr);

                ctx.textAlign = 'left';
                ctx.textBaseline = validCand.base;
                ctx.globalAlpha = isTF2 ? 0.85 : 0.96;

                // Draw Buyer %
                const bx = snapTextCoord(startX, activeDpr);
                ctx.fillStyle = buyTextColor;
                ctx.fillText(chosenPair.buyText, bx, textY);

                // Draw Separator
                const sepx = snapTextCoord(startX + buyW, activeDpr);
                ctx.fillStyle = sepTextColor;
                ctx.fillText(chosenPair.sepText, sepx, textY);

                // Draw Seller %
                const sx = snapTextCoord(startX + buyW + sepW, activeDpr);
                ctx.fillStyle = sellTextColor;
                ctx.fillText(chosenPair.sellText, sx, textY);

                // Register full VP triplet rect so other indicators stack away cleanly
                activeLabelRegistry.registerRect({
                  left: startX,
                  right: startX + buyW + sepW + sellW,
                  top: validCand.top,
                  bottom: validCand.btm,
                });
              }
            }
            ctx.restore();
          }
        }
      });
    }
    };

    const renderLayerSr = () => {
      // 0.5 RENDER SUPPORT & RESISTANCE — MALAYSIAN SNR (MSNR) PROFESIONAL INSTITUSI (DUO MTF)
      if (isSrActive && data.supportResistanceZones && data.supportResistanceZones.length > 0) {
        const poiTextCol = resolveThemeLayerColor(settings.srPoiTextColor, themePalette.subtleInk, effectiveDark);
        const isMsnrMode = settings.srMode !== 'pivot';

        const sortedZones = [...data.supportResistanceZones].sort((a, b) => {
          if (a.tfSlot !== b.tfSlot) return b.tfSlot - a.tfSlot;
          const rank = (s?: string) => (s === 'broken' ? 0 : s === 'tested' ? 1 : 2);
          return rank(a.status) - rank(b.status);
        });

        const placedSrLabels: Array<{ left: number; right: number; top: number; bottom: number }> = [];
        const hasSrLabelOverlap = (left: number, right: number, top: number, bottom: number) =>
          placedSrLabels.some(
            (b) => !(right < b.left || left > b.right || bottom < b.top || top > b.bottom)
          );
        const pendingSrLabels: Array<{
          statusRank: number;
          tfSlot: number;
          startTime: number;
          font: string;
          text: string;
          anchorX: number;
          leftBound: number;
          rightBound: number;
          candidates: Array<{ cy: number; top: number; btm: number }>;
          zoneColor: string;
          badgeAlpha: number;
        }> = [];

        sortedZones.forEach((z) => {
          if (z.startTime > lastCandle.time) return;
          const rawX1 = getX(z.startTime);
          const isBroken = z.status === 'broken' && Boolean(z.breakTime && z.breakTime > 0);
          const rawX2 = isBroken
            ? getX(z.breakTime!)
            : (barIndexPlus50X ?? getX(lastCandle.time + 50 * gran));
          const rawYTop = getY(z.topLevel);
          const rawYBot = getY(z.botLevel);
          const linePrice = z.linePrice ?? z.center;
          const rawLineY = getY(linePrice);
          if (rawX1 === null || rawYTop === null || rawYBot === null || rawLineY === null) return;

          const x1 = rawX1;
          let x2 = rawX2 !== null ? rawX2 : maxRenderX;
          if (x2 <= x1) x2 = x1 + 12;
          if (x2 < 0 || x1 > maxRenderX) return;

          const yTop = Math.min(rawYTop, rawYBot);
          const yBtm = Math.max(rawYTop, rawYBot);
          const boxH = Math.max(2, yBtm - yTop);
          const midY = (yTop + yBtm) / 2;

          const isTF2 = z.tfSlot === 2;
          const srSlot: 1 | 2 = isTF2 ? 2 : 1;
          const supColor = resolveThemeLayerColor(
            resolveIndicatorTfColor(settings, 'sr', z.timeframeStr, 'sup', srSlot),
            isTF2 ? themePalette.bullTF2Ink : themePalette.bullInk,
            effectiveDark
          );
          const resColor = resolveThemeLayerColor(
            resolveIndicatorTfColor(settings, 'sr', z.timeframeStr, 'res', srSlot),
            isTF2 ? themePalette.bearTF2Ink : themePalette.bearInk,
            effectiveDark
          );
          const zoneColor = z.isSupport ? supColor : resColor;
          const initColor = z.initialIsSupport ? supColor : resColor;

          const decayRatio = settings.srUseAlphaDecay
            ? Math.max(0, Math.min(1, Number(z.decayRatio) || 0))
            : 0;
          const decayMul = 1 - decayRatio * 0.85;

          const rawSrFontSize = resolveIndicatorTfFontSize(settings, 'sr', z.timeframeStr, srSlot);
          const srFontSize = getMtfFontSize(rawSrFontSize, z.timeframeStr);

          // Legacy Pivot Box style fallback
          if (!isMsnrMode) {
            const fillAlpha = Math.max(0, 0.115 * (1 - decayRatio));
            const edgeAlpha = Math.max(0, 0.78 * (1 - decayRatio));
            if (fillAlpha <= 0.005 && edgeAlpha <= 0.005) return;

            const srRect = snapFillRect(x1, yTop, x2 - x1, boxH, activeDpr);
            if (fillAlpha > 0.005) {
              ctx.fillStyle = hexToRgba(zoneColor, fillAlpha);
              ctx.fillRect(srRect.x, srRect.y, srRect.w, srRect.h);
            }

            if (settings.srShowPoiLabels && boxH >= 4) {
              const srLw = snapHairlineWidth(0.65, activeDpr);
              const crispMidY = snapStrokeCoord(midY, activeDpr, srLw.physicalPx);
              ctx.save();
              ctx.lineWidth = srLw.width;
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = hexToRgba(poiTextCol, Math.max(0.18, edgeAlpha * 0.48));
              ctx.beginPath();
              ctx.moveTo(snapTextCoord(x1, activeDpr), crispMidY);
              ctx.lineTo(snapTextCoord(x2, activeDpr), crispMidY);
              ctx.stroke();
              ctx.restore();
            }

            if (settings.srShowText !== false) {
              const visLeft = Math.max(0, x1);
              const visRight = Math.min(maxRenderX, x2);
              const visWidth = visRight - visLeft;
              if (visWidth >= 32) {
                ctx.save();
                ctx.font = `600 ${srFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
                const textAlpha = Math.max(0.28, edgeAlpha);
                const baseRole = z.isSupport ? 'SUP' : 'RES';
                const tfTag = !isSameChartTf(z.timeframeStr) && z.timeframeStr ? ` ${z.timeframeStr.toUpperCase()}` : '';
                const strikeTag = z.strikeCount > 0 ? ` · ${z.strikeCount}/3` : '';
                const rightLabel = z.combined ? `${baseRole} MTF${strikeTag}` : `${baseRole}${tfTag}${strikeTag}`;
                const rightTw = ctx.measureText(rightLabel).width;
                const insideBox = boxH >= srFontSize + 6;
                const labelCy = insideBox
                  ? midY
                  : (z.isSupport ? yBtm + srFontSize * 0.5 + 3 : yTop - srFontSize * 0.5 - 3);
                if (visWidth >= rightTw + 12) {
                  drawIctCleanLabel(ctx, rightLabel, visRight - 6, labelCy, 'right', zoneColor, activeDpr, textAlpha);
                } else {
                  drawIctCleanLabel(ctx, baseRole, (visLeft + visRight) / 2, labelCy, 'center', zoneColor, activeDpr, textAlpha);
                }
                ctx.restore();
              }
            }
            return;
          }

          // =================================================================
          // INSTITUTIONAL MALAYSIAN SNR (MSNR) RENDERER
          // =================================================================
          const isFresh = z.status !== 'tested' && z.status !== 'broken';
          const isTested = z.status === 'tested';

          const baseLw = Math.max(0.5, Math.min(4, Number(settings.srLineWidth) || 1.5));
          const snappedLw = snapLineWidth(
            isFresh ? baseLw : isTested ? Math.max(0.8, baseLw * 0.85) : Math.max(0.7, baseLw * 0.75),
            activeDpr
          );
          const crispLineY = snapStrokeCoord(rawLineY, activeDpr, snappedLw.physicalPx);

          const lineAlpha = (isFresh ? (isTF2 ? 0.78 : 0.90) : isTested ? (isTF2 ? 0.48 : 0.58) : 0.32) * decayMul;
          const fillAlpha = (isFresh ? (isTF2 ? 0.065 : 0.10) : isTested ? (isTF2 ? 0.035 : 0.052) : 0.022) * decayMul;

          // Resolve Flip split point if RBS/SBR occurred inside visible history
          let activeStartX = x1;
          let hasFlipSplit = false;
          if (z.flipTime && z.flipTime > z.startTime && z.flipTime <= lastCandle.time) {
            const rawFlipX = getX(z.flipTime);
            if (rawFlipX !== null && rawFlipX > x1 + 4 && rawFlipX < x2 - 4) {
              activeStartX = rawFlipX;
              hasFlipSplit = true;
            }
          }

          const drawX1 = Math.max(-2, x1);
          const drawActiveX1 = Math.max(-2, activeStartX);
          const drawX2 = Math.min(maxRenderX + 2, x2);

          // 1. Pre-Flip MSNR Storyline Baseline (e.g., A-Res before breaking into RBS, or V-Sup before breaking into SBR)
          if (hasFlipSplit && activeStartX > -2 && x1 < maxRenderX + 2) {
            const preX1 = Math.max(-2, x1);
            const preX2 = Math.min(maxRenderX + 2, activeStartX);
            if (preX2 > preX1) {
              ctx.save();
              ctx.lineWidth = snapHairlineWidth(0.85, activeDpr).width;
              ctx.strokeStyle = hexToRgba(initColor, 0.38 * decayMul);
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.moveTo(snapTextCoord(preX1, activeDpr), crispLineY);
              ctx.lineTo(snapTextCoord(preX2, activeDpr), crispLineY);
              ctx.stroke();
              ctx.restore();
            }
          }

          // 2. Subtle MSNR Wick-to-Body / BodySeam Zone Band
          if (settings.srZoneMode !== 'LineOnly' && drawX2 > drawActiveX1 && fillAlpha > 0.004) {
            const srRect = snapFillRect(drawActiveX1, yTop, drawX2 - drawActiveX1, boxH, activeDpr);
            ctx.fillStyle = hexToRgba(zoneColor, fillAlpha);
            ctx.fillRect(srRect.x, srRect.y, srRect.w, srRect.h);

            // Delicate hairline on outer wick edge of Fresh BodyToWick zones
            if (isFresh && settings.srZoneMode !== 'BodySeam' && boxH >= 4) {
              const outerEdgeY = z.isSupport ? yBtm : yTop;
              const edgeLw = snapHairlineWidth(0.65, activeDpr);
              const crispEdgeY = snapStrokeCoord(outerEdgeY, activeDpr, edgeLw.physicalPx);
              ctx.save();
              ctx.lineWidth = edgeLw.width;
              ctx.strokeStyle = hexToRgba(zoneColor, 0.24 * decayMul);
              ctx.setLineDash([2, 3]);
              ctx.beginPath();
              ctx.moveTo(snapTextCoord(drawActiveX1, activeDpr), crispEdgeY);
              ctx.lineTo(snapTextCoord(drawX2, activeDpr), crispEdgeY);
              ctx.stroke();
              ctx.restore();
            }
          }

          // 3. Optional POI Midline inside Zone
          if (settings.srShowPoiLabels && settings.srZoneMode !== 'LineOnly' && boxH >= 8 && drawX2 > drawActiveX1) {
            const srLw = snapHairlineWidth(0.6, activeDpr);
            const crispMidY = snapStrokeCoord(midY, activeDpr, srLw.physicalPx);
            ctx.save();
            ctx.lineWidth = srLw.width;
            ctx.setLineDash([2, 3]);
            ctx.strokeStyle = hexToRgba(poiTextCol, 0.42 * decayMul);
            ctx.beginPath();
            ctx.moveTo(snapTextCoord(drawActiveX1, activeDpr), crispMidY);
            ctx.lineTo(snapTextCoord(drawX2, activeDpr), crispMidY);
            ctx.stroke();
            ctx.restore();
          }

          // 4. Crisp MSNR Horizontal Open-Close Key Line
          ctx.save();
          if (drawX2 > drawActiveX1) {
            ctx.lineWidth = snappedLw.width;
            ctx.strokeStyle = hexToRgba(zoneColor, lineAlpha);

            const cfgStyle = settings.srLineStyle || 'SOLID';
            if (isBroken) {
              ctx.setLineDash([2, 3]);
            } else if (cfgStyle === 'DOTTED') {
              ctx.setLineDash([2, 3]);
            } else if (cfgStyle === 'DASHED' || isTested) {
              ctx.setLineDash([5, 4]);
            } else {
              ctx.setLineDash([]);
            }

            ctx.beginPath();
            ctx.moveTo(snapTextCoord(drawActiveX1, activeDpr), crispLineY);
            ctx.lineTo(snapTextCoord(drawX2, activeDpr), crispLineY);
            ctx.stroke();
          }

          // 5. Origin Seam Tick + Dot at x1, Flip Diamond at xFlip, and Break '×' at x2
          ctx.setLineDash([]);
          if (x1 >= -6 && x1 <= maxRenderX + 6) {
            const seamX = snapTextCoord(x1, activeDpr);
            ctx.strokeStyle = hexToRgba(hasFlipSplit ? initColor : zoneColor, Math.min(1, lineAlpha));
            ctx.lineWidth = snapHairlineWidth(1.0, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(seamX, crispLineY - 3);
            ctx.lineTo(seamX, crispLineY + 3);
            ctx.stroke();

            ctx.fillStyle = hexToRgba(hasFlipSplit ? initColor : zoneColor, Math.min(1, lineAlpha + 0.08));
            ctx.beginPath();
            ctx.arc(seamX, crispLineY, isFresh && !hasFlipSplit ? 2.1 : 1.5, 0, Math.PI * 2);
            ctx.fill();
          }

          if (hasFlipSplit && activeStartX >= -6 && activeStartX <= maxRenderX + 6) {
            const fx = snapTextCoord(activeStartX, activeDpr);
            const r = 2.6;
            ctx.fillStyle = hexToRgba(zoneColor, Math.min(1, lineAlpha + 0.08));
            ctx.beginPath();
            ctx.moveTo(fx, crispLineY - r);
            ctx.lineTo(fx + r, crispLineY);
            ctx.lineTo(fx, crispLineY + r);
            ctx.lineTo(fx - r, crispLineY);
            ctx.closePath();
            ctx.fill();
          }

          if (isBroken && x2 >= -6 && x2 <= maxRenderX + 6) {
            ctx.strokeStyle = hexToRgba(zoneColor, 0.65 * decayMul);
            ctx.lineWidth = snapHairlineWidth(0.9, activeDpr).width;
            const xr = 2.3;
            ctx.beginPath();
            ctx.moveTo(x2 - xr, crispLineY - xr);
            ctx.lineTo(x2 + xr, crispLineY + xr);
            ctx.moveTo(x2 - xr, crispLineY + xr);
            ctx.lineTo(x2 + xr, crispLineY - xr);
            ctx.stroke();
          }

          // 6. Clean Borderless MSNR Label with Anti-Overlap Placement
          if (settings.srShowText !== false) {
            const visLeft = Math.max(0, drawX1);
            const visRight = Math.min(maxRenderX, drawX2);
            const visWidth = visRight - visLeft;
            if (visWidth >= 28) {
              ctx.font = `600 ${srFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
              const kindStr =
                z.msnrKind === 'RBS'
                  ? 'RBS'
                  : z.msnrKind === 'SBR'
                    ? 'SBR'
                    : z.msnrKind === 'GAP'
                      ? (z.isSupport ? 'GAP V' : 'GAP A')
                      : (z.isSupport ? 'SUP V' : 'RES A');
              const tfTag = !isSameChartTf(z.timeframeStr) && z.timeframeStr ? ` ${z.timeframeStr.toUpperCase()}` : '';
              const statusTag =
                settings.srShowFreshStatus !== false
                  ? isFresh
                    ? ' · FRESH'
                    : isTested
                      ? ` · TESTED${(z.touchCount ?? 0) > 1 ? ` ${z.touchCount}x` : ''}`
                      : ' · BREAK'
                  : '';
              const fullLabel = z.combined ? `${kindStr} MTF${statusTag}` : `${kindStr}${tfTag}${statusTag}`;
              const shortLabel = `${kindStr}${tfTag}`;

              const fullTw = ctx.measureText(fullLabel).width;
              const shortTw = ctx.measureText(shortLabel).width;
              const chosenLabel = visWidth >= fullTw + 14 ? fullLabel : visWidth >= shortTw + 10 ? shortLabel : null;

              if (chosenLabel) {
                const chosenTw = chosenLabel === fullLabel ? fullTw : shortTw;
                const labelH = srFontSize + 2;
                const anchorX = visRight - 5;
                const leftBound = anchorX - chosenTw - 4;
                const rightBound = anchorX + 2;

                const prefAboveCy = crispLineY - labelH * 0.5 - 2.5;
                const prefBelowCy = crispLineY + labelH * 0.5 + 2.5;
                const candidates = z.isSupport
                  ? [
                      { cy: prefBelowCy, top: prefBelowCy - labelH * 0.5, btm: prefBelowCy + labelH * 0.5 },
                      { cy: prefAboveCy, top: prefAboveCy - labelH * 0.5, btm: prefAboveCy + labelH * 0.5 },
                    ]
                  : [
                      { cy: prefAboveCy, top: prefAboveCy - labelH * 0.5, btm: prefAboveCy + labelH * 0.5 },
                      { cy: prefBelowCy, top: prefBelowCy - labelH * 0.5, btm: prefBelowCy + labelH * 0.5 },
                    ];

                const pickedCandidates = candidates.filter(
                  (c) => c.top >= 4 && c.btm <= height - 4
                );

                if (pickedCandidates.length > 0) {
                  pendingSrLabels.push({
                    statusRank: isFresh ? 2 : isTested ? 1 : 0,
                    tfSlot: srSlot,
                    startTime: z.startTime,
                    font: `600 ${srFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`,
                    text: chosenLabel,
                    anchorX,
                    leftBound,
                    rightBound,
                    candidates: pickedCandidates,
                    zoneColor,
                    badgeAlpha: (isFresh ? 0.94 : isTested ? 0.72 : 0.48) * decayMul,
                  });
                }
              }
            }
          }

          ctx.restore();
        });

        if (pendingSrLabels.length > 0) {
          pendingSrLabels.sort((a, b) => {
            if (a.statusRank !== b.statusRank) return b.statusRank - a.statusRank;
            if (a.tfSlot !== b.tfSlot) return a.tfSlot - b.tfSlot;
            return b.startTime - a.startTime;
          });
          ctx.save();
          for (const lbl of pendingSrLabels) {
            const picked = lbl.candidates.find(
              (c) => !hasSrLabelOverlap(lbl.leftBound, lbl.rightBound, c.top, c.btm)
            );
            if (!picked) continue;
            placedSrLabels.push({
              left: lbl.leftBound,
              right: lbl.rightBound,
              top: picked.top,
              bottom: picked.btm,
            });
            ctx.font = lbl.font;
            drawIctCleanLabel(
              ctx,
              lbl.text,
              lbl.anchorX,
              picked.cy,
              'right',
              lbl.zoneColor,
              activeDpr,
              lbl.badgeAlpha
            );
          }
          ctx.restore();
        }
      }
    };

    const renderLayerOcl = () => {
      // 0.6 RENDER MSNR OCL (OPEN CLOSE LEVEL) DUO MTF — Minimalist ICT Line + Vertical Tick
      if (isOclActive && data.oclLevels && data.oclLevels.length > 0) {
        const sortedOcls = [...data.oclLevels].sort((a, b) => {
          if (a.tfSlot !== b.tfSlot) return b.tfSlot - a.tfSlot;
          const rank = (s: string) => (s === 'broken' ? 0 : s === 'used' ? 1 : 2);
          return rank(a.status) - rank(b.status);
        });

        const placedOclLabels: Array<{ left: number; right: number; top: number; bottom: number }> = [];
        const hasOclLabelOverlap = (left: number, right: number, top: number, bottom: number) =>
          placedOclLabels.some(
            (b) => !(right < b.left || left > b.right || bottom < b.top || top > b.bottom)
          );

        sortedOcls.forEach((ocl) => {
          if (ocl.startTime > lastCandle.time) return;

          const rawX1 = getX(ocl.startTime);
          const isBroken = ocl.status === 'broken' && Boolean(ocl.breakTime && ocl.breakTime > 0);
          const rawX2 = isBroken
            ? getX(ocl.breakTime!)
            : (barIndexPlus10X ?? getX(lastCandle.time + 10 * gran));
          const rawLineY = getY(ocl.linePrice);
          const rawYTop = getY(ocl.top);
          const rawYBot = getY(ocl.bottom);

          if (rawX1 === null || rawLineY === null || rawYTop === null || rawYBot === null) return;

          const x1 = rawX1;
          let x2 = rawX2 !== null ? rawX2 : maxRenderX;
          if (x2 <= x1) x2 = x1 + 10;
          if (x2 < 0 || x1 > maxRenderX) return;

          const isTF2 = ocl.tfSlot === 2;
          const isBull = ocl.type === 'bullish';
          const oclSlot: 1 | 2 = isTF2 ? 2 : 1;
          const col = resolveThemeLayerColor(
            resolveIndicatorTfColor(settings, 'ocl', ocl.timeframeStr, isBull ? 'bull' : 'bear', oclSlot),
            isTF2
              ? (isBull ? themePalette.bullTF2Ink : themePalette.bearTF2Ink)
              : (isBull ? themePalette.bullInk : themePalette.bearInk),
            effectiveDark
          );

          const isFresh = ocl.status === 'fresh';
          const isUsed = ocl.status === 'used';

          // 1. Optional flat subtle seam band
          const yTop = Math.min(rawYTop, rawYBot);
          const yBtm = Math.max(rawYTop, rawYBot);
          const boxH = Math.max(2, yBtm - yTop);
          if (settings.oclZoneMode !== 'LineOnly') {
            const fillAlpha = isFresh
              ? (isTF2 ? 0.07 : 0.1)
              : isUsed
                ? (isTF2 ? 0.04 : 0.06)
                : 0.025;
            const oclRect = snapFillRect(x1, yTop, x2 - x1, boxH, activeDpr);
            ctx.fillStyle = hexToRgba(col, fillAlpha);
            ctx.fillRect(oclRect.x, oclRect.y, oclRect.w, oclRect.h);
          }

          // 2. Crisp OCL Open-Close Seam Horizontal Line
          const baseLw = Math.max(0.5, Math.min(4, Number(settings.oclLineWidth) || 1));
          const snappedLw = snapLineWidth(isFresh ? baseLw : Math.max(0.75, baseLw * 0.85), activeDpr);
          const crispY = snapStrokeCoord(rawLineY, activeDpr, snappedLw.physicalPx);
          const drawX1 = Math.max(-2, x1);
          const drawX2 = Math.min(maxRenderX + 2, x2);

          const lineAlpha = isFresh ? 0.88 : isUsed ? 0.62 : 0.35;
          ctx.save();
          ctx.lineWidth = snappedLw.width;
          ctx.strokeStyle = hexToRgba(col, lineAlpha);

          const cfgStyle = settings.oclLineStyle || 'SOLID';
          if (isBroken) {
            ctx.setLineDash([2, 3]);
          } else if (cfgStyle === 'DOTTED') {
            ctx.setLineDash([2, 3]);
          } else if (cfgStyle === 'DASHED' || isUsed) {
            ctx.setLineDash([5, 4]);
          } else {
            ctx.setLineDash([]);
          }

          ctx.beginPath();
          ctx.moveTo(snapTextCoord(drawX1, activeDpr), crispY);
          ctx.lineTo(snapTextCoord(drawX2, activeDpr), crispY);
          ctx.stroke();

          // 3. Minimalist vertical origin tick + Open-Close seam dot at x1 + subtle '×' tick on break
          ctx.setLineDash([]);
          if (x1 >= -6 && x1 <= maxRenderX + 6) {
            const seamX = snapTextCoord(x1, activeDpr);
            ctx.beginPath();
            ctx.moveTo(seamX, crispY - 3);
            ctx.lineTo(seamX, crispY + 3);
            ctx.stroke();

            ctx.fillStyle = hexToRgba(col, Math.min(1, lineAlpha + 0.08));
            ctx.beginPath();
            ctx.arc(seamX, crispY, isFresh ? 2.1 : 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
          if (isBroken && x2 >= -6 && x2 <= maxRenderX + 6) {
            ctx.save();
            ctx.strokeStyle = hexToRgba(col, 0.65);
            ctx.lineWidth = snapHairlineWidth(0.9, activeDpr).width;
            const xr = 2.2;
            ctx.beginPath();
            ctx.moveTo(x2 - xr, crispY - xr);
            ctx.lineTo(x2 + xr, crispY + xr);
            ctx.moveTo(x2 - xr, crispY + xr);
            ctx.lineTo(x2 + xr, crispY - xr);
            ctx.stroke();
            ctx.restore();
          }

          // 4. Clean borderless OCL label
          if (settings.oclShowText !== false) {
            const visLeft = Math.max(0, x1);
            const visRight = Math.min(maxRenderX, x2);
            const visWidth = visRight - visLeft;
            if (visWidth >= 28) {
              const rawFontSize = resolveIndicatorTfFontSize(
                settings,
                'ocl',
                ocl.timeframeStr,
                isTF2 ? 2 : 1
              );
              const fontSize = getMtfFontSize(rawFontSize, ocl.timeframeStr);
              ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

              const tfTag = !isSameChartTf(ocl.timeframeStr) && ocl.timeframeStr ? ` ${ocl.timeframeStr.toUpperCase()}` : '';
              const statusTag =
                settings.oclShowFreshStatus !== false
                  ? isFresh
                    ? ' · FRESH'
                    : isUsed
                      ? ` · USED${ocl.touchCount > 1 ? ` ${ocl.touchCount}x` : ''}`
                      : ' · BREAK'
                  : '';
              const fullLabel = ocl.combined
                ? `OCL MTF${statusTag}`
                : `OCL${tfTag}${statusTag}`;
              const shortLabel = `OCL${tfTag}`;

              const fullTw = ctx.measureText(fullLabel).width;
              const shortTw = ctx.measureText(shortLabel).width;
              const chosenLabel = visWidth >= fullTw + 14 ? fullLabel : visWidth >= shortTw + 10 ? shortLabel : null;

              if (chosenLabel) {
                const chosenTw = chosenLabel === fullLabel ? fullTw : shortTw;
                const labelH = fontSize + 2;
                const anchorX = visRight - 4;
                const leftBound = anchorX - chosenTw - 4;
                const rightBound = anchorX + 2;

                const prefBelowCy = crispY + labelH * 0.5 + 2.5;
                const prefAboveCy = crispY - labelH * 0.5 - 2.5;
                const candidates = isBull
                  ? [
                      { cy: prefBelowCy, top: prefBelowCy - labelH * 0.5, btm: prefBelowCy + labelH * 0.5 },
                      { cy: prefAboveCy, top: prefAboveCy - labelH * 0.5, btm: prefAboveCy + labelH * 0.5 },
                    ]
                  : [
                      { cy: prefAboveCy, top: prefAboveCy - labelH * 0.5, btm: prefAboveCy + labelH * 0.5 },
                      { cy: prefBelowCy, top: prefBelowCy - labelH * 0.5, btm: prefBelowCy + labelH * 0.5 },
                    ];

                const picked = candidates.find(
                  (c) => c.top >= 4 && c.btm <= height - 4 && !hasOclLabelOverlap(leftBound, rightBound, c.top, c.btm)
                );

                if (picked) {
                  placedOclLabels.push({
                    left: leftBound,
                    right: rightBound,
                    top: picked.top,
                    bottom: picked.btm,
                  });
                  const badgeAlpha = isFresh ? 0.92 : isUsed ? 0.72 : 0.48;
                  drawIctCleanLabel(ctx, chosenLabel, anchorX, picked.cy, 'right', col, activeDpr, badgeAlpha);
                }
              }
            }
          }

          ctx.restore();
        });
      }
    };

    const renderLayerDailyBias = () => {
      // 0.7 RENDER DAILY BIAS (ICT PDH/PDL & MSNR OPEN-CLOSE / OCL — DUO MTF)
      if (isDailyBiasActive && data.dailyBiases && data.dailyBiases.length > 0) {
        const sortedBiases = [...data.dailyBiases].sort((a, b) => {
          if (a.tfSlot !== b.tfSlot) return b.tfSlot - a.tfSlot;
          return a.periodStartTime - b.periodStartTime;
        });

        const placedBiasLabels: Array<{ left: number; right: number; top: number; bottom: number }> = [];
        const hasBiasLabelOverlap = (left: number, right: number, top: number, bottom: number) =>
          placedBiasLabels.some(
            (b) => !(right < b.left || left > b.right || bottom < b.top || top > b.bottom)
          );

        const cfgLineStyle = settings.dailyBiasLineStyle || 'DASHED';
        const baseLw = Math.max(0.5, Math.min(4, Number(settings.dailyBiasLineWidth) || 1));
        const applyBiasDash = (overrideStyle?: 'SOLID' | 'DASHED' | 'DOTTED') => {
          const st = overrideStyle || cfgLineStyle;
          if (st === 'DOTTED') ctx.setLineDash([2, 3]);
          else if (st === 'DASHED') ctx.setLineDash([5, 4]);
          else ctx.setLineDash([]);
        };

        const currentDashboardItems: typeof sortedBiases = [];
        let estBarSpacing = 8;
        if (candles && candles.length >= 2) {
          const lastIdx = candles.length - 1;
          const c1 = timeScale.logicalToCoordinate(lastIdx as any) ??
            timeScale.timeToCoordinate(candles[lastIdx].time as UTCTimestamp);
          const c0 = timeScale.logicalToCoordinate((lastIdx - 1) as any) ??
            timeScale.timeToCoordinate(candles[lastIdx - 1].time as UTCTimestamp);
          if (c1 !== null && c0 !== null && typeof c1 === 'number' && typeof c0 === 'number') {
            estBarSpacing = Math.max(1, Math.abs(c1 - c0));
          }
        }
        const halfBar = Math.min(18, Math.max(1.5, estBarSpacing * 0.48));

        sortedBiases.forEach((item) => {
          if (item.periodStartTime > lastCandle.time) return;
          if (item.isCurrent) currentDashboardItems.push(item);

          const rawX1 = getX(item.periodStartTime);
          const rawX2 = item.isCurrent
            ? (barIndexPlus10X ?? getX(lastCandle.time + 10 * gran))
            : getX(item.periodEndTime);

          if (rawX1 === null && rawX2 === null && (!item.amdBoxes || item.amdBoxes.length === 0)) return;
          const x1 = rawX1 !== null
            ? rawX1
            : (item.periodStartTime <= firstCandle.time ? -20 : maxRenderX + 20);
          let x2 = rawX2 !== null
            ? rawX2
            : (item.periodEndTime < firstCandle.time ? -20 : maxRenderX + 20);
          if (x2 <= x1) x2 = x1 + 14;

          const eqStartTime =
            Number.isFinite(item.prevHighTime) && Number.isFinite(item.prevLowTime)
              ? Math.min(item.prevHighTime, item.prevLowTime)
              : item.periodStartTime;

          // Levels like PDH/PDL, EQ, and HTF OCL anchor to candles BEFORE periodStartTime,
          // so only skip the item when ALL of its potential level spans lie outside [0, maxRenderX].
          let minAnchorX = x1;
          const considerAnchorTime = (t?: number) => {
            if (t === undefined || !Number.isFinite(t)) return;
            const ax = getX(t);
            if (ax !== null && ax < minAnchorX) minAnchorX = ax;
            else if (ax === null && t < item.periodStartTime) minAnchorX = Math.min(minAnchorX, -20);
          };
          if (settings.dailyBiasShowPdhl !== false) {
            considerAnchorTime(item.prevHighTime);
            considerAnchorTime(item.prevLowTime);
          }
          if (settings.dailyBiasShowMid !== false) {
            considerAnchorTime(eqStartTime);
          }
          if (settings.dailyBiasShowOcl !== false && item.oclLevel !== undefined && item.oclType) {
            considerAnchorTime(item.oclStartTime);
          }
          if (settings.dailyBiasShowAmdBoxes !== false && item.amdBoxes && item.amdBoxes.length > 0) {
            for (const bx of item.amdBoxes) {
              considerAnchorTime(bx.startTime);
            }
          }

          if (x2 < 0 || minAnchorX > maxRenderX) return;

          const isTF2 = item.tfSlot === 2;
          const isBull = item.bias === 'bullish';
          const isBear = item.bias === 'bearish';
          const dbSlot: 1 | 2 = isTF2 ? 2 : 1;

          const bullCol = resolveThemeLayerColor(
            resolveIndicatorTfColor(settings, 'daily_bias', item.timeframeStr, 'bull', dbSlot),
            isTF2 ? themePalette.bullTF2Ink : themePalette.bullInk,
            effectiveDark
          );
          const bearCol = resolveThemeLayerColor(
            resolveIndicatorTfColor(settings, 'daily_bias', item.timeframeStr, 'bear', dbSlot),
            isTF2 ? themePalette.bearTF2Ink : themePalette.bearInk,
            effectiveDark
          );
          const neutralCol = resolveThemeLayerColor(
            settings.dailyBiasNeutralColor,
            themePalette.neutralInk,
            effectiveDark
          );
          const biasColor = isBull ? bullCol : isBear ? bearCol : neutralCol;

          const rawFont = resolveIndicatorTfFontSize(settings, 'daily_bias', item.timeframeStr, dbSlot);
          const fontSize = getMtfFontSize(rawFont, item.timeframeStr);

          const isWeekly = item.tfSeconds >= 604800;
          const isDaily = item.tfSeconds >= 86400 && !isWeekly;
          const pPrefix = isWeekly ? 'PW' : isDaily ? 'PD' : `${item.timeframeStr.toUpperCase()}.`;
          const curPrefix = isWeekly ? 'W.' : isDaily ? 'D.' : `${item.timeframeStr.toUpperCase()}.`;

          const drawX1 = Math.max(-2, x1);
          const drawX2 = Math.min(maxRenderX + 2, x2);
          const visLeft = Math.max(0, x1);
          const visRight = Math.min(maxRenderX, x2);
          const visWidth = visRight - visLeft;
          const lineAlpha = item.isCurrent ? (isTF2 ? 0.68 : 0.85) : (isTF2 ? 0.34 : 0.45);

          // Pre-compute future HTF mini candle horizontal footprint so level labels never overlap it
          let candleLeftX: number | null = null;
          const candleW = 8;
          if (item.isCurrent && settings.dailyBiasShowCandleBox !== false && !isTF2) {
            const lastX = getX(lastCandle.time);
            if (lastX !== null && Number.isFinite(lastX)) {
              const candidateX = Math.min(maxRenderX - candleW - 10, lastX + 20);
              if (candidateX > lastX + 6 && candidateX + candleW < maxRenderX - 4) {
                candleLeftX = candidateX;
              }
            }
          }

          const drawBiasLevel = (
            price: number | undefined,
            label: string,
            color: string,
            styleOverride?: 'SOLID' | 'DASHED' | 'DOTTED',
            alphaMul: number = 1,
            preferAbove: boolean = true,
            startTimeOverride?: number
          ) => {
            if (price === undefined || !Number.isFinite(price)) return;
            const rawY = getY(price);
            if (rawY === null || !Number.isFinite(rawY) || rawY < -16 || rawY > height + 16) return;

            let startCoord = x1;
            if (startTimeOverride !== undefined) {
              const overrideX = getX(startTimeOverride);
              startCoord = overrideX !== null
                ? overrideX
                : (startTimeOverride <= firstCandle.time
                  ? -20
                  : startTimeOverride > lastCandle.time
                    ? maxRenderX + 20
                    : x1);
            }
            const levelX1 = Math.min(startCoord, x2 - 8);
            const levelDrawX1 = Math.max(-2, levelX1);
            const levelVisLeft = Math.max(0, levelX1);
            const levelVisWidth = visRight - levelVisLeft;
            if (levelDrawX1 > maxRenderX || visRight < 0) return;

            const snappedLw = snapLineWidth(item.isCurrent ? baseLw : Math.max(0.7, baseLw * 0.85), activeDpr);
            const crispY = snapStrokeCoord(rawY, activeDpr, snappedLw.physicalPx);

            ctx.save();
            ctx.lineWidth = snappedLw.width;
            ctx.strokeStyle = hexToRgba(color, Math.min(0.95, lineAlpha * alphaMul));
            applyBiasDash(styleOverride);
            ctx.beginPath();
            ctx.moveTo(snapTextCoord(levelDrawX1, activeDpr), crispY);
            ctx.lineTo(snapTextCoord(drawX2, activeDpr), crispY);
            ctx.stroke();

            // Minimalist origin tick right on the swing/seam candle
            ctx.setLineDash([]);
            if (levelX1 >= -6 && levelX1 <= maxRenderX + 6) {
              const sx1 = snapTextCoord(levelX1, activeDpr);
              ctx.beginPath();
              ctx.moveTo(sx1, crispY - 2.5);
              ctx.lineTo(sx1, crispY + 2.5);
              ctx.stroke();
            }

            if (settings.dailyBiasShowLabels !== false && levelVisWidth >= 32) {
              ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
              const tw = ctx.measureText(label).width;
              const anchorX = candleLeftX !== null
                ? Math.min(visRight - 4, candleLeftX - 6)
                : visRight - 4;
              const availLabelW = anchorX - levelVisLeft;
              if (availLabelW >= tw + 6) {
                const labelH = fontSize + 2;
                const leftBound = anchorX - tw - 4;
                const rightBound = anchorX + 2;
                const aboveCy = crispY - labelH * 0.5 - 2;
                const belowCy = crispY + labelH * 0.5 + 2;
                const cands = preferAbove
                  ? [
                      { cy: aboveCy, top: aboveCy - labelH * 0.5, btm: aboveCy + labelH * 0.5 },
                      { cy: belowCy, top: belowCy - labelH * 0.5, btm: belowCy + labelH * 0.5 },
                    ]
                  : [
                      { cy: belowCy, top: belowCy - labelH * 0.5, btm: belowCy + labelH * 0.5 },
                      { cy: aboveCy, top: aboveCy - labelH * 0.5, btm: aboveCy + labelH * 0.5 },
                    ];

                const picked = cands.find(
                  (c) => c.top >= 4 && c.btm <= height - 4 && !hasBiasLabelOverlap(leftBound, rightBound, c.top, c.btm)
                );
                if (picked) {
                  placedBiasLabels.push({
                    left: leftBound,
                    right: rightBound,
                    top: picked.top,
                    bottom: picked.btm,
                  });
                  drawIctCleanLabel(
                    ctx,
                    label,
                    anchorX,
                    picked.cy,
                    'right',
                    color,
                    activeDpr,
                    Math.min(0.95, (item.isCurrent ? 0.9 : 0.62) * alphaMul)
                  );
                }
              }
            }

            ctx.restore();
          };

          // 0. Institutional ICT/SMC Accumulation, Manipulation & Distribution (AMD / CRT) Boxes (borderless translucent fills behind lines)
          if (
            settings.dailyBiasShowAmdBoxes !== false &&
            item.amdBoxes &&
            item.amdBoxes.length > 0
          ) {
            const accCol = resolveThemeLayerColor(
              settings.dailyBiasAccColor,
              themePalette.amdAccInk,
              effectiveDark
            );
            const manipCol = resolveThemeLayerColor(
              settings.dailyBiasManipColor,
              themePalette.amdManipInk,
              effectiveDark
            );
            const baseAmdOpacity = Math.max(
              0.05,
              Math.min(0.36, Number(settings.dailyBiasAmdBoxOpacity ?? 0.12))
            );
            const slotAlphaMul = (item.isCurrent ? 1 : 0.72) * (isTF2 ? 0.68 : 1);
            const amdLabelSize = Math.max(7.5, Math.min(10.5, fontSize - 0.25));

            for (const amdBox of item.amdBoxes) {
              if (amdBox.startTime > lastCandle.time) continue;
              if (amdBox.endTime < firstCandle.time) continue;

              const rawBx1 = getX(amdBox.startTime);
              const rawBx2 = getX(Math.min(amdBox.endTime, lastCandle.time));
              const rawByHigh = getY(amdBox.high);
              const rawByLow = getY(amdBox.low);
              if (rawByHigh === null || rawByLow === null) continue;

              const bx1 =
                (rawBx1 !== null
                  ? rawBx1
                  : amdBox.startTime <= firstCandle.time
                    ? -20
                    : maxRenderX + 20) - halfBar;
              let bx2 =
                (rawBx2 !== null
                  ? rawBx2
                  : amdBox.endTime >= lastCandle.time
                    ? maxRenderX + 20
                    : -20) + halfBar;
              if (bx2 <= bx1 + 4) bx2 = bx1 + 4;
              if (bx2 < 0 || bx1 > maxRenderX) continue;

              const drawBx1 = Math.max(-2, bx1);
              const drawBx2 = Math.min(maxRenderX, bx2);
              const drawBxW = drawBx2 - drawBx1;
              if (drawBxW < 3) continue;

              const yBoxTop = Math.min(rawByHigh, rawByLow) - 2;
              const yBoxBtm = Math.max(rawByHigh, rawByLow) + 2;
              if (yBoxBtm < 0 || yBoxTop > height) continue;

              const phaseCol =
                amdBox.phase === 'accumulation'
                  ? accCol
                  : amdBox.phase === 'manipulation'
                    ? manipCol
                    : amdBox.direction === 'bullish'
                      ? bullCol
                      : amdBox.direction === 'bearish'
                        ? bearCol
                        : neutralCol;

              const phaseFillFactor =
                amdBox.phase === 'distribution' ? 1.08 : amdBox.phase === 'manipulation' ? 1.04 : 0.94;
              const fillAlpha = Math.min(0.36, baseAmdOpacity * slotAlphaMul * phaseFillFactor);
              const crispAmdRect = snapFillRect(
                drawBx1,
                yBoxTop,
                drawBxW,
                Math.max(4, yBoxBtm - yBoxTop),
                activeDpr
              );

              ctx.save();
              ctx.fillStyle = hexToRgba(phaseCol, fillAlpha);
              ctx.fillRect(crispAmdRect.x, crispAmdRect.y, crispAmdRect.w, crispAmdRect.h);

              // Clean phase title anchored neatly inside top or bottom without colliding with levels
              if (
                settings.dailyBiasShowAmdLabels !== false &&
                settings.dailyBiasShowLabels !== false &&
                drawBxW >= 26
              ) {
                ctx.font = `700 ${amdLabelSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
                const fullText = amdBox.label;
                const shortText = amdBox.shortLabel;
                const fullW = ctx.measureText(fullText).width;
                const shortW = ctx.measureText(shortText).width;
                const chosenLabel =
                  drawBxW >= fullW + 10
                    ? fullText
                    : drawBxW >= shortW + 6
                      ? shortText
                      : null;

                if (chosenLabel) {
                  const chosenW = chosenLabel === fullText ? fullW : shortW;
                  const visCenterX = (Math.max(0, bx1) + Math.min(maxRenderX, bx2)) * 0.5;
                  const lblH = amdLabelSize + 3;
                  const lB = visCenterX - chosenW * 0.5 - 3;
                  const rB = visCenterX + chosenW * 0.5 + 3;

                  // Accumulation prefers bottom/top depending on height; Manipulation & Distribution prefer top-center
                  const insideTopCy = Math.max(lblH * 0.5 + 4, crispAmdRect.y + lblH * 0.5 + 3);
                  const outsideTopCy = crispAmdRect.y - lblH * 0.5 - 2;
                  const insideBotCy = Math.min(height - lblH * 0.5 - 4, crispAmdRect.y + crispAmdRect.h - lblH * 0.5 - 3);
                  const outsideBotCy = crispAmdRect.y + crispAmdRect.h + lblH * 0.5 + 2;

                  const yCandidates =
                    amdBox.phase === 'accumulation'
                      ? [insideBotCy, insideTopCy, outsideBotCy, outsideTopCy]
                      : amdBox.phase === 'manipulation' && amdBox.direction === 'bullish'
                        ? [insideBotCy, outsideBotCy, insideTopCy, outsideTopCy]
                        : [insideTopCy, outsideTopCy, insideBotCy, outsideBotCy];

                  const pickedY = yCandidates.find((cy) => {
                    const tB = cy - lblH * 0.5;
                    const bB = cy + lblH * 0.5;
                    return (
                      tB >= 4 &&
                      bB <= height - 4 &&
                      lB >= 2 &&
                      rB <= maxRenderX - 2 &&
                      !hasBiasLabelOverlap(lB, rB, tB, bB)
                    );
                  });

                  if (pickedY !== undefined) {
                    placedBiasLabels.push({
                      left: lB,
                      right: rB,
                      top: pickedY - lblH * 0.5,
                      bottom: pickedY + lblH * 0.5,
                    });
                    drawIctCleanLabel(
                      ctx,
                      chosenLabel,
                      visCenterX,
                      pickedY,
                      'center',
                      phaseCol,
                      activeDpr,
                      item.isCurrent ? 0.92 : 0.68
                    );
                  }
                }
              }

              ctx.restore();
            }
          }

          // 1. Previous Period High / Low (PDH / PDL or PWH / PWL) anchored directly to exact swing candles
          if (settings.dailyBiasShowPdhl !== false) {
            drawBiasLevel(
              item.prevHigh,
              isDaily || isWeekly ? `${pPrefix}H` : `${pPrefix}HIGH`,
              bearCol,
              undefined,
              0.92,
              true,
              item.prevHighTime
            );
            drawBiasLevel(
              item.prevLow,
              isDaily || isWeekly ? `${pPrefix}L` : `${pPrefix}LOW`,
              bullCol,
              undefined,
              0.92,
              false,
              item.prevLowTime
            );
          }

          // 2. Current Period Open (Daily / Weekly Open) anchored to period open bar
          if (settings.dailyBiasShowOpen !== false) {
            drawBiasLevel(
              item.currentOpen,
              `${curPrefix}OPEN`,
              biasColor,
              'SOLID',
              1,
              !isBull
            );
          }

          // 3. Previous Period 50% Equilibrium
          if (settings.dailyBiasShowMid !== false) {
            drawBiasLevel(
              item.prevMid,
              `${curPrefix}EQ`,
              neutralCol,
              'DOTTED',
              0.86,
              true,
              eqStartTime
            );
          }

          // 4. HTF MSNR OCL Seam Level anchored directly to OCL candle seam
          if (settings.dailyBiasShowOcl !== false && item.oclLevel !== undefined && item.oclType) {
            const oclCol = item.oclType === 'bullish' ? bullCol : bearCol;
            drawBiasLevel(
              item.oclLevel,
              `${curPrefix}OCL`,
              oclCol,
              'SOLID',
              0.85,
              item.oclType === 'bearish',
              item.oclStartTime
            );
          }

          // 5. Historical / Period Directional Tag (▲ / ▼)
          if (!item.isCurrent && settings.dailyBiasShowLabels !== false && visWidth >= 42) {
            const yTopRef = getY(item.prevHigh);
            const yBotRef = getY(item.prevLow);
            const anchorY = isBull
              ? (yBotRef !== null ? Math.min(height - 14, yBotRef + fontSize + 10) : null)
              : (yTopRef !== null ? Math.max(14, yTopRef - fontSize - 10) : null);
            if (anchorY !== null && Number.isFinite(anchorY)) {
              const dirTag = isBull ? '▲ BULL' : isBear ? '▼ BEAR' : '• NEUT';
              ctx.save();
              ctx.font = `700 ${Math.max(7.5, fontSize - 0.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
              const dTw = ctx.measureText(dirTag).width;
              const cx = (visLeft + visRight) * 0.5;
              const lBound = cx - dTw * 0.5 - 4;
              const rBound = cx + dTw * 0.5 + 4;
              const tBound = anchorY - fontSize * 0.5 - 2;
              const bBound = anchorY + fontSize * 0.5 + 2;
              if (!hasBiasLabelOverlap(lBound, rBound, tBound, bBound)) {
                placedBiasLabels.push({ left: lBound, right: rBound, top: tBound, bottom: bBound });
                drawIctCleanLabel(ctx, dirTag, cx, anchorY, 'center', biasColor, activeDpr, 0.72);
              }
              ctx.restore();
            }
          }

          // 6. Current HTF Bias Candle Preview in Future Margin (authentic solid candlestick, zero center line)
          if (candleLeftX !== null) {
            const yOpen = getY(item.currentOpen);
            const yClose = getY(item.currentClose);
            const yHigh = getY(item.currentHigh);
            const yLow = getY(item.currentLow);
            if (yOpen !== null && yClose !== null && yHigh !== null && yLow !== null) {
              const isLiveBull = item.currentClose >= item.currentOpen;
              const bodyCol = isLiveBull
                ? (chartSettingsFromOpts?.bullishBodyColor || bullCol)
                : (chartSettingsFromOpts?.bearishBodyColor || bearCol);
              const wickCol = isLiveBull
                ? (chartSettingsFromOpts?.bullishWickColor || bodyCol)
                : (chartSettingsFromOpts?.bearishWickColor || bodyCol);

              const bodyTopRaw = Math.min(yOpen, yClose);
              const bodyBotRaw = Math.max(yOpen, yClose);
              const bodyHRaw = Math.max(2, bodyBotRaw - bodyTopRaw);
              const candleRect = snapFillRect(candleLeftX, bodyTopRaw, candleW, bodyHRaw, activeDpr);
              const rectBot = candleRect.y + candleRect.h;

              const wickLw = snapLineWidth(1.25, activeDpr);
              const wickX = snapStrokeCoord(candleRect.x + candleRect.w * 0.5, activeDpr, wickLw.physicalPx);
              const topWickY = Math.min(yHigh, yLow);
              const botWickY = Math.max(yHigh, yLow);

              ctx.save();
              // Separate upper & lower wicks strictly outside candle body (no line through body)
              ctx.strokeStyle = wickCol;
              ctx.lineWidth = wickLw.width;
              if (topWickY < candleRect.y - 0.5) {
                ctx.beginPath();
                ctx.moveTo(wickX, topWickY);
                ctx.lineTo(wickX, candleRect.y);
                ctx.stroke();
              }
              if (botWickY > rectBot + 0.5) {
                ctx.beginPath();
                ctx.moveTo(wickX, rectBot);
                ctx.lineTo(wickX, botWickY);
                ctx.stroke();
              }

              // Solid opaque candlestick body matching chart candles
              ctx.fillStyle = bodyCol;
              ctx.fillRect(candleRect.x, candleRect.y, candleRect.w, candleRect.h);
              ctx.restore();
            }
          }
        });

        // 7. Concise, Borderless Daily Bias Status Label in Top-Right Margin (never overlaps Buy/Sell bar, price HUD, or PDH/PDL)
        if (settings.dailyBiasShowDashboard !== false && currentDashboardItems.length > 0 && maxRenderX >= 170) {
          const orderedCards = [...currentDashboardItems].sort((a, b) => a.tfSlot - b.tfSlot);
          const preparedCards = orderedCards.map((item) => {
            const isTF2 = item.tfSlot === 2;
            const isBull = item.bias === 'bullish';
            const isBear = item.bias === 'bearish';
            const dbDashSlot: 1 | 2 = isTF2 ? 2 : 1;
            const bullCol = resolveThemeLayerColor(
              resolveIndicatorTfColor(settings, 'daily_bias', item.timeframeStr, 'bull', dbDashSlot),
              isTF2 ? themePalette.bullTF2Ink : themePalette.bullInk,
              effectiveDark
            );
            const bearCol = resolveThemeLayerColor(
              resolveIndicatorTfColor(settings, 'daily_bias', item.timeframeStr, 'bear', dbDashSlot),
              isTF2 ? themePalette.bearTF2Ink : themePalette.bearInk,
              effectiveDark
            );
            const neutralCol = resolveThemeLayerColor(
              settings.dailyBiasNeutralColor,
              themePalette.neutralInk,
              effectiveDark
            );
            const cardCol = isBull ? bullCol : isBear ? bearCol : neutralCol;

            const tfTag =
              item.tfSeconds >= 604800
                ? 'W1'
                : item.tfSeconds >= 86400
                  ? 'D1'
                  : item.timeframeStr.toUpperCase();
            const arrow = isBull ? '▲' : isBear ? '▼' : '◆';
            const shortDir = isBull ? 'BULL' : isBear ? 'BEAR' : 'NEUT';
            const fullDir = isBull ? 'BULLISH' : isBear ? 'BEARISH' : 'NETRAL';
            const shortReason = item.reason.replace(/\s*\+\s*OCL$/i, '');
            const phaseTag =
              item.amdPhase === 'accumulation'
                ? 'ACCUM'
                : item.amdPhase === 'manipulation'
                  ? 'MANIP'
                  : item.amdPhase === 'distribution'
                    ? 'DIST'
                    : '';

            const dashFont = Math.max(
              8,
              Math.min(10.5, resolveIndicatorTfFontSize(settings, 'daily_bias', item.timeframeStr, dbDashSlot))
            );
            const tier1 = phaseTag
              ? `${arrow} ${tfTag} ${shortDir} · ${phaseTag} · ${shortReason}`
              : `${arrow} ${tfTag} ${shortDir} · ${shortReason}`;
            const tier2 = phaseTag
              ? `${arrow} ${tfTag} ${shortDir} · ${phaseTag}`
              : `${arrow} ${tfTag} ${fullDir}`;
            const tier3 = `${arrow} ${tfTag} ${shortDir}`;

            return { cardCol, dashFont, tier1, tier2, tier3 };
          });

          let estMaxW = 0;
          ctx.save();
          for (const card of preparedCards) {
            ctx.font = `700 ${card.dashFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
            estMaxW = Math.max(estMaxW, ctx.measureText(card.tier1).width);
          }
          ctx.restore();

          const { startY, minSafeX: resolvedMinSafeX } = resolveTopRightSummaryOrigin(estMaxW);
          let curTopY = startY;
          for (const card of preparedCards) {
            ctx.save();
            ctx.font = `700 ${card.dashFont}px "Plus Jakarta Sans", system-ui, sans-serif`;

            const anchorX = maxRenderX - 8;
            const minSafeX =
              hudTotalH > 0
                ? (curTopY < hudTotalH + 6 ? Math.max(resolvedMinSafeX, hudLeftRight + 20) : 12)
                : (curTopY < 68 ? 108 : 76);
            const maxAllowedW = Math.max(40, anchorX - minSafeX);

            const statusText =
              ctx.measureText(card.tier1).width <= maxAllowedW
                ? card.tier1
                : ctx.measureText(card.tier2).width <= maxAllowedW
                  ? card.tier2
                  : card.tier3;

            const textW = ctx.measureText(statusText).width;
            const lineH = card.dashFont + 4;

            // Avoid colliding with PDH/PWH or other placed level labels
            let cy = curTopY;
            for (let attempt = 0; attempt < 4; attempt++) {
              const lB = anchorX - textW - 4;
              const rB = anchorX + 2;
              const tB = cy - lineH * 0.5;
              const bB = cy + lineH * 0.5;
              if (!hasBiasLabelOverlap(lB, rB, tB, bB)) {
                placedBiasLabels.push({ left: lB, right: rB, top: tB, bottom: bB });
                break;
              }
              cy += lineH + 2;
            }

            if (cy + lineH * 0.5 < height - 10) {
              drawIctCleanLabel(ctx, statusText, anchorX, cy, 'right', card.cardCol, activeDpr, 0.94);
              curTopY = cy + lineH + 2;
              topRightSummaryNextY = Math.max(topRightSummaryNextY, curTopY + 2);
            }
            ctx.restore();
          }
        }
      }
    };

    const renderLayerOb = () => {
      // 1. RENDER ORDER BLOCKS & BREAKER BLOCKS — Minimalist Flat Editorial Box + Clean Centered Label
      if (!hiddenLayerSet.has('ob') && settings.showOBs && data.orderBlocks && data.orderBlocks.length > 0) {
      data.orderBlocks.forEach((ob) => {
        if (ob.startTime > lastCandle.time) return;
        const rawX1 = getX(ob.startTime);
        const isBroken = Boolean(ob.breaker && ob.breakTime && ob.breakTime > 0 && ob.breakTime <= lastCandle.time);
        const rawX2 = isBroken ? getX(ob.breakTime!) : (barIndexPlus10X ?? getX(lastCandle.time + 10 * gran));
        const rawY1 = getY(ob.top);
        const rawY2 = getY(ob.bottom);

        if (rawX1 === null || rawY1 === null || rawY2 === null) return;
        const x1 = rawX1;
        let x2 = rawX2 !== null ? rawX2 : maxRenderX;
        if (x2 <= x1) {
          x2 = x1 + 8;
        }
        if (x2 < 0 || x1 > maxRenderX) return;

        const yTop = Math.min(rawY1, rawY2);
        const yBtm = Math.max(rawY1, rawY2);
        const boxH = Math.max(2, yBtm - yTop);

        const isTF2 = ob.tfSlot === 2;
        const obSlot: 1 | 2 = isTF2 ? 2 : 1;
        const bullColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'ob', ob.timeframeStr, 'bull', obSlot),
          isTF2 ? themePalette.bullTF2Ink : themePalette.bullSoftInk,
          effectiveDark
        );
        const bearColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'ob', ob.timeframeStr, 'bear', obSlot),
          isTF2 ? themePalette.bearTF2Ink : themePalette.bearInk,
          effectiveDark
        );

        const strokeColor = ob.type === 'Bull' ? bullColor : bearColor;
        const fillAlpha = isBroken ? 0.065 : (isTF2 ? 0.1 : 0.135);

        // 1. Flat borderless translucent rectangle (institutional fill-only OB/BB box)
        const obRect = snapFillRect(x1, yTop, x2 - x1, boxH, activeDpr);
        ctx.fillStyle = hexToRgba(strokeColor, fillAlpha);
        ctx.fillRect(obRect.x, obRect.y, obRect.w, obRect.h);

        // Timeframe Badge & Labels
        const showObTf = !isSameChartTf(ob.timeframeStr) && Boolean(ob.timeframeStr);
        const baseObLabel = isBroken ? 'BB' : 'OB';
        const label = showObTf ? `${baseObLabel} ${ob.timeframeStr.toUpperCase()}` : baseObLabel;

        const segWidth = x2 - x1;
        let hasLabel = false;
        let isWideEnough = false;
        const tagMidX = (x1 + x2) / 2;
        const midY = (yTop + yBtm) / 2;
        const obLw = snapHairlineWidth(0.65, activeDpr);
        const crispMidY = snapStrokeCoord(midY, activeDpr, obLw.physicalPx);
        let gapLeft = 0;
        let gapRight = 0;

        const rawObFontSize = resolveIndicatorTfFontSize(
          settings,
          'ob',
          ob.timeframeStr,
          isTF2 ? 2 : 1
        );
        const obFontSize = getMtfFontSize(rawObFontSize, ob.timeframeStr);
        const obFontStr = `600 ${obFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

        if (segWidth >= 14) {
          hasLabel = true;
          ctx.save();
          ctx.font = obFontStr;
          const textWidth = ctx.measureText(label).width;
          ctx.restore();

          const pad = Math.max(4, Math.round(obFontSize * 0.65));
          gapLeft = tagMidX - textWidth / 2 - pad;
          gapRight = tagMidX + textWidth / 2 + pad;

          const minArm = Math.max(8, Math.round(obFontSize * 1.1));
          isWideEnough = (segWidth >= textWidth + pad * 2 + minArm * 2) && (gapLeft - x1 >= minArm) && (x2 - gapRight >= minArm) && (boxH >= Math.max(12, obFontSize + 5));
        }

        // Body Lines - split cleanly if crossing centered label
        if (settings.showOBBody && ob.openPrice && ob.closePrice) {
          const yOpen = getY(ob.openPrice);
          const yClose = getY(ob.closePrice);
          ctx.save();
          ctx.lineCap = 'butt';
          ctx.lineWidth = obLw.width;
          const obStyle = settings.obBodyLineStyle || 'DOTTED';
          if (obStyle === 'SOLID') {
            ctx.setLineDash([]);
          } else if (obStyle === 'DASHED') {
            ctx.setLineDash([4, 3]);
          } else {
            ctx.setLineDash([2, 2]);
          }
          ctx.strokeStyle = strokeColor;
          ctx.globalAlpha = 0.28;

          const renderBodyLine = (yVal: number | null) => {
            if (yVal === null || yVal < yTop || yVal > yBtm) return;
            const crispY = snapStrokeCoord(yVal, activeDpr, obLw.physicalPx);
            const nearText = hasLabel && isWideEnough && Math.abs(yVal - midY) <= Math.max(7, obFontSize * 0.85);
            if (nearText) {
              ctx.beginPath();
              ctx.moveTo(obRect.x, crispY);
              ctx.lineTo(snapTextCoord(gapLeft, activeDpr), crispY);
              ctx.stroke();

              ctx.beginPath();
              ctx.moveTo(snapTextCoord(gapRight, activeDpr), crispY);
              ctx.lineTo(obRect.x + obRect.w, crispY);
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.moveTo(obRect.x, crispY);
              ctx.lineTo(obRect.x + obRect.w, crispY);
              ctx.stroke();
            }
          };

          renderBodyLine(yOpen);
          renderBodyLine(yClose);
          ctx.restore();
        }

        if (hasLabel && segWidth >= 16) {
          ctx.save();
          ctx.font = obFontStr;
          if (isWideEnough) {
            drawIctCleanLabel(ctx, label, tagMidX, crispMidY, 'center', strokeColor, activeDpr, isBroken ? 0.72 : 0.92);
          } else {
            ctx.textAlign = 'center';
            ctx.globalAlpha = isBroken ? 0.72 : 0.92;
            ctx.fillStyle = strokeColor;
            ctx.textBaseline = 'bottom';
            drawStackedFillText(ctx, label, tagMidX, crispMidY - 2, {
              dpr: activeDpr,
              prefer: 'above',
              halo: 'auto',
              maxSteps: 10,
            });
          }
          ctx.restore();
        }
      });
    }
    };

    const renderLayerLiq = () => {
      // 2. RENDER LIQUIDITY LEVELS — Minimalist ICT L-Bracket Line + "Buyside" / "Sellside" Label (matching reference)
      if (!hiddenLayerSet.has('liq') && settings.showLiquidity && data.liquidityLevels && data.liquidityLevels.length > 0) {
      data.liquidityLevels.forEach((liq) => {
        if (liq.startTime > lastCandle.time) return;
        const rawX1 = getX(liq.startTime);
        const isMitigated = Boolean(liq.mitigated && liq.endTime > 0 && liq.endTime <= lastCandle.time);
        const rawX2 = isMitigated ? getX(liq.endTime) : (barIndexPlus10X ?? getX(lastCandle.time + 10 * gran));
        const rawYPrice = getY(liq.price);

        if (rawX1 === null || rawYPrice === null) return;
        const x1 = rawX1;
        let x2 = rawX2 !== null ? rawX2 : maxRenderX;
        if (x2 <= x1) {
          x2 = x1 + 8;
        }
        if (x2 < 0 || x1 > maxRenderX) return;

        const isLiqTF2 = liq.tfSlot === 2;
        const liqSlot: 1 | 2 = isLiqTF2 ? 2 : 1;
        const buyColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'liq', liq.timeframeStr, 'buy', liqSlot),
          isLiqTF2 ? themePalette.subtleInk : themePalette.neutralInk,
          effectiveDark
        );
        const sellColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'liq', liq.timeframeStr, 'sell', liqSlot),
          isLiqTF2 ? themePalette.mutedInk : themePalette.subtleInk,
          effectiveDark
        );

        const strokeCol = liq.type === 'buy' ? buyColor : sellColor;
        const liqLw = snapHairlineWidth(0.75, activeDpr);
        const crispLineY = snapStrokeCoord(rawYPrice, activeDpr, liqLw.physicalPx);
        const crispX1 = snapStrokeCoord(x1, activeDpr, liqLw.physicalPx);
        const crispX2 = snapStrokeCoord(x2, activeDpr, liqLw.physicalPx);

        // 1. Crisp L-bracket hairline at exact liquidity level (no background fill box)
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.globalAlpha = isMitigated ? 0.52 : 0.86;
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = liqLw.width;
        const liqStyle = settings.liquidityLineStyle || 'SOLID';
        if (liqStyle === 'DOTTED') {
          ctx.setLineDash([2, 3]);
        } else if (liqStyle === 'DASHED') {
          ctx.setLineDash([4, 3]);
        } else {
          ctx.setLineDash(isMitigated ? [4, 3] : []);
        }

        ctx.beginPath();
        ctx.moveTo(crispX1, crispLineY);
        ctx.lineTo(crispX2, crispLineY);
        ctx.stroke();

        // L-bracket vertical stem at x1 (upward for Buyside, downward for Sellside)
        ctx.setLineDash([]);
        if (crispX1 >= -6 && crispX1 <= maxRenderX + 6) {
          const stemOut = liq.type === 'buy' ? -7 : 7;
          ctx.beginPath();
          ctx.moveTo(crispX1, crispLineY);
          ctx.lineTo(crispX1, crispLineY + stemOut);
          ctx.stroke();
        }
        if (isMitigated && crispX2 >= -6 && crispX2 <= maxRenderX + 6) {
          const xr = 2.2;
          ctx.beginPath();
          ctx.moveTo(crispX2 - xr, crispLineY - xr);
          ctx.lineTo(crispX2 + xr, crispLineY + xr);
          ctx.moveTo(crispX2 - xr, crispLineY + xr);
          ctx.lineTo(crispX2 + xr, crispLineY - xr);
          ctx.stroke();
        }
        ctx.restore();

        // 2. Clean borderless "Buyside" / "Sellside" typography anchored near x1 corner
        if (settings.show_text) {
          const tfInfo = !isSameChartTf(liq.timeframeStr) && liq.timeframeStr ? ` ${liq.timeframeStr.toUpperCase()}` : '';
          const fullWord = liq.type === 'buy' ? 'Buyside' : 'Sellside';
          const shortWord = liq.type === 'buy' ? 'BSL' : 'SSL';
          const fullLabel = `${fullWord}${tfInfo}`;
          const segWidth = x2 - x1;

          if (segWidth >= 14) {
            ctx.save();
            const rawLiqFontSize = resolveIndicatorTfFontSize(
              settings,
              'liq',
              liq.timeframeStr,
              isLiqTF2 ? 2 : 1
            );
            const liqFontSize = getMtfFontSize(rawLiqFontSize, liq.timeframeStr);
            ctx.font = `600 ${liqFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
            const fullTw = ctx.measureText(fullLabel).width;
            const shortTw = ctx.measureText(shortWord).width;

            const label =
              segWidth >= fullTw + 10
                ? fullLabel
                : segWidth >= shortTw + 6
                  ? shortWord
                  : '';
            if (!label) {
              ctx.restore();
              return;
            }

            const chosenTw = ctx.measureText(label).width;
            const visLeft = Math.max(4, crispX1 + 4);
            const anchorX = Math.min(visLeft, Math.max(4, maxRenderX - chosenTw - 6));
            const labelOffset = Math.max(5, Math.ceil(liqFontSize * 0.65));
            const labelCy = liq.type === 'buy'
              ? Math.max(liqFontSize * 0.6 + 2, crispLineY - labelOffset)
              : Math.min(height - liqFontSize * 0.6 - 2, crispLineY + labelOffset);

            drawIctCleanLabel(ctx, label, anchorX, labelCy, 'left', strokeCol, activeDpr, isMitigated ? 0.62 : 0.92);
            ctx.restore();
          }
        }
      });
    }
    };

    const renderLayerFvg = () => {
      // 3. RENDER FAIR VALUE GAPS (FVG) — Minimalist Flat Editorial Box + Subtle Midline
      if (!hiddenLayerSet.has('fvg') && (settings.show_fvg || settings.show_fvg2) && data.fvgGaps && data.fvgGaps.length > 0) {
      data.fvgGaps.forEach((fvg) => {
        if (fvg.startTime > lastCandle.time) return;
        const rawX1 = getX(fvg.startTime);
        const isMitigated = Boolean(fvg.mitigated && fvg.endTime > 0 && fvg.endTime <= lastCandle.time);
        let rawX2: number | null = null;
        if (isMitigated) {
          rawX2 = getX(fvg.endTime);
          if (rawX2 === null) {
            let closestTime = lastCandle.time;
            for (let cIdx = 0; cIdx < candles.length; cIdx++) {
              if (candles[cIdx].time >= fvg.endTime) {
                closestTime = candles[cIdx].time;
                break;
              }
            }
            rawX2 = getX(closestTime);
          }
        } else {
          rawX2 = barIndexPlus10X ?? getX(lastCandle.time + 10 * gran);
        }

        const rawY1 = getY(fvg.top);
        const rawY2 = getY(fvg.bottom);
        const rawYMid = getY(fvg.mid);

        if (rawX1 === null || rawY1 === null || rawY2 === null) return;
        const x1 = rawX1;
        let x2 = rawX2 !== null ? rawX2 : (isMitigated ? x1 + 16 : maxRenderX);
        if (x2 <= x1) {
          x2 = x1 + 8;
        }
        if (x2 < 0 || x1 > maxRenderX) return;

        const yTop = Math.min(rawY1, rawY2);
        const yBtm = Math.max(rawY1, rawY2);
        const boxH = Math.max(2, yBtm - yTop);

        const isFvgTF2 = fvg.tfSlot === 2;
        const fvgSlot: 1 | 2 = isFvgTF2 ? 2 : 1;
        const bullFvgColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'fvg', fvg.timeframeStr, 'bull', fvgSlot),
          isFvgTF2 ? themePalette.bullTF2Ink : themePalette.bullInk,
          effectiveDark
        );
        const bearFvgColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'fvg', fvg.timeframeStr, 'bear', fvgSlot),
          isFvgTF2 ? themePalette.bearTF2Ink : themePalette.bearInk,
          effectiveDark
        );

        const colorHex = fvg.type === 'bullish' ? bullFvgColor : bearFvgColor;
        const midColor = colorHex;
        const fvgFillAlpha = isMitigated ? 0.045 : (isFvgTF2 ? 0.09 : 0.125);

        // 1. Flat borderless translucent box (institutional fill-only FVG box)
        const fvgRect = snapFillRect(x1, yTop, x2 - x1, boxH, activeDpr);
        ctx.fillStyle = hexToRgba(colorHex, fvgFillAlpha);
        ctx.fillRect(fvgRect.x, fvgRect.y, fvgRect.w, fvgRect.h);

        // Calculate label parameters for FVG (BISI / SIBI)
        let label = '';
        let hasLabel = false;
        let isWideEnough = false;
        const midY = rawYMid !== null ? rawYMid : (yTop + yBtm) / 2;
        const fvgLw = snapHairlineWidth(0.55, activeDpr);
        const crispMidY = snapStrokeCoord(midY, activeDpr, fvgLw.physicalPx);
        const tagMidX = (x1 + x2) / 2;
        let gapLeft = 0;
        let gapRight = 0;

        const segWidth = x2 - x1;

        const rawFvgFontSize = resolveIndicatorTfFontSize(
          settings,
          'fvg',
          fvg.timeframeStr,
          isFvgTF2 ? 2 : 1
        );
        const fvgFontSize = getMtfFontSize(rawFvgFontSize, fvg.timeframeStr);
        const fvgFontStr = `600 ${fvgFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

        if (settings.fvg_show_text) {
          const baseTag = fvg.type === 'bullish' ? 'BISI' : 'SIBI';
          label = !isSameChartTf(fvg.timeframeStr) && fvg.timeframeStr
            ? `${baseTag} ${fvg.timeframeStr.toUpperCase()}`
            : baseTag;
          if (isMitigated) label += ' ✓';

          if (segWidth >= 14) {
            hasLabel = true;
            ctx.save();
            ctx.font = fvgFontStr;
            const tw = ctx.measureText(label).width;
            ctx.restore();

            const pad = Math.max(4, Math.round(fvgFontSize * 0.65));
            gapLeft = tagMidX - tw / 2 - pad;
            gapRight = tagMidX + tw / 2 + pad;

            const minArm = Math.max(8, Math.round(fvgFontSize * 1.1));
            isWideEnough = (segWidth >= tw + pad * 2 + minArm * 2) && (gapLeft - x1 >= minArm) && (x2 - gapRight >= minArm) && (boxH >= Math.max(12, fvgFontSize + 5));
          }
        }

        // Midline (50% Consequent Encroachment - C.E.)
        if (rawYMid !== null) {
          ctx.save();
          ctx.lineCap = 'butt';
          ctx.lineWidth = fvgLw.width;
          if (settings.mid_style === 'Dashed') ctx.setLineDash([4, 3]);
          if (settings.mid_style === 'Dotted') ctx.setLineDash([2, 2]);
          ctx.strokeStyle = midColor;
          ctx.globalAlpha = isMitigated ? 0.22 : 0.34;

          if (hasLabel && isWideEnough) {
            ctx.beginPath();
            ctx.moveTo(fvgRect.x, crispMidY);
            ctx.lineTo(snapTextCoord(gapLeft, activeDpr), crispMidY);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(snapTextCoord(gapRight, activeDpr), crispMidY);
            ctx.lineTo(fvgRect.x + fvgRect.w, crispMidY);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.moveTo(fvgRect.x, crispMidY);
            ctx.lineTo(fvgRect.x + fvgRect.w, crispMidY);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Clean borderless FVG label
        if (hasLabel && segWidth >= 16) {
          ctx.save();
          ctx.font = fvgFontStr;
          if (isWideEnough) {
            drawIctCleanLabel(ctx, label, tagMidX, crispMidY, 'center', colorHex, activeDpr, isMitigated ? 0.65 : 0.92);
          } else {
            ctx.textAlign = 'center';
            ctx.globalAlpha = isMitigated ? 0.65 : 0.92;
            ctx.fillStyle = colorHex;
            ctx.textBaseline = 'bottom';
            drawStackedFillText(ctx, label, tagMidX, crispMidY - 2, {
              dpr: activeDpr,
              prefer: 'above',
              halo: 'auto',
              maxSteps: 10,
            });
          }
          ctx.restore();
        }
      });
    }
    };

    const renderLayerTl = () => {
      // 4. RENDER TRENDLINES — Minimalist Crisp Ray + Tiny Origin Dot + Clean Text
      if (!hiddenLayerSet.has('tl') && settings.showTrendlines && data.trendlines && data.trendlines.length > 0) {
      const tlLw = snapLineWidth(Math.max(0.75, Math.min(3, settings.lineThicknessTL || 1)), activeDpr);
      data.trendlines.forEach((tl) => {
        if (tl.x1 > lastCandle.time) return;
        const x1 = getX(tl.x1);
        const y1 = getY(tl.y1);
        const isTerminated = tl.x2 > 0 && tl.x2 <= lastCandle.time;
        const x2 = isTerminated ? getX(tl.x2) : (barIndexPlus10X ?? getX(lastCandle.time + 10 * gran));
        const y2 = getY(tl.y2);

        if (x1 === null || y1 === null || x2 === null || y2 === null) return;
        const tlSlot: 1 | 2 = tl.tfSlot === 2 ? 2 : 1;
        const strokeCol = resolveThemeLayerColor(
          resolveIndicatorTfColor(
            settings,
            'tl',
            tl.timeframeStr,
            tl.type === 'bullish' ? 'bull' : 'bear',
            tlSlot
          ),
          tl.tfSlot === 2
            ? (tl.type === 'bullish' ? themePalette.bullTF2Ink : themePalette.bearTF2Ink)
            : (tl.type === 'bullish' ? themePalette.bullSoftInk : themePalette.bearInk),
          effectiveDark
        );

        // Parallel channel subtle wash + thin dashed parallel ray
        if (tl.hasParallelLine) {
          const offsetMultiplier = tl.type === 'bullish' ? 1 - tl.parallelOffsetPercent / 100 : 1 + tl.parallelOffsetPercent / 100;
          const py1 = getY(tl.y1 * offsetMultiplier);
          const py2 = getY(tl.y2 * offsetMultiplier);
          if (py1 !== null && py2 !== null) {
            ctx.save();
            ctx.fillStyle = hexToRgba(strokeCol, tl.tfSlot === 2 ? 0.025 : 0.038);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2, py2);
            ctx.lineTo(x1, py1);
            ctx.closePath();
            ctx.fill();

            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = strokeCol;
            ctx.lineWidth = snapHairlineWidth(0.7, activeDpr).width;
            ctx.setLineDash([3, 3]);
            ctx.globalAlpha = 0.45;
            ctx.beginPath();
            ctx.moveTo(x1, py1);
            ctx.lineTo(x2, py2);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Main trendline ray
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = isTerminated ? 0.62 : 0.85;
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = tlLw.width;
        const tlStyle = settings.LineStyle1TL || 'SOLID';
        if (tlStyle === 'DASHED') {
          ctx.setLineDash([4, 3]);
        } else if (tlStyle === 'DOTTED') {
          ctx.setLineDash([2, 3]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Tiny 1.8px solid origin dot at (x1, y1)
        ctx.setLineDash([]);
        if (x1 >= -8 && x1 <= maxRenderX + 8) {
          ctx.fillStyle = strokeCol;
          ctx.beginPath();
          ctx.arc(x1, y1, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Clean borderless Timeframe & Angle tag
        const tfBadge = !isSameChartTf(tl.timeframeStr) && tl.timeframeStr ? `${tl.timeframeStr.toUpperCase()}` : '';
        const angleBadge = settings.showATL && tl.angle ? `${tl.angle}°` : '';
        const fullTag = tfBadge && angleBadge ? `${tfBadge} · ${angleBadge}` : `${tfBadge}${angleBadge}`.trim();

        if (fullTag) {
          const midX = (x1 + x2) / 2;
          const midY = (y1 + y2) / 2;
          ctx.save();
          const rawTlFontSize = resolveIndicatorTfFontSize(
            settings,
            'tl',
            tl.timeframeStr,
            tl.tfSlot === 2 ? 2 : 1
          );
          const tlFontSize = getMtfFontSize(rawTlFontSize, tl.timeframeStr);
          ctx.font = `600 ${tlFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const tw = ctx.measureText(fullTag).width;

          if (midX + tw / 2 >= 0 && midX - tw / 2 <= maxRenderX) {
            drawIctCleanLabel(ctx, fullTag, midX, midY - (tlFontSize * 0.5 + 4), 'center', strokeCol, activeDpr, 0.88);
          }
          ctx.restore();
        }
      });
    }
    };

    const renderLayerFib = () => {
      // 5. RENDER FIBONACCI (0, 0.5, 0.618, 0.705, 0.786, 1) - MULTI-TIMEFRAME SUPPORT
      if (!isFibActive) return;
      const fibList: Array<{ fib: SmcFibonacciState; isHTF: boolean }> = [];
    if (data.fibonaccis && data.fibonaccis.length > 0) {
      data.fibonaccis.forEach((f, idx) => {
        if (f && f.enabled) {
          const isHTF = f.tfSlot !== undefined ? f.tfSlot === 2 : idx > 0;
          fibList.push({ fib: f, isHTF });
        }
      });
    } else {
      if (data.fibonacci && data.fibonacci.enabled) {
        fibList.push({ fib: data.fibonacci, isHTF: data.fibonacci.tfSlot === 2 });
      }
      if (data.fibonacci2 && data.fibonacci2.enabled) {
        fibList.push({ fib: data.fibonacci2, isHTF: true });
      }
    }

    fibList.forEach(({ fib, isHTF }) => {
      // Do not render if the swing high/low occurs after the replay candle
      if (fib.swingHighTime > lastCandle.time && fib.swingLowTime > lastCandle.time) return;

      // Warna level Fibonacci sesuai timeframe
      const fibSlot: 1 | 2 = isHTF ? 2 : 1;
      const fibColor = resolveThemeLayerColor(
        resolveIndicatorTfColor(settings, 'fib', fib.timeframeStr, 'line', fibSlot),
        isHTF ? themePalette.subtleInk : themePalette.neutralInk,
        effectiveDark
      );

      const fibStyle = settings.fibLineStyle || 'SOLID';
      const fibDash = fibStyle === 'SOLID' ? [] : fibStyle === 'DOTTED' ? [2, 3] : [5, 3];

      const userLineWidth = typeof settings.fibLineWidth === 'number' && settings.fibLineWidth > 0
        ? settings.fibLineWidth
        : 1;

      const standardSnap = snapHairlineWidth(userLineWidth === 1 ? 0.75 : userLineWidth * 0.75, activeDpr);
      const keyOteSnap = snapLineWidth(userLineWidth === 1 ? 1.15 : userLineWidth * 1.1, activeDpr);

      const fibLevels: {
        label: string;
        price: number;
        show: boolean;
        color: string;
        dash: number[];
        lineWidth: number;
        physicalPx: number;
        isKeyOte?: boolean;
      }[] = [
        {
          label: '0',
          price: fib.fib0,
          show: settings.showFib0Input !== false,
          color: fibColor,
          dash: fibDash,
          lineWidth: standardSnap.width,
          physicalPx: standardSnap.physicalPx,
        },
        {
          label: '0.5 EQ',
          price: fib.fib50,
          show: settings.showFib50Input !== false,
          color: fibColor,
          dash: fibStyle === 'SOLID' ? [4, 3] : fibDash,
          lineWidth: standardSnap.width,
          physicalPx: standardSnap.physicalPx,
        },
        {
          label: '0.618',
          price: fib.fib618,
          show: settings.showFib618Input !== false,
          color: fibColor,
          dash: fibDash,
          lineWidth: standardSnap.width,
          physicalPx: standardSnap.physicalPx,
        },
        {
          label: '0.705 OTE',
          price: fib.fib705,
          show: settings.showFib705Input !== false,
          color: fibColor,
          dash: fibDash,
          lineWidth: keyOteSnap.width,
          physicalPx: keyOteSnap.physicalPx,
          isKeyOte: true,
        },
        {
          label: '0.786',
          price: fib.fib786,
          show: settings.showFib786Input !== false,
          color: fibColor,
          dash: fibDash,
          lineWidth: standardSnap.width,
          physicalPx: standardSnap.physicalPx,
        },
        {
          label: '1',
          price: fib.fib100,
          show: settings.showFib100Input !== false,
          color: fibColor,
          dash: fibDash,
          lineWidth: standardSnap.width,
          physicalPx: standardSnap.physicalPx,
        },
      ];

      const validHighTime = fib.swingHighTime > 0 ? fib.swingHighTime : 0;
      const validLowTime = fib.swingLowTime > 0 ? fib.swingLowTime : 0;
      const swingTime = validHighTime > 0 && validLowTime > 0
        ? Math.min(validHighTime, validLowTime)
        : Math.max(validHighTime, validLowTime);
      let rawX1 = swingTime > 0 ? getX(swingTime) : null;
      if (rawX1 === null) {
        rawX1 = getX(candles[0].time);
      }
      const x1 = rawX1 !== null ? rawX1 : 0;

      const extendBars = typeof settings.fibExtendInput === 'number' ? settings.fibExtendInput : 10;
      const targetLogical = lastBarIndex + extendBars;
      let rawX2: number | null = null;
      try {
        rawX2 = timeScale.logicalToCoordinate(targetLogical as any);
      } catch {
        rawX2 = null;
      }
      if (rawX2 === null) {
        rawX2 = getX(lastCandle.time + extendBars * gran);
      }
      const x2 = rawX2 !== null ? rawX2 : x1 + 200;

      if (x2 < -100 || x1 > width + 100) return;

      const drawX1 = snapTextCoord(x1, activeDpr);
      const drawX2 = snapTextCoord(x2, activeDpr);

      // 0a. Subtle flat ICT OTE Zone Band (0.618 - 0.786)
      const y618 = getY(fib.fib618);
      const y786 = getY(fib.fib786);
      if (y618 !== null && y786 !== null && x2 > x1 + 6) {
        const oteTop = Math.min(y618, y786);
        const oteH = Math.max(2, Math.abs(y786 - y618));
        const oteRect = snapFillRect(drawX1, oteTop, drawX2 - drawX1, oteH, activeDpr);
        ctx.fillStyle = hexToRgba(fibColor, isHTF ? 0.05 : 0.07);
        ctx.fillRect(oteRect.x, oteRect.y, oteRect.w, oteRect.h);
      }

      // 0b. Anchored diagonal swing connector between Swing High & Swing Low
      if (validHighTime > 0 && validLowTime > 0) {
        const sxHigh = getX(validHighTime);
        const sxLow = getX(validLowTime);
        const syHigh = getY(fib.swingHigh);
        const syLow = getY(fib.swingLow);
        if (sxHigh !== null && sxLow !== null && syHigh !== null && syLow !== null) {
          ctx.save();
          ctx.strokeStyle = hexToRgba(fibColor, 0.36);
          ctx.lineWidth = standardSnap.width;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(sxHigh, syHigh);
          ctx.lineTo(sxLow, syLow);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = fibColor;
          ctx.beginPath();
          ctx.arc(sxHigh, syHigh, 1.6, 0, Math.PI * 2);
          ctx.arc(sxLow, syLow, 1.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      fibLevels.forEach((lvl) => {
        if (!lvl.show) return;
        const y = getY(lvl.price);
        if (y === null || y < -10 || y > height + 10) return;

        const crispY = snapStrokeCoord(y, activeDpr, lvl.physicalPx);

        // 1. Horizontal Fib level line
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.globalAlpha = lvl.isKeyOte ? 0.88 : 0.7;
        ctx.strokeStyle = lvl.color;
        ctx.lineWidth = lvl.lineWidth;
        if (lvl.dash.length > 0) {
          ctx.setLineDash(lvl.dash);
        } else {
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(drawX1, crispY);
        ctx.lineTo(drawX2, crispY);
        ctx.stroke();
        ctx.restore();

        // 2. Clean right-side borderless label
        const tfSuffix = !isSameChartTf(fib.timeframeStr) && fib.timeframeStr ? ` ${fib.timeframeStr.toUpperCase()}` : '';
        const fullLabel = `${lvl.label}${tfSuffix}`;

        ctx.save();
        const rawFibFontSize = resolveIndicatorTfFontSize(
          settings,
          'fib',
          fib.timeframeStr,
          isHTF ? 2 : 1
        );
        const fibFontSize = getMtfFontSize(rawFibFontSize, fib.timeframeStr);
        ctx.font = `${lvl.isKeyOte ? '600' : '500'} ${fibFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
        const textX = drawX2 + 6;
        if (textX >= -100 && textX <= maxRenderX + 50) {
          drawIctCleanLabel(ctx, fullLabel, textX, crispY, 'left', lvl.color, activeDpr, lvl.isKeyOte ? 0.95 : 0.84);
        }
        ctx.restore();
      });
    });
    };

    const renderLayerKramat = () => {
      // 7. RENDER ARUS TREND (ATR SuperTrend Duo Multi-Timeframe Fill Only)
      if (isKramatActive && data.kramatSignals && data.kramatSignals.length > 0) {
      const resolvedOpts =
        typeof animTimeMsOrOptions === 'object' && animTimeMsOrOptions !== null
          ? animTimeMsOrOptions
          : undefined;
      const animTimeMs =
        typeof animTimeMsOrOptions === 'number'
          ? animTimeMsOrOptions
          : resolvedOpts?.animTimeMs;
      const outFlowBatches = resolvedOpts?.outFlowBatches;
      const nowSec = (animTimeMs ?? (typeof performance !== 'undefined' ? performance.now() : 0)) / 1000;

      let tsHeight = 26;
      try {
        const h = (timeScale as any).height?.();
        if (typeof h === 'number' && h > 10 && h < height * 0.4) {
          tsHeight = h;
        }
      } catch {
        tsHeight = 26;
      }
      const maxRenderY = Math.max(40, height - tsHeight);

      let kramatBarSpacing = 8;
      if (candles.length >= 2) {
        const lastIdx = candles.length - 1;
        const c1 = timeScale.logicalToCoordinate(lastIdx as any) ?? getX(candles[lastIdx].time);
        const c0 = timeScale.logicalToCoordinate((lastIdx - 1) as any) ?? getX(candles[lastIdx - 1].time);
        if (c1 !== null && c0 !== null && Number.isFinite(c1) && Number.isFinite(c0)) {
          kramatBarSpacing = Math.max(1.5, Math.abs(c1 - c0));
        }
      }
      const lastCandleX = getX(lastCandle.time);

      // Visible-range culling: only iterate visible candles + small off-screen buffer
      let visStartIdx = 0;
      let visEndIdx = candles.length - 1;
      try {
        const vr = timeScale.getVisibleLogicalRange();
        if (vr && typeof vr.from === 'number' && typeof vr.to === 'number' && Number.isFinite(vr.from) && Number.isFinite(vr.to)) {
          visStartIdx = Math.max(0, Math.floor(vr.from) - 24);
          visEndIdx = Math.min(candles.length - 1, Math.ceil(vr.to) + 12);
        }
      } catch {
        // fallback to full range
      }

      if (visEndIdx >= visStartIdx) {
        const visStartTime = candles[visStartIdx].time;
        const visEndPlus = visEndIdx === candles.length - 1
          ? lastCandle.time + gran
          : candles[visEndIdx].time + gran;

        // Render TF #2 first so TF #1 (more granular) sits cleanly on top
        const orderedSeries = [...data.kramatSignals].sort((a, b) => b.tfSlot - a.tfSlot);

        orderedSeries.forEach((seriesItem) => {
          const pts = seriesItem.points;
          if (!pts || pts.length < 2) return;

          const isTF2 = seriesItem.tfSlot === 2;
          const {
            upColor,
            dnColor,
            fillAlpha,
            streamPeakAlpha,
          } = resolveThemeKramatColors(
            chartSettingsFromOpts,
            isDarkTheme,
            settings,
            isTF2,
            seriesItem.timeframeStr
          );

          type ProjectedPt = {
            x: number;
            yStop: number;
            yOhlc4: number;
            trend: 1 | -1;
          };

          // Group contiguous runs of identical trend
          const runs: ProjectedPt[][] = [];
          let currentRun: ProjectedPt[] = [];
          let currentTrend: 1 | -1 | null = null;

          const pushProjectedPoint = (
            x: number,
            yStop: number,
            yOhlc4: number,
            trend: 1 | -1
          ) => {
            if (currentTrend !== trend && currentRun.length > 0) {
              runs.push(currentRun);
              currentRun = [];
            }
            currentTrend = trend;
            currentRun.push({ x, yStop, yOhlc4, trend });
          };

          // Binary search starting HTF/chart point at visStartTime
          let lo = 0;
          let hi = pts.length - 1;
          let startPIdx = 0;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (pts[mid].time <= visStartTime) {
              startPIdx = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }

          if (seriesItem.tfSeconds > gran) {
            // Expand HTF points smoothly across visible chart candles in the HTF bucket
            // so the fill hugs every candle's ohlc4 continuously, while guarding against stale buckets.
            const maxBucketSpan = Math.max(seriesItem.tfSeconds * 1.5, gran * 2);
            let pIdx = startPIdx;
            for (let cIdx = visStartIdx; cIdx <= visEndIdx; cIdx++) {
              const c = candles[cIdx];
              while (pIdx + 1 < pts.length && pts[pIdx + 1].time <= c.time) {
                pIdx++;
              }
              const pt = pts[pIdx];
              if (c.time < pt.time || c.time - pt.time > maxBucketSpan) continue;

              const x = getX(c.time);
              const yStop = getY(pt.stopLevel);
              const yOhlc4 = getY((c.open + c.high + c.low + c.close) * 0.25);
              if (x === null || yStop === null || yOhlc4 === null || isNaN(x) || isNaN(yStop) || isNaN(yOhlc4)) {
                continue;
              }

              pushProjectedPoint(x, yStop, yOhlc4, pt.trend);
            }
          } else {
            for (let i = startPIdx; i < pts.length; i++) {
              const pt = pts[i];
              if (pt.time >= visEndPlus) break;

              const x = getX(pt.time);
              const yStop = getY(pt.stopLevel);
              const yOhlc4 = getY(pt.ohlc4);
              if (x === null || yStop === null || yOhlc4 === null || isNaN(x) || isNaN(yStop) || isNaN(yOhlc4)) {
                continue;
              }

              pushProjectedPoint(x, yStop, yOhlc4, pt.trend);
            }
          }

          if (currentRun.length > 0) {
            runs.push(currentRun);
          }

          // Merge all visible fill ribbons of the same polarity into 1 Path2D per direction
          let bullBatch: KramatFlowPolygonBatch | null = null;
          let bearBatch: KramatFlowPolygonBatch | null = null;
          const halfBodyExt = Math.max(1.5, Math.min(5, kramatBarSpacing * 0.32));

          // Build merged fill paths
          for (let r = 0; r < runs.length; r++) {
            const run = runs[r];
            if (run.length === 0) continue;
            const runMinX = run[0].x - (run.length === 1 ? halfBodyExt : 0);
            const isLiveEdge =
              lastCandleX !== null && Math.abs(run[run.length - 1].x - lastCandleX) <= 1.5;
            const rightExt = isLiveEdge || run.length === 1 ? halfBodyExt : 0;
            const runMaxX = Math.min(maxRenderX, run[run.length - 1].x + rightExt);
            if (runMaxX < -80 || runMinX > maxRenderX + 80) continue;

            const isBull = run[0].trend === 1;
            const col = isBull ? upColor : dnColor;

            let targetBatch = isBull ? bullBatch : bearBatch;
            if (!targetBatch) {
              targetBatch = {
                baseRgba: hexToRgba(col, fillAlpha * 0.68),
                col,
                streamPeakAlpha,
                isBull,
                path: new Path2D(),
                minX: Infinity,
                maxX: -Infinity,
                minY: Infinity,
                maxY: -Infinity,
              };
              if (isBull) bullBatch = targetBatch;
              else bearBatch = targetBatch;
            }

            const p0 = run[0];
            if (run.length === 1) {
              const xL = p0.x - halfBodyExt;
              const xR = Math.min(maxRenderX, p0.x + halfBodyExt);
              targetBatch.path.moveTo(xL, p0.yStop);
              targetBatch.path.lineTo(xR, p0.yStop);
              targetBatch.path.lineTo(xR, p0.yOhlc4);
              targetBatch.path.lineTo(xL, p0.yOhlc4);
              targetBatch.path.closePath();
              if (p0.yStop < targetBatch.minY) targetBatch.minY = p0.yStop;
              if (p0.yStop > targetBatch.maxY) targetBatch.maxY = p0.yStop;
              if (p0.yOhlc4 < targetBatch.minY) targetBatch.minY = p0.yOhlc4;
              if (p0.yOhlc4 > targetBatch.maxY) targetBatch.maxY = p0.yOhlc4;
            } else {
              targetBatch.path.moveTo(p0.x, p0.yStop);
              for (let k = 1; k < run.length; k++) {
                const p = run[k];
                targetBatch.path.lineTo(p.x, p.yStop);
              }
              const pLast = run[run.length - 1];
              if (rightExt > 0) {
                const xEnd = Math.min(maxRenderX, pLast.x + rightExt);
                targetBatch.path.lineTo(xEnd, pLast.yStop);
                targetBatch.path.lineTo(xEnd, pLast.yOhlc4);
              }
              for (let k = run.length - 1; k >= 0; k--) {
                const p = run[k];
                targetBatch.path.lineTo(p.x, p.yOhlc4);
                if (p.yStop < targetBatch.minY) targetBatch.minY = p.yStop;
                if (p.yStop > targetBatch.maxY) targetBatch.maxY = p.yStop;
                if (p.yOhlc4 < targetBatch.minY) targetBatch.minY = p.yOhlc4;
                if (p.yOhlc4 > targetBatch.maxY) targetBatch.maxY = p.yOhlc4;
              }
              targetBatch.path.closePath();
            }
            if (runMinX < targetBatch.minX) targetBatch.minX = runMinX;
            if (runMaxX > targetBatch.maxX) targetBatch.maxX = runMaxX;
          }

          const collected = [bullBatch, bearBatch];
          for (let bIdx = 0; bIdx < collected.length; bIdx++) {
            const batch = collected[bIdx];
            if (!batch || !Number.isFinite(batch.minX) || !Number.isFinite(batch.minY)) continue;
            // Clamp right & bottom edges cleanly so fill never overlaps the price or time scales
            batch.maxX = Math.min(maxRenderX, batch.maxX);
            batch.minY = Math.max(0, batch.minY);
            batch.maxY = Math.min(maxRenderY, batch.maxY);
            if (batch.maxX <= batch.minX || batch.maxY <= batch.minY) continue;
            if (outFlowBatches) {
              outFlowBatches.push(batch);
            } else {
              paintKramatFlowBatch(ctx, batch, nowSec, maxRenderX, maxRenderY);
            }
          }

          // Clean SuperTrend trailing-stop contour line
          const stopLw = snapHairlineWidth(isTF2 ? 0.85 : 1.05, activeDpr);
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = stopLw.width;
          if (isTF2) ctx.setLineDash([4, 3]);

          for (let r = 0; r < runs.length; r++) {
            const run = runs[r];
            if (run.length === 0) continue;
            const isBull = run[0].trend === 1;
            const col = isBull ? upColor : dnColor;
            ctx.strokeStyle = hexToRgba(col, isTF2 ? 0.58 : 0.78);
            ctx.beginPath();
            if (run.length === 1) {
              ctx.moveTo(run[0].x - halfBodyExt, run[0].yStop);
              ctx.lineTo(Math.min(maxRenderX, run[0].x + halfBodyExt), run[0].yStop);
            } else {
              ctx.moveTo(run[0].x, run[0].yStop);
              for (let k = 1; k < run.length; k++) {
                ctx.lineTo(run[k].x, run[k].yStop);
              }
              const isLiveEdge =
                lastCandleX !== null && Math.abs(run[run.length - 1].x - lastCandleX) <= 1.5;
              if (isLiveEdge) {
                ctx.lineTo(Math.min(maxRenderX, run[run.length - 1].x + halfBodyExt), run[run.length - 1].yStop);
              }
            }
            ctx.stroke();
          }
          ctx.restore();
        });
      }
    }
    };

    const renderLayerObOs = () => {
      // 8. RENDER OVERBOUGHT / OVERSOLD ENGINE (Minimalist ICT Gaussian Channel Duo MTF)
      if (isObOsActive && data.obOsSignals && data.obOsSignals.length > 0) {
      const baseLineWidth = Math.max(0.75, Math.min(7, Number(settings.obOsLineWidth ?? 1)));
      const showSignals = settings.obOsShowSignals !== false;
      const showLabels = settings.obOsShowLabels !== false;
      const lastCandleX = getX(lastCandle.time);
      const isMultiObOs = data.obOsSignals.length > 1;

      // Render TF #2 first so TF #1 sits crisply on top
      const orderedObOs = [...data.obOsSignals].sort((a, b) => b.tfSlot - a.tfSlot);

      // Visible-range culling: only project points inside visible window + buffer
      let obOsVisStartIdx = 0;
      let obOsVisEndIdx = candles.length - 1;
      let obOsHasVisRange = false;
      try {
        const vr = timeScale.getVisibleLogicalRange();
        if (vr && typeof vr.from === 'number' && typeof vr.to === 'number' && Number.isFinite(vr.from) && Number.isFinite(vr.to)) {
          obOsVisStartIdx = Math.max(0, Math.floor(vr.from) - 24);
          obOsVisEndIdx = Math.min(candles.length - 1, Math.ceil(vr.to) + 12);
          obOsHasVisRange = true;
        }
      } catch {
        // fallback to full range
      }
      const obOsHasVisibleCandles = !obOsHasVisRange || obOsVisEndIdx >= obOsVisStartIdx;
      const obOsVisStartTime = obOsHasVisRange && obOsHasVisibleCandles ? candles[obOsVisStartIdx].time : -Infinity;
      const obOsVisEndTime = obOsHasVisRange && obOsHasVisibleCandles ? candles[obOsVisEndIdx].time : Infinity;

      orderedObOs.forEach((seriesItem) => {
        const pts = seriesItem.points;
        if (!pts || pts.length < 2) return;

        const isTF2 = seriesItem.tfSlot === 2;
        const obOsSlot: 1 | 2 = isTF2 ? 2 : 1;
        const upColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'obos', seriesItem.timeframeStr, 'up', obOsSlot),
          isTF2 ? themePalette.bearTF2Ink : themePalette.bearInk,
          effectiveDark
        );
        const dnColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'obos', seriesItem.timeframeStr, 'dn', obOsSlot),
          isTF2 ? themePalette.bullTF2Ink : themePalette.bullInk,
          effectiveDark
        );
        const midColor = resolveThemeLayerColor(
          resolveIndicatorTfColor(settings, 'obos', seriesItem.timeframeStr, 'mid', obOsSlot),
          isTF2 ? themePalette.mutedInk : themePalette.subtleInk,
          effectiveDark
        );

        const lineAlpha = isTF2 ? 0.58 : 0.82;
        const strokeW = snapLineWidth(
          isTF2 ? Math.max(0.75, baseLineWidth * 0.8) : Math.max(0.85, baseLineWidth * 0.9),
          activeDpr
        ).width;

        const upperPath = new Path2D();
        const midPath = new Path2D();
        const lowerPath = new Path2D();
        const upperPts: Array<{ x: number; y: number }> = [];
        const lowerPts: Array<{ x: number; y: number }> = [];
        let hasStarted = false;
        let lastDrawnX: number | null = null;
        let lastDrawnIdx = -1;
        let lastYUpper: number | null = null;
        let lastYMid: number | null = null;
        let lastYLower: number | null = null;

        const signalMarkers: Array<{
          x: number;
          y: number;
          kind: 'crossunder' | 'crossover';
        }> = [];

        if (obOsHasVisibleCandles) {
          let loopStart = 0;
          if (obOsHasVisRange) {
            let lo = 0;
            let hi = pts.length - 1;
            let startPIdx = 0;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              if (pts[mid].time <= obOsVisStartTime) {
                startPIdx = mid;
                lo = mid + 1;
              } else {
                hi = mid - 1;
              }
            }
            loopStart = Math.max(0, startPIdx - 1);
          }

          for (let i = loopStart; i < pts.length; i++) {
            const pt = pts[i];
            const x = getX(pt.time);
            const yU = getY(pt.upper);
            const yM = getY(pt.middle);
            const yL = getY(pt.lower);

            if (
              x !== null &&
              yU !== null &&
              yM !== null &&
              yL !== null &&
              Number.isFinite(x) &&
              Number.isFinite(yU) &&
              Number.isFinite(yM) &&
              Number.isFinite(yL)
            ) {
              if (!hasStarted) {
                upperPath.moveTo(x, yU);
                midPath.moveTo(x, yM);
                lowerPath.moveTo(x, yL);
                hasStarted = true;
              } else {
                upperPath.lineTo(x, yU);
                midPath.lineTo(x, yM);
                lowerPath.lineTo(x, yL);
              }
              upperPts.push({ x, y: yU });
              lowerPts.push({ x, y: yL });
              lastDrawnX = x;
              lastDrawnIdx = i;
              lastYUpper = yU;
              lastYMid = yM;
              lastYLower = yL;
            }

            if (showSignals && pt.signal && pt.signalPrice !== undefined) {
              const sx = getX(pt.signalTime ?? pt.time);
              if (sx !== null && Number.isFinite(sx) && sx >= -20 && sx <= maxRenderX + 20) {
                const sy = getY(pt.signalPrice);
                if (sy !== null && Number.isFinite(sy)) {
                  signalMarkers.push({ x: sx, y: sy, kind: pt.signal });
                }
              }
            }

            if (obOsHasVisRange && pt.time > obOsVisEndTime) {
              break;
            }
          }
        }

        // Extend HTF line cleanly to the live last candle coordinate if needed
        if (
          hasStarted &&
          lastDrawnIdx === pts.length - 1 &&
          seriesItem.tfSeconds > gran &&
          lastCandleX !== null &&
          lastDrawnX !== null &&
          lastCandleX > lastDrawnX + 0.5 &&
          lastYUpper !== null &&
          lastYMid !== null &&
          lastYLower !== null
        ) {
          upperPath.lineTo(lastCandleX, lastYUpper);
          midPath.lineTo(lastCandleX, lastYMid);
          lowerPath.lineTo(lastCandleX, lastYLower);
          upperPts.push({ x: lastCandleX, y: lastYUpper });
          lowerPts.push({ x: lastCandleX, y: lastYLower });
        }

        if (hasStarted) {
          // Quiet flat translucent channel ribbon wash between Upper & Lower bands
          if (upperPts.length >= 2 && lowerPts.length >= 2) {
            ctx.save();
            const bandFill = new Path2D();
            bandFill.moveTo(upperPts[0].x, upperPts[0].y);
            for (let k = 1; k < upperPts.length; k++) {
              bandFill.lineTo(upperPts[k].x, upperPts[k].y);
            }
            for (let k = lowerPts.length - 1; k >= 0; k--) {
              bandFill.lineTo(lowerPts[k].x, lowerPts[k].y);
            }
            bandFill.closePath();
            ctx.fillStyle = hexToRgba(midColor, isTF2 ? 0.022 : 0.035);
            ctx.fill(bandFill);
            ctx.restore();
          }

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = strokeW;
          if (isTF2) {
            ctx.setLineDash([4, 3]);
          }

          ctx.strokeStyle = hexToRgba(upColor, lineAlpha);
          ctx.stroke(upperPath);

          ctx.strokeStyle = hexToRgba(dnColor, lineAlpha);
          ctx.stroke(lowerPath);

          // Equilibrium dashed midline
          ctx.lineWidth = snapHairlineWidth(0.65, activeDpr).width;
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = hexToRgba(midColor, lineAlpha * 0.78);
          ctx.stroke(midPath);
          ctx.restore();
        }

        // Minimalist 2.1px solid dots for Crossover / Crossunder signals
        if (showSignals && signalMarkers.length > 0) {
          const dotR = Math.max(1.8, Math.min(2.8, 1.7 + baseLineWidth * 0.25));
          ctx.save();
          for (let m = 0; m < signalMarkers.length; m++) {
            const mk = signalMarkers[m];
            const mkCol = mk.kind === 'crossunder' ? upColor : dnColor;
            ctx.fillStyle = hexToRgba(mkCol, isTF2 ? 0.72 : 0.90);
            ctx.beginPath();
            ctx.arc(mk.x, mk.y, dotR, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // Clean borderless typography labels: OB · SELL / EQ / OS · BUY (resolved from latest point)
        if (showLabels) {
          const endPt = pts[pts.length - 1];
          const labelYUpper = lastDrawnIdx === pts.length - 1 ? lastYUpper : getY(endPt.upper);
          const labelYMid = lastDrawnIdx === pts.length - 1 ? lastYMid : getY(endPt.middle);
          const labelYLower = lastDrawnIdx === pts.length - 1 ? lastYLower : getY(endPt.lower);
          if (
            labelYUpper !== null &&
            labelYMid !== null &&
            labelYLower !== null
          ) {
            lastYUpper = labelYUpper;
            lastYMid = labelYMid;
            lastYLower = labelYLower;
          } else {
            lastYUpper = null;
          }
        }
        if (
          showLabels &&
          lastYUpper !== null &&
          lastYMid !== null &&
          lastYLower !== null
        ) {
          const rawFontSize = resolveIndicatorTfFontSize(
            settings,
            'obos',
            seriesItem.timeframeStr,
            isTF2 ? 2 : 1
          );
          const fontSize = getMtfFontSize(rawFontSize, seriesItem.timeframeStr);
          const tfSuffix = isMultiObOs ? ` ${seriesItem.timeframeStr.toUpperCase()}` : '';

          const sellTxt = `OB · SELL${tfSuffix}`;
          const sideTxt = `EQ${tfSuffix}`;
          const buyTxt = `OS · BUY${tfSuffix}`;

          ctx.save();
          ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

          const baseAnchorX = lastCandleX !== null ? lastCandleX : (lastDrawnX ?? maxRenderX - 24);
          const yOffset = isMultiObOs && isTF2 ? -(fontSize + 4) : 0;

          const drawLabel = (text: string, yCoord: number, color: string) => {
            const textW = ctx.measureText(text).width + 6;
            const ny = Math.max(fontSize + 4, Math.min(height - 34, yCoord + yOffset));
            if (maxRenderX - baseAnchorX >= 18) {
              const lx = Math.max(4, Math.min(baseAnchorX + 6, maxRenderX - textW - 4));
              drawIctCleanLabel(ctx, text, lx, ny, 'left', color, activeDpr, isTF2 ? 0.75 : 0.9);
            } else {
              const lx = Math.max(textW + 4, maxRenderX - 6);
              drawIctCleanLabel(ctx, text, lx, ny, 'right', color, activeDpr, isTF2 ? 0.75 : 0.9);
            }
          };

          drawLabel(sellTxt, lastYUpper, upColor);
          drawLabel(sideTxt, lastYMid, midColor);
          drawLabel(buyTxt, lastYLower, dnColor);
          ctx.restore();
        }
      });
    }
    };

    const renderLayerButterfly = () => {
      // 9. RENDER PATTERNS (Minimalist ICT Line-Driven Harmonic, Reversal & Continuation Motifs)
      //    + Pine Script RSI Divergence confirmation overlay (MTF follows Patterns exact TF slots)
      if (!isButterflyActive) return;

      const divergences = data.rsiDivergences || [];
      const summaries = data.rsiDivergenceSummaries || [];
      const patterns = data.butterflyPatterns || [];
      if (patterns.length === 0 && divergences.length === 0 && summaries.length === 0) return;

      const showPriceLines = settings.patternRsiShowPriceLines !== false;
      const showRsiLabels = settings.patternRsiShowLabels !== false;
      const showRsiTable = settings.patternRsiShowTable !== false;

      const distinctDivTfs = new Set(divergences.map((d) => `${d.tfSlot}:${d.timeframeStr}`));
      const isMultiDivTf = distinctDivTfs.size > 1 || summaries.length > 1;

      const getDivColor = (kind: string): string => {
        if (kind === 'regular_bull') return RSI_DIV_COLORS.BULL_COLOR;
        if (kind === 'hidden_bull') return RSI_DIV_COLORS.HIDDEN_BULL_COLOR;
        if (kind === 'regular_bear') return RSI_DIV_COLORS.BEAR_COLOR;
        return RSI_DIV_COLORS.HIDDEN_BEAR_COLOR;
      };

      const getLastSignalColor = (sig: string): string => {
        if (sig === 'Bullish') return RSI_DIV_COLORS.BULL_COLOR;
        if (sig === 'Hidden bull') return RSI_DIV_COLORS.HIDDEN_BULL_COLOR;
        if (sig === 'Bearish') return RSI_DIV_COLORS.BEAR_COLOR;
        if (sig === 'Hidden bear') return RSI_DIV_COLORS.HIDDEN_BEAR_COLOR;
        return '#d4d4d4';
      };

      // 9A. RSI Divergence lines on price + small labels (TF2 behind TF1)
      if ((showPriceLines || showRsiLabels) && divergences.length > 0) {
        const orderedDivs = [...divergences].sort((a, b) => {
          if (b.tfSlot !== a.tfSlot) return b.tfSlot - a.tfSlot;
          return a.currTime - b.currTime;
        });

        ctx.save();
        for (let i = 0; i < orderedDivs.length; i++) {
          const d = orderedDivs[i];
          const x1 = getX(d.prevTime);
          const y1 = getY(d.prevPrice);
          const x2 = getX(d.currTime);
          const y2 = getY(d.currPrice);
          if (
            x1 === null ||
            y1 === null ||
            x2 === null ||
            y2 === null ||
            !Number.isFinite(x1) ||
            !Number.isFinite(y1) ||
            !Number.isFinite(x2) ||
            !Number.isFinite(y2)
          ) {
            continue;
          }
          if (Math.max(x1, x2) < -40 || Math.min(x1, x2) > maxRenderX + 40) continue;

          const col = getDivColor(d.kind);
          const isTF2 = d.tfSlot === 2;
          const isHidden = d.kind === 'hidden_bull' || d.kind === 'hidden_bear';
          const isLive = Boolean(d.isForming);

          if (showPriceLines) {
            ctx.save();
            ctx.strokeStyle = hexToRgba(col, isTF2 ? 0.78 : isLive ? 0.92 : 0.95);
            ctx.lineWidth = snapLineWidth(isTF2 ? 1.15 : isLive ? 1.25 : 1.1, activeDpr).width;
            if (isHidden || isLive) {
              ctx.setLineDash(isLive ? [3, 2] : [4, 3]);
            }
            ctx.beginPath();
            ctx.moveTo(snapStrokeCoord(x1, activeDpr, 1), snapStrokeCoord(y1, activeDpr, 1));
            ctx.lineTo(snapStrokeCoord(x2, activeDpr, 1), snapStrokeCoord(y2, activeDpr, 1));
            ctx.stroke();
            ctx.restore();
          }

          if (showRsiLabels && x2 >= -30 && x2 <= maxRenderX + 30) {
            const isBullDiv = d.direction === 'bullish';
            const lblY = y2 + (isBullDiv ? 13 : -13);
            if (lblY >= -20 && lblY <= height + 20) {
              const liveMark = isLive ? '*' : '';
              const lblText = isMultiDivTf ? `${d.label}${liveMark} · ${d.timeframeStr}` : `${d.label}${liveMark}`;
              const divFontPx = Math.max(
                8,
                Math.min(10, Math.round(resolveIndicatorTfFontSize(settings, 'butterfly', d.timeframeStr, d.tfSlot) * 0.85))
              );
              const tx = snapTextCoord(x2, activeDpr);
              const ty = snapTextCoord(lblY, activeDpr);
              ctx.save();
              ctx.font = `700 ${divFontPx}px "Plus Jakarta Sans", sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = isBullDiv ? 'top' : 'bottom';
              const divRes = activeLabelRegistry.resolveVerticalStack({
                ctx,
                text: lblText,
                x: tx,
                y: ty,
                align: 'center',
                baseline: isBullDiv ? 'top' : 'bottom',
                fontSize: divFontPx,
                prefer: isBullDiv ? 'below' : 'above',
                gap: 2.5,
                maxSteps: 12,
              });
              const rtx = snapTextCoord(divRes.x, activeDpr);
              const rty = snapTextCoord(divRes.y, activeDpr);
              ctx.lineWidth = 2.6;
              ctx.lineJoin = 'round';
              ctx.strokeStyle = effectiveDark ? 'rgba(15, 17, 22, 0.88)' : 'rgba(255, 255, 255, 0.94)';
              ctx.strokeText(lblText, rtx, rty);
              ctx.fillStyle = hexToRgba(col, isTF2 ? 0.9 : 1);
              ctx.fillText(lblText, rtx, rty);
              ctx.restore();
            }
          }
        }
        ctx.restore();
      }

      if (patterns.length > 0) {
        const showFill = settings.butterflyShowFill !== false;
        const showRatios = settings.butterflyShowRatios !== false;
        const showArrow = settings.butterflyShowArrow !== false;
        const showPrz = settings.butterflyShowPrz !== false;
        const showInvalid = settings.butterflyShowInvalid !== false;
        const showTargets = settings.butterflyShowTargets !== false;
        const showPatternLabels = settings.patternShowLabels !== false;

        const textDark = themePalette.neutralInk;
        const subtleText = themePalette.subtleInk;
        const lineStrokeDark = hexToRgba(themePalette.neutralInk, 0.56);
        const isMultiBtf = patterns.some((p) => p.tfSlot === 1) &&
          patterns.some((p) => p.tfSlot === 2);

        // Infer symbol price decimals from visible candles
        let priceDecimals = 2;
        const sampleClose = lastCandle?.close ?? 100;
        if (sampleClose < 5) priceDecimals = 5;
        else if (sampleClose < 200) priceDecimals = 3;
        else priceDecimals = 2;
        for (let i = Math.max(0, candles.length - 12); i < candles.length; i++) {
          const s = String(candles[i].close);
          const dotIdx = s.indexOf('.');
          if (dotIdx !== -1) {
            priceDecimals = Math.max(priceDecimals, Math.min(5, s.length - dotIdx - 1));
          }
        }

        // Keep all detected patterns intact in data, but cap visual chart rendering to patternMaxVisible (default 2)
        const maxVisible = Math.max(1, Math.min(200, Math.round(settings.patternMaxVisible ?? 2)));
        const chronological = [...patterns].sort((a, b) => {
          const dt = a.D.time - b.D.time;
          if (dt !== 0) return dt;
          if (Boolean(a.isForming) !== Boolean(b.isForming)) {
            return a.isForming ? 1 : -1;
          }
          return b.tfSlot - a.tfSlot;
        });
        const visiblePatterns =
          chronological.length > maxVisible
            ? chronological.slice(chronological.length - maxVisible)
            : chronological;

        // Draw TF #2 behind TF #1
        const ordered = visiblePatterns.sort((a, b) => b.tfSlot - a.tfSlot);

        ordered.forEach((pat) => {
        const isChartPat = pat.category === 'reversal' || pat.category === 'continuation';
        const isHarm = !isChartPat;
        const isTF2 = pat.tfSlot === 2;
        const isBull = pat.direction === 'bullish';
        const isForming = Boolean(pat.isForming);

        // Resolve coordinates for all pattern points (4..9 points) or fallback to legacy X,A,B,C,D
        const rawPts =
          pat.points && pat.points.length >= 4
            ? pat.points
            : [
                { time: pat.X.time, price: pat.X.price, label: 'X' },
                { time: pat.A.time, price: pat.A.price, label: 'A' },
                { time: pat.B.time, price: pat.B.price, label: 'B' },
                { time: pat.C.time, price: pat.C.price, label: 'C' },
                { time: pat.D.time, price: pat.D.price, label: 'D' },
              ];

        const screenPts: Array<{ x: number; y: number; price: number; time: number; label?: string }> = [];
        let coordsValid = true;
        for (let idx = 0; idx < rawPts.length; idx++) {
          const rp = rawPts[idx];
          const rawX = getX(rp.time);
          const rawY = getY(rp.price);
          if (rawX === null || rawY === null || !Number.isFinite(rawX) || !Number.isFinite(rawY)) {
            coordsValid = false;
            break;
          }
          const adjX =
            idx === rawPts.length - 1 && pat.isProjected && screenPts.length >= 2
              ? Math.max(screenPts[screenPts.length - 1].x + 36, rawX)
              : rawX;
          screenPts.push({ x: adjX, y: rawY, price: rp.price, time: rp.time, label: rp.label });
        }
        if (!coordsValid || screenPts.length < 4) return;

        let minPxX = Infinity;
        let maxPxX = -Infinity;
        for (let idx = 0; idx < screenPts.length; idx++) {
          if (screenPts[idx].x < minPxX) minPxX = screenPts[idx].x;
          if (screenPts[idx].x > maxPxX) maxPxX = screenPts[idx].x;
        }
        if (maxPxX < -60 || minPxX > maxRenderX + 60) return;

        const ptLast = screenPts[screenPts.length - 1];
        const ptPrev = screenPts[screenPts.length - 2];
        const ptBRef = screenPts[Math.max(0, screenPts.length - 3)];
        const xD = ptLast.x;
        const yD = ptLast.y;
        const xC = ptPrev.x;
        const xB = ptBRef.x;

        const btfSlot: 1 | 2 = isTF2 ? 2 : 1;
        const rawWingColor = resolveIndicatorTfColor(
          settings,
          'butterfly',
          pat.timeframeStr,
          isChartPat ? (isBull ? 'chartBull' : 'chartBear') : (isBull ? 'bull' : 'bear'),
          btfSlot
        );
        const wingColor = resolveThemeLayerColor(
          rawWingColor,
          isTF2
            ? (isBull ? themePalette.bullTF2Ink : themePalette.bearTF2Ink)
            : (isBull ? themePalette.bullInk : themePalette.bearInk),
          effectiveDark
        );

        const rawFontSize = resolveIndicatorTfFontSize(
          settings,
          'butterfly',
          pat.timeframeStr,
          btfSlot
        );
        const fontSize = getMtfFontSize(rawFontSize, pat.timeframeStr);

        ctx.save();
        const thinBorder = snapHairlineWidth(0.9, activeDpr);
        const thinHairline = snapHairlineWidth(0.65, activeDpr);

        // 1. Wings / Pattern Envelope Geometry (Flat Quiet Fill + Crisp Hairlines + Tiny Solid Vertex Dots)
        const nPts = screenPts.length;
        if (isHarm) {
          const drawTri = (i1: number, i2: number, i3: number, alpha: number) => {
            if (i1 >= nPts || i2 >= nPts || i3 >= nPts) return;
            const p1 = screenPts[i1];
            const p2 = screenPts[i2];
            const p3 = screenPts[i3];
            ctx.fillStyle = hexToRgba(wingColor, alpha);
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.closePath();
            ctx.fill();
          };

          if (showFill) {
            const baseAlpha = isTF2 ? 0.08 : 0.12;
            const fillAlpha = isForming ? baseAlpha * 0.65 : baseAlpha;
            drawTri(0, 1, 2, fillAlpha);
            if (nPts === 4) {
              drawTri(1, 2, 3, fillAlpha * 0.85);
            } else if (nPts >= 5) {
              drawTri(2, 3, 4, fillAlpha);
            }
            if (nPts === 6) {
              drawTri(3, 4, 5, fillAlpha * 0.8);
            }
          }

          ctx.save();
          ctx.strokeStyle = hexToRgba(wingColor, isForming ? 0.68 : isTF2 ? 0.62 : 0.85);
          ctx.lineWidth = thinBorder.width;
          if (isForming) ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(screenPts[0].x, screenPts[0].y);
          for (let j = 1; j < nPts; j++) {
            ctx.lineTo(screenPts[j].x, screenPts[j].y);
          }
          ctx.stroke();
          ctx.restore();
        } else {
          const j0 = nPts >= 5 ? 1 : 0;

          let hi1 = -1;
          let hi2 = -1;
          let lo1 = -1;
          let lo2 = -1;
          for (let j = j0; j <= nPts - 2; j++) {
            const isHiPt = j > 0
              ? screenPts[j].price > screenPts[j - 1].price
              : screenPts[j].price > screenPts[j + 1].price;
            if (isHiPt) {
              if (hi1 < 0) hi1 = j;
              hi2 = j;
            } else {
              if (lo1 < 0) lo1 = j;
              lo2 = j;
            }
          }

          if (showFill && hi1 >= 0 && hi2 > hi1 && lo1 >= 0 && lo2 > lo1) {
            ctx.save();
            const envAlpha = isForming ? 0.06 : isTF2 ? 0.08 : 0.11;
            ctx.fillStyle = hexToRgba(wingColor, envAlpha);
            ctx.beginPath();
            ctx.moveTo(screenPts[hi1].x, screenPts[hi1].y);
            ctx.lineTo(screenPts[hi2].x, screenPts[hi2].y);
            ctx.lineTo(screenPts[lo2].x, screenPts[lo2].y);
            ctx.lineTo(screenPts[lo1].x, screenPts[lo1].y);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          ctx.save();
          ctx.strokeStyle = hexToRgba(wingColor, isForming ? 0.40 : 0.36);
          ctx.lineWidth = thinHairline.width;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(screenPts[j0].x, screenPts[j0].y);
          for (let j = j0 + 1; j < nPts; j++) {
            ctx.lineTo(screenPts[j].x, screenPts[j].y);
          }
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.strokeStyle = hexToRgba(wingColor, isForming ? 0.68 : 0.85);
          ctx.lineWidth = thinBorder.width;
          if (isForming) ctx.setLineDash([4, 3]);
          if (hi1 >= 0 && hi2 > hi1) {
            ctx.beginPath();
            ctx.moveTo(screenPts[hi1].x, screenPts[hi1].y);
            ctx.lineTo(screenPts[hi2].x, screenPts[hi2].y);
            ctx.stroke();
          }
          if (lo1 >= 0 && lo2 > lo1) {
            ctx.beginPath();
            ctx.moveTo(screenPts[lo1].x, screenPts[lo1].y);
            ctx.lineTo(screenPts[lo2].x, screenPts[lo2].y);
            ctx.stroke();
          }
          ctx.restore();

          const lvlPrice = pat.necklinePrice ?? screenPts[nPts - 3].price;
          const yLvl = getY(lvlPrice);
          if (yLvl !== null && Number.isFinite(yLvl)) {
            const lvlStart = screenPts[Math.max(j0, nPts - 5)].x;
            const crispLvlY = snapStrokeCoord(yLvl, activeDpr, thinHairline.physicalPx);
            ctx.save();
            ctx.strokeStyle = hexToRgba(wingColor, 0.68);
            ctx.lineWidth = thinHairline.width;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(snapTextCoord(lvlStart, activeDpr), crispLvlY);
            ctx.lineTo(snapTextCoord(xD + 16, activeDpr), crispLvlY);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Tiny solid vertex dots instead of concentric rings
        ctx.save();
        for (let j = 0; j < nPts; j++) {
          const sp = screenPts[j];
          if (sp.x < -12 || sp.x > maxRenderX + 12) continue;
          const isD = j === nPts - 1;
          ctx.fillStyle = hexToRgba(wingColor, isD ? 0.92 : 0.78);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, isD ? 2.4 : 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Anchor PRZ box directly to D coordinate so it stays fixed to chart candles when panning
        const przSpanW = Math.max(66, Math.min(108, Math.abs(xD - xB) * 0.65));
        const boxLeft = xD - przSpanW * 0.35;
        const boxRight = boxLeft + przSpanW;

        // 2. Retracement Zone strip near C for projected forming setups (Flat Wash + Hairlines)
        if (
          pat.isProjected &&
          pat.retracementLow !== undefined &&
          pat.retracementHigh !== undefined &&
          boxRight > boxLeft
        ) {
          const yRetTop = getY(pat.retracementHigh);
          const yRetBot = getY(pat.retracementLow);
          if (yRetTop !== null && yRetBot !== null && Number.isFinite(yRetTop) && Number.isFinite(yRetBot)) {
            const rTop = Math.min(yRetTop, yRetBot);
            const rH = Math.max(8, Math.abs(yRetBot - yRetTop));
            const rLeft = Math.min(xC + 10, boxLeft);
            const rRight = Math.max(rLeft + 68, boxRight);
            if (rRight > rLeft + 24 && rRight >= -20 && rLeft <= maxRenderX + 20) {
              ctx.save();
              const retRect = snapFillRect(rLeft, rTop, rRight - rLeft, rH, activeDpr);
              ctx.fillStyle = hexToRgba(wingColor, effectiveDark ? 0.09 : 0.08);
              ctx.fillRect(retRect.x, retRect.y, retRect.w, retRect.h);

              const retFont = Math.max(7, Math.round(fontSize * 0.78));
              ctx.font = `600 ${retFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
              ctx.fillStyle = hexToRgba(wingColor, 0.9);
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('Retracement zone', (rLeft + rRight) * 0.5, rTop + rH * 0.5);

              ctx.font = `500 ${Math.max(7, Math.round(fontSize * 0.75))}px "JetBrains Mono", monospace`;
              ctx.textAlign = 'left';
              ctx.fillStyle = subtleText;
              drawStackedFillText(ctx, `(${formatPrice(pat.retracementHigh, priceDecimals)})`, rRight + 4, rTop, {
                dpr: activeDpr,
                prefer: 'above',
                halo: 'auto',
              });
              drawStackedFillText(ctx, `(${formatPrice(pat.retracementLow, priceDecimals)})`, rRight + 4, rTop + rH, {
                dpr: activeDpr,
                prefer: 'below',
                halo: 'auto',
              });
              ctx.restore();
            }
          }
        }

        // 3. Minimalist Flat Borderless ICT POI / PRZ / Entry Box
        let przBounds: { top: number; bot: number } | null = null;
        const y127 = getY(pat.prz127);
        const y1414 = getY(pat.prz1414);
        const y1618 = getY(pat.prz1618);
        if (
          showPrz &&
          boxRight > boxLeft + 16 &&
          y127 !== null && y1618 !== null &&
          Number.isFinite(y127) && Number.isFinite(y1618)
        ) {
          const przTopY = Math.min(y127, y1618);
          const przBotY = Math.max(y127, y1618);
          const rawH = przBotY - przTopY;
          const przH = Math.max(14, rawH);
          const drawTop = rawH < 14 ? (przTopY + przBotY) * 0.5 - 7 : przTopY;

          if (drawTop + przH >= -20 && drawTop <= height + 20 && boxRight >= -20 && boxLeft <= maxRenderX + 20) {
            przBounds = { top: drawTop, bot: drawTop + przH };
            ctx.save();
            const przRect = snapFillRect(boxLeft, drawTop, boxRight - boxLeft, przH, activeDpr);
            ctx.fillStyle = hexToRgba(wingColor, effectiveDark ? 0.12 : 0.10);
            ctx.fillRect(przRect.x, przRect.y, przRect.w, przRect.h);

            const lineLeft = snapTextCoord(boxLeft - 10, activeDpr);
            const lineRight = snapTextCoord(boxRight + 6, activeDpr);

            if (y1414 !== null && Number.isFinite(y1414) && przH >= 22) {
              const crispMid = snapStrokeCoord(y1414, activeDpr, thinHairline.physicalPx);
              ctx.save();
              ctx.strokeStyle = hexToRgba(wingColor, 0.28);
              ctx.setLineDash([2, 3]);
              ctx.lineWidth = thinHairline.width;
              ctx.beginPath();
              ctx.moveTo(lineLeft, crispMid);
              ctx.lineTo(lineRight, crispMid);
              ctx.stroke();
              ctx.restore();
            }

            const przTextFont = Math.max(8, Math.round(fontSize * 0.88));
            ctx.font = `600 ${przTextFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
            ctx.fillStyle = hexToRgba(wingColor, 0.92);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const baseZoneWord = isChartPat ? 'ENTRY' : 'PRZ';
            const przLabel = isMultiBtf || !isSameChartTf(pat.timeframeStr)
              ? `${baseZoneWord} · ${pat.timeframeStr}`
              : baseZoneWord;
            drawStackedFillText(ctx, przLabel, (boxLeft + boxRight) * 0.5, drawTop + przH * 0.5, {
              dpr: activeDpr,
              prefer: isBull ? 'below' : 'above',
              halo: 'auto',
              fontSize: przTextFont,
              maxSteps: 14,
            });

            const tagFont = Math.max(7, Math.round(fontSize * 0.78));
            ctx.font = `500 ${tagFont}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            const isButterflyExact =
              pat.patternId === undefined || pat.patternId === 2 || pat.patternId === 13;

            const topPrzPrice = Math.max(pat.przHigh, pat.przLow);
            const botPrzPrice = Math.min(pat.przHigh, pat.przLow);
            const topButterflyPrice = Math.max(pat.prz127, pat.prz1618);
            const botButterflyPrice = Math.min(pat.prz127, pat.prz1618);
            const topButterflyRatio = pat.prz127 >= pat.prz1618 ? '1.272' : '1.618';
            const botButterflyRatio = pat.prz127 >= pat.prz1618 ? '1.618' : '1.272';

            const topLabel = isChartPat
              ? `Entry (${formatPrice(pat.entryPrice ?? pat.prz1414, priceDecimals)})`
              : isButterflyExact
                ? `${topButterflyRatio} (${formatPrice(topButterflyPrice, priceDecimals)})`
                : `PRZ (${formatPrice(topPrzPrice, priceDecimals)})`;
            const botLabel = isChartPat
              ? ''
              : isButterflyExact
                ? `${botButterflyRatio} (${formatPrice(botButterflyPrice, priceDecimals)})`
                : `(${formatPrice(botPrzPrice, priceDecimals)})`;

            const tagX = boxRight + 8;
            if (tagX >= -140 && tagX <= maxRenderX + 40) {
              ctx.fillStyle = subtleText;
              if (isChartPat) {
                drawStackedFillText(ctx, topLabel, tagX, drawTop + przH * 0.5, {
                  dpr: activeDpr,
                  prefer: 'auto',
                  halo: 'auto',
                  fontSize: tagFont,
                });
              } else {
                drawStackedFillText(ctx, topLabel, tagX, drawTop, {
                  dpr: activeDpr,
                  prefer: 'above',
                  halo: 'auto',
                  fontSize: tagFont,
                });
                if (botLabel) {
                  drawStackedFillText(ctx, botLabel, tagX, drawTop + przH, {
                    dpr: activeDpr,
                    prefer: 'below',
                    halo: 'auto',
                    fontSize: tagFont,
                  });
                }
              }
            }
            ctx.restore();
          }
        }

        // 4. Muted Dusty-Rose "SL / Invalid" Hairline + Clean Flat Price Tag
        let renderedInvalidY: number | null = null;
        if (showInvalid && boxRight > boxLeft) {
          const yInv = getY(pat.invalidPrice);
          if (yInv !== null && Number.isFinite(yInv) && yInv >= -30 && yInv <= height + 30) {
            renderedInvalidY = yInv;
            const invLeft = Math.min(xB, boxLeft - 36);
            const invLineRight = boxRight + 10;
            if (invLineRight > invLeft + 24 && invLineRight >= -120 && invLeft <= maxRenderX + 40) {
              ctx.save();
              const invCol = themePalette.invalidInk;
              const crispInvY = snapStrokeCoord(yInv, activeDpr, thinBorder.physicalPx);
              ctx.strokeStyle = hexToRgba(invCol, 0.85);
              ctx.lineWidth = thinBorder.width;
              ctx.beginPath();
              ctx.moveTo(snapTextCoord(invLeft, activeDpr), crispInvY);
              ctx.lineTo(snapTextCoord(invLineRight, activeDpr), crispInvY);
              ctx.stroke();

              const invFont = Math.max(7, Math.round(fontSize * 0.8));
              ctx.font = `600 ${invFont}px "Plus Jakarta Sans", sans-serif`;
              ctx.textAlign = 'left';
              ctx.textBaseline = 'bottom';
              ctx.fillStyle = hexToRgba(invCol, 0.92);
              drawStackedFillText(ctx, '· SL / Invalid', invLeft, yInv - 1.5, {
                dpr: activeDpr,
                prefer: isBull ? 'below' : 'above',
                halo: 'auto',
                fontSize: invFont,
              });

              const priceStr = formatPrice(pat.invalidPrice, priceDecimals);
              const tagFont = Math.max(7.5, Math.round(fontSize * 0.8));
              ctx.font = `600 ${tagFont}px "JetBrains Mono", monospace`;
              const textW = ctx.measureText(priceStr).width;
              const tagW = textW + 8;
              const tagH = tagFont + 5;
              const tagX = invLineRight + 2;
              const tagY = yInv - tagH * 0.5;
              const stackedTag = activeLabelRegistry.resolveBoxStack({
                left: tagX,
                top: tagY,
                width: tagW,
                height: tagH,
                prefer: isBull ? 'below' : 'above',
                gap: 2.5,
              });
              const crispTag = snapFillRect(tagX, stackedTag.top, tagW, tagH, activeDpr);

              ctx.fillStyle = hexToRgba(invCol, effectiveDark ? 0.16 : 0.12);
              ctx.fillRect(crispTag.x, crispTag.y, crispTag.w, crispTag.h);

              ctx.fillStyle = invCol;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(priceStr, crispTag.x + crispTag.w * 0.5, crispTag.y + crispTag.h * 0.5);
              ctx.restore();
            }
          }
        }

        // 5. Target Levels: TP1 / TP2 clean dashed hairlines
        if (showTargets && boxRight > boxLeft) {
          const targets = isChartPat
            ? [
                { tpLabel: 'TP1', ratio: '1.000', price: pat.tp1Price },
                { tpLabel: 'TP2', ratio: '1.618', price: pat.tp2Price },
              ]
            : [
                { tpLabel: 'TP1', ratio: '0.382', price: pat.tp1Price },
                { tpLabel: 'TP2', ratio: '0.618', price: pat.tp2Price },
              ];
          const tpLeft = boxLeft;
          const tpRight = boxRight + 22;
          if (tpRight > tpLeft + 20 && tpRight >= -140 && tpLeft <= maxRenderX + 40) {
            const tpFont = Math.max(7, Math.round(fontSize * 0.78));
            ctx.save();
            ctx.strokeStyle = lineStrokeDark;
            ctx.lineWidth = thinHairline.width;
            ctx.setLineDash([3, 3]);
            ctx.font = `500 ${tpFont}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            for (let tIdx = 0; tIdx < targets.length; tIdx++) {
              const tp = targets[tIdx];
              const yTp = getY(tp.price);
              if (yTp === null || !Number.isFinite(yTp) || yTp < -30 || yTp > height + 30) continue;

              const crispTpY = snapStrokeCoord(yTp, activeDpr, thinHairline.physicalPx);
              ctx.beginPath();
              ctx.moveTo(snapTextCoord(tpLeft, activeDpr), crispTpY);
              ctx.lineTo(snapTextCoord(tpRight, activeDpr), crispTpY);
              ctx.stroke();

              const lbl = `${tp.tpLabel} ${tp.ratio} (${formatPrice(tp.price, priceDecimals)})`;
              ctx.fillStyle = subtleText;
              drawStackedFillText(ctx, lbl, tpRight + 6, crispTpY, {
                dpr: activeDpr,
                prefer: isBull ? 'above' : 'below',
                halo: 'auto',
                fontSize: tpFont,
              });
            }
            ctx.restore();
          }
        }

        // 6. Clean Minimalist Reversal Projection Line + Chevron near D / Entry
        if (showArrow && xD + 40 >= -20 && xD <= maxRenderX + 40) {
          const yArrowStart = isChartPat
            ? (getY(pat.entryPrice ?? pat.D.price) ?? yD)
            : yD;
          const yTp1 = getY(pat.tp1Price);
          const arrowStartY = yArrowStart;
          const arrowEndY =
            yTp1 !== null && Number.isFinite(yTp1)
              ? (isBull ? Math.max(yArrowStart - 42, yTp1) : Math.min(yArrowStart + 42, yTp1))
              : (isBull ? yArrowStart - 34 : yArrowStart + 34);

          if (Math.abs(arrowEndY - arrowStartY) >= 12) {
            ctx.save();
            const arrowCol = isBull ? themePalette.bullInk : themePalette.bearInk;
            const cx = snapTextCoord(xD + 24, activeDpr);
            ctx.strokeStyle = hexToRgba(arrowCol, 0.85);
            ctx.lineWidth = snapLineWidth(1.05, activeDpr).width;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(cx, arrowStartY);
            ctx.lineTo(cx, arrowEndY);
            ctx.stroke();

            const dirY = isBull ? 1 : -1;
            ctx.beginPath();
            ctx.moveTo(cx - 3.5, arrowEndY + dirY * 4.5);
            ctx.lineTo(cx, arrowEndY);
            ctx.lineTo(cx + 3.5, arrowEndY + dirY * 4.5);
            ctx.stroke();
            ctx.restore();
          }
        }

        // 7. Clean Floating Fibonacci Ratios (Harmonic patterns)
        if (showRatios && isHarm) {
          if (nPts === 5 && (!pat.legRatios || pat.legRatios.length === 0 || pat.patternId === 2 || pat.patternId === 13 || pat.patternId === undefined)) {
            const p0 = screenPts[0];
            const p1 = screenPts[1];
            const p2 = screenPts[2];
            const p3 = screenPts[3];
            const p4 = screenPts[4];
            const ratios = [
              { x: (p0.x + p2.x) * 0.5, y: (p0.y + p2.y) * 0.5 + (isBull ? 8 : -8), val: pat.xbRatio.toFixed(3) },
              { x: (p1.x + p3.x) * 0.5, y: (p1.y + p3.y) * 0.5 + (isBull ? -8 : 8), val: pat.acRatio.toFixed(3) },
              { x: (p2.x + p4.x) * 0.5, y: (p2.y + p4.y) * 0.5 + (isBull ? 8 : -8), val: pat.bdRatio.toFixed(3) },
              { x: (p0.x + p4.x) * 0.5, y: (p0.y + p4.y) * 0.5 + (isBull ? 10 : -10), val: pat.xdRatio.toFixed(3) },
            ];
            const minSpan = Math.min(Math.hypot(p2.x - p0.x, p2.y - p0.y), Math.hypot(p4.x - p2.x, p4.y - p2.y));
            if (minSpan >= 28) {
              const ratioFont = Math.max(7, Math.round(fontSize * 0.8));
              ctx.save();
              ctx.font = `500 ${ratioFont}px "JetBrains Mono", monospace`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillStyle = subtleText;
              for (let rIdx = 0; rIdx < ratios.length; rIdx++) {
                const r = ratios[rIdx];
                if (r.x < -40 || r.x > maxRenderX + 40 || r.y < -30 || r.y > height + 30) continue;
                drawStackedFillText(ctx, r.val, r.x, r.y, {
                  dpr: activeDpr,
                  prefer: isBull ? 'below' : 'above',
                  halo: 'auto',
                  fontSize: ratioFont,
                });
              }
              ctx.restore();
            }
          } else if (pat.legRatios && pat.legRatios.length > 0) {
            const minLegSpan = Math.min(
              Math.hypot(screenPts[2].x - screenPts[0].x, screenPts[2].y - screenPts[0].y),
              Math.hypot(ptLast.x - ptBRef.x, ptLast.y - ptBRef.y)
            );
            if (minLegSpan >= 28) {
              const ratioFont = Math.max(7, Math.round(fontSize * 0.78));
              ctx.save();
              ctx.font = `500 ${ratioFont}px "JetBrains Mono", monospace`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillStyle = subtleText;
              for (let rIdx = 0; rIdx < pat.legRatios.length; rIdx++) {
                const lr = pat.legRatios[rIdx];
                const rx1 = getX(lr.x1Time);
                const ry1 = getY(lr.x1Price);
                const rx2 = getX(lr.x2Time);
                const ry2 = getY(lr.x2Price);
                if (rx1 === null || ry1 === null || rx2 === null || ry2 === null) continue;
                const mx = (rx1 + rx2) * 0.5;
                const my = (ry1 + ry2) * 0.5 + (isBull ? 8 : -8);
                if (mx < -40 || mx > maxRenderX + 40 || my < -30 || my > height + 30) continue;
                drawStackedFillText(
                  ctx,
                  lr.label ? lr.label : lr.ratio.toFixed(3),
                  mx,
                  my,
                  {
                    dpr: activeDpr,
                    prefer: isBull ? 'below' : 'above',
                    halo: 'auto',
                    fontSize: ratioFont,
                  }
                );
              }
              ctx.restore();
            }
          }
        }

        // 8. Clean Vertex Letters (X, A, B, C, D) + Minimalist Pattern Motif Label
        ctx.save();
        ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        let dLabelY = yD + (isBull ? fontSize * 0.9 + 5 : -(fontSize * 0.9 + 5));
        for (let pIdx = 0; pIdx < nPts; pIdx++) {
          const pm = screenPts[pIdx];
          if (!pm.label) continue;
          if (pm.x < -30 || pm.x > maxRenderX + 30) continue;
          const isTop =
            pIdx > 0
              ? pm.price > screenPts[pIdx - 1].price
              : pm.price > screenPts[pIdx + 1].price;
          const offsetY = isTop ? -(fontSize * 0.9 + 5) : (fontSize * 0.9 + 5);
          let rawLy = pm.y + offsetY;
          const isLastPt = pIdx === nPts - 1;
          if (isLastPt && przBounds && rawLy >= przBounds.top - 4 && rawLy <= przBounds.bot + 4) {
            rawLy = isBull
              ? przBounds.bot + fontSize * 0.75 + 5
              : przBounds.top - fontSize * 0.75 - 5;
          }
          if (isLastPt) {
            dLabelY = rawLy;
          }
          if (rawLy < -30 || rawLy > height + 30) continue;
          const sx = snapTextCoord(pm.x, activeDpr);
          const sy = snapTextCoord(rawLy, activeDpr);

          ctx.fillStyle = isLastPt ? wingColor : textDark;
          drawStackedFillText(ctx, pm.label, sx, sy, {
            dpr: activeDpr,
            prefer: isTop ? 'above' : 'below',
            halo: 'auto',
            fontSize,
          });
        }

        // Clean Pattern Motif Name Tag anchored at point D (no rounded pills)
        if (showPatternLabels && pat.patternName && xD >= -60 && xD <= maxRenderX + 60) {
          const badgeFont = Math.max(8, Math.round(fontSize * 0.88));
          const extraSuffix = pat.extraMatches && pat.extraMatches > 0 ? ` +${pat.extraMatches}` : '';
          const formSuffix = isForming ? ' · forming' : '';
          const divSuffix = pat.rsiDivergence ? ` · ${pat.rsiDivergence.label}` : '';
          const badgeText = `${isBull ? '▲' : '▼'} ${pat.patternName}${extraSuffix}${divSuffix}${formSuffix}`;
          ctx.font = `600 ${badgeFont}px "Plus Jakarta Sans", sans-serif`;
          const tw = ctx.measureText(badgeText).width;
          const bw = tw + 10;
          const bh = badgeFont + 6;

          const dIsTop = ptLast.price > ptPrev.price;
          let badgeCenterY = dLabelY + (dIsTop ? -(fontSize * 0.8 + bh * 0.5 + 4) : (fontSize * 0.8 + bh * 0.5 + 4));
          if (przBounds) {
            if (badgeCenterY + bh * 0.5 >= przBounds.top - 2 && badgeCenterY - bh * 0.5 <= przBounds.bot + 2) {
              badgeCenterY = dIsTop
                ? przBounds.top - bh * 0.5 - 6
                : przBounds.bot + bh * 0.5 + 6;
            }
          }
          if (renderedInvalidY !== null) {
            const minSep = bh * 0.5 + 14;
            if (Math.abs(badgeCenterY - renderedInvalidY) < minSep) {
              badgeCenterY = dIsTop
                ? Math.min(badgeCenterY, renderedInvalidY - minSep)
                : Math.max(badgeCenterY, renderedInvalidY + minSep);
            }
          }

          if (badgeCenterY >= -20 && badgeCenterY <= height + 20) {
            const bx = Math.max(4, Math.min(maxRenderX - bw - 4, xD - bw * 0.5));
            const by = badgeCenterY - bh * 0.5;
            const stackedBadge = activeLabelRegistry.resolveBoxStack({
              left: bx,
              top: by,
              width: bw,
              height: bh,
              prefer: dIsTop ? 'above' : 'below',
              gap: 2.5,
            });
            const tagRect = snapFillRect(bx, stackedBadge.top, bw, bh, activeDpr);

            ctx.fillStyle = hexToRgba(wingColor, effectiveDark ? 0.14 : 0.11);
            ctx.fillRect(tagRect.x, tagRect.y, tagRect.w, tagRect.h);

            ctx.fillStyle = wingColor;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badgeText, tagRect.x + tagRect.w * 0.5, tagRect.y + tagRect.h * 0.5);
          }
        }

        ctx.restore();

        ctx.restore();
      });
      }

      // 9B. RSI Divergence Summary Readout (transparent, compact, exact Rally SMC Pro style)
      if (showRsiTable && summaries.length > 0 && maxRenderX >= 170) {
        const headerFont = 9;
        const rowFont = 8.5;
        const rowGap = 13;
        const anchorX = maxRenderX - 10;

        const formatSigFull = (sig: string) =>
          sig === 'Bullish'
            ? 'BULLISH'
            : sig === 'Hidden bull'
              ? 'H.BULL'
              : sig === 'Bearish'
                ? 'BEARISH'
                : sig === 'Hidden bear'
                  ? 'H.BEAR'
                  : 'NONE';

        const formatSigShort = (sig: string) =>
          sig === 'Bullish'
            ? 'BULL'
            : sig === 'Hidden bull'
              ? 'HB'
              : sig === 'Bearish'
                ? 'BEAR'
                : sig === 'Hidden bear'
                  ? 'HS'
                  : '-';

        const getSigColor = (sig: string) =>
          sig === 'None' ? themePalette.subtleInk : getLastSignalColor(sig);

        if (summaries.length === 1) {
          const s = summaries[0];
          const tfLabel = s.timeframeStr ? s.timeframeStr.toUpperCase() : '';
          const rsiStr =
            s.currentRsi !== null && Number.isFinite(s.currentRsi) ? s.currentRsi.toFixed(1) : 'n/a';
          const sigCol = getSigColor(s.lastSignal);

          const headerFull = tfLabel
            ? `RSI DIV · ${tfLabel} · ${formatSigFull(s.lastSignal)}`
            : `RSI DIV · ${formatSigFull(s.lastSignal)}`;
          const headerCompact = tfLabel
            ? `RSI ${tfLabel} · ${formatSigFull(s.lastSignal)}`
            : `RSI · ${formatSigFull(s.lastSignal)}`;
          const rsiFull = `RSI (${s.rsiLength}) · ${rsiStr}`;
          const rsiCompact = `RSI · ${rsiStr}`;
          const countsFull = `B ${s.regularBullCount} · HB ${s.hiddenBullCount} · S ${s.regularBearCount} · HS ${s.hiddenBearCount}`;

          ctx.save();
          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          let estMaxW = ctx.measureText(headerFull).width;
          ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          estMaxW = Math.max(estMaxW, ctx.measureText(rsiFull).width, ctx.measureText(countsFull).width);

          const { startY, minSafeX } = resolveTopRightSummaryOrigin(estMaxW + 14);
          const maxAllowedW = Math.max(60, anchorX - minSafeX);

          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const hTxt = ctx.measureText(headerFull).width <= maxAllowedW ? headerFull : headerCompact;
          ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          const rTxt = ctx.measureText(rsiFull).width <= maxAllowedW ? rsiFull : rsiCompact;

          const curYStart = startY + 4;
          const ruleTop = curYStart - headerFont * 0.5 - 2;
          const ruleBot = curYStart + rowGap * 2 + rowFont * 0.5 + 2;

          if (ruleBot < height - 20) {
            const ruleX = snapStrokeCoord(maxRenderX - 5, activeDpr, 2);
            ctx.strokeStyle = hexToRgba(sigCol, 0.56);
            ctx.lineWidth = snapLineWidth(1.5, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(ruleX, ruleTop);
            ctx.lineTo(ruleX, ruleBot);
            ctx.stroke();

            let curY = curYStart;
            ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
            drawIctCleanLabel(ctx, hTxt, anchorX, curY, 'right', sigCol, activeDpr, 0.94);

            curY += rowGap;
            ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
            drawIctCleanLabel(ctx, rTxt, anchorX, curY, 'right', themePalette.neutralInk, activeDpr, 0.9);

            curY += rowGap;
            // Colored concise count tokens drawn right-to-left cleanly on transparent canvas
            const sepTxt = ' · ';
            const sepW = ctx.measureText(sepTxt).width;
            const tokens: Array<{ txt: string; col: string }> = [
              { txt: `B ${s.regularBullCount}`, col: RSI_DIV_COLORS.BULL_COLOR },
              { txt: `HB ${s.hiddenBullCount}`, col: RSI_DIV_COLORS.HIDDEN_BULL_COLOR },
              { txt: `S ${s.regularBearCount}`, col: RSI_DIV_COLORS.BEAR_COLOR },
              { txt: `HS ${s.hiddenBearCount}`, col: RSI_DIV_COLORS.HIDDEN_BEAR_COLOR },
            ];
            let cursorX = anchorX;
            for (let t = tokens.length - 1; t >= 0; t--) {
              const tok = tokens[t];
              const tokW = ctx.measureText(tok.txt).width;
              if (cursorX - tokW < minSafeX) break;
              drawIctCleanLabel(ctx, tok.txt, cursorX, curY, 'right', tok.col, activeDpr, 0.92, true);
              cursorX -= tokW;
              if (t > 0 && cursorX - sepW >= minSafeX) {
                drawIctCleanLabel(ctx, sepTxt, cursorX, curY, 'right', themePalette.mutedInk, activeDpr, 0.55, true);
                cursorX -= sepW;
              }
            }

            topRightSummaryNextY = Math.max(topRightSummaryNextY, ruleBot + 6);
          }
          ctx.restore();
        } else {
          // Multi-Timeframe transparent compact readout
          const refLen = summaries[0].rsiLength;
          const mtfHeader = `RSI DIV · MTF (${refLen})`;
          const formattedRows = summaries.map((s) => {
            const tfLabel = s.timeframeStr ? s.timeframeStr.toUpperCase() : '';
            const rsiStr =
              s.currentRsi !== null && Number.isFinite(s.currentRsi) ? s.currentRsi.toFixed(1) : 'n/a';
            const full = `${tfLabel} · ${rsiStr} · B${s.regularBullCount} HB${s.hiddenBullCount} S${s.regularBearCount} HS${s.hiddenBearCount} · ${formatSigFull(s.lastSignal)}`;
            const compact = `${tfLabel} · ${rsiStr} · ${formatSigShort(s.lastSignal)}`;
            return { full, compact, col: getSigColor(s.lastSignal) };
          });

          ctx.save();
          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          let estMaxW = ctx.measureText(mtfHeader).width;
          ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          for (const fr of formattedRows) {
            estMaxW = Math.max(estMaxW, ctx.measureText(fr.full).width);
          }

          const { startY, minSafeX } = resolveTopRightSummaryOrigin(estMaxW + 14);
          const maxAllowedW = Math.max(60, anchorX - minSafeX);

          const curYStart = startY + 4;
          const ruleTop = curYStart - headerFont * 0.5 - 2;
          const ruleBot = curYStart + rowGap * formattedRows.length + rowFont * 0.5 + 2;

          if (ruleBot < height - 20) {
            const primaryAccent = formattedRows[0]?.col || themePalette.subtleInk;
            const ruleX = snapStrokeCoord(maxRenderX - 5, activeDpr, 2);
            ctx.strokeStyle = hexToRgba(primaryAccent, 0.56);
            ctx.lineWidth = snapLineWidth(1.5, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(ruleX, ruleTop);
            ctx.lineTo(ruleX, ruleBot);
            ctx.stroke();

            ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
            const hTxt = ctx.measureText(mtfHeader).width <= maxAllowedW ? mtfHeader : 'RSI DIV MTF';
            drawIctCleanLabel(ctx, hTxt, anchorX, curYStart, 'right', themePalette.neutralInk, activeDpr, 0.92);

            let curY = curYStart;
            ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
            for (const fr of formattedRows) {
              curY += rowGap;
              const txt = ctx.measureText(fr.full).width <= maxAllowedW ? fr.full : fr.compact;
              drawIctCleanLabel(ctx, txt, anchorX, curY, 'right', fr.col, activeDpr, 0.9);
            }

            topRightSummaryNextY = Math.max(topRightSummaryNextY, ruleBot + 6);
          }
          ctx.restore();
        }
      }
    };

    const renderLayerCandlePatterns = () => {
      if (!isCandlePatternsActive || !data.candlePatterns || data.candlePatterns.length === 0) return;

      const patterns = data.candlePatterns;
      const labelMode = settings.candlePatternLabelMode || 'SHORT';
      const showTf = settings.candlePatternShowTimeframe !== false;
      const showBoxes = Boolean(settings.candlePatternShowBoxes);
      const showCeLine = Boolean(settings.candlePatternShowCeLine);

      const distinctTfs = new Set(patterns.map((p) => (p.timeframeStr || '').toLowerCase()).filter(Boolean));
      const isMultiTf = distinctTfs.size > 1;

      const barSpacing = Math.max(1.5, Math.abs(timeAffine?.barSpacing ?? 8));
      const halfBar = Math.max(2, Math.min(12, barSpacing * 0.42));
      const isUltraZoomedOut = barSpacing < 3.0;
      const isCompactZoom = barSpacing < 5.5;

      const toRgba = (hex: string, alpha: number) => {
        const [r, g, b] = parseColorRgb(hex);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      };

      interface LabelRect { x1: number; x2: number; y1: number; y2: number }
      const placedAbove: LabelRect[] = [];
      const placedBelow: LabelRect[] = [];

      const overlapsAny = (rect: LabelRect, list: LabelRect[]) => {
        for (let k = list.length - 1; k >= 0; k--) {
          const o = list[k];
          if (rect.x1 < o.x2 + 4 && rect.x2 > o.x1 - 4 && rect.y1 < o.y2 + 2 && rect.y2 > o.y1 - 2) {
            return true;
          }
        }
        return false;
      };

      ctx.save();
      ctx.textBaseline = 'middle';

      for (let idx = 0; idx < patterns.length; idx++) {
        const p = patterns[idx];
        const xEnd = getX(p.time);
        if (xEnd === null || xEnd < -40 || xEnd > maxRenderX + 30) continue;

        const isBull = p.direction === 'bullish';
        const baseColor = resolveIndicatorTfColor(
          settings,
          'candle_patterns',
          p.timeframeStr,
          isBull ? 'bull' : 'bear',
          p.tfSlot
        );
        const tfFontSize = resolveIndicatorTfFontSize(
          settings,
          'candle_patterns',
          p.timeframeStr,
          p.tfSlot
        );

        const yAnchor = getY(p.anchorPrice);
        if (yAnchor === null || yAnchor < -30 || yAnchor > height + 30) continue;

        // Optional minimal hairline box (default OFF)
        if (showBoxes && p.boxTop !== undefined && p.boxBottom !== undefined && barSpacing >= 4.5) {
          const xStartRaw = getX(p.startTime);
          const xStart = xStartRaw !== null ? xStartRaw : xEnd - (p.barsCount - 1) * barSpacing;
          const yTop = getY(p.boxTop);
          const yBot = getY(p.boxBottom);
          if (yTop !== null && yBot !== null) {
            const left = Math.min(xStart, xEnd) - halfBar;
            const right = Math.max(xStart, xEnd) + halfBar;
            const topY = Math.min(yTop, yBot);
            const boxH = Math.max(2, Math.abs(yBot - yTop));
            ctx.save();
            ctx.fillStyle = toRgba(baseColor, effectiveDark ? 0.08 : 0.065);
            ctx.fillRect(left, topY, Math.max(4, right - left), boxH);
            ctx.restore();
          }
        }

        // Optional minimal 50% CE dotted tick (default OFF)
        if (
          showCeLine &&
          p.cePrice !== undefined &&
          barSpacing >= 6 &&
          (p.pattern === 'pin_bar' ||
            p.pattern === 'hammer' ||
            p.pattern === 'shooting_star' ||
            p.pattern === 'marubozu')
        ) {
          const yCe = getY(p.cePrice);
          if (yCe !== null && yCe > 4 && yCe < height - 4) {
            const ceEnd = Math.min(maxRenderX, xEnd + Math.max(halfBar + 4, barSpacing * 1.6));
            ctx.save();
            ctx.strokeStyle = toRgba(baseColor, 0.48);
            ctx.lineWidth = 0.8;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(xEnd - halfBar * 0.4, yCe);
            ctx.lineTo(ceEnd, yCe);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Minimal directional pointer triangle
        const isBelow = isBull;
        const triSize = isCompactZoom ? 2.4 : 3.0;
        const gapFromCandle = isCompactZoom ? 4 : 5.5;
        const triTipY = isBelow ? yAnchor + gapFromCandle : yAnchor - gapFromCandle;
        const triBaseY = isBelow ? triTipY + triSize + 0.8 : triTipY - triSize - 0.8;

        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.moveTo(xEnd, triTipY);
        ctx.lineTo(xEnd - triSize, triBaseY);
        ctx.lineTo(xEnd + triSize, triBaseY);
        ctx.closePath();
        ctx.fill();

        if (isUltraZoomedOut) continue;

        // Ultra-clean borderless typographic label matching MasterFX other indicators
        const coreLabel =
          labelMode === 'FULL' && !isCompactZoom ? p.name : p.shortCode;
        const tfSuffix =
          showTf && p.timeframeStr && (isMultiTf || !isSameChartTf(p.timeframeStr))
            ? ` ${p.timeframeStr}`
            : '';
        const labelText = `${coreLabel}${tfSuffix}`;

        const effFont = isCompactZoom ? Math.max(6.5, tfFontSize - 1) : tfFontSize;
        ctx.font = `600 ${effFont}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
        const textW = ctx.measureText(labelText).width;
        const textH = effFont + 2;

        const labelCenterX = Math.max(
          textW * 0.5 + 3,
          Math.min(maxRenderX - textW * 0.5 - 3, xEnd)
        );
        let labelCenterY = isBelow
          ? triBaseY + textH * 0.5 + 2
          : triBaseY - textH * 0.5 - 2;

        const list = isBelow ? placedBelow : placedAbove;
        let attempts = 0;
        while (attempts < 3) {
          const rect: LabelRect = {
            x1: labelCenterX - textW * 0.5,
            x2: labelCenterX + textW * 0.5,
            y1: labelCenterY - textH * 0.5,
            y2: labelCenterY + textH * 0.5,
          };
          if (!overlapsAny(rect, list)) break;
          labelCenterY += isBelow ? textH + 2.5 : -(textH + 2.5);
          attempts += 1;
        }

        // Skip crowded/offscreen label instead of piling boxes across the chart
        if (attempts >= 3 || labelCenterY < 8 || labelCenterY > height - 8) continue;

        list.push({
          x1: labelCenterX - textW * 0.5,
          x2: labelCenterX + textW * 0.5,
          y1: labelCenterY - textH * 0.5,
          y2: labelCenterY + textH * 0.5,
        });

        ctx.textAlign = 'center';
        ctx.fillStyle = effectiveDark
          ? mixRgbHex(baseColor, '#ffffff', 0.32)
          : mixRgbHex(baseColor, '#131722', 0.12);
        const stackedPat = drawStackedFillText(ctx, labelText, labelCenterX, labelCenterY, {
          dpr: activeDpr,
          prefer: isBelow ? 'below' : 'above',
          halo: 'auto',
          fontSize: effFont,
          gap: 2.5,
          padX: 3,
          padY: 1.5,
          maxSteps: 10,
          skipIfNoSpace: true,
        });
        if (stackedPat && !stackedPat.collided) {
          list.push({
            x1: stackedPat.rect.left,
            x2: stackedPat.rect.right,
            y1: stackedPat.rect.top,
            y2: stackedPat.rect.bottom,
          });
        }
      }

      ctx.restore();
    };

    const renderLayerBbma = () => {
      // 16. RENDER BBMA OMA ALLY — MasterFX Institutional ICT/SMC Edition
      //     (BB20 Volatility Envelope + MA5/10 Supply/Demand Corridors + EMA50 Macro Spine + POI Execution Zones)
      if (!isBbmaActive || !data.bbmaSignals || data.bbmaSignals.length === 0) return;

      const showBands = settings.bbmaShowBands !== false;
      const showBbFill = settings.bbmaShowBbFill !== false;
      const showMaHigh = settings.bbmaShowMaHigh !== false;
      const showMaLow = settings.bbmaShowMaLow !== false;
      const showEma50 = settings.bbmaShowEma50 !== false;
      const showSignals = settings.bbmaShowSignals !== false;
      const showTpWajib = settings.bbmaShowTpWajib !== false;
      const showDashboard = settings.bbmaShowDashboard !== false;
      const baseLineWidth = Math.max(0.7, Math.min(5, Number(settings.bbmaLineWidth ?? 1.25)));

      const lastCandleX = getX(lastCandle.time);
      const isMultiBbma = data.bbmaSignals.length > 1;
      const barSpacing = Math.max(1.5, Math.abs(timeAffine?.barSpacing ?? 8));
      const halfBar = Math.max(1.5, Math.min(8, barSpacing * 0.44));
      const isCompactZoom = barSpacing < 4.5;
      const isUltraZoomedOut = barSpacing < 2.2;

      // Only migrate old washed-out palette hexes; preserve official Oma Ally MT4 colors & user picks
      const BBMA_MUTED_OLD_HEXES = new Set<string>([
        '#a85c60',
        '#b07d4f',
        '#52796f',
        '#78716c',
      ]);
      const resolveBbmaLayerColor = (
        settingColor: string | undefined,
        officialColor: string
      ): string => {
        const cleaned = settingColor?.trim();
        if (!cleaned || BBMA_MUTED_OLD_HEXES.has(cleaned.toLowerCase())) {
          return officialColor;
        }
        return cleaned;
      };

      const ma5HiCol = resolveBbmaLayerColor(settings.bbmaMa5HiColor, '#dc2626');
      const ma10HiCol = resolveBbmaLayerColor(
        settings.bbmaMa10HiColor,
        effectiveDark ? '#facc15' : '#ca8a04'
      );
      const ma5LoCol = resolveBbmaLayerColor(settings.bbmaMa5LoColor, '#d946ef');
      const rawMa10Lo = settings.bbmaMa10LoColor?.trim().toLowerCase();
      const ma10LoCol =
        !rawMa10Lo || BBMA_MUTED_OLD_HEXES.has(rawMa10Lo) || rawMa10Lo === '#0891b2' || rawMa10Lo === '#475569'
          ? effectiveDark
            ? '#f8fafc' // White on dark chart (authentic MT4 Oma Ally)
            : '#0e7490' // Legible cyan-teal on light chart
          : settings.bbmaMa10LoColor!.trim();
      const ema50Col = resolveBbmaLayerColor(
        settings.bbmaEma50Color,
        effectiveDark ? '#22d3ee' : '#059669'
      );
      const midBbCol = resolveBbmaLayerColor(
        settings.bbmaBbMidColorTF1,
        effectiveDark ? '#38bdf8' : '#0284c7'
      );

      interface BbmaRect {
        x1: number;
        x2: number;
        y1: number;
        y2: number;
      }
      const placedAbove: BbmaRect[] = [];
      const placedBelow: BbmaRect[] = [];
      const overlapsBbma = (r: BbmaRect, list: BbmaRect[]) => {
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          if (r.x1 < o.x2 + 3 && r.x2 + 3 > o.x1 && r.y1 < o.y2 + 2 && r.y2 + 2 > o.y1) {
            return true;
          }
        }
        return false;
      };

      // Render HTF series first (slot 2) so primary TF (slot 1) sits crisply on top
      const orderedBbma = [...data.bbmaSignals].sort((a, b) => b.tfSeconds - a.tfSeconds);

      // Visible-range culling: only project points inside visible window + buffer
      let bbmaVisStartIdx = 0;
      let bbmaVisEndIdx = candles.length - 1;
      let bbmaHasVisRange = false;
      try {
        const vr = timeScale.getVisibleLogicalRange();
        if (
          vr &&
          typeof vr.from === 'number' &&
          typeof vr.to === 'number' &&
          Number.isFinite(vr.from) &&
          Number.isFinite(vr.to)
        ) {
          bbmaVisStartIdx = Math.max(0, Math.floor(vr.from) - 24);
          bbmaVisEndIdx = Math.min(candles.length - 1, Math.ceil(vr.to) + 12);
          bbmaHasVisRange = true;
        }
      } catch {
        // fallback to full range
      }
      const bbmaHasVisibleCandles = !bbmaHasVisRange || bbmaVisEndIdx >= bbmaVisStartIdx;
      const bbmaVisStartTime =
        bbmaHasVisRange && bbmaHasVisibleCandles ? candles[bbmaVisStartIdx].time : -Infinity;
      const bbmaVisEndTime =
        bbmaHasVisRange && bbmaHasVisibleCandles ? candles[bbmaVisEndIdx].time : Infinity;

      const rightEdgeLabelAnchors: Array<{ y: number; text: string; color: string }> = [];

      if (bbmaHasVisibleCandles) {
        orderedBbma.forEach((seriesItem) => {
          const pts = seriesItem.points;
          if (!pts || pts.length < 2) return;

          const isPrimary = seriesItem.tfSlot === 1;
          const slotIdx: 1 | 2 = isPrimary ? 1 : 2;
          const drawBands = showBands;
          const drawMaHi = isPrimary && showMaHigh;
          const drawMaLo = isPrimary && showMaLow;
          const drawEma = showEma50;
          const drawAnyLine = drawBands || drawMaHi || drawMaLo || drawEma;
          if (!drawAnyLine && !showSignals) return;

          const bbColor = resolveBbmaLayerColor(
            resolveIndicatorTfColor(settings, 'bbma', seriesItem.timeframeStr, 'bb', slotIdx),
            isPrimary ? themePalette.subtleInk : themePalette.mutedInk
          );
          const bullColor = resolveBbmaLayerColor(
            resolveIndicatorTfColor(settings, 'bbma', seriesItem.timeframeStr, 'bull', slotIdx),
            isPrimary ? themePalette.bullInk : themePalette.bullTF2Ink
          );
          const bearColor = resolveBbmaLayerColor(
            resolveIndicatorTfColor(settings, 'bbma', seriesItem.timeframeStr, 'bear', slotIdx),
            isPrimary ? themePalette.bearInk : themePalette.bearTF2Ink
          );

          const topPath = drawBands ? new Path2D() : null;
          const midPath = drawBands ? new Path2D() : null;
          const lowPath = drawBands ? new Path2D() : null;
          const ma5HiPath = drawMaHi ? new Path2D() : null;
          const ma10HiPath = drawMaHi ? new Path2D() : null;
          const ma5LoPath = drawMaLo ? new Path2D() : null;
          const ma10LoPath = drawMaLo ? new Path2D() : null;
          const ema50Path = drawEma ? new Path2D() : null;

          const topFillPts: Array<{ x: number; y: number }> = [];
          const lowFillPts: Array<{ x: number; y: number }> = [];
          const ma5HiFillPts: Array<{ x: number; y: number }> = [];
          const ma10HiFillPts: Array<{ x: number; y: number }> = [];
          const ma5LoFillPts: Array<{ x: number; y: number }> = [];
          const ma10LoFillPts: Array<{ x: number; y: number }> = [];

          let hasStarted = false;
          let lastDrawnX: number | null = null;
          let lastDrawnIdx = -1;
          let lastYTop: number | null = null;
          let lastYMid: number | null = null;
          let lastYLow: number | null = null;
          let lastYMa5Hi: number | null = null;
          let lastYMa10Hi: number | null = null;
          let lastYMa5Lo: number | null = null;
          let lastYMa10Lo: number | null = null;
          let lastYEma50: number | null = null;

          interface BbmaMarkerMeta {
            x: number;
            y: number;
            label: string;
            kind: NonNullable<SmcBbmaBarPoint['signal']>;
            dir: 'bullish' | 'bearish';
            isZeroLoss: boolean;
            ma5High: number;
            ma10High: number;
            ma5Low: number;
            ma10Low: number;
            midBb: number;
          }
          const markers: BbmaMarkerMeta[] = [];

          let loopStart = 0;
          if (bbmaHasVisRange) {
            let lo = 0;
            let hi = pts.length - 1;
            let startPIdx = 0;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              if (pts[mid].time <= bbmaVisStartTime) {
                startPIdx = mid;
                lo = mid + 1;
              } else {
                hi = mid - 1;
              }
            }
            loopStart = Math.max(0, startPIdx - 1);
          }

          for (let i = loopStart; i < pts.length; i++) {
            const pt = pts[i];
            const isBoundaryPt = i === loopStart || i === pts.length - 1 || pt.time >= bbmaVisEndTime;

            if (drawAnyLine) {
              const x = getX(pt.time);
              if (x !== null && Number.isFinite(x)) {
                // Sub-pixel decimation when zoomed far out over long candle history (preserves boundaries & signals)
                const skipSubPixelLine =
                  !isBoundaryPt &&
                  hasStarted &&
                  lastDrawnX !== null &&
                  isUltraZoomedOut &&
                  Math.abs(x - lastDrawnX) < 0.85;
                if (!skipSubPixelLine) {
                const yT = drawBands ? getY(pt.topBb) : 0;
                const yM = drawBands ? getY(pt.midBb) : 0;
                const yL = drawBands ? getY(pt.lowBb) : 0;
                const y5H = drawMaHi ? getY(pt.ma5High) : 0;
                const y10H = drawMaHi ? getY(pt.ma10High) : 0;
                const y5L = drawMaLo ? getY(pt.ma5Low) : 0;
                const y10L = drawMaLo ? getY(pt.ma10Low) : 0;
                const yE50 = drawEma ? getY(pt.ema50) : 0;

                const coordsValid =
                  (!drawBands ||
                    (yT !== null &&
                      yM !== null &&
                      yL !== null &&
                      Number.isFinite(yT) &&
                      Number.isFinite(yM) &&
                      Number.isFinite(yL))) &&
                  (!drawMaHi || (y5H !== null && y10H !== null && Number.isFinite(y5H) && Number.isFinite(y10H))) &&
                  (!drawMaLo || (y5L !== null && y10L !== null && Number.isFinite(y5L) && Number.isFinite(y10L))) &&
                  (!drawEma || (yE50 !== null && Number.isFinite(yE50)));

                if (coordsValid) {
                  if (!hasStarted) {
                    if (drawBands) {
                      topPath!.moveTo(x, yT!);
                      midPath!.moveTo(x, yM!);
                      lowPath!.moveTo(x, yL!);
                    }
                    if (drawMaHi) {
                      ma5HiPath!.moveTo(x, y5H!);
                      ma10HiPath!.moveTo(x, y10H!);
                    }
                    if (drawMaLo) {
                      ma5LoPath!.moveTo(x, y5L!);
                      ma10LoPath!.moveTo(x, y10L!);
                    }
                    if (drawEma) {
                      ema50Path!.moveTo(x, yE50!);
                    }
                    hasStarted = true;
                  } else {
                    if (drawBands) {
                      topPath!.lineTo(x, yT!);
                      midPath!.lineTo(x, yM!);
                      lowPath!.lineTo(x, yL!);
                    }
                    if (drawMaHi) {
                      ma5HiPath!.lineTo(x, y5H!);
                      ma10HiPath!.lineTo(x, y10H!);
                    }
                    if (drawMaLo) {
                      ma5LoPath!.lineTo(x, y5L!);
                      ma10LoPath!.lineTo(x, y10L!);
                    }
                    if (drawEma) {
                      ema50Path!.lineTo(x, yE50!);
                    }
                  }
                  if (isPrimary && drawBands && showBbFill) {
                    topFillPts.push({ x, y: yT! });
                    lowFillPts.push({ x, y: yL! });
                  }
                  if (drawMaHi) {
                    ma5HiFillPts.push({ x, y: y5H! });
                    ma10HiFillPts.push({ x, y: y10H! });
                  }
                  if (drawMaLo) {
                    ma5LoFillPts.push({ x, y: y5L! });
                    ma10LoFillPts.push({ x, y: y10L! });
                  }
                  lastDrawnX = x;
                  lastDrawnIdx = i;
                  if (drawBands) {
                    lastYTop = yT;
                    lastYMid = yM;
                    lastYLow = yL;
                  }
                  if (drawMaHi) {
                    lastYMa5Hi = y5H;
                    lastYMa10Hi = y10H;
                  }
                  if (drawMaLo) {
                    lastYMa5Lo = y5L;
                    lastYMa10Lo = y10L;
                  }
                  if (drawEma) {
                    lastYEma50 = yE50;
                  }
                }
                }
              }
            }

            if (showSignals && pt.signal && pt.signalLabel && pt.signalDirection && pt.signalPrice !== undefined) {
              const sx = getX(pt.signalTime ?? pt.time);
              if (sx !== null && Number.isFinite(sx) && sx >= -28 && sx <= maxRenderX + 20) {
                const sy = getY(pt.signalPrice);
                if (sy !== null && Number.isFinite(sy) && sy >= -20 && sy <= height + 20) {
                  markers.push({
                    x: sx,
                    y: sy,
                    label: pt.signalLabel,
                    kind: pt.signal,
                    dir: pt.signalDirection,
                    isZeroLoss: Boolean(pt.isZeroLoss),
                    ma5High: pt.ma5High,
                    ma10High: pt.ma10High,
                    ma5Low: pt.ma5Low,
                    ma10Low: pt.ma10Low,
                    midBb: pt.midBb,
                  });
                }
              }
            }

            if (bbmaHasVisRange && pt.time > bbmaVisEndTime) {
              break;
            }
          }

          // Extend HTF line cleanly to the last base candle
          const projectedRightX =
            lastDrawnIdx === pts.length - 1 &&
            seriesItem.tfSeconds > gran &&
            lastCandleX !== null &&
            lastDrawnX !== null &&
            lastCandleX > lastDrawnX + 0.5
              ? lastCandleX
              : null;

          if (hasStarted && projectedRightX !== null) {
            if (drawBands && lastYTop !== null && lastYMid !== null && lastYLow !== null) {
              topPath!.lineTo(projectedRightX, lastYTop);
              midPath!.lineTo(projectedRightX, lastYMid);
              lowPath!.lineTo(projectedRightX, lastYLow);
              if (isPrimary && showBbFill) {
                topFillPts.push({ x: projectedRightX, y: lastYTop });
                lowFillPts.push({ x: projectedRightX, y: lastYLow });
              }
            }
            if (drawMaHi && lastYMa5Hi !== null && lastYMa10Hi !== null) {
              ma5HiPath!.lineTo(projectedRightX, lastYMa5Hi);
              ma10HiPath!.lineTo(projectedRightX, lastYMa10Hi);
              ma5HiFillPts.push({ x: projectedRightX, y: lastYMa5Hi });
              ma10HiFillPts.push({ x: projectedRightX, y: lastYMa10Hi });
            }
            if (drawMaLo && lastYMa5Lo !== null && lastYMa10Lo !== null) {
              ma5LoPath!.lineTo(projectedRightX, lastYMa5Lo);
              ma10LoPath!.lineTo(projectedRightX, lastYMa10Lo);
              ma5LoFillPts.push({ x: projectedRightX, y: lastYMa5Lo });
              ma10LoFillPts.push({ x: projectedRightX, y: lastYMa10Lo });
            }
            if (drawEma && lastYEma50 !== null) {
              ema50Path!.lineTo(projectedRightX, lastYEma50);
            }
            lastDrawnX = projectedRightX;
          }

          if (hasStarted) {
            // 1. Subtle Institutional Volatility Envelope (BB20) Wash
            if (isPrimary && drawBands && showBbFill && topFillPts.length >= 2 && lowFillPts.length >= 2) {
              ctx.save();
              const bandFill = new Path2D();
              let minYEnv = Infinity;
              let maxYEnv = -Infinity;
              bandFill.moveTo(topFillPts[0].x, topFillPts[0].y);
              for (let k = 0; k < topFillPts.length; k++) {
                if (k > 0) bandFill.lineTo(topFillPts[k].x, topFillPts[k].y);
                if (topFillPts[k].y < minYEnv) minYEnv = topFillPts[k].y;
              }
              for (let k = lowFillPts.length - 1; k >= 0; k--) {
                bandFill.lineTo(lowFillPts[k].x, lowFillPts[k].y);
                if (lowFillPts[k].y > maxYEnv) maxYEnv = lowFillPts[k].y;
              }
              bandFill.closePath();

              if (Number.isFinite(minYEnv) && Number.isFinite(maxYEnv) && maxYEnv > minYEnv + 12) {
                const envGrad = ctx.createLinearGradient(0, minYEnv, 0, maxYEnv);
                const edgeA = effectiveDark ? 0.048 : 0.036;
                const centerA = effectiveDark ? 0.012 : 0.008;
                envGrad.addColorStop(0, hexToRgba(bbColor, edgeA));
                envGrad.addColorStop(0.5, hexToRgba(bbColor, centerA));
                envGrad.addColorStop(1, hexToRgba(bbColor, edgeA));
                ctx.fillStyle = envGrad;
              } else {
                ctx.fillStyle = hexToRgba(bbColor, effectiveDark ? 0.032 : 0.024);
              }
              ctx.fill(bandFill);
              ctx.restore();
            }

            // 2. Institutional Supply (MA5/10 High) & Demand (MA5/10 Low) Corridors
            if (isPrimary && showBbFill && drawMaHi && ma5HiFillPts.length >= 2 && ma10HiFillPts.length >= 2) {
              ctx.save();
              const hiCorridor = new Path2D();
              hiCorridor.moveTo(ma5HiFillPts[0].x, ma5HiFillPts[0].y);
              for (let k = 1; k < ma5HiFillPts.length; k++) hiCorridor.lineTo(ma5HiFillPts[k].x, ma5HiFillPts[k].y);
              for (let k = ma10HiFillPts.length - 1; k >= 0; k--) hiCorridor.lineTo(ma10HiFillPts[k].x, ma10HiFillPts[k].y);
              hiCorridor.closePath();
              ctx.fillStyle = hexToRgba(ma5HiCol, effectiveDark ? 0.085 : 0.068);
              ctx.fill(hiCorridor);
              ctx.restore();
            }

            if (isPrimary && showBbFill && drawMaLo && ma5LoFillPts.length >= 2 && ma10LoFillPts.length >= 2) {
              ctx.save();
              const loCorridor = new Path2D();
              loCorridor.moveTo(ma5LoFillPts[0].x, ma5LoFillPts[0].y);
              for (let k = 1; k < ma5LoFillPts.length; k++) loCorridor.lineTo(ma5LoFillPts[k].x, ma5LoFillPts[k].y);
              for (let k = ma10LoFillPts.length - 1; k >= 0; k--) loCorridor.lineTo(ma10LoFillPts[k].x, ma10LoFillPts[k].y);
              loCorridor.closePath();
              ctx.fillStyle = hexToRgba(ma5LoCol, effectiveDark ? 0.085 : 0.068);
              ctx.fill(loCorridor);
              ctx.restore();
            }

            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            const lineAlpha = isPrimary ? 0.72 : 0.34;
            const strokeW = snapLineWidth(
              isPrimary ? Math.max(0.8, baseLineWidth * 0.85) : Math.max(0.68, baseLineWidth * 0.65),
              activeDpr
            ).width;

            if (!isPrimary) {
              ctx.setLineDash([4, 3]);
            }

            // Top / Mid / Low Bollinger Bands (clean institutional rails + EQ midline)
            if (drawBands) {
              ctx.lineWidth = strokeW;
              ctx.strokeStyle = hexToRgba(bbColor, lineAlpha);
              ctx.stroke(topPath!);
              ctx.stroke(lowPath!);

              ctx.save();
              ctx.lineWidth = snapHairlineWidth(isPrimary ? 0.85 : 0.65, activeDpr).width;
              ctx.setLineDash(isPrimary ? [3, 3] : [2, 3]);
              ctx.strokeStyle = hexToRgba(isPrimary ? midBbCol : bbColor, isPrimary ? 0.62 : 0.3);
              ctx.stroke(midPath!);
              ctx.restore();
            }

            // MA 5/10 High & MA 5/10 Low Corridor Rails
            if (isPrimary && (drawMaHi || drawMaLo)) {
              const fastW = snapLineWidth(Math.max(0.85, baseLineWidth * 0.9), activeDpr).width;
              const slowW = snapHairlineWidth(Math.max(0.7, baseLineWidth * 0.7), activeDpr).width;
              if (drawMaHi) {
                ctx.setLineDash([]);
                ctx.lineWidth = fastW;
                ctx.strokeStyle = hexToRgba(ma5HiCol, 0.86);
                ctx.stroke(ma5HiPath!);

                ctx.save();
                ctx.setLineDash([4, 2]);
                ctx.lineWidth = slowW;
                ctx.strokeStyle = hexToRgba(ma10HiCol, 0.68);
                ctx.stroke(ma10HiPath!);
                ctx.restore();
              }
              if (drawMaLo) {
                ctx.setLineDash([]);
                ctx.lineWidth = fastW;
                ctx.strokeStyle = hexToRgba(ma5LoCol, 0.86);
                ctx.stroke(ma5LoPath!);

                ctx.save();
                ctx.setLineDash([4, 2]);
                ctx.lineWidth = slowW;
                ctx.strokeStyle = hexToRgba(ma10LoCol, 0.68);
                ctx.stroke(ma10LoPath!);
                ctx.restore();
              }
            }

            // EMA 50 Institutional Macro Spine (Zero Loss Filter)
            if (drawEma) {
              const emaW = snapLineWidth(
                isPrimary ? Math.max(1.2, baseLineWidth * 1.15) : Math.max(0.8, baseLineWidth * 0.75),
                activeDpr
              ).width;
              if (isPrimary) {
                ctx.save();
                ctx.setLineDash([]);
                ctx.lineWidth = emaW + 2.4;
                ctx.strokeStyle = hexToRgba(ema50Col, effectiveDark ? 0.08 : 0.06);
                ctx.stroke(ema50Path!);
                ctx.restore();
              }
              ctx.lineWidth = emaW;
              ctx.strokeStyle = hexToRgba(ema50Col, isPrimary ? 0.92 : 0.46);
              ctx.stroke(ema50Path!);
            }

            ctx.restore();

            // Collect clean right-edge terminal anchors for primary TF lines
            if (isPrimary && !isCompactZoom && lastDrawnX !== null && lastDrawnX < maxRenderX - 38) {
              const tfPrefix = !isSameChartTf(seriesItem.timeframeStr) ? `${seriesItem.timeframeStr} ` : '';
              if (drawEma && lastYEma50 !== null) {
                const emaArrow =
                  seriesItem.ema50Bias === 'bullish' ? '↑' : seriesItem.ema50Bias === 'bearish' ? '↓' : '';
                rightEdgeLabelAnchors.push({
                  y: lastYEma50,
                  text: `EMA50${emaArrow}`,
                  color: ema50Col,
                });
              }
              if (drawBands && lastYMid !== null) {
                rightEdgeLabelAnchors.push({
                  y: lastYMid,
                  text: `${tfPrefix}MID BB`,
                  color: midBbCol,
                });
              }
              if (drawBands && lastYTop !== null) {
                rightEdgeLabelAnchors.push({
                  y: lastYTop,
                  text: `${tfPrefix}TOP BB`,
                  color: bbColor,
                });
              }
              if (drawBands && lastYLow !== null) {
                rightEdgeLabelAnchors.push({
                  y: lastYLow,
                  text: `${tfPrefix}LOW BB`,
                  color: bbColor,
                });
              }

              // Render TP Wajib line & label when Extreme cycle is active on primary TF
              const latestPtForTp = pts[pts.length - 1];
              if (
                showTpWajib &&
                latestPtForTp &&
                typeof latestPtForTp.tpWajibLevel === 'number' &&
                Number.isFinite(latestPtForTp.tpWajibLevel)
              ) {
                const tpY = getY(latestPtForTp.tpWajibLevel);
                if (tpY !== null && Number.isFinite(tpY) && tpY >= 14 && tpY <= height - 14) {
                  const tpCol = latestPtForTp.isTpWajibHit
                    ? effectiveDark
                      ? '#34d399'
                      : '#059669'
                    : effectiveDark
                      ? '#fbbf24'
                      : '#d97706';
                  const tpLw = snapHairlineWidth(0.95, activeDpr);
                  const crispTpY = snapStrokeCoord(tpY, activeDpr, tpLw.physicalPx);
                  ctx.save();
                  ctx.setLineDash([4, 3]);
                  ctx.lineWidth = tpLw.width;
                  ctx.strokeStyle = hexToRgba(tpCol, 0.85);
                  ctx.beginPath();
                  ctx.moveTo(Math.max(0, lastDrawnX - 110), crispTpY);
                  ctx.lineTo(Math.min(maxRenderX - 6, lastDrawnX + 2), crispTpY);
                  ctx.stroke();
                  ctx.restore();
                  rightEdgeLabelAnchors.push({
                    y: tpY,
                    text: latestPtForTp.isTpWajibHit ? 'TP WAJIB ✓' : 'TP WAJIB',
                    color: tpCol,
                  });
                }
              }

              if (rightEdgeLabelAnchors.length > 0) {
                ctx.save();
                ctx.font = `600 7.5px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
                const labelX = snapTextCoord(Math.min(maxRenderX - 6, lastDrawnX + 6), activeDpr);
                for (let rIdx = 0; rIdx < rightEdgeLabelAnchors.length; rIdx++) {
                  const item = rightEdgeLabelAnchors[rIdx];
                  if (item.y < 10 || item.y > height - 10) continue;
                  const tw = ctx.measureText(item.text).width;
                  if (labelX + tw > maxRenderX - 3) continue;
                  drawIctCleanLabel(ctx, item.text, labelX, item.y, 'left', item.color, activeDpr, 0.78);
                }
                ctx.restore();
              }
            }
          }

          // 3. Render ICT/SMC-Style BBMA Setup Zones & Structural Callouts (RE·ZL POI, EXT Sweep, MHV, CSAK, CSM)
          if (showSignals && markers.length > 0) {
            const tfFont = resolveIndicatorTfFontSize(
              settings,
              'bbma',
              seriesItem.timeframeStr,
              slotIdx
            );
            const effFont = isCompactZoom ? Math.max(6.5, tfFont - 1) : tfFont;
            const triSize = isCompactZoom ? 2.1 : 2.6;
            const tfSuffix = isMultiBbma ? ` ${seriesItem.timeframeStr}` : '';

            // Identify last 3 Reentry (RE) signals on Primary TF for institutional POI zone boxes
            const reIndices: number[] = [];
            if (isPrimary && !isCompactZoom) {
              for (let m = 0; m < markers.length; m++) {
                if (markers[m].kind === 'RE_BUY' || markers[m].kind === 'RE_SELL') {
                  reIndices.push(m);
                }
              }
            }
            const activeReSet = new Set(reIndices.slice(-3));
            const latestReIdx = reIndices.length > 0 ? reIndices[reIndices.length - 1] : -1;

            // Render Institutional RE POI Execution Zones behind text labels
            if (activeReSet.size > 0) {
              ctx.save();
              for (const mIdx of activeReSet) {
                const mk = markers[mIdx];
                const isBull = mk.dir === 'bullish';
                const mkCol = isBull ? bullColor : bearColor;
                const bandHiPrice = isBull
                  ? Math.max(mk.ma5Low, mk.ma10Low)
                  : Math.max(mk.ma5High, mk.ma10High);
                const bandLoPrice = isBull
                  ? Math.min(mk.ma5Low, mk.ma10Low)
                  : Math.min(mk.ma5High, mk.ma10High);
                const yHi = getY(bandHiPrice);
                const yLo = getY(bandLoPrice);
                if (yHi === null || yLo === null || !Number.isFinite(yHi) || !Number.isFinite(yLo)) continue;

                let zTop = Math.min(yHi, yLo);
                let zBtm = Math.max(yHi, yLo);
                if (zBtm - zTop < 7) {
                  const mid = (zTop + zBtm) * 0.5;
                  zTop = mid - 3.5;
                  zBtm = mid + 3.5;
                }
                const boxH = zBtm - zTop;

                // Determine clean horizontal span up to next structural reversal or reasonable forward extent
                const isLatest = mIdx === latestReIdx;
                let endX = isLatest
                  ? Math.min(maxRenderX - 6, Math.max(mk.x + barSpacing * 6, (lastCandleX ?? mk.x) + barSpacing * 4))
                  : mk.x + barSpacing * 10;
                for (let nxt = mIdx + 1; nxt < markers.length; nxt++) {
                  if (markers[nxt].dir !== mk.dir && markers[nxt].x > mk.x + barSpacing * 2) {
                    endX = Math.min(endX, markers[nxt].x);
                    break;
                  }
                }
                const x1 = Math.max(-2, mk.x - halfBar);
                const x2 = Math.min(maxRenderX - 2, Math.max(x1 + 14, endX));
                const boxW = x2 - x1;
                if (boxW < 10 || x2 < 0 || x1 > maxRenderX) continue;

                const poiRect = snapFillRect(x1, zTop, boxW, boxH, activeDpr);
                const fillA = mk.isZeroLoss
                  ? (effectiveDark ? 0.13 : 0.105)
                  : (effectiveDark ? 0.08 : 0.062);
                ctx.fillStyle = hexToRgba(mkCol, fillA);
                ctx.fillRect(poiRect.x, poiRect.y, poiRect.w, poiRect.h);

                // Institutional left L-stem accent + 50% equilibrium hairline
                const stemLw = snapLineWidth(mk.isZeroLoss ? 1.3 : 0.95, activeDpr);
                const stemX = snapStrokeCoord(poiRect.x, activeDpr, stemLw.physicalPx);
                ctx.strokeStyle = hexToRgba(mkCol, mk.isZeroLoss ? 0.88 : 0.65);
                ctx.lineWidth = stemLw.width;
                ctx.beginPath();
                ctx.moveTo(stemX, poiRect.y);
                ctx.lineTo(stemX, poiRect.y + poiRect.h);
                ctx.stroke();

                if (boxH >= 13) {
                  const midLineY = snapStrokeCoord(poiRect.y + poiRect.h * 0.5, activeDpr, 1);
                  ctx.save();
                  ctx.setLineDash([2, 3]);
                  ctx.lineWidth = snapHairlineWidth(0.65, activeDpr).width;
                  ctx.strokeStyle = hexToRgba(mkCol, 0.34);
                  ctx.beginPath();
                  ctx.moveTo(poiRect.x + 2, midLineY);
                  ctx.lineTo(poiRect.x + poiRect.w, midLineY);
                  ctx.stroke();
                  ctx.restore();
                }

                // Clean POI text inside right edge if wide enough (like OB/FVG)
                if (boxW >= 46 && boxH >= effFont + 3) {
                  const poiTag = `${mk.isZeroLoss ? 'RE·ZL' : 'RE'} POI`;
                  ctx.font = `600 ${Math.max(7, effFont - 0.5)}px "JetBrains Mono", monospace`;
                  const tw = ctx.measureText(poiTag).width;
                  if (boxW >= tw + 12) {
                    drawIctCleanLabel(
                      ctx,
                      poiTag,
                      poiRect.x + poiRect.w - 4,
                      poiRect.y + poiRect.h * 0.5,
                      'right',
                      mkCol,
                      activeDpr,
                      mk.isZeroLoss ? 0.88 : 0.68
                    );
                  }
                }
              }
              ctx.restore();
            }

            ctx.save();
            ctx.font = `700 ${effFont}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
            ctx.textBaseline = 'middle';

            for (let m = 0; m < markers.length; m++) {
              const mk = markers[m];
              const isBull = mk.dir === 'bullish';
              const mkCol = isBull ? bullColor : bearColor;
              const alpha = isPrimary ? 0.92 : 0.68;

              // Minimal ICT Structural Anchor per Setup Kind (on Primary TF)
              if (isPrimary && !isUltraZoomedOut) {
                const tickHalf = Math.max(4, Math.min(12, barSpacing * 1.4));
                const tickLw = snapHairlineWidth(0.85, activeDpr);
                const crispY = snapStrokeCoord(mk.y, activeDpr, tickLw.physicalPx);
                ctx.save();
                ctx.strokeStyle = hexToRgba(mkCol, mk.isZeroLoss ? 0.78 : 0.56);
                ctx.lineWidth = tickLw.width;
                if (mk.kind === 'EXT_BUY' || mk.kind === 'EXT_SELL' || mk.kind === 'MAGIC_BUY' || mk.kind === 'MAGIC_SELL') {
                  // Dotted liquidity/BB sweep cap at extreme wick
                  ctx.setLineDash([2, 2]);
                  ctx.beginPath();
                  ctx.moveTo(snapTextCoord(mk.x - tickHalf * 0.7, activeDpr), crispY);
                  ctx.lineTo(snapTextCoord(mk.x + tickHalf * 1.3, activeDpr), crispY);
                  ctx.stroke();
                } else if (mk.kind === 'CSAK_BUY' || mk.kind === 'CSAK_SELL' || mk.kind === 'CSM_BUY' || mk.kind === 'CSM_SELL') {
                  // Crisp displacement origin bracket (|—)
                  const sx = snapStrokeCoord(mk.x, activeDpr, tickLw.physicalPx);
                  ctx.setLineDash([]);
                  ctx.beginPath();
                  ctx.moveTo(sx, crispY - 2.5);
                  ctx.lineTo(sx, crispY + 2.5);
                  ctx.moveTo(sx, crispY);
                  ctx.lineTo(snapTextCoord(mk.x + tickHalf * 1.5, activeDpr), crispY);
                  ctx.stroke();
                }
                ctx.restore();
              }

              // Minimalist directional triangle pointer
              const triTipY = mk.y;
              const triBaseY = isBull ? triTipY + triSize + 1 : triTipY - triSize - 1;
              ctx.fillStyle = hexToRgba(mkCol, alpha);
              ctx.beginPath();
              ctx.moveTo(mk.x, triTipY);
              ctx.lineTo(mk.x - triSize, triBaseY);
              ctx.lineTo(mk.x + triSize, triBaseY);
              ctx.closePath();
              ctx.fill();

              if (isUltraZoomedOut) continue;

              const textStr = `${mk.label}${mk.isZeroLoss && mk.label === 'RE' ? '·ZL' : ''}${tfSuffix}`;
              const textW = ctx.measureText(textStr).width;
              const textH = effFont + 2;
              const labelCX = Math.max(textW * 0.5 + 4, Math.min(maxRenderX - textW * 0.5 - 4, mk.x));
              let labelCY = isBull
                ? triBaseY + textH * 0.5 + 2.5
                : triBaseY - textH * 0.5 - 2.5;

              const list = isBull ? placedBelow : placedAbove;
              let attempts = 0;
              while (attempts < 3) {
                const rect: BbmaRect = {
                  x1: labelCX - textW * 0.5,
                  x2: labelCX + textW * 0.5,
                  y1: labelCY - textH * 0.5,
                  y2: labelCY + textH * 0.5,
                };
                if (!overlapsBbma(rect, list)) break;
                labelCY += isBull ? textH + 2.5 : -(textH + 2.5);
                attempts += 1;
              }
              if (attempts >= 3 || labelCY < 10 || labelCY > height - 10) continue;

              list.push({
                x1: labelCX - textW * 0.5,
                x2: labelCX + textW * 0.5,
                y1: labelCY - textH * 0.5,
                y2: labelCY + textH * 0.5,
              });

              ctx.textAlign = 'center';
              ctx.fillStyle = effectiveDark
                ? mixRgbHex(mkCol, '#ffffff', isPrimary ? 0.34 : 0.18)
                : mixRgbHex(mkCol, '#131722', 0.14);
              const stackedBbma = drawStackedFillText(ctx, textStr, labelCX, labelCY, {
                dpr: activeDpr,
                prefer: isBull ? 'below' : 'above',
                halo: 'auto',
                fontSize: effFont,
                gap: 2.5,
                padX: 3,
                padY: 1.5,
                maxSteps: 10,
                skipIfNoSpace: true,
              });
              if (stackedBbma && !stackedBbma.collided) {
                list.push({
                  x1: stackedBbma.rect.left,
                  x2: stackedBbma.rect.right,
                  y1: stackedBbma.rect.top,
                  y2: stackedBbma.rect.bottom,
                });
              }
            }

            ctx.restore();
          }
        });
      }

      // 4. MasterFX Institutional Editorial Top-Right BBMA Regime Readout
      if (showDashboard && maxRenderX >= 180) {
        const htfToLtf = orderedBbma;
        const primaryItem = htfToLtf[0];
        const primaryMtfCode = primaryItem?.mtfCode;
        const primaryMtfDir = primaryItem?.mtfDirection ?? primaryItem?.latestDirection ?? 'neutral';

        ctx.save();
        const headerFont = 8.5;
        const rowFont = 8.5;
        const phaseFont = 7.5;
        const anchorX = maxRenderX - 10;

        const headerDirCol =
          primaryMtfDir === 'bullish'
            ? themePalette.bullInk
            : primaryMtfDir === 'bearish'
              ? themePalette.bearInk
              : ema50Col;

        const headerFull = primaryMtfCode
          ? `BBMA OA · ${primaryMtfCode}`
          : `BBMA OA · ${(primaryItem?.timeframeStr || 'MTF').toUpperCase()}`;
        const headerCompact = primaryMtfCode ? `BBMA · ${primaryMtfCode}` : 'BBMA OA';

        const rows = htfToLtf.slice(0, 3).map((item) => {
          const dirCol =
            item.latestDirection === 'bullish'
              ? themePalette.bullInk
              : item.latestDirection === 'bearish'
                ? themePalette.bearInk
                : themePalette.subtleInk;
          const emaTag =
            item.ema50Bias === 'bullish'
              ? 'EMA50↑'
              : item.ema50Bias === 'bearish'
                ? 'EMA50↓'
                : 'EMA50';
          const isZlConfluence =
            item.latestDirection !== 'neutral' && item.latestDirection === item.ema50Bias;
          const zlSuffix = isZlConfluence ? ' · ZL' : '';
          return {
            dirCol,
            fullTxt: `${item.timeframeStr} ${item.latestState} · ${emaTag}${zlSuffix}`,
            compactTxt: `${item.timeframeStr} ${item.latestState} · ${emaTag}`,
          };
        });

        ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
        let estMaxW = ctx.measureText(headerFull).width;
        ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
        for (const r of rows) {
          estMaxW = Math.max(estMaxW, ctx.measureText(r.fullTxt).width);
        }

        const { startY, minSafeX } = resolveTopRightSummaryOrigin(estMaxW + 8);
        let curTopY = startY;
        const maxAllowedW = Math.max(40, anchorX - minSafeX);

        // Subtle right-edge institutional vertical accent rule spanning the readout
        const totalReadoutH = 13 + rows.length * 12 + (maxAllowedW >= 185 ? 11 : 0);
        if (curTopY + totalReadoutH < height - 24) {
          const ruleX = snapStrokeCoord(maxRenderX - 5, activeDpr, 2);
          ctx.strokeStyle = hexToRgba(headerDirCol, 0.52);
          ctx.lineWidth = snapLineWidth(1.5, activeDpr).width;
          ctx.beginPath();
          ctx.moveTo(ruleX, curTopY - 4);
          ctx.lineTo(ruleX, curTopY + totalReadoutH - 6);
          ctx.stroke();
        }

        if (curTopY + 6 < height - 24) {
          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const headerTxt =
            ctx.measureText(headerFull).width <= maxAllowedW ? headerFull : headerCompact;
          drawIctCleanLabel(
            ctx,
            headerTxt,
            anchorX,
            curTopY,
            'right',
            headerDirCol,
            activeDpr,
            0.94
          );
          curTopY += 13;
        }

        ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
        for (let i = 0; i < rows.length; i++) {
          if (curTopY + 6 >= height - 24) break;
          const row = rows[i];
          const rowTxt =
            ctx.measureText(row.fullTxt).width <= maxAllowedW ? row.fullTxt : row.compactTxt;
          drawIctCleanLabel(
            ctx,
            rowTxt,
            anchorX,
            curTopY,
            'right',
            row.dirCol,
            activeDpr,
            0.88
          );
          curTopY += 12;
        }

        // Compact BBMA SOP Cycle Cadence Strip (EXT › MHV › CSAK › RE › CSM)
        if (maxAllowedW >= 185 && curTopY + 6 < height - 24 && primaryItem) {
          const stateStr = (primaryItem.latestState || '').toUpperCase();
          const phases = ['EXT', 'MHV', 'CSAK', 'RE', 'CSM'];
          const activePhase = stateStr.startsWith('EXT')
            ? 'EXT'
            : stateStr.startsWith('MHV')
              ? 'MHV'
              : stateStr.startsWith('CSAK') || stateStr.startsWith('CSK')
                ? 'CSAK'
                : stateStr.startsWith('RE')
                  ? 'RE'
                  : stateStr.startsWith('MOMENTUM') || stateStr.startsWith('CSM')
                    ? 'CSM'
                    : '';
          ctx.font = `600 ${phaseFont}px "JetBrains Mono", monospace`;
          let cursorX = anchorX;
          for (let p = phases.length - 1; p >= 0; p--) {
            const ph = phases[p];
            const isAct = ph === activePhase;
            const tok = p === phases.length - 1 ? ph : `${ph} · `;
            const tokW = ctx.measureText(tok).width;
            if (cursorX - tokW < minSafeX) break;
            drawIctCleanLabel(
              ctx,
              ph,
              p === phases.length - 1 ? cursorX : cursorX - ctx.measureText(' · ').width,
              curTopY,
              'right',
              isAct ? headerDirCol : themePalette.mutedInk,
              activeDpr,
              isAct ? 0.95 : 0.45,
              true
            );
            if (p < phases.length - 1) {
              drawIctCleanLabel(
                ctx,
                ' · ',
                cursorX,
                curTopY,
                'right',
                themePalette.mutedInk,
                activeDpr,
                0.35,
                true
              );
            }
            cursorX -= tokW;
          }
          curTopY += 11;
        }

        topRightSummaryNextY = Math.max(topRightSummaryNextY, curTopY + 2);
        ctx.restore();
      }
    };

    const renderLayerMovingAverages = () => {
      if (!isMaActive || !data?.movingAverages || data.movingAverages.length === 0) return;

      const showLabels = settings.maShowLabels !== false;
      const lastCandleX = getX(lastCandle.time);
      const barSpacing = Math.max(1.5, Math.abs(timeAffine?.barSpacing ?? 8));
      const isCompactZoom = barSpacing < 4.5;
      const orderedMa = [...data.movingAverages].sort((a, b) => {
        if (b.tfSeconds !== a.tfSeconds) return b.tfSeconds - a.tfSeconds;
        return a.period - b.period;
      });
      const distinctTfs = new Set(orderedMa.map((s) => s.timeframeStr));
      const isMultiTf = distinctTfs.size > 1;

      let maVisStartIdx = 0;
      let maVisEndIdx = candles.length - 1;
      let maHasVisRange = false;
      try {
        const vr = timeScale.getVisibleLogicalRange();
        if (
          vr &&
          typeof vr.from === 'number' &&
          typeof vr.to === 'number' &&
          Number.isFinite(vr.from) &&
          Number.isFinite(vr.to)
        ) {
          maVisStartIdx = Math.max(0, Math.floor(vr.from) - 24);
          maVisEndIdx = Math.min(candles.length - 1, Math.ceil(vr.to) + 12);
          maHasVisRange = true;
        }
      } catch {
        // fallback to full range
      }
      const maHasVisibleCandles = !maHasVisRange || maVisEndIdx >= maVisStartIdx;
      if (!maHasVisibleCandles) return;

      const maVisStartTime = maHasVisRange ? candles[maVisStartIdx].time : -Infinity;
      const maVisEndTime = maHasVisRange ? candles[maVisEndIdx].time : Infinity;

      const rightEdgeAnchors: Array<{ y: number; text: string; color: string; x: number; fontSize: number }> = [];

      for (let sIdx = 0; sIdx < orderedMa.length; sIdx++) {
        const seriesItem = orderedMa[sIdx];
        const pts = seriesItem.points;
        if (!pts || pts.length < 2) continue;

        const path = new Path2D();
        let hasStarted = false;
        let lastDrawnX: number | null = null;
        let lastDrawnY: number | null = null;
        let lastDrawnIdx = -1;

        let loopStart = 0;
        if (maHasVisRange) {
          let lo = 0;
          let hi = pts.length - 1;
          let startPIdx = 0;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (pts[mid].time <= maVisStartTime) {
              startPIdx = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }
          loopStart = Math.max(0, startPIdx - 1);
        }

        for (let i = loopStart; i < pts.length; i++) {
          const pt = pts[i];
          const x = getX(pt.time);
          const isBoundary = i === loopStart || i === pts.length - 1 || (maHasVisRange && pt.time >= maVisEndTime);
          if (x !== null && Number.isFinite(x)) {
            if (!isBoundary && hasStarted && lastDrawnX !== null && barSpacing < 2.2 && Math.abs(x - lastDrawnX) < 0.85) {
              if (maHasVisRange && pt.time > maVisEndTime) break;
              continue;
            }
            const y = getY(pt.value);
            if (y !== null && Number.isFinite(y)) {
              if (!hasStarted) {
                path.moveTo(x, y);
                hasStarted = true;
              } else {
                path.lineTo(x, y);
              }
              lastDrawnX = x;
              lastDrawnY = y;
              lastDrawnIdx = i;
            }
          }
          if (maHasVisRange && pt.time > maVisEndTime) {
            break;
          }
        }

        if (!hasStarted) continue;

        // Extend HTF Moving Average smoothly to the last base candle
        if (
          lastDrawnIdx === pts.length - 1 &&
          lastDrawnY !== null &&
          seriesItem.tfSeconds > gran &&
          lastCandleX !== null &&
          lastDrawnX !== null &&
          lastCandleX > lastDrawnX + 0.5
        ) {
          path.lineTo(lastCandleX, lastDrawnY);
          lastDrawnX = lastCandleX;
        }

        const inkColor = resolveIctInk(seriesItem.color || '#ea580c', effectiveDark);
        const rawWidth = Math.max(0.8, Math.min(6, Number(seriesItem.lineWidth) || 1.6));
        const strokeW = snapLineWidth(
          seriesItem.tfSlot === 1 ? rawWidth : Math.max(0.8, rawWidth * 0.92),
          activeDpr
        ).width;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = strokeW;
        if (seriesItem.lineStyle === 'DASHED') {
          ctx.setLineDash([5, 3]);
        } else if (seriesItem.lineStyle === 'DOTTED') {
          ctx.setLineDash([1.8, 2.5]);
        } else {
          ctx.setLineDash([]);
        }
        const lineAlpha =
          typeof seriesItem.lineOpacity === 'number' && Number.isFinite(seriesItem.lineOpacity)
            ? Math.max(0.15, Math.min(1, seriesItem.lineOpacity))
            : seriesItem.tfSlot === 1
              ? 0.92
              : 0.78;
        ctx.strokeStyle = hexToRgba(inkColor, lineAlpha);
        ctx.stroke(path);
        ctx.restore();

        const itemShowLabel =
          seriesItem.showLabel !== undefined ? seriesItem.showLabel : showLabels;

        if (
          itemShowLabel &&
          !isCompactZoom &&
          lastDrawnX !== null &&
          lastDrawnY !== null &&
          lastDrawnX < maxRenderX - 38
        ) {
          const showTfInLabel =
            seriesItem.labelShowTimeframe !== undefined
              ? seriesItem.labelShowTimeframe
              : isMultiTf || !isSameChartTf(seriesItem.timeframeStr);
          const tfBadge = showTfInLabel ? ` ${seriesItem.timeframeStr}` : '';
          const shortType = seriesItem.type === 'MCGINLEY' ? 'MD' : seriesItem.type;
          const fontSz =
            typeof seriesItem.labelFontSize === 'number' &&
            Number.isFinite(seriesItem.labelFontSize)
              ? seriesItem.labelFontSize
              : resolveIndicatorTfFontSize(
                  settings,
                  'ma',
                  seriesItem.timeframeStr,
                  seriesItem.tfSlot === 1 ? 1 : 2
                );
          rightEdgeAnchors.push({
            y: lastDrawnY,
            text: `${shortType} ${seriesItem.period}${tfBadge}`,
            color: inkColor,
            x: lastDrawnX,
            fontSize: Math.max(6, Math.min(14, fontSz)),
          });
        }
      }

      if (rightEdgeAnchors.length > 0) {
        ctx.save();
        for (let i = 0; i < rightEdgeAnchors.length; i++) {
          const item = rightEdgeAnchors[i];
          if (item.y < 10 || item.y > height - 10) continue;
          ctx.font = `600 ${item.fontSize}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          const labelX = snapTextCoord(Math.min(maxRenderX - 6, item.x + 6), activeDpr);
          const tw = ctx.measureText(item.text).width;
          if (labelX + tw > maxRenderX - 3) continue;
          drawIctCleanLabel(ctx, item.text, labelX, item.y, 'left', item.color, activeDpr, 0.88);
        }
        ctx.restore();
      }
    };

    const renderLayerRallySmc = () => {
      if (hiddenLayerSet.has('rally_smc') || !settings.showRallySmc || !data.rallySmc) return;
      const rally = data.rallySmc;

      const sizeOptToPx = (opt?: string, base = 9): number => {
        if (opt === 'Tiny') return Math.max(7, base - 1.5);
        if (opt === 'Small') return Math.max(8, base - 0.8);
        if (opt === 'Large') return base + 1;
        return base;
      };

      const tgtFontPx = sizeOptToPx(settings.rallyTgtLblSize, 8.8);
      const fiboFontPx = sizeOptToPx(settings.rallyFiboSize, 8.8);
      const oteFontPx = sizeOptToPx(settings.rallyOteTxtSize, 8.8);
      const sigFontPx = sizeOptToPx(settings.rallySigSize, 8.5);

      // Theme-harmonized institutional colors (falls back to active ChartThemePalette when using Pine defaults)
      const resolveRallyHex = (
        rawHex: string | undefined,
        defaultPineHex: string,
        themeFallback: string
      ): string => {
        const cleaned = rawHex?.trim().toLowerCase();
        if (!cleaned || cleaned === defaultPineHex.toLowerCase()) {
          return themeFallback;
        }
        return resolveIctInk(rawHex!, effectiveDark);
      };

      const bullCol = resolveRallyHex(settings.rallyObBuyColor, '#22c55e', themePalette.bullInk);
      const bullSoftCol = resolveRallyHex(settings.rallyObBuyColor, '#22c55e', themePalette.bullSoftInk);
      const bearCol = resolveRallyHex(settings.rallyObSellColor, '#ef4444', themePalette.bearInk);
      const bearSoftCol = resolveRallyHex(settings.rallyObSellColor, '#ef4444', themePalette.bearSoftInk);
      const oteCol = resolveRallyHex(settings.rallyFiboColorOte, '#ff9800', themePalette.amdManipInk);
      const eqCol = resolveRallyHex(settings.rallyFiboColorEq, '#eab308', themePalette.subtleInk);
      const extCol = resolveRallyHex(settings.rallyFiboColorExt, '#ef4444', themePalette.bearInk);
      const tpCol = resolveRallyHex(settings.rallyFiboColorExt, '#ef4444', themePalette.bullInk);
      const baseCol = themePalette.subtleInk;
      const ema1Col = resolveRallyHex(
        settings.rallyEma1Color,
        '#2196F3',
        themePalette.isMonochrome ? themePalette.neutralInk : resolveIctInk('#2563eb', effectiveDark)
      );
      const ema2Col = resolveRallyHex(
        settings.rallyEma2Color,
        '#FF9800',
        themePalette.amdManipInk
      );

      let barSpacing = timeAffine?.barSpacing ? Math.max(1.2, Math.abs(timeAffine.barSpacing)) : 8;
      if (!timeAffine?.barSpacing && candles.length >= 2) {
        const lastIdx = candles.length - 1;
        const c1 =
          timeScale.logicalToCoordinate(lastIdx as any) ??
          timeScale.timeToCoordinate(candles[lastIdx].time as UTCTimestamp);
        const c0 =
          timeScale.logicalToCoordinate((lastIdx - 1) as any) ??
          timeScale.timeToCoordinate(candles[lastIdx - 1].time as UTCTimestamp);
        if (c1 !== null && c0 !== null && typeof c1 === 'number' && typeof c0 === 'number') {
          barSpacing = Math.max(1.2, Math.abs(c1 - c0));
        }
      }
      const lastCandleX = getX(lastCandle.time) ?? maxRenderX - 80;

      interface LabelBoxRect {
        left: number;
        right: number;
        top: number;
        bottom: number;
      }
      const boxesOverlap = (a: LabelBoxRect, b: LabelBoxRect, pad = 2): boolean =>
        !(
          a.right + pad < b.left ||
          a.left - pad > b.right ||
          a.bottom + pad < b.top ||
          a.top - pad > b.bottom
        );

      // 0. Top-Right Institutional MTF Readout (BBMA / Daily Bias style — zero opaque dark card)
      const drawTopRightDashboard = (): LabelBoxRect | null => {
        const rows =
          rally.dashboardRows && rally.dashboardRows.length > 0
            ? rally.dashboardRows
            : rally.dashboard
              ? [rally.dashboard]
              : [];
        if (settings.rallyShowDash === false || rows.length === 0 || maxRenderX < 200) return null;

        const scale =
          settings.rallyDashSize === 'Small'
            ? 0.9
            : settings.rallyDashSize === 'Normal'
              ? 0.96
              : 1.02;
        const headerFont = Math.round(9 * scale * 10) / 10;
        const rowFont = Math.round(8.4 * scale * 10) / 10;
        const rowGap = Math.round(11.8 * scale);

        const getPlanColor = (tone: string) =>
          tone === 'exec_buy' || tone === 'setup_buy'
            ? bullCol
            : tone === 'exec_sell' || tone === 'setup_sell'
              ? bearCol
              : tone === 'wait_discount' || tone === 'wait_premium'
                ? oteCol
                : themePalette.mutedInk;

        if (rows.length === 1) {
          const dash = rows[0];
          const trendWord = dash.isBullTrend ? 'BULLISH' : 'BEARISH';
          const trendShort = dash.isBullTrend ? 'BULL' : 'BEAR';
          const trendCol = dash.isBullTrend ? bullCol : bearCol;

          const stochCol =
            dash.stochK <= (settings.rallyStochOs ?? 20)
              ? bullCol
              : dash.stochK >= (settings.rallyStochOb ?? 80)
                ? bearCol
                : themePalette.subtleInk;
          const planCol = getPlanColor(dash.planTone);

          const headerFull = `RALLY SMC · ${dash.timeframeLabel} · ${trendWord}`;
          const headerCompact = `RALLY ${dash.timeframeLabel} · ${trendShort}`;
          const stochFull = `STOCH (${dash.stochKLen}-${dash.stochDLen}-${dash.stochSmooth}) · ${dash.stochK.toFixed(1)}%`;
          const stochCompact = `STOCH · ${dash.stochK.toFixed(1)}%`;
          const planFull = `PLAN · ${dash.planText}`;
          const planCompact = dash.planText;

          ctx.save();
          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          let estMaxW = ctx.measureText(headerFull).width;
          ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          estMaxW = Math.max(estMaxW, ctx.measureText(stochFull).width);
          ctx.font = `700 ${rowFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          estMaxW = Math.max(estMaxW, ctx.measureText(planFull).width);

          const { startY, minSafeX } = resolveTopRightSummaryOrigin(estMaxW + 14);
          const anchorX = maxRenderX - 10;
          const maxAllowedW = Math.max(60, anchorX - minSafeX);

          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const hTxt = ctx.measureText(headerFull).width <= maxAllowedW ? headerFull : headerCompact;
          const hW = ctx.measureText(hTxt).width;
          ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          const sTxt = ctx.measureText(stochFull).width <= maxAllowedW ? stochFull : stochCompact;
          const sW = ctx.measureText(sTxt).width;
          ctx.font = `700 ${rowFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const pTxt = ctx.measureText(planFull).width <= maxAllowedW ? planFull : planCompact;
          const pW = ctx.measureText(pTxt).width;
          const drawnMaxW = Math.max(hW, sW, pW);

          const curYStart = startY + 4;
          const ruleTop = curYStart - headerFont * 0.5 - 2;
          const ruleBot = curYStart + rowGap * 2 + rowFont * 0.5 + 2;
          if (ruleBot >= height - 20) {
            ctx.restore();
            return null;
          }

          const ruleX = snapStrokeCoord(maxRenderX - 5, activeDpr, 2);
          ctx.strokeStyle = hexToRgba(trendCol, 0.58);
          ctx.lineWidth = snapLineWidth(1.5, activeDpr).width;
          ctx.beginPath();
          ctx.moveTo(ruleX, ruleTop);
          ctx.lineTo(ruleX, ruleBot);
          ctx.stroke();

          let curY = curYStart;
          ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          drawIctCleanLabel(ctx, hTxt, anchorX, curY, 'right', trendCol, activeDpr, 0.94);

          curY += rowGap;
          ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          drawIctCleanLabel(ctx, sTxt, anchorX, curY, 'right', stochCol, activeDpr, 0.9);

          curY += rowGap;
          ctx.font = `700 ${rowFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
          drawIctCleanLabel(ctx, pTxt, anchorX, curY, 'right', planCol, activeDpr, 0.92);

          topRightSummaryNextY = Math.max(topRightSummaryNextY, ruleBot + 6);
          ctx.restore();
          return {
            left: anchorX - drawnMaxW - 8,
            right: maxRenderX,
            top: ruleTop - 3,
            bottom: ruleBot + 4,
          };
        }

        // Multi-Timeframe Dashboard Readout
        const refStoch = rows[0];
        const mtfHeader = `RALLY SMC · MTF (${refStoch.stochKLen}-${refStoch.stochDLen}-${refStoch.stochSmooth})`;
        const formattedRows = rows.map((r) => {
          const tWord = r.isBullTrend ? 'BULL' : 'BEAR';
          const full = `${r.timeframeLabel} · ${tWord} · K ${r.stochK.toFixed(0)}% · ${r.planText}`;
          const compact = `${r.timeframeLabel} · ${tWord} · ${r.stochK.toFixed(0)}%`;
          const col =
            r.planTone !== 'wait'
              ? getPlanColor(r.planTone)
              : r.isBullTrend
                ? bullCol
                : bearCol;
          return { full, compact, col };
        });

        ctx.save();
        ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
        let estMaxW = ctx.measureText(mtfHeader).width;
        ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
        for (const fr of formattedRows) {
          estMaxW = Math.max(estMaxW, ctx.measureText(fr.full).width);
        }

        const { startY, minSafeX } = resolveTopRightSummaryOrigin(estMaxW + 14);
        const anchorX = maxRenderX - 10;
        const maxAllowedW = Math.max(60, anchorX - minSafeX);

        const curYStart = startY + 4;
        const ruleTop = curYStart - headerFont * 0.5 - 2;
        const ruleBot = curYStart + rowGap * formattedRows.length + rowFont * 0.5 + 2;
        if (ruleBot >= height - 20) {
          ctx.restore();
          return null;
        }

        const bullCount = rows.filter((r) => r.isBullTrend).length;
        const accentCol =
          bullCount === rows.length
            ? bullCol
            : bullCount === 0
              ? bearCol
              : themePalette.subtleInk;

        const ruleX = snapStrokeCoord(maxRenderX - 5, activeDpr, 2);
        ctx.strokeStyle = hexToRgba(accentCol, 0.56);
        ctx.lineWidth = snapLineWidth(1.5, activeDpr).width;
        ctx.beginPath();
        ctx.moveTo(ruleX, ruleTop);
        ctx.lineTo(ruleX, ruleBot);
        ctx.stroke();

        ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
        const hTxt = ctx.measureText(mtfHeader).width <= maxAllowedW ? mtfHeader : 'RALLY MTF';
        let drawnMaxW = ctx.measureText(hTxt).width;
        drawIctCleanLabel(ctx, hTxt, anchorX, curYStart, 'right', themePalette.neutralInk, activeDpr, 0.92);

        let curY = curYStart;
        ctx.font = `600 ${rowFont}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
        for (const fr of formattedRows) {
          curY += rowGap;
          const txt = ctx.measureText(fr.full).width <= maxAllowedW ? fr.full : fr.compact;
          drawnMaxW = Math.max(drawnMaxW, ctx.measureText(txt).width);
          drawIctCleanLabel(ctx, txt, anchorX, curY, 'right', fr.col, activeDpr, 0.9);
        }

        topRightSummaryNextY = Math.max(topRightSummaryNextY, ruleBot + 6);
        ctx.restore();
        return {
          left: anchorX - drawnMaxW - 8,
          right: maxRenderX,
          top: ruleTop - 3,
          bottom: ruleBot + 4,
        };
      };

      const dashSafeRect = drawTopRightDashboard();

      // World-anchored forward projection (10 bars past last candle for OB/Target; 2 bars past last candle for Fibo labels)
      const worldEndX =
        barIndexPlus10X ?? getX(lastCandle.time + 10 * gran) ?? lastCandleX + barSpacing * 10;
      const fiboWorldEndX =
        logicalToX(lastBarIndex + 2) ?? getX(lastCandle.time + 2 * gran) ?? lastCandleX + barSpacing * 2;

      // 1. MTF EMA 1 & EMA 2 — Crisp institutional moving average curves (unclamped world coordinates)
      const emaList =
        rally.emaSeries && rally.emaSeries.length > 0
          ? rally.emaSeries
          : rally.ema1Points.length > 0 || rally.ema2Points.length > 0
            ? [
                {
                  id: 'rally_ema_default',
                  timeframeStr: rally.dashboard?.timeframeLabel || '',
                  tfSeconds: gran,
                  tfSlot: 1 as const,
                  ema1Points: rally.ema1Points,
                  ema2Points: rally.ema2Points,
                  isBullTrend: rally.dashboard?.isBullTrend ?? true,
                },
              ]
            : [];

      const isMultiEma =
        emaList.length > 1 || (emaList.length === 1 && emaList[0].tfSeconds !== gran);
      const placedEmaEdgeYs: number[] = [];

      let rallyVisStartIdx = 0;
      let rallyVisEndIdx = candles.length - 1;
      let rallyHasVisRange = false;
      try {
        const vr = timeScale.getVisibleLogicalRange();
        if (
          vr &&
          typeof vr.from === 'number' &&
          typeof vr.to === 'number' &&
          Number.isFinite(vr.from) &&
          Number.isFinite(vr.to)
        ) {
          rallyVisStartIdx = Math.max(0, Math.floor(vr.from) - 24);
          rallyVisEndIdx = Math.min(candles.length - 1, Math.ceil(vr.to) + 12);
          rallyHasVisRange = true;
        }
      } catch {
        // fallback to full range
      }
      const rallyHasVisibleCandles = !rallyHasVisRange || rallyVisEndIdx >= rallyVisStartIdx;
      const rallyVisStartTime = rallyHasVisRange && rallyHasVisibleCandles ? candles[rallyVisStartIdx].time : -Infinity;
      const rallyVisEndTime = rallyHasVisRange && rallyHasVisibleCandles ? candles[rallyVisEndIdx].time : Infinity;

      const drawEmaCurve = (
        pts: Array<{ time: number; value: number }>,
        color: string,
        tfSeconds: number,
        tfSlot: 1 | 2,
        labelText: string
      ) => {
        if (!rallyHasVisibleCandles || !pts || pts.length < 2) return;
        let loopStart = 0;
        if (rallyHasVisRange) {
          let lo = 0;
          let hi = pts.length - 1;
          let startPIdx = 0;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (pts[mid].time <= rallyVisStartTime) {
              startPIdx = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }
          loopStart = Math.max(0, startPIdx - 1);
        }

        ctx.save();
        ctx.strokeStyle = hexToRgba(color, tfSlot === 1 ? 0.88 : 0.72);
        ctx.lineWidth = snapLineWidth(tfSlot === 1 ? 1.35 : 1.15, activeDpr).width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash(tfSlot === 2 ? [5, 3] : []);
        ctx.beginPath();
        let started = false;
        let lastDrawnX: number | null = null;
        let lastDrawnY: number | null = null;
        let lastDrawnIdx = -1;

        for (let i = loopStart; i < pts.length; i++) {
          const pt = pts[i];
          const px = getX(pt.time);
          const py = getY(pt.value);
          if (px === null || py === null || !Number.isFinite(px) || !Number.isFinite(py)) {
            started = false;
          } else {
            if (!started) {
              ctx.moveTo(px, py);
              started = true;
            } else {
              ctx.lineTo(px, py);
            }
            lastDrawnX = px;
            lastDrawnY = py;
            lastDrawnIdx = i;
          }
          if (rallyHasVisRange && pt.time > rallyVisEndTime) {
            break;
          }
        }

        // Extend HTF MA smoothly to the last base candle
        if (
          started &&
          lastDrawnIdx === pts.length - 1 &&
          lastDrawnY !== null &&
          tfSeconds > gran &&
          lastCandleX !== null &&
          lastDrawnX !== null &&
          lastCandleX > lastDrawnX + 0.5
        ) {
          ctx.lineTo(lastCandleX, lastDrawnY);
          lastDrawnX = lastCandleX;
        }

        if (started) ctx.stroke();

        // Crisp borderless MA label near right end when multi-TF, HTF, or >2 lines
        if (
          (isMultiEma || (emaList[0]?.maLines?.length ?? 0) > 2) &&
          barSpacing >= 2.5 &&
          started &&
          lastDrawnX !== null &&
          lastDrawnY !== null &&
          lastDrawnY >= 14 &&
          lastDrawnY <= height - 14 &&
          lastDrawnX < maxRenderX - 32
        ) {
          ctx.font = `600 8px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          const lbl = labelText;
          const lx = snapTextCoord(lastDrawnX + 5, activeDpr);
          const tw = ctx.measureText(lbl).width;
          const emaRect: LabelBoxRect = { left: lx, right: lx + tw, top: lastDrawnY - 6, bottom: lastDrawnY + 6 };
          if (lx + tw <= maxRenderX - 4 && (!dashSafeRect || !boxesOverlap(emaRect, dashSafeRect, 4))) {
            placedEmaEdgeYs.push(lastDrawnY);
            drawIctCleanLabel(ctx, lbl, lx, lastDrawnY, 'left', color, activeDpr, 0.85);
          }
        }
        ctx.restore();
      };

      const ema1LenCfg = Math.round(settings.rallyEma1Len ?? 50);
      const ema2LenCfg = Math.round(settings.rallyEma2Len ?? 200);
      for (const es of emaList) {
        if (Array.isArray(es.maLines)) {
          es.maLines.forEach((line, lineIdx) => {
            const shortType = line.type === 'MCGINLEY' ? 'MD' : line.type;
            const fallbackCol = lineIdx === 0 ? ema1Col : lineIdx === 1 ? ema2Col : themePalette.neutralInk;
            const lineCol = resolveRallyHex(line.color, line.color, fallbackCol);
            const lbl = isMultiEma
              ? `${shortType}${line.period} ${es.timeframeStr}`
              : `${shortType}${line.period}`;
            drawEmaCurve(line.points, lineCol, es.tfSeconds, es.tfSlot, lbl);
          });
        } else {
          drawEmaCurve(es.ema1Points, ema1Col, es.tfSeconds, es.tfSlot, `EMA${ema1LenCfg} ${es.timeframeStr}`);
          drawEmaCurve(es.ema2Points, ema2Col, es.tfSeconds, es.tfSlot, `EMA${ema2LenCfg} ${es.timeframeStr}`);
        }
      }

      // 2. Clean Order Block MTF (World-anchored flat borderless editorial split box)
      const placedZoneLabels: LabelBoxRect[] = dashSafeRect ? [dashSafeRect] : [];
      if (settings.rallyShowHighProbOb !== false && rally.orderBlocks.length > 0) {
        for (const ob of rally.orderBlocks) {
          const rawX1 = getX(ob.startTime);
          if (rawX1 === null || !Number.isFinite(rawX1)) continue;
          const x1 = rawX1;
          const x2 = Math.max(x1 + 18, worldEndX);
          if (x2 < -60 || x1 > maxRenderX + 60) continue;

          const yTop = getY(ob.top);
          const ySplit = getY(ob.splitPrice);
          const yBot = getY(ob.bottom);
          if (
            yTop === null ||
            ySplit === null ||
            yBot === null ||
            !Number.isFinite(yTop) ||
            !Number.isFinite(ySplit) ||
            !Number.isFinite(yBot)
          ) {
            continue;
          }

          const worldBoxW = x2 - x1;
          const paintX1 = Math.max(-24, x1);
          const paintX2 = Math.min(maxRenderX + 24, x2);
          const paintW = Math.max(0, paintX2 - paintX1);
          if (paintW <= 0) continue;

          const topMinY = Math.min(yTop, ySplit);
          const topH = Math.max(2, Math.abs(ySplit - yTop));
          const botMinY = Math.min(ySplit, yBot);
          const botH = Math.max(2, Math.abs(yBot - ySplit));
          const activeCol = ob.direction === 'bullish' ? bullSoftCol : bearSoftCol;
          const isHtfOb = ob.tfSlot === 2 || ob.tfSeconds > gran;

          const topRect = snapFillRect(paintX1, topMinY, paintW, topH, activeDpr);
          const botRect = snapFillRect(paintX1, botMinY, paintW, botH, activeDpr);

          ctx.fillStyle = hexToRgba(
            ob.direction === 'bearish' ? bearSoftCol : themePalette.subtleInk,
            ob.direction === 'bearish' ? (isHtfOb ? 0.155 : 0.125) : 0.042
          );
          ctx.fillRect(topRect.x, topRect.y, topRect.w, topRect.h);

          ctx.fillStyle = hexToRgba(
            ob.direction === 'bullish' ? bullSoftCol : themePalette.subtleInk,
            ob.direction === 'bullish' ? (isHtfOb ? 0.155 : 0.125) : 0.042
          );
          ctx.fillRect(botRect.x, botRect.y, botRect.w, botRect.h);

          // Subtle 50% equilibrium dotted hairline
          const obLw = snapHairlineWidth(0.65, activeDpr);
          const sy = snapStrokeCoord(ySplit, activeDpr, obLw.physicalPx);
          ctx.save();
          ctx.lineCap = 'butt';
          ctx.setLineDash(isHtfOb ? [4, 2] : [2, 2]);
          ctx.strokeStyle = hexToRgba(activeCol, isHtfOb ? 0.44 : 0.34);
          ctx.lineWidth = obLw.width;
          ctx.beginPath();
          ctx.moveTo(topRect.x, sy);
          ctx.lineTo(topRect.x + topRect.w, sy);
          ctx.stroke();
          ctx.restore();

          // Centered clean label anchored to true world center of box (never slides with screen edge)
          const activeHalf = ob.direction === 'bullish' ? botRect : topRect;
          if (worldBoxW >= 44 && activeHalf.h >= 11) {
            ctx.save();
            ctx.font = `600 8.5px "Plus Jakarta Sans", system-ui, sans-serif`;
            const tw = ctx.measureText(ob.label).width;
            const lx = x1 + worldBoxW * 0.5;
            const ly = activeHalf.y + activeHalf.h * 0.5;
            const candidateRect: LabelBoxRect = {
              left: lx - tw * 0.5 - 3,
              right: lx + tw * 0.5 + 3,
              top: ly - 6,
              bottom: ly + 6,
            };
            const hitsZone = placedZoneLabels.some((r) => boxesOverlap(candidateRect, r, 2));
            if (worldBoxW >= tw + 10 && lx + tw * 0.5 >= -10 && lx - tw * 0.5 <= maxRenderX + 10 && !hitsZone) {
              placedZoneLabels.push(candidateRect);
              drawIctCleanLabel(ctx, ob.label, lx, ly, 'center', activeCol, activeDpr, 0.9);
            }
            ctx.restore();
          }
        }
      }

      // 3. Auto Fibonacci, OTE & Reversal Zone MTF (Strictly World-Anchored)
      const fiboList =
        rally.fibos && rally.fibos.length > 0
          ? rally.fibos
          : rally.fibo
            ? [rally.fibo]
            : [];
      const placedFiboLabelRects: LabelBoxRect[] = dashSafeRect ? [dashSafeRect] : [];
      const isMultiFibo = fiboList.length > 1;

      if (settings.rallyShowFibo !== false && fiboList.length > 0) {
        const fibLwStandard = snapHairlineWidth(0.75, activeDpr);
        const fibLwKey = snapLineWidth(1.05, activeDpr);

        for (let fIdx = 0; fIdx < fiboList.length; fIdx++) {
          const fibo = fiboList[fIdx];
          const xStartRaw = getX(fibo.startTime);
          const xStart =
            xStartRaw !== null && Number.isFinite(xStartRaw)
              ? xStartRaw
              : (getX(candles[0].time) ?? 0);
          const fiboLineEndX = Math.max(xStart + 36, fiboWorldEndX);

          if (fiboLineEndX + 170 < -40 || xStart > maxRenderX + 40) continue;

          const worldW = fiboLineEndX - xStart;
          const paintX1 = Math.max(-24, xStart);
          const paintX2 = Math.min(maxRenderX + 24, fiboLineEndX);
          const paintW = Math.max(0, paintX2 - paintX1);
          const isHtfFibo = fibo.tfSlot === 2 || fIdx > 0;
          const showTfBadge = isMultiFibo || fibo.tfSeconds !== gran;

          // 3a. Reversal Zone Band (0.0 - 0.236)
          if (paintW > 0 && settings.rallyShowRevBox !== false && !fibo.isInvalid && !fibo.hasTouched) {
            const y0 = getY(fibo.price0);
            const y236 = getY(fibo.price236);
            if (y0 !== null && y236 !== null && Number.isFinite(y0) && Number.isFinite(y236)) {
              const rTop = Math.min(y0, y236);
              const rH = Math.max(3, Math.abs(y236 - y0));
              const rRect = snapFillRect(paintX1, rTop, paintW, rH, activeDpr);
              ctx.fillStyle = hexToRgba(bearCol, effectiveDark ? 0.06 : 0.05);
              ctx.fillRect(rRect.x, rRect.y, rRect.w, rRect.h);

              if (worldW >= 72 && rRect.h >= 13) {
                const revTxt = showTfBadge ? `REVERSAL · ${fibo.timeframeStr}` : 'REVERSAL ZONE';
                ctx.save();
                ctx.font = `600 ${Math.max(7.5, oteFontPx - 0.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
                const tw = ctx.measureText(revTxt).width;
                const cx = xStart + worldW * 0.5;
                const cy = rRect.y + rRect.h * 0.5;
                const cRect: LabelBoxRect = {
                  left: cx - tw * 0.5 - 3,
                  right: cx + tw * 0.5 + 3,
                  top: cy - 6,
                  bottom: cy + 6,
                };
                const hitsZone = placedZoneLabels.some((r) => boxesOverlap(cRect, r, 2));
                if (worldW >= tw + 16 && cx + tw * 0.5 >= -10 && cx - tw * 0.5 <= maxRenderX + 10 && !hitsZone) {
                  placedZoneLabels.push(cRect);
                  drawIctCleanLabel(ctx, revTxt, cx, cy, 'center', bearCol, activeDpr, 0.78);
                }
                ctx.restore();
              }
            }
          }

          // 3b. OTE Band (0.618 - 0.786)
          const y618 = getY(fibo.price618);
          const y786 = getY(fibo.price786);
          if (paintW > 0 && y618 !== null && y786 !== null && Number.isFinite(y618) && Number.isFinite(y786)) {
            const oTop = Math.min(y618, y786);
            const oH = Math.max(4, Math.abs(y786 - y618));
            const oRect = snapFillRect(paintX1, oTop, paintW, oH, activeDpr);
            const statusCol =
              fibo.statusColorKind === 'invalid'
                ? bearCol
                : fibo.statusColorKind === 'active' || fibo.statusColorKind === 'touched'
                  ? bullCol
                  : oteCol;

            ctx.fillStyle = hexToRgba(statusCol, fibo.statusColorKind === 'active' ? 0.11 : 0.065);
            ctx.fillRect(oRect.x, oRect.y, oRect.w, oRect.h);

            if (settings.rallyShowOteTxt !== false && worldW >= 76 && oRect.h >= 12) {
              ctx.save();
              ctx.font = `600 ${oteFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
              const tw = ctx.measureText(fibo.statusText).width;
              const cx = xStart + worldW * 0.5;
              const ly = oRect.y + oRect.h * 0.5;
              const padH = Math.max(7, oteFontPx * 0.72);
              const cRect: LabelBoxRect = {
                left: cx - tw * 0.5 - 4,
                right: cx + tw * 0.5 + 4,
                top: ly - padH,
                bottom: ly + padH,
              };
              const hitsZone = placedZoneLabels.some((r) => boxesOverlap(cRect, r, 3));
              if (worldW >= tw + 16 && cx + tw * 0.5 >= -10 && cx - tw * 0.5 <= maxRenderX + 10 && !hitsZone) {
                placedZoneLabels.push(cRect);
                drawIctCleanLabel(ctx, fibo.statusText, cx, ly, 'center', statusCol, activeDpr, 0.9);
              }
              ctx.restore();
            }
          }

          // 3c. Fibonacci Horizontal Levels + World-Anchored Right Column Labels
          const lblX = fiboLineEndX + 6;
          for (const lvl of fibo.levels) {
            const ly = getY(lvl.price);
            if (ly === null || !Number.isFinite(ly) || ly < -20 || ly > height + 20) continue;

            const col =
              lvl.level < 0
                ? tpCol
                : lvl.colorKind === 'ote'
                  ? oteCol
                  : lvl.colorKind === 'eq'
                    ? eqCol
                    : lvl.colorKind === 'ext'
                      ? extCol
                      : baseCol;
            const isKey = lvl.level === 0.705 || lvl.level === 0.5 || lvl.level === 0.618 || lvl.level === 0.786;
            const lw = isKey ? fibLwKey : fibLwStandard;
            const crispY = snapStrokeCoord(ly, activeDpr, lw.physicalPx);

            if (paintW > 0) {
              ctx.save();
              ctx.lineCap = 'butt';
              ctx.setLineDash(
                isHtfFibo
                  ? [5, 3]
                  : lvl.level === 0.5 || lvl.level < 0 || lvl.level > 1
                    ? [4, 3]
                    : [2, 3]
              );
              ctx.strokeStyle = hexToRgba(col, isKey ? 0.8 : 0.48);
              ctx.lineWidth = lw.width;
              ctx.beginPath();
              ctx.moveTo(snapTextCoord(paintX1, activeDpr), crispY);
              ctx.lineTo(snapTextCoord(paintX2, activeDpr), crispY);
              ctx.stroke();
              ctx.restore();
            }

            if (lblX > maxRenderX + 20 || lblX + 170 < -20) continue;

            const priceText = formatPrice(lvl.price);
            const levelNumStr = String(lvl.level);
            const tfPart = showTfBadge ? ` ${fibo.timeframeStr}` : '';
            const fullTag = lvl.prefix ? `${lvl.prefix} ${levelNumStr}${tfPart}` : `${levelNumStr}${tfPart}`;
            const displayText =
              settings.rallyFiboTagStyle !== false ? `${fullTag} · ${priceText}` : fullTag;

            ctx.save();
            ctx.font = `${isKey ? '600' : '500'} ${fiboFontPx}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
            const tw = ctx.measureText(displayText).width;
            const boxH = fiboFontPx + 4;
            const candRect: LabelBoxRect = {
              left: lblX,
              right: lblX + tw,
              top: crispY - boxH * 0.5,
              bottom: crispY + boxH * 0.5,
            };

            placedFiboLabelRects.push(candRect);

            drawIctCleanLabel(
              ctx,
              displayText,
              lblX,
              crispY,
              'left',
              col,
              activeDpr,
              isKey ? 0.95 : 0.84
            );
            ctx.restore();
          }
        }
      }

      // 4. Target Liquidity Lines MTF — World-Anchored Institutional L-Bracket Style
      if (settings.rallyShowTargets !== false && rally.targets.length > 0) {
        const placedTgtRects: LabelBoxRect[] = [];
        for (const tgt of rally.targets) {
          const ty = getY(tgt.price);
          if (ty === null || !Number.isFinite(ty) || ty < -20 || ty > height + 20) continue;
          const rawX1 = getX(tgt.startTime);
          if (rawX1 === null || !Number.isFinite(rawX1)) continue;
          const x1 = rawX1;
          const x2 = Math.max(x1 + 24, worldEndX);
          if (x2 < -60 || x1 > maxRenderX + 60) continue;

          const col = tgt.isHigh ? bearCol : bullCol;
          const isHtfTgt = tgt.tfSlot === 2 || tgt.tfSeconds > gran;
          const tgtLw = snapHairlineWidth(tgt.isIntra || isHtfTgt ? 1.05 : 0.75, activeDpr);
          const crispY = snapStrokeCoord(ty, activeDpr, tgtLw.physicalPx);
          const crispX1 = snapStrokeCoord(x1, activeDpr, tgtLw.physicalPx);
          const crispX2 = snapStrokeCoord(x2, activeDpr, tgtLw.physicalPx);
          const paintX1 = Math.max(-24, crispX1);
          const paintX2 = Math.min(maxRenderX + 24, crispX2);

          ctx.save();
          ctx.lineCap = 'butt';
          ctx.globalAlpha = tgt.isIntra || isHtfTgt ? 0.88 : 0.74;
          ctx.strokeStyle = col;
          ctx.lineWidth = tgtLw.width;
          if (paintX2 > paintX1) {
            ctx.setLineDash(isHtfTgt ? [6, 3] : tgt.isIntra ? [5, 3] : [3, 3]);
            ctx.beginPath();
            ctx.moveTo(paintX1, crispY);
            ctx.lineTo(paintX2, crispY);
            ctx.stroke();
          }

          // L-bracket vertical stem at true pivot origin
          ctx.setLineDash([]);
          if (crispX1 >= -6 && crispX1 <= maxRenderX + 6) {
            const stemOut = tgt.isHigh ? -6 : 6;
            ctx.beginPath();
            ctx.moveTo(crispX1, crispY);
            ctx.lineTo(crispX1, crispY + stemOut);
            ctx.stroke();
          }

          // Label strictly anchored to pivot origin crispX1 + 5 (no clamping to left edge)
          const segW = crispX2 - crispX1;
          if (segW >= 24) {
            ctx.font = `600 ${tgtFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
            const shortLbl = `${tgt.isHigh ? 'BSL' : 'SSL'}${tgt.tfSeconds !== gran ? ` · ${tgt.timeframeStr}` : ''}`;
            const fullTw = ctx.measureText(tgt.label).width;
            const chosen = segW >= fullTw + 10 ? tgt.label : shortLbl;
            const chosenTw = ctx.measureText(chosen).width;
            const anchorX = crispX1 + 5;
            const labelOffset = Math.max(5.5, Math.ceil(tgtFontPx * 0.68));
            const labelCy = tgt.isHigh ? crispY - labelOffset : crispY + labelOffset;

            if (anchorX + chosenTw >= -10 && anchorX <= maxRenderX + 10) {
              const candRect: LabelBoxRect = {
                left: anchorX - 2,
                right: anchorX + chosenTw + 2,
                top: labelCy - tgtFontPx * 0.55,
                bottom: labelCy + tgtFontPx * 0.55,
              };
              const hitsZone = placedZoneLabels.some((r) => boxesOverlap(candRect, r, 3));
              if (!hitsZone) {
                placedTgtRects.push(candRect);
                drawIctCleanLabel(ctx, chosen, anchorX, labelCy, 'left', col, activeDpr, 0.9);
              }
            }
          }
          ctx.restore();
        }
      }

      // 5. Entry Signals BUY / SELL MTF (Strictly World-Anchored Triangle Pointer + Borderless Text)
      if (rally.signals.length > 0) {
        const placedSigRects: LabelBoxRect[] = [];
        for (const sig of rally.signals) {
          const sx = getX(sig.time);
          const sy = getY(sig.price);
          if (
            sx === null ||
            sy === null ||
            !Number.isFinite(sx) ||
            !Number.isFinite(sy) ||
            sx < -40 ||
            sx > maxRenderX + 40
          ) {
            continue;
          }
          const isBuy = sig.direction === 'buy';
          const sigCol = isBuy ? bullCol : bearCol;
          const isHtfSig = sig.tfSlot === 2 || sig.tfSeconds > gran;
          const triSize = isHtfSig ? 4.0 : 3.3;
          const gapPx = isHtfSig ? 5 : 4;
          const triTipY = isBuy ? sy + gapPx : sy - gapPx;
          const triBaseY = isBuy ? triTipY + triSize * 1.35 : triTipY - triSize * 1.35;

          if (triBaseY < -20 || triBaseY > height + 20) continue;

          ctx.save();
          ctx.fillStyle = hexToRgba(sigCol, 0.92);
          ctx.beginPath();
          ctx.moveTo(sx, triTipY);
          ctx.lineTo(sx - triSize, triBaseY);
          ctx.lineTo(sx + triSize, triBaseY);
          ctx.closePath();
          ctx.fill();

          ctx.font = `700 ${sigFontPx}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          const tw = ctx.measureText(sig.label).width;
          const lh = sigFontPx + 2;
          const cx = sx;
          const cy = isBuy ? triBaseY + lh * 0.5 + 2 : triBaseY - lh * 0.5 - 2;

          const candRect: LabelBoxRect = {
            left: cx - tw * 0.5 - 2,
            right: cx + tw * 0.5 + 2,
            top: cy - lh * 0.5,
            bottom: cy + lh * 0.5,
          };

          if (cy > -12 && cy < height + 12) {
            placedSigRects.push(candRect);
            drawIctCleanLabel(ctx, sig.label, cx, cy, 'center', sigCol, activeDpr, 0.94);
          }
          ctx.restore();
        }
      }
    };

    const renderLayerMarketStructure = () => {
      if (
        hiddenLayerSet.has('market_structure') ||
        !isChartMtfIndicatorActive(settings, 'market_structure', { ignoreMasterEnabled: true }) ||
        !data.marketStructure
      ) {
        return;
      }

      const msRoot = data.marketStructure;
      const tfEntries =
        Array.isArray(msRoot.byTimeframe) && msRoot.byTimeframe.length > 0
          ? msRoot.byTimeframe
          : [
              {
                timeframeStr: currentChartTfLabel.toUpperCase(),
                tfSlot: 1 as const,
                labels: msRoot.labels,
                breaks: msRoot.breaks,
                eqLevels: msRoot.eqLevels,
                inducements: msRoot.inducements || [],
                strongHigh: msRoot.strongHigh,
                weakHigh: msRoot.weakHigh,
                strongLow: msRoot.strongLow,
                weakLow: msRoot.weakLow,
                trend: msRoot.trend,
                lastBreakLabel: msRoot.lastBreakLabel,
                lastBreakDirection: msRoot.lastBreakDirection,
                lastTime: msRoot.lastTime,
              },
            ];

      const hasMultiTf = tfEntries.length > 1;
      const MS_SYNC_HEXES = new Set([
        '#0f766e',
        '#b91c1c',
        '#b45309',
        '#1e3a8a',
        '#7f1d1d',
        '#78350f',
        '#22c55e',
        '#ef4444',
        '#ff9800',
        '#eab308',
      ]);
      const resolveMsColor = (rawHex: string | undefined, themeColor: string): string => {
        const cleaned = rawHex?.trim();
        if (
          !cleaned ||
          THEME_SYNC_DEFAULT_HEXES.has(cleaned.toLowerCase()) ||
          MS_SYNC_HEXES.has(cleaned.toLowerCase())
        ) {
          return themeColor;
        }
        return resolveIctInk(cleaned, effectiveDark);
      };

      // Bar-index projection (NEVER extends to screen edge maxRenderX!)
      const extendBars = Math.max(2, Math.min(40, Math.round(settings.msExtendBars ?? 10)));
      const lastCandleX = getX(lastCandle.time);
      let barSpacing = timeAffine?.barSpacing ? Math.max(1.2, Math.abs(timeAffine.barSpacing)) : 8;
      if (!timeAffine?.barSpacing && candles.length >= 2) {
        const c1 = logicalToX(lastBarIndex);
        const c0 = logicalToX(lastBarIndex - 1);
        if (c1 !== null && c0 !== null) {
          barSpacing = Math.max(1.2, Math.abs(c1 - c0));
        }
      }
      const barEndX =
        (extendBars === 10 ? barIndexPlus10X : logicalToX(lastBarIndex + extendBars)) ??
        getX(lastCandle.time + extendBars * gran) ??
        (lastCandleX !== null ? lastCandleX + barSpacing * extendBars : null);

      interface MsRect {
        left: number;
        right: number;
        top: number;
        bottom: number;
      }
      const placedBoxes: MsRect[] = [];
      const overlapsPlaced = (rect: MsRect, pad = 2): boolean => {
        for (const b of placedBoxes) {
          if (
            !(
              rect.right + pad < b.left ||
              rect.left - pad > b.right ||
              rect.bottom + pad < b.top ||
              rect.top - pad > b.bottom
            )
          ) {
            return true;
          }
        }
        return false;
      };

      const drawMsText = (
        text: string,
        x: number,
        y: number,
        color: string,
        fontPx: number,
        align: CanvasTextAlign = 'center',
        baseline: CanvasTextBaseline = 'middle',
        alpha = 0.94,
        weight: '500' | '600' | '700' = '600'
      ): MsRect | null => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (x < -120 || x > maxRenderX + 120 || y < -24 || y > height + 24) return null;

        ctx.save();
        ctx.font = `${weight} ${fontPx}px "JetBrains Mono", "Plus Jakarta Sans", system-ui, sans-serif`;
        const w = ctx.measureText(text).width;
        const h = fontPx + 2;
        const left =
          align === 'left' ? x : align === 'right' ? x - w : x - w * 0.5;
        const top =
          baseline === 'top' ? y : baseline === 'bottom' ? y - h : y - h * 0.5;
        const rect: MsRect = { left, right: left + w, top, bottom: top + h };

        ctx.textAlign = align;
        ctx.textBaseline = baseline;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        const stacked = drawStackedFillText(ctx, text, x, y, {
          dpr: activeDpr,
          prefer: baseline === 'top' ? 'below' : baseline === 'bottom' ? 'above' : 'auto',
          halo: 'auto',
          fontSize: fontPx,
          gap: 2.5,
          maxSteps: 12,
        });
        ctx.restore();
        return stacked ? stacked.rect : rect;
      };

      // Strictly 1px crisp institutional hairlines (zero dots at endpoints!)
      const lw1px = snapHairlineWidth(1, activeDpr);
      const lwSub = snapHairlineWidth(0.75, activeDpr);

      // Render from lowest TF to highest TF so HTF institutional structure reads clearly on top
      for (const tfData of tfEntries) {
        const tfSlot: 1 | 2 = tfData.tfSlot === 2 ? 2 : 1;
        const tfStr = tfData.timeframeStr || currentChartTfLabel.toUpperCase();
        const showTfTag = hasMultiTf || !isSameChartTf(tfStr);
        const tfTag = showTfTag ? `${tfStr.toUpperCase()} ` : '';

        const bullCol = resolveMsColor(
          resolveIndicatorTfColor(settings, 'market_structure', tfStr, 'bull', tfSlot),
          tfSlot === 2 ? themePalette.bullSoftInk : themePalette.bullInk
        );
        const bearCol = resolveMsColor(
          resolveIndicatorTfColor(settings, 'market_structure', tfStr, 'bear', tfSlot),
          tfSlot === 2 ? themePalette.bearSoftInk : themePalette.bearInk
        );
        const eqCol = resolveMsColor(
          resolveIndicatorTfColor(settings, 'market_structure', tfStr, 'eq', tfSlot),
          tfSlot === 2 ? themePalette.subtleInk : themePalette.amdManipInk
        );

        const rawTfFont = resolveIndicatorTfFontSize(
          settings,
          'market_structure',
          tfStr,
          tfSlot
        );
        const baseFontPx = Math.max(
          7,
          Math.min(13, getMtfFontSize(rawTfFont || (settings.msFontSize ?? 9), tfStr))
        );

        // 1. Equal Highs / Equal Lows (EQH / EQL) — pure 1px dotted lines, zero dots
        if (settings.msShowEqhEql !== false && tfData.eqLevels.length > 0) {
          for (const eq of tfData.eqLevels) {
            const x1 = getX(eq.startTime);
            const x2 = getX(eq.endTime);
            const yRaw = getY(eq.price);
            if (x1 === null || x2 === null || yRaw === null || !Number.isFinite(yRaw)) continue;
            const leftX = Math.min(x1, x2);
            const rightX = Math.max(x1, x2);
            if (rightX < -40 || leftX > maxRenderX + 40) continue;
            if (rightX - leftX < 6) continue;

            const sy = snapStrokeCoord(yRaw, activeDpr, lwSub.physicalPx);
            const sx1 = snapStrokeCoord(leftX, activeDpr, lwSub.physicalPx);
            const sx2 = snapStrokeCoord(rightX, activeDpr, lwSub.physicalPx);

            ctx.save();
            ctx.lineCap = 'butt';
            ctx.strokeStyle = hexToRgba(eqCol, 0.8);
            ctx.lineWidth = lwSub.width;
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(sx1, sy);
            ctx.lineTo(sx2, sy);
            ctx.stroke();
            ctx.restore();

            // World-anchored midpoint (never clamped to screen edges!)
            const midX = (leftX + rightX) * 0.5;
            const isHigh = eq.kind === 'EQH';
            const lblY = isHigh ? sy - Math.max(6, baseFontPx * 0.72) : sy + Math.max(6, baseFontPx * 0.72);
            const eqLabel = `${tfTag}${eq.kind}`;
            const eqFont = Math.max(6.8, baseFontPx - 1);
            const estW = eqLabel.length * (eqFont * 0.62);
            const candRect: MsRect = {
              left: midX - estW * 0.5,
              right: midX + estW * 0.5,
              top: lblY - eqFont * 0.55,
              bottom: lblY + eqFont * 0.55,
            };
            if (!overlapsPlaced(candRect, 2)) {
              const rect = drawMsText(eqLabel, midX, lblY, eqCol, eqFont, 'center', 'middle', 0.9, '600');
              if (rect) placedBoxes.push(rect);
            }
          }
        }

        // 1b. Institutional ICT/SMC Inducement (IDM) — crisp 1px dotted line, zero dots, bar-index anchored
        if (
          settings.msShowInducement !== false &&
          Array.isArray(tfData.inducements) &&
          tfData.inducements.length > 0
        ) {
          for (const idm of tfData.inducements) {
            const x1 = getX(idm.startTime);
            const rawX2 = idm.swept && idm.endTime !== null ? getX(idm.endTime) : barEndX;
            const yRaw = getY(idm.price);
            if (x1 === null || rawX2 === null || yRaw === null || !Number.isFinite(yRaw)) continue;
            const leftX = Math.min(x1, rawX2);
            const rightX = Math.max(x1, rawX2);
            if (rightX < -40 || leftX > maxRenderX + 40) continue;
            if (rightX - leftX < 6) continue;

            const isLive = !idm.swept;
            const sy = snapStrokeCoord(yRaw, activeDpr, lwSub.physicalPx);
            const sx1 = snapStrokeCoord(leftX, activeDpr, lwSub.physicalPx);
            const sx2 = snapStrokeCoord(rightX, activeDpr, lwSub.physicalPx);

            ctx.save();
            ctx.lineCap = 'butt';
            ctx.strokeStyle = hexToRgba(eqCol, isLive ? 0.86 : 0.56);
            ctx.lineWidth = lwSub.width;
            ctx.setLineDash(isLive ? [3, 2] : [2, 3]);
            ctx.beginPath();
            ctx.moveTo(sx1, sy);
            ctx.lineTo(sx2, sy);
            ctx.stroke();
            ctx.restore();

            const idmFont = Math.max(6.8, baseFontPx - 1);
            const idmLabel = `${tfTag}IDM`;
            const isBelow = idm.direction === 'bullish'; // bullish IDM sits on internal pullback low
            const lblY = isBelow
              ? sy + Math.max(6, idmFont * 0.74)
              : sy - Math.max(6, idmFont * 0.74);
            const estW = idmLabel.length * (idmFont * 0.62);
            const anchorAlign: CanvasTextAlign = isLive ? 'right' : 'center';
            const anchorX = isLive ? rightX : (leftX + rightX) * 0.5;
            const candRect: MsRect = isLive
              ? {
                  left: anchorX - estW,
                  right: anchorX,
                  top: lblY - idmFont * 0.55,
                  bottom: lblY + idmFont * 0.55,
                }
              : {
                  left: anchorX - estW * 0.5,
                  right: anchorX + estW * 0.5,
                  top: lblY - idmFont * 0.55,
                  bottom: lblY + idmFont * 0.55,
                };
            if (!overlapsPlaced(candRect, 2)) {
              const rect = drawMsText(
                idmLabel,
                anchorX,
                lblY,
                eqCol,
                idmFont,
                anchorAlign,
                'middle',
                isLive ? 0.94 : 0.72,
                isLive ? '700' : '500'
              );
              if (rect) placedBoxes.push(rect);
            }
          }
        }

        // 2. Active Strong / Weak High & Low — anchored strictly to barIndex + extendBars!
        if (settings.msShowStrongWeak !== false && barEndX !== null && Number.isFinite(barEndX)) {
          const levels = [tfData.strongHigh, tfData.weakHigh, tfData.strongLow, tfData.weakLow].filter(
            (l): l is NonNullable<typeof l> => Boolean(l)
          );
          for (const lvl of levels) {
            const x1 = getX(lvl.startTime);
            const yRaw = getY(lvl.price);
            if (x1 === null || yRaw === null || !Number.isFinite(yRaw)) continue;
            if (barEndX <= x1 + 4) continue;
            if (barEndX < -40 || x1 > maxRenderX + 40) continue;

            const isStrong = lvl.kind === 'strong_high' || lvl.kind === 'strong_low';
            const isHigh = lvl.kind === 'strong_high' || lvl.kind === 'weak_high';
            const col =
              lvl.kind === 'strong_low' || lvl.kind === 'weak_low'
                ? lvl.kind === 'strong_low'
                  ? bullCol
                  : bearCol
                : lvl.kind === 'strong_high'
                  ? bearCol
                  : bullCol;

            const lw = isStrong ? lw1px : lwSub;
            const sy = snapStrokeCoord(yRaw, activeDpr, lw.physicalPx);
            const sx1 = snapStrokeCoord(x1, activeDpr, lw.physicalPx);
            const sx2 = snapStrokeCoord(barEndX, activeDpr, lw.physicalPx);

            ctx.save();
            ctx.lineCap = 'butt';
            ctx.strokeStyle = hexToRgba(col, isStrong ? 0.78 : 0.56);
            ctx.lineWidth = lw.width;
            ctx.setLineDash(isStrong ? [] : [4, 3]);
            ctx.beginPath();
            ctx.moveTo(sx1, sy);
            ctx.lineTo(sx2, sy);
            ctx.stroke();
            ctx.restore();

            // Label anchored to barEndX (moves WITH the chart bars when panning!)
            const swText = `${tfTag}${lvl.label.toUpperCase()}`;
            const swFont = Math.max(6.8, baseFontPx - 0.9);
            const lblY = isHigh
              ? sy - Math.max(6, swFont * 0.72)
              : sy + Math.max(6, swFont * 0.72);
            const estW = swText.length * (swFont * 0.62);
            const candRect: MsRect = {
              left: barEndX - estW,
              right: barEndX,
              top: lblY - swFont * 0.55,
              bottom: lblY + swFont * 0.55,
            };
            if (!overlapsPlaced(candRect, 2)) {
              const rect = drawMsText(
                swText,
                barEndX,
                lblY,
                col,
                swFont,
                'right',
                'middle',
                isStrong ? 0.92 : 0.76,
                isStrong ? '600' : '500'
              );
              if (rect) placedBoxes.push(rect);
            }
          }
        }

        // 3. Structural Breaks (BOS / CHoCH / MSS) — single unified pivot, crisp 1px lines, ZERO dots, no "i" prefix
        if (settings.msShowBreaks !== false && tfData.breaks.length > 0) {
          const fontPx = Math.max(7.2, baseFontPx - 0.4);

          for (const brk of tfData.breaks) {
            const x1 = getX(brk.startTime);
            const x2 = getX(brk.endTime);
            const yRaw = getY(brk.price);
            if (x1 === null || x2 === null || yRaw === null || !Number.isFinite(yRaw)) continue;
            const leftX = Math.min(x1, x2);
            const rightX = Math.max(x1, x2);
            if (rightX < -60 || leftX > maxRenderX + 60) continue;
            if (rightX - leftX < 4) continue;

            const col = brk.direction === 'bullish' ? bullCol : bearCol;
            const sy = snapStrokeCoord(yRaw, activeDpr, lw1px.physicalPx);
            const sx1 = snapStrokeCoord(leftX, activeDpr, lw1px.physicalPx);
            const sx2 = snapStrokeCoord(rightX, activeDpr, lw1px.physicalPx);

            ctx.save();
            ctx.lineCap = 'butt';
            ctx.strokeStyle = hexToRgba(col, 0.88);
            ctx.lineWidth = lw1px.width;
            ctx.setLineDash(brk.type === 'CHOCH' ? [4, 3] : []);
            ctx.beginPath();
            ctx.moveTo(sx1, sy);
            ctx.lineTo(sx2, sy);
            ctx.stroke();
            ctx.restore();

            if (settings.msShowBosChoch !== false && rightX - leftX >= 18) {
              // Strictly unclamped bar midpoint so text NEVER slides when panning
              const midX = (leftX + rightX) * 0.5;
              const isBull = brk.direction === 'bullish';
              const lblY = isBull ? sy - Math.max(5.5, fontPx * 0.68) : sy + Math.max(5.5, fontPx * 0.68);
              const txt = `${tfTag}${brk.label}`;
              const estW = txt.length * (fontPx * 0.62);
              const candRect: MsRect = {
                left: midX - estW * 0.5,
                right: midX + estW * 0.5,
                top: lblY - fontPx * 0.55,
                bottom: lblY + fontPx * 0.55,
              };
              if (!overlapsPlaced(candRect, 2)) {
                const rect = drawMsText(
                  txt,
                  midX,
                  lblY,
                  col,
                  fontPx,
                  'center',
                  'middle',
                  0.94,
                  '700'
                );
                if (rect) placedBoxes.push(rect);
              }
            }
          }
        }

        // 4. Alternating Pivot Structure Labels (HH, HL, LH, LL)
        if (settings.msShowLabels !== false && tfData.labels.length > 0) {
          const fontPx = Math.max(7.2, baseFontPx - 0.6);
          const offsetPx = 9;

          for (const lbl of tfData.labels) {
            const xRaw = getX(lbl.time);
            const yRaw = getY(lbl.price);
            if (xRaw === null || yRaw === null || !Number.isFinite(xRaw) || !Number.isFinite(yRaw)) {
              continue;
            }
            if (xRaw < -30 || xRaw > maxRenderX + 30) continue;

            const isHigh = lbl.kind === 'high';
            const isBullLbl = lbl.label === 'HH' || lbl.label === 'HL';
            const col = isBullLbl ? bullCol : bearCol;
            let targetY = isHigh ? yRaw - offsetPx : yRaw + offsetPx;
            const txt = showTfTag ? `${tfStr.toUpperCase()} ${lbl.label}` : lbl.label;

            const estW = txt.length * (fontPx * 0.64);
            let candRect: MsRect = {
              left: xRaw - estW * 0.5,
              right: xRaw + estW * 0.5,
              top: targetY - fontPx * 0.55,
              bottom: targetY + fontPx * 0.55,
            };

            if (overlapsPlaced(candRect, 2)) {
              targetY = isHigh ? targetY - (fontPx + 3) : targetY + (fontPx + 3);
              candRect = {
                left: xRaw - estW * 0.5,
                right: xRaw + estW * 0.5,
                top: targetY - fontPx * 0.55,
                bottom: targetY + fontPx * 0.55,
              };
              if (overlapsPlaced(candRect, 2)) continue;
            }

            const rect = drawMsText(
              txt,
              xRaw,
              targetY,
              col,
              fontPx,
              'center',
              'middle',
              0.92,
              '600'
            );
            if (rect) placedBoxes.push(rect);
          }
        }
      }

      // 5. Optional Compact Top-Right Institutional Bias Readout (HUD-safe via resolveTopRightSummaryOrigin!)
      if (settings.msShowTrendBadge === true && maxRenderX >= 200) {
        const lineCount = tfEntries.length;
        const rowGap = 11.5;
        const rowTexts = tfEntries.map((entry) => {
          const trendWord =
            entry.trend === 'bullish'
              ? 'BULLISH'
              : entry.trend === 'bearish'
                ? 'BEARISH'
                : 'NEUTRAL';
          return entry.lastBreakLabel
            ? `MS ${entry.timeframeStr} · ${trendWord} · ${entry.lastBreakLabel}`
            : `MS ${entry.timeframeStr} · ${trendWord}`;
        });
        ctx.save();
        ctx.font = `600 8px "JetBrains Mono", "Plus Jakarta Sans", system-ui, sans-serif`;
        const maxRowW = rowTexts.reduce((acc, t) => Math.max(acc, ctx.measureText(t).width), 88);
        ctx.restore();
        const { startY } = resolveTopRightSummaryOrigin(Math.ceil(maxRowW + 20));
        const anchorX = maxRenderX - 12;
        const ruleX = snapStrokeCoord(maxRenderX - 6, activeDpr, lw1px.physicalPx);
        const primary = tfEntries[tfEntries.length - 1];
        const primaryCol =
          primary.trend === 'bullish'
            ? resolveMsColor(
                resolveIndicatorTfColor(settings, 'market_structure', primary.timeframeStr, 'bull', primary.tfSlot),
                themePalette.bullInk
              )
            : primary.trend === 'bearish'
              ? resolveMsColor(
                  resolveIndicatorTfColor(settings, 'market_structure', primary.timeframeStr, 'bear', primary.tfSlot),
                  themePalette.bearInk
                )
              : themePalette.mutedInk;

        ctx.save();
        ctx.strokeStyle = hexToRgba(primaryCol, 0.7);
        ctx.lineWidth = lw1px.width;
        ctx.beginPath();
        ctx.moveTo(ruleX, startY - 4);
        ctx.lineTo(ruleX, startY + (lineCount - 1) * rowGap + 5);
        ctx.stroke();
        ctx.restore();

        tfEntries.forEach((entry, idx) => {
          const col =
            entry.trend === 'bullish'
              ? resolveMsColor(
                  resolveIndicatorTfColor(settings, 'market_structure', entry.timeframeStr, 'bull', entry.tfSlot),
                  themePalette.bullInk
                )
              : entry.trend === 'bearish'
                ? resolveMsColor(
                    resolveIndicatorTfColor(settings, 'market_structure', entry.timeframeStr, 'bear', entry.tfSlot),
                    themePalette.bearInk
                  )
                : themePalette.mutedInk;
          drawMsText(rowTexts[idx], anchorX, startY + idx * rowGap, col, 8, 'right', 'middle', 0.92, '600');
        });
        topRightSummaryNextY = Math.max(topRightSummaryNextY, startY + lineCount * rowGap + 6);
      }
    };

    const smcLayerRenderers: Record<SmcLayerId, () => void> = {
      session: renderLayerSession,
      vp: renderLayerVp,
      sr: renderLayerSr,
      daily_bias: renderLayerDailyBias,
      ocl: renderLayerOcl,
      ob: renderLayerOb,
      liq: renderLayerLiq,
      fvg: renderLayerFvg,
      tl: renderLayerTl,
      fib: renderLayerFib,
      kramat: renderLayerKramat,
      obos: renderLayerObOs,
      butterfly: renderLayerButterfly,
      candle_patterns: renderLayerCandlePatterns,
      bbma: renderLayerBbma,
      ma: renderLayerMovingAverages,
      rally_smc: renderLayerRallySmc,
      market_structure: renderLayerMarketStructure,
    };

    // Determine back-to-front execution order
    let backToFrontOrder: string[] = [];
    if (optsObj?.renderOrder && optsObj.renderOrder.length > 0) {
      backToFrontOrder = optsObj.renderOrder;
    } else if (settings.enabled && hasAnyIndicator) {
      const topToBottomSmc: SmcLayerId[] = [];
      const seen = new Set<SmcLayerId>();
      if (Array.isArray(settings.layerOrder)) {
        for (const raw of settings.layerOrder) {
          const id = normalizeSmcLayerId(raw);
          if (id && !seen.has(id)) {
            seen.add(id);
            topToBottomSmc.push(id);
          }
        }
      }
      for (const id of DEFAULT_SMC_LAYER_ORDER_TOP_TO_BOTTOM) {
        if (!seen.has(id)) {
          seen.add(id);
          topToBottomSmc.push(id);
        }
      }
      backToFrontOrder = topToBottomSmc.reverse().map((id) => `smc:${id}`);
    }

    for (let idx = 0; idx < backToFrontOrder.length; idx++) {
      const tok = backToFrontOrder[idx];
      if (tok.startsWith('stroke:')) {
        if (optsObj?.onRenderStroke) {
          optsObj.onRenderStroke(tok.slice(7), ctx);
        }
      } else {
        const smcId = normalizeSmcLayerId(tok);
        if (smcId && settings.enabled && !hiddenLayerSet.has(smcId)) {
          smcLayerRenderers[smcId]();
        }
      }
    }
  } finally {
    detachLabelRegistry(ctx, prevLabelRegistry);
    ctx.measureText = nativeMeasureText;
    ctx.restore();
  }
}
