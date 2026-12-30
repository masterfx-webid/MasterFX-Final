import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChartSettings, DEFAULT_CHART_SETTINGS, DEFAULT_SMC_MTF_SETTINGS, SmcMtfSettings } from '../types';
import { hexToRgba, resolveChartThemePalette } from '../utils/smcCanvasRenderer';

export type IndicatorPreviewId =
  | 'ob'
  | 'liq'
  | 'fvg'
  | 'fib'
  | 'tl'
  | 'sr'
  | 'ocl'
  | 'daily_bias'
  | 'kramat'
  | 'vp'
  | 'obos'
  | 'butterfly'
  | 'candle_patterns'
  | 'bbma'
  | 'ma'
  | 'session'
  | 'rally_smc'
  | 'market_structure';

export type AnimatedChartIndicatorId = IndicatorPreviewId;

interface SimCandle {
  o: number;
  h: number;
  l: number;
  c: number;
}

interface IndicatorSimulationSpec {
  id: AnimatedChartIndicatorId;
  baseVisibleCount: number;
  candles: SimCandle[];
}

const bars = (raw: Array<[number, number, number, number]>): SimCandle[] =>
  raw.map(([o, h, l, c]) => ({
    o,
    h: Math.max(h, o, c),
    l: Math.min(l, o, c),
    c,
  }));

export const INDICATOR_SIM_SPECS: Record<IndicatorPreviewId, IndicatorSimulationSpec> = {
  ob: {
    id: 'ob',
    baseVisibleCount: 11,
    candles: bars([
      [54, 57, 51, 52],
      [52, 54, 48, 49],
      [49, 51, 45, 46],
      [46, 48, 42, 43],
      [43, 45, 38, 39], // idx 4: Bullish OB candle
      [39, 50, 38, 49],
      [49, 60, 48, 59],
      [59, 68, 57, 66],
      [66, 72, 64, 70],
      [70, 71, 63, 64],
      [64, 66, 58, 59],
      [59, 61, 53, 55],
      [55, 56, 48, 50],
      [50, 52, 44, 45], // Retest into OB
      [45, 47, 40, 44], // Mitigation
      [44, 53, 43, 52],
      [52, 61, 51, 60],
      [60, 69, 58, 67],
      [67, 76, 66, 75],
      [75, 81, 73, 79],
      [79, 86, 77, 84],
      [84, 89, 81, 87],
    ]),
  },
  liq: {
    id: 'liq',
    baseVisibleCount: 11,
    candles: bars([
      [42, 49, 40, 48],
      [48, 58, 47, 57],
      [57, 65, 55, 64], // Equal High #1 (65)
      [64, 65, 57, 58],
      [58, 60, 52, 53],
      [53, 59, 51, 58],
      [58, 65, 57, 64], // Equal High #2
      [64, 65, 56, 57],
      [57, 59, 53, 54],
      [54, 61, 53, 60],
      [60, 65, 59, 63], // Equal High #3
      [63, 64, 58, 59],
      [59, 64, 58, 63],
      [63, 73, 62, 61], // Sweep!
      [61, 63, 52, 53],
      [53, 55, 45, 46],
      [46, 48, 41, 42],
      [42, 44, 36, 37],
      [37, 40, 33, 35],
      [35, 37, 29, 30],
      [30, 33, 26, 28],
      [28, 30, 23, 25],
    ]),
  },
  fvg: {
    id: 'fvg',
    baseVisibleCount: 10,
    candles: bars([
      [30, 34, 28, 32],
      [32, 36, 30, 35],
      [35, 38, 33, 37],
      [37, 41, 35, 40], // Candle 1 high = 41
      [40, 62, 39, 60], // Displacement
      [60, 69, 58, 67], // Candle 3 low = 58
      [67, 74, 65, 72],
      [72, 77, 70, 75],
      [75, 76, 68, 69],
      [69, 71, 64, 65],
      [65, 66, 59, 60],
      [60, 61, 54, 55],
      [55, 57, 49, 51], // Mitigates into FVG
      [51, 56, 48, 55],
      [55, 64, 54, 63],
      [63, 71, 61, 70],
      [70, 78, 68, 76],
      [76, 83, 74, 81],
      [81, 88, 79, 86],
      [86, 91, 84, 89],
      [89, 93, 86, 91],
    ]),
  },
  fib: {
    id: 'fib',
    baseVisibleCount: 11,
    candles: bars([
      [34, 37, 31, 33],
      [33, 35, 24, 26], // Swing Low = 24
      [26, 36, 25, 35],
      [35, 45, 34, 44],
      [44, 56, 43, 55],
      [55, 68, 54, 67],
      [67, 79, 66, 78],
      [78, 86, 76, 84], // Swing High = 86
      [84, 85, 76, 77],
      [77, 79, 70, 71],
      [71, 73, 62, 64],
      [64, 66, 55, 57],
      [57, 58, 47, 49],
      [49, 51, 39, 43], // Touches 0.705 OTE (42.3)
      [43, 52, 41, 51],
      [51, 61, 50, 60],
      [60, 70, 58, 69],
      [69, 79, 67, 77],
      [77, 86, 75, 85],
      [85, 93, 83, 91],
      [91, 96, 88, 94],
    ]),
  },
  tl: {
    id: 'tl',
    baseVisibleCount: 10,
    candles: bars([
      [25, 29, 23, 28],
      [28, 36, 27, 35],
      [35, 37, 29, 30], // Anchor 1 (29)
      [30, 41, 29, 40],
      [40, 50, 39, 48],
      [48, 51, 41, 42],
      [42, 44, 37, 38], // Anchor 2 (37)
      [38, 49, 37, 48],
      [48, 60, 47, 59],
      [59, 63, 52, 53],
      [53, 55, 45, 47], // Touch 3 bounce
      [47, 58, 46, 57],
      [57, 69, 56, 68],
      [68, 73, 62, 63],
      [63, 65, 54, 55],
      [55, 57, 47, 48], // Breakdown
      [48, 56, 46, 55],
      [55, 56, 44, 45],
      [45, 47, 36, 38],
      [38, 40, 31, 33],
      [33, 35, 26, 28],
    ]),
  },
  sr: {
    id: 'sr',
    baseVisibleCount: 10,
    candles: bars([
      [34, 40, 32, 39],
      [39, 48, 38, 47],
      [47, 57, 46, 55],
      [55, 60, 50, 51],
      [51, 53, 44, 45],
      [45, 47, 38, 40],
      [40, 49, 39, 48],
      [48, 58, 47, 56],
      [56, 60, 51, 52],
      [52, 54, 47, 49],
      [49, 57, 48, 56],
      [56, 67, 55, 66], // Breakout flips RES -> SUP
      [66, 75, 65, 74],
      [74, 78, 69, 70],
      [70, 72, 62, 64],
      [64, 65, 57, 60], // Retests flipped SUP
      [60, 68, 58, 67],
      [67, 76, 66, 75],
      [75, 83, 73, 82],
      [82, 88, 80, 86],
      [86, 91, 84, 89],
    ]),
  },
  ocl: {
    id: 'ocl',
    baseVisibleCount: 10,
    candles: bars([
      [68, 72, 65, 66],
      [66, 68, 60, 61],
      [61, 63, 55, 56],
      [56, 58, 49, 50], // Seam = 50
      [50, 61, 49, 60],
      [60, 69, 59, 68],
      [68, 77, 67, 75],
      [75, 82, 73, 80],
      [80, 81, 72, 73],
      [73, 75, 66, 67],
      [67, 69, 60, 61],
      [61, 62, 54, 55],
      [55, 56, 49.5, 52], // Touches OCL -> USED
      [52, 61, 51, 60],
      [60, 69, 59, 68],
      [68, 76, 66, 75],
      [75, 83, 74, 82],
      [82, 88, 80, 86],
      [86, 91, 84, 89],
      [89, 93, 87, 92],
    ]),
  },
  daily_bias: {
    id: 'daily_bias',
    baseVisibleCount: 10,
    candles: bars([
      [52, 58, 49, 56],
      [56, 63, 54, 60],
      [60, 62, 48, 50],
      [50, 76, 49, 73],
      [73, 76, 60, 62],
      [62, 64, 56, 57],
      [57, 59, 52, 53],
      [53, 55, 49, 50],
      [50, 52, 42, 49], // Sweep below PDL (48)
      [49, 57, 48, 56],
      [56, 63, 55, 62], // Reclaims D.Open (60)
      [62, 69, 61, 68],
      [68, 75, 67, 74],
      [74, 79, 72, 77],
      [77, 84, 76, 83],
      [83, 88, 80, 86],
      [86, 90, 83, 88],
      [88, 92, 85, 90],
      [90, 94, 88, 92],
    ]),
  },
  kramat: {
    id: 'kramat',
    baseVisibleCount: 10,
    candles: bars([
      [82, 85, 76, 77],
      [77, 79, 71, 72],
      [72, 74, 64, 65],
      [65, 67, 57, 58],
      [58, 63, 56, 61],
      [61, 62, 51, 52],
      [52, 54, 44, 45],
      [45, 48, 40, 42],
      [42, 46, 38, 44],
      [44, 51, 43, 50],
      [50, 58, 49, 57],
      [57, 65, 55, 64],
      [64, 71, 62, 70],
      [70, 76, 68, 74],
      [74, 76, 69, 71],
      [71, 79, 70, 78],
      [78, 86, 77, 85],
      [85, 91, 83, 89],
      [89, 95, 87, 93],
      [93, 97, 90, 95],
    ]),
  },
  vp: {
    id: 'vp',
    baseVisibleCount: 10,
    candles: bars([
      [45, 53, 43, 51],
      [51, 56, 48, 50],
      [50, 55, 47, 54],
      [54, 57, 49, 51],
      [51, 56, 48, 55],
      [55, 58, 50, 52],
      [52, 62, 51, 61],
      [61, 72, 60, 71],
      [71, 80, 69, 78],
      [78, 82, 73, 74],
      [74, 76, 66, 67],
      [67, 69, 59, 60],
      [60, 62, 52, 54], // POC retest
      [54, 62, 51, 61],
      [61, 70, 60, 69],
      [69, 78, 68, 77],
      [77, 85, 76, 84],
      [84, 90, 82, 88],
      [88, 93, 86, 91],
    ]),
  },
  obos: {
    id: 'obos',
    baseVisibleCount: 10,
    candles: bars([
      [48, 53, 46, 52],
      [52, 58, 50, 57],
      [57, 65, 56, 64],
      [64, 74, 63, 73],
      [73, 84, 72, 82], // OB crossunder dot
      [82, 85, 73, 74],
      [74, 76, 63, 64],
      [64, 66, 54, 55],
      [55, 57, 45, 46],
      [46, 48, 37, 38],
      [38, 40, 29, 31],
      [31, 33, 21, 23], // OS crossover dot
      [23, 34, 22, 33],
      [33, 44, 32, 43],
      [43, 54, 42, 53],
      [53, 63, 51, 61],
      [61, 69, 59, 67],
      [67, 74, 65, 72],
      [72, 77, 69, 75],
    ]),
  },
  butterfly: {
    id: 'butterfly',
    baseVisibleCount: 11,
    candles: bars([
      [74, 78, 72, 75], // X
      [75, 76, 61, 62],
      [62, 64, 48, 49],
      [49, 51, 32, 34], // A
      [34, 46, 33, 45],
      [45, 59, 44, 58], // B
      [58, 60, 49, 50],
      [50, 52, 41, 43], // C
      [43, 54, 42, 53],
      [53, 66, 52, 65],
      [65, 77, 64, 76],
      [76, 86, 74, 84], // D (PRZ)
      [84, 87, 75, 76],
      [76, 78, 66, 67],
      [67, 69, 57, 58], // TP1
      [58, 60, 48, 49],
      [49, 52, 41, 43], // TP2
      [43, 46, 37, 39],
      [39, 42, 34, 36],
    ]),
  },
  session: {
    id: 'session',
    baseVisibleCount: 10,
    candles: bars([
      [44, 48, 41, 46],
      [46, 49, 43, 44],
      [44, 50, 42, 49],
      [49, 50, 43, 45],
      [45, 48, 41, 47],
      [47, 49, 42, 44],
      [44, 46, 36, 45], // London
      [45, 54, 44, 53],
      [53, 62, 52, 61],
      [61, 69, 60, 68],
      [68, 74, 65, 72],
      [72, 76, 68, 70],
      [70, 74, 67, 73],
      [73, 81, 71, 80], // NY AM
      [80, 86, 78, 84],
      [84, 89, 81, 87],
      [87, 92, 84, 90],
      [90, 94, 87, 92],
      [92, 95, 89, 93],
    ]),
  },
  candle_patterns: {
    id: 'candle_patterns',
    baseVisibleCount: 10,
    candles: bars([
      [70, 72, 61, 63],
      [63, 65, 53, 55],
      [55, 57, 46, 48],
      [48, 50, 39, 41],
      [41, 43, 27, 40], // 4: Hammer / SSL Sweep
      [40, 42, 36, 37], // 5: small bear
      [36, 52, 35, 51], // 6: Bullish Engulfing
      [51, 57, 49, 55],
      [55, 67, 53, 65], // 8: Mother Bar
      [63, 65, 57, 60], // 9: Inside Bar
      [60, 77, 59, 76], // 10: Bullish Marubozu
      [76, 82, 74, 80],
      [80, 91, 79, 81], // 12: Shooting Star / BSL Sweep
      [81, 83, 79, 81], // 13: Doji
      [81, 82, 66, 68], // 14: Evening Star / Bearish Engulfing
      [68, 70, 58, 60],
      [60, 62, 52, 55],
      [55, 58, 49, 51],
    ]),
  },
  bbma: {
    id: 'bbma',
    baseVisibleCount: 10,
    candles: bars([
      [62, 64, 58, 59],
      [59, 61, 52, 53],
      [53, 55, 45, 46],
      [46, 48, 36, 38],
      [38, 40, 26, 29], // 4: Extreme Buy (MA5 Lo < Low BB)
      [29, 36, 28, 35],
      [35, 37, 30, 34], // 6: MHV Buy retest inside Low BB
      [34, 48, 33, 47], // 7: CSAK Buy across Mid BB + MA5/10 Hi
      [47, 54, 46, 52],
      [52, 53, 45, 51], // 9: Reentry Buy on MA5/10 Lo
      [51, 68, 50, 66], // 10: Momentum CSM Buy close > Top BB
      [66, 74, 64, 72],
      [72, 74, 65, 71], // 12: Reentry Buy continuation
      [71, 82, 70, 80],
      [80, 87, 78, 85],
      [85, 89, 82, 87],
      [87, 92, 84, 90],
      [90, 94, 88, 92],
    ]),
  },
  ma: {
    id: 'ma',
    baseVisibleCount: 10,
    candles: bars([
      [40, 43, 37, 39],
      [39, 42, 36, 41],
      [41, 46, 39, 45],
      [45, 51, 44, 49],
      [49, 53, 45, 47],
      [47, 50, 43, 48],
      [48, 56, 47, 55],
      [55, 63, 53, 61],
      [61, 67, 57, 60],
      [60, 62, 54, 58],
      [58, 66, 56, 65],
      [65, 73, 63, 72],
      [72, 78, 68, 70],
      [70, 74, 66, 73],
      [73, 82, 71, 80],
      [80, 87, 78, 86],
      [86, 92, 83, 90],
      [90, 96, 88, 94],
    ]),
  },
  rally_smc: {
    id: 'rally_smc',
    baseVisibleCount: 10,
    candles: bars([
      [34, 37, 30, 32],
      [32, 35, 28, 30], // Low OB candle
      [30, 44, 29, 42], // Impulsive displacement
      [42, 54, 41, 52],
      [52, 68, 50, 66],
      [66, 78, 64, 76], // Swing High (0.0)
      [76, 77, 65, 67],
      [67, 69, 57, 58],
      [58, 60, 46, 48],
      [48, 50, 38, 41], // Retraces into OTE + Buy POI
      [41, 49, 39, 48],
      [48, 58, 46, 56],
      [56, 66, 54, 65],
      [65, 75, 63, 74],
      [74, 83, 72, 81], // Hits BSL Target
      [81, 88, 79, 86],
      [86, 92, 84, 90],
      [90, 95, 87, 93],
    ]),
  },
  market_structure: {
    id: 'market_structure',
    baseVisibleCount: 9,
    candles: bars([
      [34, 38, 30, 32],
      [32, 46, 31, 44],
      [44, 56, 42, 54], // HH #1 (56)
      [54, 55, 45, 47],
      [47, 49, 41, 43], // HL #1 (41)
      [43, 52, 42, 51],
      [51, 61, 50, 59], // BOS up!
      [59, 68, 57, 66], // HH #2 (68)
      [66, 67, 56, 58],
      [58, 60, 48, 50],
      [50, 52, 37, 39], // CHoCH down!
      [39, 44, 34, 36], // LL (34)
      [36, 48, 35, 46],
      [46, 58, 45, 56], // BOS / CHoCH up!
      [56, 70, 55, 68],
      [68, 76, 64, 74],
      [74, 83, 72, 81],
      [81, 88, 78, 86],
    ]),
  },
};

const THEME_SYNC_DEFAULT_HEXES = new Set<string>([
  '#64748b',
  '#52796f',
  '#a85c60',
  '#475569',
  '#737373',
  '#334155',
  '#737373',
  '#a3a3a3',
  '#52525b',
  '#178e61',
  '#9a3412',
  '#c82d39',
  '#7c3aed',
  '#b07d4f',
  '#c9986b',
  '#22c55e',
  '#ef4444',
  '#ff9800',
  '#eab308',
  '#0f766e',
  '#b91c1c',
  '#b45309',
  '#1e3a8a',
  '#7f1d1d',
  '#78350f',
]);

function pickLayerColor(settingCol: string | undefined, themeDefaultCol: string): string {
  const cleaned = settingCol?.trim();
  if (!cleaned || THEME_SYNC_DEFAULT_HEXES.has(cleaned.toLowerCase())) {
    return themeDefaultCol;
  }
  return cleaned;
}

// Borderless crisp ICT typography matching smcCanvasRenderer.drawIctCleanLabel
function drawCleanLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  centerY: number,
  align: 'left' | 'center' | 'right',
  color: string,
  alpha = 0.92,
  font = '600 9px "Plus Jakarta Sans", system-ui, sans-serif'
) {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = hexToRgba(color, alpha);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, Math.round(anchorX) + 0.5, Math.round(centerY) + 0.5);
  ctx.restore();
}

interface IndicatorAnimatedChartProps {
  indicatorId: AnimatedChartIndicatorId;
  chartSettings?: ChartSettings;
  smcSettings?: SmcMtfSettings;
  heightClassName?: string;
}

export const IndicatorAnimatedChart: React.FC<IndicatorAnimatedChartProps> = ({
  indicatorId,
  chartSettings,
  smcSettings,
  heightClassName = 'h-[150px] sm:h-[168px]',
}) => {
  const spec = INDICATOR_SIM_SPECS[indicatorId];
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState<boolean>(true);

  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );

  const palette = useMemo(() => {
    const cs = chartSettings || DEFAULT_CHART_SETTINGS;
    const docDark =
      typeof document !== 'undefined' &&
      (document.documentElement.classList.contains('dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark' ||
        document.documentElement.getAttribute('data-theme') === 'black');
    const isDarkTheme = cs.theme === 'dark' || cs.theme === 'black' || docDark;
    const themePalette = resolveChartThemePalette(cs, isDarkTheme);

    const isBlack = cs.theme === 'black';
    const canvasBg = isBlack
      ? '#000000'
      : themePalette.effectiveDark
      ? cs.backgroundColor || '#131722'
      : cs.backgroundColor && !['#000000', '#131722', '#131722'].includes(cs.backgroundColor.toLowerCase())
      ? cs.backgroundColor
      : '#ffffff';

    const gridColor = isBlack
      ? '#1e222d'
      : themePalette.effectiveDark
      ? cs.gridColor || '#2a2e39'
      : cs.gridColor || '#e5e5e5';

    return {
      ...themePalette,
      canvasBg,
      gridColor,
      gridStyle: cs.gridStyle || 'dashed',
      showGridVert: cs.showGridVert !== false,
      showGridHorz: cs.showGridHorz !== false,
      showBody: cs.showBody !== false,
      showBorders: cs.showBorders !== false,
      showWicks: cs.showWicks !== false,
      bullBody: cs.bullishBodyColor || '#089981',
      bearBody: cs.bearishBodyColor || '#f23645',
      bullBorder: cs.bullishBorderColor || cs.bullishBodyColor || '#089981',
      bearBorder: cs.bearishBorderColor || cs.bearishBodyColor || '#f23645',
      bullWick: cs.bullishWickColor || cs.bullishBodyColor || '#089981',
      bearWick: cs.bearishWickColor || cs.bearishBodyColor || '#f23645',
      axisBg: isBlack ? 'rgba(10,10,10,0.9)' : themePalette.effectiveDark ? 'rgba(19,23,34,0.92)' : 'rgba(255,255,255,0.94)',
    };
  }, [chartSettings]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { rootMargin: '80px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = containerRef.current;
    if (!canvas || !wrapper) return;

    let rafId = 0;
    let width = wrapper.clientWidth || 300;
    let height = wrapper.clientHeight || 152;

    const resize = () => {
      if (!wrapper || !canvas) return;
      width = Math.max(220, wrapper.clientWidth);
      height = Math.max(120, wrapper.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();

    const cfg = smcSettings || DEFAULT_SMC_MTF_SETTINGS;
    const totalCandles = spec.candles.length;
    const startCount = spec.baseVisibleCount;
    const animBars = Math.max(1, totalCandles - startCount);
    const barDurationMs = 540;
    const holdEndMs = 2100;
    const cycleMs = animBars * barDurationMs + holdEndMs;

    const specIndex = Object.keys(INDICATOR_SIM_SPECS).indexOf(indicatorId);
    const staggerMs = (Math.max(0, specIndex) % 4) * 380;
    const startTimestamp = performance.now() - staggerMs;
    const shouldAnimate = isVisible && !prefersReducedMotion;

    const renderFrame = (now: number) => {
      const rawElapsed = Math.max(0, now - startTimestamp);
      const elapsed = shouldAnimate
        ? rawElapsed % cycleMs
        : cycleMs - holdEndMs;
      const isInHold = elapsed >= animBars * barDurationMs;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const animElapsed = Math.min(elapsed, animBars * barDurationMs);
      const floatProgress = animElapsed / barDurationMs;
      const activeExtraIndex = Math.min(animBars - 1, Math.floor(floatProgress));
      const barFrac = isInHold ? 1 : floatProgress - Math.floor(floatProgress);
      const visibleCount = Math.min(totalCandles, startCount + activeExtraIndex + 1);

      const drawnCandles: SimCandle[] = [];
      for (let i = 0; i < visibleCount; i++) {
        const src = spec.candles[i];
        if (i < visibleCount - 1 || isInHold) {
          drawnCandles.push(src);
        } else {
          const ease = 1 - Math.pow(1 - barFrac, 3);
          const dir = src.c >= src.o ? 1 : -1;
          const breath = Math.sin(barFrac * Math.PI) * 0.35 * dir * (1 - barFrac);
          const liveClose = src.o + (src.c - src.o) * ease + breath;
          const wickReach = Math.min(1, 0.25 + ease * 0.9);
          const liveHigh = Math.max(src.o, liveClose, src.o + (src.h - src.o) * wickReach);
          const liveLow = Math.min(src.o, liveClose, src.o + (src.l - src.o) * wickReach);
          drawnCandles.push({ o: src.o, h: liveHigh, l: liveLow, c: liveClose });
        }
      }

      const axisWidth = 44;
      const padLeft = 8;
      const padTop = 12;
      const padBottom = 12;
      const plotW = Math.max(120, width - padLeft - axisWidth);
      const plotH = Math.max(80, height - padTop - padBottom);

      let minP = Infinity;
      let maxP = -Infinity;
      for (const c of spec.candles) {
        if (c.l < minP) minP = c.l;
        if (c.h > maxP) maxP = c.h;
      }
      const pRange = Math.max(10, maxP - minP);
      const paddedMin = minP - pRange * 0.14;
      const paddedMax = maxP + pRange * 0.14;

      // Leave right future margin inside plotW (like real chart +10 bars)
      const futureSlots =
        spec.id === 'rally_smc'
          ? 5.4
          : spec.id === 'market_structure'
          ? 4.6
          : spec.id === 'fib' || spec.id === 'butterfly'
          ? 5.2
          : spec.id === 'ma'
          ? 4.6
          : spec.id === 'daily_bias' || spec.id === 'obos'
          ? 3.8
          : 2.2;
      const slotW = plotW / (totalCandles + futureSlots);
      const xForIndex = (idx: number) => padLeft + idx * slotW + slotW * 0.5;
      const futureEndX = padLeft + plotW - 6;
      const candleBodyW = Math.max(3.5, Math.min(9.5, slotW * 0.56));
      const yForPrice = (p: number) =>
        padTop + ((paddedMax - p) / (paddedMax - paddedMin)) * plotH;

      // 1. Chart Canvas Background
      ctx.fillStyle = palette.canvasBg;
      ctx.fillRect(0, 0, width, height);

      // 2. Chart Grid
      ctx.save();
      ctx.strokeStyle = palette.gridColor;
      ctx.lineWidth = 1;
      if (palette.gridStyle === 'dashed') ctx.setLineDash([3, 3]);
      else if (palette.gridStyle === 'dotted') ctx.setLineDash([1.5, 3]);
      else ctx.setLineDash([]);

      if (palette.showGridHorz) {
        const rows = 4;
        for (let r = 0; r <= rows; r++) {
          const gy = Math.round(padTop + (plotH / rows) * r) + 0.5;
          ctx.beginPath();
          ctx.moveTo(padLeft, gy);
          ctx.lineTo(padLeft + plotW, gy);
          ctx.stroke();
        }
      }
      if (palette.showGridVert) {
        const cols = 5;
        for (let c = 1; c < cols; c++) {
          const gx = Math.round(padLeft + (plotW / cols) * c) + 0.5;
          ctx.beginPath();
          ctx.moveTo(gx, padTop);
          ctx.lineTo(gx, padTop + plotH);
          ctx.stroke();
        }
      }
      ctx.restore();

      const lastIdx = drawnCandles.length - 1;
      const lastBar = drawnCandles[lastIdx];

      // Clip chart & indicator layers strictly inside plot area so nothing bleeds into the axis gutter
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, padLeft + plotW, height);
      ctx.clip();

      // ================================================================
      // 3. BACKDROP INDICATOR LAYERS (Matching smcCanvasRenderer.ts)
      // ================================================================

      // 3.1 Sesi Killzone: Flat wash boxes (alpha 0.08), NO borders, borderless top-left title
      if (spec.id === 'session') {
        const kz1Col = pickLayerColor(cfg.kz1_color, palette.kzColors[0]);
        const kz2Col = pickLayerColor(cfg.kz2_color, palette.kzColors[1]);
        const kz3Col = pickLayerColor(cfg.kz3_color, palette.kzColors[2]);
        const opacity = Math.max(0.05, Math.min(0.25, Number(cfg.kz_box_opacity ?? 0.08)));

        const drawKzBox = (iStart: number, iEnd: number, hi: number, lo: number, col: string, title: string) => {
          const x1 = xForIndex(iStart) - slotW * 0.45;
          const x2 = xForIndex(Math.min(iEnd, lastIdx)) + slotW * 0.45;
          const y1 = yForPrice(hi);
          const y2 = yForPrice(lo);
          const w = Math.max(4, x2 - x1);
          const h = Math.max(4, y2 - y1);
          ctx.fillStyle = hexToRgba(col, opacity);
          ctx.fillRect(x1, y1, w, h);

          // Pivot high/low horizontal hairlines matching 0b
          ctx.save();
          ctx.strokeStyle = hexToRgba(col, 0.72);
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y1);
          ctx.moveTo(x1, y2);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.restore();

          if (w >= 26) {
            ctx.save();
            ctx.font = '600 8px "Plus Jakarta Sans", system-ui, sans-serif';
            ctx.fillStyle = hexToRgba(col, 0.85);
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(title, x1 + 4, y1 + 3);
            ctx.restore();
          }
        };

        drawKzBox(0, 5, 50, 41, kz1Col, (cfg.kz1_txt || 'ASIA').toUpperCase());
        if (lastIdx >= 6) {
          drawKzBox(6, 12, 76, 36, kz2Col, (cfg.kz2_txt || 'LONDON').toUpperCase());
        }
        if (lastIdx >= 13) {
          drawKzBox(13, 18, 95, 70, kz3Col, (cfg.kz3_txt || 'NY AM').toUpperCase());
        }
      }

      // 3.2 Order Block: Flat borderless translucent box + dotted open/close body lines + centered "OB"
      if (spec.id === 'ob') {
        const obCol = pickLayerColor(cfg.bullOrderBlockColor, palette.bullSoftInk);
        const obTop = yForPrice(45);
        const obBot = yForPrice(38);
        const x1 = xForIndex(4) - slotW * 0.4;
        const x2 = Math.min(futureEndX, xForIndex(lastIdx) + slotW * 2.2);
        const boxW = Math.max(8, x2 - x1);
        const boxH = Math.max(4, obBot - obTop);

        // Flat borderless box
        ctx.fillStyle = hexToRgba(obCol, 0.14);
        ctx.fillRect(x1, obTop, boxW, boxH);

        // Centered "OB" text + split dotted body lines (open=43, close=39)
        const midX = (x1 + x2) / 2;
        const midY = (obTop + obBot) / 2;
        const yOpen = yForPrice(43);
        const yClose = yForPrice(39);

        ctx.save();
        ctx.strokeStyle = hexToRgba(obCol, 0.3);
        ctx.lineWidth = 0.7;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(x1, yOpen);
        ctx.lineTo(x2, yOpen);
        ctx.moveTo(x1, yClose);
        ctx.lineTo(x2, yClose);
        ctx.stroke();
        ctx.restore();

        drawCleanLabel(ctx, 'OB', midX, midY, 'center', obCol, 0.92);
      }

      // 3.3 Fair Value Gap: Flat borderless translucent box + subtle split 50% CE dashed line + centered "BISI"
      if (spec.id === 'fvg') {
        const fvgCol = pickLayerColor(cfg.i_mtfbullishfvgcolor, palette.bullInk);
        const x1 = xForIndex(4) - slotW * 0.25;
        const x2 = Math.min(futureEndX, xForIndex(lastIdx) + slotW * 2.2);

        let currentTop = 58;
        if (lastIdx >= 11) {
          for (let k = 11; k <= Math.min(14, lastIdx); k++) {
            currentTop = Math.min(currentTop, Math.max(41, drawnCandles[k].l));
          }
        }
        const fy1 = yForPrice(currentTop);
        const fy2 = yForPrice(41);
        const boxH = fy2 - fy1;
        if (boxH > 2) {
          ctx.fillStyle = hexToRgba(fvgCol, 0.13);
          ctx.fillRect(x1, fy1, Math.max(8, x2 - x1), boxH);
        }

        const ceY = yForPrice(49.5);
        const midX = (x1 + x2) / 2;
        const gapHalf = 16;
        ctx.save();
        ctx.strokeStyle = hexToRgba(fvgCol, 0.36);
        ctx.lineWidth = 0.7;
        ctx.setLineDash([4, 3]);
        if (x2 - x1 > 52) {
          ctx.beginPath();
          ctx.moveTo(x1, ceY);
          ctx.lineTo(midX - gapHalf, ceY);
          ctx.moveTo(midX + gapHalf, ceY);
          ctx.lineTo(x2, ceY);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(x1, ceY);
          ctx.lineTo(x2, ceY);
          ctx.stroke();
        }
        ctx.restore();

        drawCleanLabel(ctx, 'BISI', midX, ceY, 'center', fvgCol, 0.92);
      }

      // 3.4 Support & Resistance (Malaysian SNR Profesional: A/V Body Turning Points, Fresh/Tested, & RBS Flip)
      if (spec.id === 'sr') {
        const supCol = pickLayerColor(cfg.srSupportColorTF1, palette.bullInk);
        const resCol = pickLayerColor(cfg.srResistanceColorTF1, palette.bearInk);

        // V-Shape Support (Open-Close seam at 40, Wick-to-Body 38..40)
        const vX = xForIndex(5);
        const vLineY = yForPrice(40);
        const vWickY = yForPrice(37.5);
        ctx.fillStyle = hexToRgba(supCol, 0.08);
        ctx.fillRect(vX, vLineY, Math.max(8, futureEndX - vX), vWickY - vLineY);
        ctx.save();
        ctx.strokeStyle = hexToRgba(supCol, 0.85);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(vX, vLineY);
        ctx.lineTo(futureEndX, vLineY);
        ctx.stroke();
        ctx.fillStyle = supCol;
        ctx.beginPath();
        ctx.arc(vX, vLineY, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawCleanLabel(ctx, 'SUP V · FRESH', futureEndX - 4, vLineY - 6, 'right', supCol, 0.9);

        // A-Shape Resistance -> Breaks by Close at candle 11 -> Flips into RBS Support!
        const aX = xForIndex(2);
        const flipX = xForIndex(11);
        const isFlipped = lastIdx >= 11;
        const aLineY = yForPrice(55.5);
        const aWickY = yForPrice(60);

        if (isFlipped) {
          // Pre-flip A-Res dashed baseline
          ctx.save();
          ctx.strokeStyle = hexToRgba(resCol, 0.42);
          ctx.lineWidth = 0.9;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(aX, aLineY);
          ctx.lineTo(flipX, aLineY);
          ctx.stroke();
          ctx.restore();

          // Active RBS Support zone & solid line
          ctx.fillStyle = hexToRgba(supCol, 0.10);
          ctx.fillRect(flipX, aWickY, Math.max(8, futureEndX - flipX), aLineY - aWickY);
          ctx.save();
          ctx.strokeStyle = hexToRgba(supCol, 0.92);
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(flipX, aLineY);
          ctx.lineTo(futureEndX, aLineY);
          ctx.stroke();
          // Flip node diamond
          ctx.fillStyle = supCol;
          ctx.beginPath();
          ctx.moveTo(flipX, aLineY - 2.5);
          ctx.lineTo(flipX + 2.5, aLineY);
          ctx.lineTo(flipX, aLineY + 2.5);
          ctx.lineTo(flipX - 2.5, aLineY);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          drawCleanLabel(ctx, lastIdx >= 15 ? 'RBS · TESTED' : 'RBS · FRESH', futureEndX - 4, aLineY + 6, 'right', supCol, 0.92);
        } else {
          ctx.fillStyle = hexToRgba(resCol, 0.10);
          ctx.fillRect(aX, aWickY, Math.max(8, futureEndX - aX), aLineY - aWickY);
          ctx.save();
          ctx.strokeStyle = hexToRgba(resCol, 0.9);
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(aX, aLineY);
          ctx.lineTo(futureEndX, aLineY);
          ctx.stroke();
          ctx.fillStyle = resCol;
          ctx.beginPath();
          ctx.arc(aX, aLineY, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          drawCleanLabel(ctx, 'RES A · FRESH', futureEndX - 4, aWickY - 6, 'right', resCol, 0.9);
        }
      }

      // 3.5 Fibonacci: Subtle OTE band (0.618..0.786) + diagonal dotted swing connector + right-side labels
      if (spec.id === 'fib') {
        const fibCol = pickLayerColor(cfg.fibTF1Color || cfg.fibColorInput, palette.neutralInk);
        const highP = 86;
        const lowP = 24;
        const x1 = xForIndex(1);
        const x2 = Math.min(xForIndex(totalCandles - 1) + slotW * 0.4, futureEndX - 46);

        const y618 = yForPrice(highP - (highP - lowP) * 0.618);
        const y786 = yForPrice(highP - (highP - lowP) * 0.786);
        ctx.fillStyle = hexToRgba(fibCol, 0.075);
        ctx.fillRect(x1, y618, Math.max(8, x2 - x1), y786 - y618);

        // Diagonal swing connector from Swing Low (idx 1) to Swing High (idx 7)
        const sxLow = xForIndex(1);
        const syLow = yForPrice(24);
        const sxHigh = xForIndex(7);
        const syHigh = yForPrice(86);
        ctx.save();
        ctx.strokeStyle = hexToRgba(fibCol, 0.36);
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(sxLow, syLow);
        ctx.lineTo(sxHigh, syHigh);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = fibCol;
        ctx.beginPath();
        ctx.arc(sxLow, syLow, 1.6, 0, Math.PI * 2);
        ctx.arc(sxHigh, syHigh, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        const levels = [
          { r: 0, label: '0', dash: false, key: false },
          { r: 0.5, label: '0.5 EQ', dash: true, key: false },
          { r: 0.618, label: '0.618', dash: false, key: false },
          { r: 0.705, label: '0.705 OTE', dash: false, key: true },
          { r: 0.786, label: '0.786', dash: false, key: false },
          { r: 1, label: '1', dash: false, key: false },
        ];
        levels.forEach((lv) => {
          const ly = yForPrice(highP - (highP - lowP) * lv.r);
          ctx.save();
          ctx.strokeStyle = hexToRgba(fibCol, lv.key ? 0.88 : 0.65);
          ctx.lineWidth = lv.key ? 1.1 : 0.75;
          if (lv.dash) ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(x1, ly);
          ctx.lineTo(x2, ly);
          ctx.stroke();
          ctx.restore();

          drawCleanLabel(
            ctx,
            lv.label,
            x2 + 4,
            ly,
            'left',
            fibCol,
            lv.key ? 0.94 : 0.8,
            `${lv.key ? '600' : '500'} 8px "Plus Jakarta Sans", system-ui, sans-serif`
          );
        });
      }

      // 3.6 Arus Trend (Kramat): SuperTrend trailing-stop contour + shaded flow polygon between stop & ohlc4
      if (spec.id === 'kramat') {
        const bullCol = cfg.kramatSyncCandleTheme === false
          ? pickLayerColor(cfg.kramatBullColorTF1, palette.bullInk)
          : palette.bullBody;
        const bearCol = cfg.kramatSyncCandleTheme === false
          ? pickLayerColor(cfg.kramatBearColorTF1, palette.bearInk)
          : palette.bearBody;

        // Compute clean SuperTrend-like stop & ohlc4 series matching Kramat
        const kPts: Array<{ x: number; yStop: number; yOhlc4: number; trend: 1 | -1 }> = [];
        let trend: 1 | -1 = -1;
        let stopVal = 84;
        for (let i = 0; i < drawnCandles.length; i++) {
          const b = drawnCandles[i];
          const ohlc4 = (b.o + b.h + b.l + b.c) / 4;
          if (i < 9) {
            trend = -1;
            stopVal = Math.min(stopVal, b.h + 5);
          } else {
            trend = 1;
            const candidateStop = b.l - 5.5;
            stopVal = i === 9 ? candidateStop : Math.max(stopVal, candidateStop);
          }
          kPts.push({
            x: xForIndex(i),
            yStop: yForPrice(stopVal),
            yOhlc4: yForPrice(ohlc4),
            trend,
          });
        }

        // Group runs by trend & paint translucent flow wash + trailing-stop contour
        const runs: typeof kPts[] = [];
        let curRun: typeof kPts = [];
        for (const p of kPts) {
          if (curRun.length > 0 && curRun[0].trend !== p.trend) {
            runs.push(curRun);
            curRun = [];
          }
          curRun.push(p);
        }
        if (curRun.length > 0) runs.push(curRun);

        runs.forEach((run) => {
          if (run.length < 2) return;
          const isBull = run[0].trend === 1;
          const col = isBull ? bullCol : bearCol;

          ctx.beginPath();
          ctx.moveTo(run[0].x, run[0].yStop);
          for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].yStop);
          for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(run[k].x, run[k].yOhlc4);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(col, 0.16);
          ctx.fill();

          ctx.save();
          ctx.strokeStyle = hexToRgba(col, 0.8);
          ctx.lineWidth = 1.05;
          ctx.beginPath();
          ctx.moveTo(run[0].x, run[0].yStop);
          for (let k = 1; k < run.length; k++) ctx.lineTo(run[k].x, run[k].yStop);
          ctx.stroke();
          ctx.restore();
        });
      }

      // 3.7 OB/OS Engine: Quiet envelope wash + Upper/Mid/Lower lines + borderless OB·SELL / EQ / OS·BUY labels
      if (spec.id === 'obos') {
        const upCol = pickLayerColor(cfg.obOsUpColorTF1, palette.bearInk);
        const dnCol = pickLayerColor(cfg.obOsDnColorTF1, palette.bullInk);
        const midCol = pickLayerColor(cfg.obOsMidColorTF1, palette.subtleInk);

        const upperPts: Array<{ x: number; y: number }> = [];
        const midPts: Array<{ x: number; y: number }> = [];
        const lowerPts: Array<{ x: number; y: number }> = [];
        let m = drawnCandles[0].c;
        for (let i = 0; i < drawnCandles.length; i++) {
          m = m * 0.72 + drawnCandles[i].c * 0.28;
          upperPts.push({ x: xForIndex(i), y: yForPrice(m + 20) });
          midPts.push({ x: xForIndex(i), y: yForPrice(m) });
          lowerPts.push({ x: xForIndex(i), y: yForPrice(m - 20) });
        }

        ctx.beginPath();
        upperPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        for (let i = lowerPts.length - 1; i >= 0; i--) ctx.lineTo(lowerPts[i].x, lowerPts[i].y);
        ctx.closePath();
        ctx.fillStyle = hexToRgba(midCol, 0.045);
        ctx.fill();

        const strokePath = (pts: Array<{ x: number; y: number }>, col: string, dashed = false, w = 0.95) => {
          ctx.save();
          if (dashed) ctx.setLineDash([4, 3]);
          ctx.strokeStyle = hexToRgba(col, 0.84);
          ctx.lineWidth = w;
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.restore();
        };
        strokePath(upperPts, upCol);
        strokePath(midPts, midCol, true, 0.7);
        strokePath(lowerPts, dnCol);

        // Borderless right-edge labels matching smcCanvasRenderer
        const canFitRight = futureEndX - xForIndex(lastIdx) >= 46;
        const align: 'left' | 'right' = canFitRight ? 'left' : 'right';
        const anchorX = canFitRight ? xForIndex(lastIdx) + 5 : futureEndX - 4;
        drawCleanLabel(ctx, 'OB · SELL', anchorX, upperPts[lastIdx].y, align, upCol, 0.9, '600 8px "Plus Jakarta Sans", sans-serif');
        drawCleanLabel(ctx, 'EQ', anchorX, midPts[lastIdx].y, align, midCol, 0.85, '600 8px "Plus Jakarta Sans", sans-serif');
        drawCleanLabel(ctx, 'OS · BUY', anchorX, lowerPts[lastIdx].y, align, dnCol, 0.9, '600 8px "Plus Jakarta Sans", sans-serif');
      }

      // 3.8 Volume Transaksi (VP): Quiet background box + LEFT-anchored stacked Buy+Sell histogram bars + POC line + Buyer/Seller %
      if (spec.id === 'vp') {
        const buyCol = cfg.vpSyncCandleTheme === false ? pickLayerColor(cfg.vpBuyColorTF1, palette.bullInk) : palette.bullBody;
        const sellCol = cfg.vpSyncCandleTheme === false ? pickLayerColor(cfg.vpSellColorTF1, palette.bearInk) : palette.bearBody;
        const pocCol = palette.effectiveDark ? '#f0f0f0' : '#1e222d';

        const x1 = xForIndex(0) - slotW * 0.4;
        const x2 = xForIndex(lastIdx) + slotW * 0.4;
        const yTop = yForPrice(82);
        const yBtm = yForPrice(43);
        const boxW = Math.max(20, x2 - x1);
        const boxH = Math.max(20, yBtm - yTop);

        // Quiet background box
        ctx.fillStyle = hexToRgba(palette.subtleInk, 0.065);
        ctx.fillRect(x1, yTop, boxW, boxH);

        // Stacked Buy + Sell rows anchored on the LEFT edge of the box
        const vpRows = [
          { p: 79, buy: 0.14, sell: 0.14 },
          { p: 74, buy: 0.22, sell: 0.18 },
          { p: 69, buy: 0.26, sell: 0.22 },
          { p: 64, buy: 0.34, sell: 0.24 },
          { p: 59, buy: 0.42, sell: 0.32 },
          { p: 53, buy: 0.62, sell: 0.38, poc: true },
          { p: 47, buy: 0.38, sell: 0.25 },
        ];
        const maxHistW = Math.min(72, boxW * 0.44);
        const rowH = Math.max(5, boxH / 8.5);
        vpRows.forEach((r) => {
          const ry = yForPrice(r.p) - rowH / 2;
          const bw = r.buy * maxHistW;
          const sw = r.sell * maxHistW;
          const alpha = r.poc ? 0.56 : 0.38;
          ctx.fillStyle = hexToRgba(buyCol, alpha);
          ctx.fillRect(x1, ry, bw, rowH - 1.2);
          ctx.fillStyle = hexToRgba(sellCol, alpha);
          ctx.fillRect(x1 + bw, ry, sw, rowH - 1.2);
        });

        // POC solid line extending right + origin tick + borderless "POC"
        const pocY = yForPrice(53);
        const pocEndX = Math.min(futureEndX, x2 + slotW * 1.6);
        ctx.save();
        ctx.strokeStyle = hexToRgba(pocCol, 0.88);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x1, pocY);
        ctx.lineTo(pocEndX, pocY);
        ctx.moveTo(x1, pocY - 2.5);
        ctx.lineTo(x1, pocY + 2.5);
        ctx.stroke();
        ctx.restore();
        drawCleanLabel(ctx, 'POC', pocEndX - 2, pocY - 7, 'right', pocCol, 0.9, '600 8.5px "Plus Jakarta Sans", sans-serif');

        // Buyer % · Seller % inside top-right of box
        if (boxW >= 80) {
          ctx.save();
          ctx.font = '600 8px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textBaseline = 'top';
          const bTxt = 'Buyer 58%';
          const sepTxt = ' · ';
          const sTxt = 'Seller 42%';
          const totalW = ctx.measureText(bTxt + sepTxt + sTxt).width;
          if (boxW >= totalW + 10) {
            let sx = x2 - 4 - totalW;
            const sy = yTop + 4;
            ctx.textAlign = 'left';
            ctx.fillStyle = buyCol;
            ctx.fillText(bTxt, sx, sy);
            sx += ctx.measureText(bTxt).width;
            ctx.fillStyle = palette.mutedInk;
            ctx.fillText(sepTxt, sx, sy);
            sx += ctx.measureText(sepTxt).width;
            ctx.fillStyle = sellCol;
            ctx.fillText(sTxt, sx, sy);
          }
          ctx.restore();
        }
      }

      // 3.9 Rally SMC Pro Backdrop: Clean Split OB + Fibo OTE/Reversal Bands + Smooth EMA 1 & EMA 2
      if (spec.id === 'rally_smc') {
        const resolveRallyCol = (rawHex: string | undefined, pineDef: string, themeDef: string): string => {
          const cleaned = rawHex?.trim().toLowerCase();
          if (!cleaned || cleaned === pineDef.toLowerCase()) return themeDef;
          return pickLayerColor(rawHex, themeDef);
        };
        const bullCol = resolveRallyCol(cfg.rallyObBuyColor, '#22c55e', palette.bullInk);
        const bearCol = resolveRallyCol(cfg.rallyObSellColor, '#ef4444', palette.bearInk);
        const oteCol = resolveRallyCol(cfg.rallyFiboColorOte, '#ff9800', palette.amdManipInk);
        const ema1Col = resolveRallyCol(cfg.rallyEma1Color, '#2196f3', '#2563eb');
        const ema2Col = resolveRallyCol(cfg.rallyEma2Color, '#ff9800', palette.amdManipInk);

        const fiboEndX = Math.min(futureEndX - 58, xForIndex(Math.min(lastIdx, 13)) + slotW * 0.85);

        // Clean Flat Split Order Block around idx 1 (h=35, l=28, mid=31.5)
        if (lastIdx >= 2) {
          const obX1 = xForIndex(1) - slotW * 0.35;
          const obX2 = Math.max(obX1 + 18, Math.min(futureEndX - 8, xForIndex(lastIdx) + slotW * 1.4));
          const yTop = yForPrice(35);
          const yMid = yForPrice(31.5);
          const yBot = yForPrice(28);

          ctx.fillStyle = hexToRgba(palette.subtleInk, 0.045);
          ctx.fillRect(obX1, yTop, obX2 - obX1, Math.max(2, yMid - yTop));
          ctx.fillStyle = hexToRgba(bullCol, 0.145);
          ctx.fillRect(obX1, yMid, obX2 - obX1, Math.max(2, yBot - yMid));

          // 50% equilibrium dotted hairline
          ctx.save();
          ctx.strokeStyle = hexToRgba(bullCol, 0.38);
          ctx.lineWidth = 0.7;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(obX1, yMid);
          ctx.lineTo(obX2, yMid);
          ctx.stroke();
          ctx.restore();
        }

        // Auto Fibonacci Reversal (0.0-0.236) & OTE (0.618-0.786) Bands
        if (lastIdx >= 5) {
          const fiboX1 = xForIndex(1);
          const fiboW = Math.max(20, fiboEndX - fiboX1);
          const highP = 78;
          const lowP = 28;
          const rng = highP - lowP;

          // Reversal Zone (shown until price breaks 0.0 at idx 14)
          if (lastIdx < 14) {
            const y0 = yForPrice(highP);
            const y236 = yForPrice(highP - rng * 0.236);
            ctx.fillStyle = hexToRgba(bearCol, 0.055);
            ctx.fillRect(fiboX1, y0, fiboW, Math.max(3, y236 - y0));
          }

          // OTE Zone (0.618 - 0.786 -> 47.1 down to 38.7)
          const y618 = yForPrice(highP - rng * 0.618);
          const y786 = yForPrice(highP - rng * 0.786);
          const isOteTouched = lastIdx >= 9;
          ctx.fillStyle = hexToRgba(isOteTouched ? bullCol : oteCol, isOteTouched ? 0.11 : 0.065);
          ctx.fillRect(fiboX1, y618, fiboW, Math.max(4, y786 - y618));
        }

        // Smooth Exponential Moving Averages (EMA 1 solid + EMA 2 dashed)
        const ema1Pts: Array<{ x: number; y: number }> = [];
        const ema2Pts: Array<{ x: number; y: number }> = [];
        let e1 = drawnCandles[0].c - 1.5;
        let e2 = drawnCandles[0].c - 6.5;
        for (let i = 0; i < drawnCandles.length; i++) {
          const c = drawnCandles[i].c;
          e1 = e1 * 0.72 + c * 0.28;
          e2 = e2 * 0.88 + c * 0.12;
          const x = xForIndex(i);
          ema1Pts.push({ x, y: yForPrice(e1) });
          ema2Pts.push({ x, y: yForPrice(e2) });
        }

        const drawSmoothEma = (pts: Array<{ x: number; y: number }>, col: string, w: number, dashed: boolean, alpha: number) => {
          if (pts.length < 2) return;
          ctx.save();
          if (dashed) ctx.setLineDash([4, 2.5]);
          ctx.strokeStyle = hexToRgba(col, alpha);
          ctx.lineWidth = w;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i].x + pts[i + 1].x) * 0.5;
            const yc = (pts[i].y + pts[i + 1].y) * 0.5;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
          }
          ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
          ctx.stroke();
          ctx.restore();
        };

        drawSmoothEma(ema2Pts, ema2Col, 1.15, true, 0.74);
        drawSmoothEma(ema1Pts, ema1Col, 1.35, false, 0.9);
      }

      // ================================================================
      // 4. CANDLESTICKS (Exact match to user's ChartSettings)
      // ================================================================
      drawnCandles.forEach((bar, i) => {
        const cx = xForIndex(i);
        const isBull = bar.c >= bar.o;
        const yHigh = yForPrice(bar.h);
        const yLow = yForPrice(bar.l);
        const yOpen = yForPrice(bar.o);
        const yClose = yForPrice(bar.c);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

        if (palette.showWicks) {
          ctx.strokeStyle = isBull ? palette.bullWick : palette.bearWick;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(cx, yHigh);
          ctx.lineTo(cx, yLow);
          ctx.stroke();
        }

        if (palette.showBody) {
          ctx.fillStyle = isBull ? palette.bullBody : palette.bearBody;
          ctx.fillRect(cx - candleBodyW / 2, bodyTop, candleBodyW, bodyH);
        }

        if (palette.showBorders) {
          ctx.strokeStyle = isBull ? palette.bullBorder : palette.bearBorder;
          ctx.lineWidth = 1;
          ctx.strokeRect(cx - candleBodyW / 2, bodyTop, candleBodyW, bodyH);
        }
      });

      // ================================================================
      // 5. FOREGROUND INDICATOR LAYERS (Matching smcCanvasRenderer.ts)
      // ================================================================

      // 5.1 Likuiditas: L-bracket hairline + vertical stem + × cross when swept + borderless "Buyside"
      if (spec.id === 'liq') {
        const buyCol = pickLayerColor(cfg.highLineColorHTF, palette.neutralInk);
        const bslY = yForPrice(65);
        const x1 = xForIndex(2);
        const isMitigated = lastIdx >= 13;
        const x2 = isMitigated ? xForIndex(13) : Math.min(futureEndX, xForIndex(lastIdx) + slotW * 2.0);

        ctx.save();
        ctx.strokeStyle = hexToRgba(buyCol, isMitigated ? 0.56 : 0.88);
        ctx.lineWidth = 0.85;
        if (isMitigated) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, bslY);
        ctx.lineTo(x2, bslY);
        ctx.stroke();

        // L-bracket stem upward at x1
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, bslY);
        ctx.lineTo(x1, bslY - 7);
        ctx.stroke();

        // Subtle '×' sweep marker at x2
        if (isMitigated) {
          const xr = 2.4;
          ctx.beginPath();
          ctx.moveTo(x2 - xr, bslY - xr);
          ctx.lineTo(x2 + xr, bslY + xr);
          ctx.moveTo(x2 - xr, bslY + xr);
          ctx.lineTo(x2 + xr, bslY - xr);
          ctx.stroke();
        }
        ctx.restore();

        drawCleanLabel(ctx, 'Buyside', x1 + 4, bslY - 7, 'left', buyCol, isMitigated ? 0.68 : 0.92);
      }

      // 5.3 Garis Tren: Crisp ray + 1.8px origin dot + parallel channel wash + angle label
      if (spec.id === 'tl') {
        const isBroken = lastIdx >= 15;
        const tlCol = isBroken
          ? pickLayerColor(cfg.dnCssTL, palette.bearInk)
          : pickLayerColor(cfg.upCssTL, palette.bullSoftInk);
        const x1 = xForIndex(2);
        const y1 = yForPrice(29);
        const endI = Math.min(18, lastIdx);
        const x2 = xForIndex(endI);
        const y2 = yForPrice(29 + (endI - 2) * 2);

        // Subtle parallel channel wash
        const py1 = yForPrice(29 - 4);
        const py2 = yForPrice(29 + (endI - 2) * 2 - 4);
        ctx.fillStyle = hexToRgba(tlCol, 0.04);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2, py2);
        ctx.lineTo(x1, py1);
        ctx.closePath();
        ctx.fill();

        ctx.save();
        ctx.strokeStyle = hexToRgba(tlCol, 0.45);
        ctx.lineWidth = 0.7;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, py1);
        ctx.lineTo(x2, py2);
        ctx.stroke();
        ctx.restore();

        // Main trendline ray + origin dot
        ctx.save();
        ctx.strokeStyle = hexToRgba(tlCol, 0.88);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.fillStyle = tlCol;
        ctx.beginPath();
        ctx.arc(x1, y1, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawCleanLabel(ctx, 'M15 · 28°', (x1 + x2) / 2, (y1 + y2) / 2 - 8, 'center', tlCol, 0.88);
      }

      // 5.4 OCL (Open Close): Subtle seam band + crisp horizontal line + vertical origin tick + seam dot + "OCL · FRESH/USED"
      if (spec.id === 'ocl') {
        const oclCol = pickLayerColor(cfg.oclBullColorTF1, palette.bullInk);
        const seamY = yForPrice(50);
        const bandTop = yForPrice(51.5);
        const bandBot = yForPrice(48.5);
        const x1 = xForIndex(3.5);
        const x2 = Math.min(futureEndX, xForIndex(lastIdx) + slotW * 2.0);
        const isUsed = lastIdx >= 12;

        // Subtle flat seam band
        ctx.fillStyle = hexToRgba(oclCol, isUsed ? 0.06 : 0.1);
        ctx.fillRect(x1, bandTop, Math.max(8, x2 - x1), Math.max(2, bandBot - bandTop));

        ctx.save();
        ctx.strokeStyle = hexToRgba(oclCol, isUsed ? 0.65 : 0.88);
        ctx.lineWidth = 1.0;
        if (isUsed) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(x1, seamY);
        ctx.lineTo(x2, seamY);
        ctx.stroke();

        // Origin vertical tick & seam dot
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, seamY - 3);
        ctx.lineTo(x1, seamY + 3);
        ctx.stroke();
        ctx.fillStyle = oclCol;
        ctx.beginPath();
        ctx.arc(x1, seamY, isUsed ? 1.6 : 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawCleanLabel(ctx, isUsed ? 'OCL · USED' : 'OCL · FRESH', x2 - 2, seamY + 8, 'right', oclCol, isUsed ? 0.74 : 0.92);
      }

      // 5.5 Daily Bias: Borderless Institutional AMD Fills + Daily Bias Levels
      if (spec.id === 'daily_bias') {
        const bullCol = pickLayerColor(cfg.dailyBiasBullColorTF1, palette.bullInk);
        const bearCol = pickLayerColor(cfg.dailyBiasBearColorTF1, palette.bearInk);
        const neutCol = pickLayerColor(cfg.dailyBiasNeutralColor, palette.neutralInk);
        const accCol = pickLayerColor(cfg.dailyBiasAccColor, palette.amdAccInk);
        const manipCol = pickLayerColor(cfg.dailyBiasManipColor, palette.amdManipInk);
        const candleLeftX = futureEndX - 12;
        const lineEndX = candleLeftX - 5;

        const drawAmdMiniBox = (
          startI: number,
          endI: number,
          hiP: number,
          loP: number,
          col: string,
          lbl: string
        ) => {
          if (lastIdx < startI) return;
          const effEnd = Math.min(lastIdx, endI);
          const bx1 = xForIndex(startI) - slotW * 0.45;
          const bx2 = xForIndex(effEnd) + slotW * 0.45;
          const by1 = yForPrice(hiP) - 2;
          const by2 = yForPrice(loP) + 2;
          const bw = Math.max(4, bx2 - bx1);
          const bh = Math.max(4, by2 - by1);
          ctx.save();
          ctx.fillStyle = hexToRgba(col, 0.16);
          ctx.fillRect(bx1, by1, bw, bh);
          ctx.restore();
          if (bw >= 24) {
            drawCleanLabel(ctx, lbl, (bx1 + bx2) * 0.5, by1 + 6, 'center', col, 0.9, '700 7px "Plus Jakarta Sans", sans-serif');
          }
        };

        drawAmdMiniBox(5, 7, 64, 49, accCol, 'ACCUM');
        drawAmdMiniBox(8, 9, 57, 42, manipCol, 'MANIP');
        drawAmdMiniBox(10, 18, 94, 55, bullCol, 'DIST');

        const drawBiasLvl = (p: number, lbl: string, col: string, xStartIdx: number) => {
          const ly = yForPrice(p);
          const lx1 = xForIndex(xStartIdx);
          ctx.save();
          ctx.strokeStyle = hexToRgba(col, 0.82);
          ctx.lineWidth = 0.95;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(lx1, ly);
          ctx.lineTo(lineEndX, ly);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(lx1, ly - 2.5);
          ctx.lineTo(lx1, ly + 2.5);
          ctx.stroke();
          ctx.restore();
          drawCleanLabel(ctx, lbl, lineEndX - 2, ly - 6, 'right', col, 0.88, '600 8px "Plus Jakarta Sans", sans-serif');
        };

        drawBiasLvl(76, 'PDH', bearCol, 3);
        drawBiasLvl(62, 'D.EQ', neutCol, 3);
        drawBiasLvl(60, 'D.OPEN', neutCol, 5);
        drawBiasLvl(48, 'PDL', bullCol, 2);

        // Future HTF mini candlestick preview in right margin
        const htfOpen = 60;
        const htfClose = lastBar.c;
        const htfHigh = Math.max(htfOpen, htfClose) + 2;
        const htfLow = 42;
        const isBull = htfClose >= htfOpen;
        const bCol = isBull ? palette.bullBody : palette.bearBody;
        const yO = yForPrice(htfOpen);
        const yC = yForPrice(htfClose);
        const yH = yForPrice(htfHigh);
        const yL = yForPrice(htfLow);
        const bTop = Math.min(yO, yC);
        const bH = Math.max(2, Math.abs(yC - yO));
        const cx = candleLeftX + 4;
        ctx.save();
        ctx.strokeStyle = bCol;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, yH);
        ctx.lineTo(cx, bTop);
        ctx.moveTo(cx, bTop + bH);
        ctx.lineTo(cx, yL);
        ctx.stroke();
        ctx.fillStyle = bCol;
        ctx.fillRect(candleLeftX, bTop, 8, bH);
        ctx.restore();

        // Top-right concise bias status
        const isBullBias = lastIdx >= 10;
        const phaseTxt = lastIdx >= 10 ? 'DIST' : lastIdx >= 8 ? 'MANIP' : 'ACCUM';
        drawCleanLabel(
          ctx,
          isBullBias ? `▲ D1 BULL · ${phaseTxt}` : `▼ D1 BEAR · ${phaseTxt}`,
          futureEndX - 2,
          padTop + 6,
          'right',
          isBullBias ? bullCol : bearCol,
          0.92,
          '700 8.5px "Plus Jakarta Sans", sans-serif'
        );
      }

      // 5.6 OB/OS Signal Dots (2.1px solid dots on crossunder / crossover)
      if (spec.id === 'obos') {
        const upCol = pickLayerColor(cfg.obOsUpColorTF1, palette.bearInk);
        const dnCol = pickLayerColor(cfg.obOsDnColorTF1, palette.bullInk);
        if (lastIdx >= 4) {
          ctx.fillStyle = upCol;
          ctx.beginPath();
          ctx.arc(xForIndex(4), yForPrice(82), 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
        if (lastIdx >= 11) {
          ctx.fillStyle = dnCol;
          ctx.beginPath();
          ctx.arc(xForIndex(11), yForPrice(23), 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5.7 Patterns (Butterfly): Flat quiet wing triangles + crisp hairlines + tiny vertex dots + XABCD + flat PRZ + TP1/TP2 + SL/Invalid
      if (spec.id === 'butterfly') {
        const wingCol = pickLayerColor(cfg.butterflyBearColorTF1, palette.bearInk);
        const invCol = palette.invalidInk;
        const pts = [
          { idx: 0, p: 76, lbl: 'X', isTop: true },
          { idx: 3, p: 33, lbl: 'A', isTop: false },
          { idx: 5, p: 59, lbl: 'B', isTop: true },
          { idx: 7, p: 41, lbl: 'C', isTop: false },
          { idx: 11, p: 85, lbl: 'D', isTop: true },
        ].filter((pt) => pt.idx <= lastIdx);

        if (pts.length >= 3) {
          ctx.fillStyle = hexToRgba(wingCol, 0.12);
          ctx.beginPath();
          ctx.moveTo(xForIndex(pts[0].idx), yForPrice(pts[0].p));
          ctx.lineTo(xForIndex(pts[1].idx), yForPrice(pts[1].p));
          ctx.lineTo(xForIndex(pts[2].idx), yForPrice(pts[2].p));
          ctx.closePath();
          ctx.fill();
        }
        if (pts.length >= 5) {
          ctx.fillStyle = hexToRgba(wingCol, 0.12);
          ctx.beginPath();
          ctx.moveTo(xForIndex(pts[2].idx), yForPrice(pts[2].p));
          ctx.lineTo(xForIndex(pts[3].idx), yForPrice(pts[3].p));
          ctx.lineTo(xForIndex(pts[4].idx), yForPrice(pts[4].p));
          ctx.closePath();
          ctx.fill();
        }

        if (pts.length > 1) {
          ctx.save();
          ctx.strokeStyle = hexToRgba(wingCol, 0.85);
          ctx.lineWidth = 0.95;
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const px = xForIndex(pt.idx);
            const py = yForPrice(pt.p);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          ctx.restore();
        }

        pts.forEach((pt, idx) => {
          const px = xForIndex(pt.idx);
          const py = yForPrice(pt.p);
          ctx.fillStyle = hexToRgba(wingCol, idx === pts.length - 1 ? 0.92 : 0.78);
          ctx.beginPath();
          ctx.arc(px, py, idx === pts.length - 1 ? 2.3 : 1.7, 0, Math.PI * 2);
          ctx.fill();
          drawCleanLabel(
            ctx,
            pt.lbl,
            px,
            py + (pt.isTop ? -8 : 9),
            'center',
            idx === pts.length - 1 ? wingCol : palette.neutralInk,
            0.92,
            '600 8.5px "JetBrains Mono", monospace'
          );
        });

        if (lastIdx >= 11) {
          const boxLeft = xForIndex(10.5);
          const boxRight = Math.min(futureEndX - 50, Math.max(boxLeft + 24, xForIndex(14.0)));
          const przTop = yForPrice(88);
          const przBot = yForPrice(82);
          ctx.fillStyle = hexToRgba(wingCol, 0.11);
          ctx.fillRect(boxLeft, przTop, boxRight - boxLeft, przBot - przTop);
          drawCleanLabel(ctx, 'PRZ', (boxLeft + boxRight) / 2, (przTop + przBot) / 2, 'center', wingCol, 0.92, '600 8px "Plus Jakarta Sans", sans-serif');

          // SL / Invalid hairline (label placed cleanly on the right edge to avoid overlapping Butterfly badge)
          const yInv = yForPrice(91);
          ctx.save();
          ctx.strokeStyle = hexToRgba(invCol, 0.82);
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(boxLeft - 12, yInv);
          ctx.lineTo(boxRight + 6, yInv);
          ctx.stroke();
          ctx.restore();
          drawCleanLabel(ctx, 'SL / Invalid', boxRight + 9, yInv, 'left', invCol, 0.9, '600 7.2px "Plus Jakarta Sans", sans-serif');

          // RSI Divergence confirmation line (B -> D bearish regular divergence)
          ctx.save();
          ctx.strokeStyle = '#f23645';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.moveTo(xForIndex(5), yForPrice(59));
          ctx.lineTo(xForIndex(11), yForPrice(85));
          ctx.stroke();
          ctx.restore();

          // TP1 & TP2 dashed hairlines
          const tpLeft = boxLeft;
          const tpRight = boxRight + 4;
          ctx.save();
          ctx.strokeStyle = hexToRgba(palette.neutralInk, 0.5);
          ctx.lineWidth = 0.7;
          ctx.setLineDash([3, 3]);
          [
            { p: 58, lbl: 'TP1 0.382' },
            { p: 42, lbl: 'TP2 0.618' },
          ].forEach((tp) => {
            const yt = yForPrice(tp.p);
            ctx.beginPath();
            ctx.moveTo(tpLeft, yt);
            ctx.lineTo(tpRight, yt);
            ctx.stroke();
            drawCleanLabel(ctx, tp.lbl, tpRight + 3, yt, 'left', palette.subtleInk, 0.88, '500 7.5px "JetBrains Mono", monospace');
          });
          ctx.restore();

          // Reversal projection arrow near D
          const ax = xForIndex(11) + 12;
          const ay1 = yForPrice(84);
          const ay2 = yForPrice(60);
          ctx.save();
          ctx.strokeStyle = hexToRgba(wingCol, 0.85);
          ctx.lineWidth = 1.05;
          ctx.beginPath();
          ctx.moveTo(ax, ay1);
          ctx.lineTo(ax, ay2);
          ctx.moveTo(ax - 3, ay2 - 4);
          ctx.lineTo(ax, ay2);
          ctx.lineTo(ax + 3, ay2 - 4);
          ctx.stroke();
          ctx.restore();

          // Place Butterfly badge cleanly above point D and SL line with zero overlap
          const badgeY = Math.max(8, Math.min(yInv - 8, yForPrice(85) - 18));
          drawCleanLabel(ctx, '▼ Butterfly · Bear', xForIndex(11), badgeY, 'center', wingCol, 0.94, '600 7.8px "Plus Jakarta Sans", sans-serif');
        }
      }

      if (spec.id === 'candle_patterns') {
        const bullCol = pickLayerColor(cfg.candlePatternBullColor, '#52796f');
        const bearCol = pickLayerColor(cfg.candlePatternBearColor, '#a85c60');

        const markers: Array<{ idx: number; p: number; text: string; col: string; below: boolean }> = [
          { idx: 4, p: 27, text: '▲ HMR', col: bullCol, below: true },
          { idx: 6, p: 35, text: '▲ BE+', col: bullCol, below: true },
          { idx: 10, p: 59, text: '▲ MRB', col: bullCol, below: true },
          { idx: 12, p: 91, text: '▼ SST', col: bearCol, below: false },
          { idx: 14, p: 83, text: '▼ EST', col: bearCol, below: false },
        ];

        markers.forEach((m) => {
          if (m.idx > lastIdx) return;
          const mx = xForIndex(m.idx);
          const my = yForPrice(m.p) + (m.below ? 9 : -9);
          drawCleanLabel(ctx, m.text, mx, my, 'center', m.col, 0.92, '600 7.5px "JetBrains Mono", monospace');
        });
      }

      if (spec.id === 'bbma') {
        const bbCol = pickLayerColor(cfg.bbmaBbColorTF1, palette.subtleInk);
        const midCol = pickLayerColor(cfg.bbmaBbMidColorTF1, palette.neutralInk);
        const ma5HiCol = pickLayerColor(cfg.bbmaMa5HiColor, palette.bearInk);
        const ma10HiCol = pickLayerColor(cfg.bbmaMa10HiColor, palette.amdManipInk);
        const ma5LoCol = pickLayerColor(cfg.bbmaMa5LoColor, palette.bullInk);
        const ma10LoCol = pickLayerColor(cfg.bbmaMa10LoColor, palette.bullTF2Ink);
        const ema50Col = pickLayerColor(cfg.bbmaEma50Color, palette.amdManipInk);
        const bullCol = pickLayerColor(cfg.bbmaBullColorTF1, palette.bullInk);

        const topPts: Array<{ x: number; y: number }> = [];
        const midPts: Array<{ x: number; y: number }> = [];
        const lowPts: Array<{ x: number; y: number }> = [];
        const ma5HiPts: Array<{ x: number; y: number }> = [];
        const ma10HiPts: Array<{ x: number; y: number }> = [];
        const ma5LoPts: Array<{ x: number; y: number }> = [];
        const ma10LoPts: Array<{ x: number; y: number }> = [];
        const ema50Pts: Array<{ x: number; y: number }> = [];

        let mid = drawnCandles[0].c;
        let ema = drawnCandles[0].c - 6;
        for (let i = 0; i < drawnCandles.length; i++) {
          const b = drawnCandles[i];
          mid = mid * 0.78 + b.c * 0.22;
          ema = ema * 0.88 + b.c * 0.12;
          const dev = i >= 8 && i <= 13 ? 21 : 17;
          const x = xForIndex(i);
          topPts.push({ x, y: yForPrice(mid + dev) });
          midPts.push({ x, y: yForPrice(mid) });
          lowPts.push({ x, y: yForPrice(mid - dev) });
          ma5HiPts.push({ x, y: yForPrice(b.h + (i === 4 ? -3 : 2.5)) });
          ma10HiPts.push({ x, y: yForPrice(mid + 7.5) });
          ma5LoPts.push({ x, y: yForPrice(i === 4 ? mid - dev - 3.5 : b.l - 1.5) });
          ma10LoPts.push({ x, y: yForPrice(mid - 6.5) });
          ema50Pts.push({ x, y: yForPrice(ema) });
        }

        const fillRibbon = (
          upper: Array<{ x: number; y: number }>,
          lower: Array<{ x: number; y: number }>,
          col: string,
          alpha: number
        ) => {
          if (upper.length < 2 || lower.length < 2) return;
          ctx.save();
          ctx.beginPath();
          upper.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          for (let i = lower.length - 1; i >= 0; i--) ctx.lineTo(lower[i].x, lower[i].y);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(col, alpha);
          ctx.fill();
          ctx.restore();
        };

        const strokeLine = (pts: Array<{ x: number; y: number }>, col: string, w = 1.0, dashed = false, alpha = 0.86) => {
          if (pts.length < 2) return;
          ctx.save();
          if (dashed) ctx.setLineDash([3, 2.5]);
          ctx.strokeStyle = hexToRgba(col, alpha);
          ctx.lineWidth = w;
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.restore();
        };

        // Institutional BB envelope + MA5/10 Supply & Demand corridors
        fillRibbon(topPts, lowPts, bbCol, 0.032);
        fillRibbon(ma5HiPts, ma10HiPts, ma5HiCol, 0.075);
        fillRibbon(ma5LoPts, ma10LoPts, ma5LoCol, 0.075);

        strokeLine(topPts, bbCol, 0.85, false, 0.65);
        strokeLine(lowPts, bbCol, 0.85, false, 0.65);
        strokeLine(midPts, midCol, 0.75, true, 0.62);
        strokeLine(ma5HiPts, ma5HiCol, 0.85, false, 0.86);
        strokeLine(ma10HiPts, ma10HiCol, 0.68, true, 0.66);
        strokeLine(ma5LoPts, ma5LoCol, 0.85, false, 0.86);
        strokeLine(ma10LoPts, ma10LoCol, 0.68, true, 0.66);
        strokeLine(ema50Pts, ema50Col, 1.3, false, 0.92);

        // Institutional RE·ZL POI zone highlight on Reentry candle (idx 9)
        if (lastIdx >= 9 && ma5LoPts[9] && ma10LoPts[9]) {
          const rx1 = xForIndex(9) - 4;
          const rx2 = Math.min(padLeft + plotW - 6, xForIndex(Math.min(lastIdx, 13)) + 6);
          const ryTop = Math.min(ma5LoPts[9].y, ma10LoPts[9].y);
          const ryH = Math.max(7, Math.abs(ma10LoPts[9].y - ma5LoPts[9].y));
          ctx.save();
          ctx.fillStyle = hexToRgba(bullCol, 0.13);
          ctx.fillRect(rx1, ryTop, Math.max(12, rx2 - rx1), ryH);
          ctx.strokeStyle = hexToRgba(bullCol, 0.88);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(rx1, ryTop);
          ctx.lineTo(rx1, ryTop + ryH);
          ctx.stroke();
          ctx.restore();
        }

        const bbmaLabels: Array<{ idx: number; p: number; txt: string }> = [
          { idx: 4, p: 26, txt: '▲ EXT' },
          { idx: 6, p: 30, txt: '▲ MHV' },
          { idx: 7, p: 48, txt: '▲ CSAK' },
          { idx: 9, p: 45, txt: '▲ RE·ZL' },
          { idx: 10, p: 68, txt: '▲ CSM' },
          { idx: 12, p: 65, txt: '▲ RE' },
        ];
        bbmaLabels.forEach((m) => {
          if (m.idx > lastIdx) return;
          const isTop = m.txt.includes('CSAK') || m.txt.includes('CSM');
          drawCleanLabel(
            ctx,
            m.txt,
            xForIndex(m.idx),
            yForPrice(m.p) + (isTop ? -9 : 9),
            'center',
            bullCol,
            0.94,
            '700 7.5px "JetBrains Mono", monospace'
          );
        });
      }

      if (spec.id === 'ma') {
        const fastPts: Array<{ x: number; y: number; v: number }> = [];
        const medPts: Array<{ x: number; y: number; v: number }> = [];
        const htfPts: Array<{ x: number; y: number; v: number }> = [];
        let fVal = drawnCandles[0].c - 2;
        let mVal = drawnCandles[0].c - 6;
        let hVal = drawnCandles[0].c - 11;

        for (let i = 0; i < drawnCandles.length; i++) {
          const c = drawnCandles[i].c;
          fVal = fVal * 0.62 + c * 0.38;
          mVal = mVal * 0.8 + c * 0.2;
          hVal = hVal * 0.91 + c * 0.09;
          const x = xForIndex(i);
          fastPts.push({ x, y: yForPrice(fVal), v: fVal });
          medPts.push({ x, y: yForPrice(mVal), v: mVal });
          htfPts.push({ x, y: yForPrice(hVal), v: hVal });
        }

        const drawMaCurve = (
          pts: Array<{ x: number; y: number }>,
          col: string,
          w: number,
          dashed = false,
          alpha = 0.92
        ) => {
          if (pts.length < 2) return;
          ctx.save();
          if (dashed) ctx.setLineDash([4, 2.5]);
          ctx.strokeStyle = hexToRgba(col, alpha);
          ctx.lineWidth = w;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i].x + pts[i + 1].x) * 0.5;
            const yc = (pts[i].y + pts[i + 1].y) * 0.5;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
          }
          const lastPt = pts[pts.length - 1];
          ctx.lineTo(lastPt.x, lastPt.y);
          ctx.stroke();
          ctx.restore();
        };

        const colFast = '#ea580c';
        const colMed = palette.bullInk;
        const colHtf = palette.amdManipInk;
        drawMaCurve(htfPts, colHtf, 1.4, true, 0.8);
        drawMaCurve(medPts, colMed, 1.5, false, 0.9);
        drawMaCurve(fastPts, colFast, 1.75, false, 0.96);

        // Highlight fast/medium golden crossover if present
        for (let i = 1; i < fastPts.length; i++) {
          if (fastPts[i - 1].v <= medPts[i - 1].v && fastPts[i].v > medPts[i].v) {
            ctx.save();
            ctx.fillStyle = hexToRgba(colFast, 0.22);
            ctx.beginPath();
            ctx.arc(fastPts[i].x, fastPts[i].y, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = colFast;
            ctx.beginPath();
            ctx.arc(fastPts[i].x, fastPts[i].y, 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            break;
          }
        }

        const lastFast = fastPts[fastPts.length - 1];
        const lastMed = medPts[medPts.length - 1];
        const lastHtf = htfPts[htfPts.length - 1];
        if (lastFast && lastFast.x < futureEndX - 18) {
          const clampY = (y: number) => Math.max(padTop + 8, Math.min(padTop + plotH - 8, y));
          const lblX = Math.min(lastFast.x + 6, futureEndX - 50);
          const yFast = clampY(lastFast.y);
          let yMed = lastMed ? clampY(lastMed.y) : yFast + 12;
          if (Math.abs(yMed - yFast) < 11) {
            yMed = clampY(yFast + (yMed >= yFast ? 11 : -11));
          }
          let yHtf = lastHtf ? clampY(lastHtf.y) : yMed + 12;
          if (Math.abs(yHtf - yMed) < 11) {
            yHtf = clampY(yMed + 11);
          }

          drawCleanLabel(ctx, 'EMA 20', lblX, yFast, 'left', colFast, 0.94, '700 7.5px "JetBrains Mono", monospace');
          if (lastMed) {
            drawCleanLabel(ctx, 'HMA 50', lblX, yMed, 'left', colMed, 0.92, '700 7.5px "JetBrains Mono", monospace');
          }
          if (lastHtf && Math.abs(yHtf - yMed) >= 9.5 && Math.abs(yHtf - yFast) >= 9.5) {
            drawCleanLabel(ctx, 'SMA 200 H1', lblX, yHtf, 'left', colHtf, 0.86, '700 7px "JetBrains Mono", monospace');
          }
        }
      }

      if (spec.id === 'rally_smc') {
        const resolveRallyCol = (rawHex: string | undefined, pineDef: string, themeDef: string): string => {
          const cleaned = rawHex?.trim().toLowerCase();
          if (!cleaned || cleaned === pineDef.toLowerCase()) return themeDef;
          return pickLayerColor(rawHex, themeDef);
        };
        const bullCol = resolveRallyCol(cfg.rallyObBuyColor, '#22c55e', palette.bullInk);
        const bearCol = resolveRallyCol(cfg.rallyObSellColor, '#ef4444', palette.bearInk);
        const oteCol = resolveRallyCol(cfg.rallyFiboColorOte, '#ff9800', palette.amdManipInk);
        const eqCol = resolveRallyCol(cfg.rallyFiboColorEq, '#eab308', palette.subtleInk);
        const extCol = resolveRallyCol(cfg.rallyFiboColorExt, '#ef4444', palette.bearInk);
        const fiboEndX = Math.min(futureEndX - 58, xForIndex(Math.min(lastIdx, 13)) + slotW * 0.85);

        interface SimRect {
          left: number;
          right: number;
          top: number;
          bottom: number;
        }
        const overlaps = (a: SimRect, b: SimRect, pad = 2) =>
          !(a.right + pad < b.left || a.left - pad > b.right || a.bottom + pad < b.top || a.top - pad > b.bottom);

        // 1. Top-Right Institutional Dashboard (matching drawTopRightDashboard)
        const dashAnchorX = padLeft + plotW - 8;
        const ruleX = Math.round(padLeft + plotW - 4) + 0.5;
        const dashTop = padTop + 4;
        const dashGap = 10.5;
        const stochVal = lastIdx < 9 ? 48.2 : lastIdx <= 11 ? 21.4 : 64.8;
        const planTxt =
          lastIdx >= 10
            ? 'PLAN · BUY EXECUTION'
            : lastIdx >= 9
              ? 'PLAN · BUY SETUP'
              : 'PLAN · WAIT DISCOUNT';
        const planCol = lastIdx >= 9 ? bullCol : oteCol;

        ctx.save();
        ctx.strokeStyle = hexToRgba(bullCol, 0.58);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(ruleX, dashTop - 4);
        ctx.lineTo(ruleX, dashTop + dashGap * 2 + 4);
        ctx.stroke();

        const hdrTxt = 'RALLY SMC · M5 · BULLISH';
        const stTxt = `STOCH (14-3-3) · ${stochVal.toFixed(1)}%`;
        ctx.font = '700 7.5px "Plus Jakarta Sans", system-ui, sans-serif';
        const maxDashW = Math.max(
          ctx.measureText(hdrTxt).width,
          ctx.measureText(stTxt).width,
          ctx.measureText(planTxt).width
        );
        drawCleanLabel(ctx, hdrTxt, dashAnchorX, dashTop, 'right', bullCol, 0.94, '700 7.5px "Plus Jakarta Sans", system-ui, sans-serif');
        drawCleanLabel(ctx, stTxt, dashAnchorX, dashTop + dashGap, 'right', lastIdx >= 9 && lastIdx <= 11 ? bullCol : palette.subtleInk, 0.9, '600 7px "JetBrains Mono", monospace');
        drawCleanLabel(ctx, planTxt, dashAnchorX, dashTop + dashGap * 2, 'right', planCol, 0.92, '700 7px "Plus Jakarta Sans", system-ui, sans-serif');
        ctx.restore();

        const dashRect: SimRect = {
          left: dashAnchorX - maxDashW - 6,
          right: padLeft + plotW,
          top: dashTop - 6,
          bottom: dashTop + dashGap * 2 + 8,
        };
        const placedRects: SimRect[] = [dashRect];

        // 2. Clean OB label ("BUY POI") placed away from candle 9..10 signal
        if (lastIdx >= 2) {
          const obX1 = xForIndex(1) - slotW * 0.35;
          const obX2 = Math.max(obX1 + 18, Math.min(futureEndX - 8, xForIndex(lastIdx) + slotW * 1.4));
          const yMid = yForPrice(31.5);
          const yBot = yForPrice(28);
          const obLblX = Math.min(obX1 + 24, (obX1 + obX2) * 0.5);
          const obLblY = (yMid + yBot) * 0.5;
          const obRect: SimRect = { left: obLblX - 18, right: obLblX + 18, top: obLblY - 5, bottom: obLblY + 5 };
          if (!placedRects.some((r) => overlaps(obRect, r, 2))) {
            placedRects.push(obRect);
            drawCleanLabel(ctx, 'BUY POI', obLblX, obLblY, 'center', bullCol, 0.9, '600 7px "Plus Jakarta Sans", sans-serif');
          }
        }

        // 3. Auto Fibonacci Horizontal Levels + OTE Status Text + Right-Column Price Tags
        if (lastIdx >= 5) {
          const fiboX1 = xForIndex(1);
          const highP = 78;
          const lowP = 28;
          const rng = highP - lowP;

          const y618 = yForPrice(highP - rng * 0.618);
          const y786 = yForPrice(highP - rng * 0.786);
          const isOteTouched = lastIdx >= 9;
          const statusCol = isOteTouched ? bullCol : oteCol;
          const statusTxt = isOteTouched ? 'OTE · AKTIF' : 'OTE · MENUNGGU';
          const oteMidX = Math.min(fiboEndX - 24, (fiboX1 + fiboEndX) * 0.42);
          const oteMidY = (y618 + y786) * 0.5;
          const oteRect: SimRect = { left: oteMidX - 28, right: oteMidX + 28, top: oteMidY - 5, bottom: oteMidY + 5 };
          if (!placedRects.some((r) => overlaps(oteRect, r, 2))) {
            placedRects.push(oteRect);
            drawCleanLabel(ctx, statusTxt, oteMidX, oteMidY, 'center', statusCol, 0.92, '600 7px "Plus Jakarta Sans", sans-serif');
          }

          const fiboLevels = [
            { price: highP + rng * 0.272, col: extCol, tag: `EXT 1.272 · ${(3600 + highP + rng * 0.272).toFixed(1)}`, dash: [4, 3], key: false },
            { price: highP, col: palette.subtleInk, tag: `0 · ${(3600 + highP).toFixed(1)}`, dash: [2, 3], key: false },
            { price: highP - rng * 0.5, col: eqCol, tag: `EQ 0.5 · ${(3600 + highP - rng * 0.5).toFixed(1)}`, dash: [4, 3], key: true },
            { price: highP - rng * 0.618, col: oteCol, tag: `OTE 0.618 · ${(3600 + highP - rng * 0.618).toFixed(1)}`, dash: [2, 3], key: true },
            { price: highP - rng * 0.786, col: oteCol, tag: `OTE 0.786 · ${(3600 + highP - rng * 0.786).toFixed(1)}`, dash: [2, 3], key: true },
            { price: lowP, col: palette.subtleInk, tag: `1 · ${(3600 + lowP).toFixed(1)}`, dash: [2, 3], key: false },
          ];

          const lblX = fiboEndX + 4;
          fiboLevels.forEach((lv) => {
            const ly = yForPrice(lv.price);
            if (ly < padTop || ly > padTop + plotH) return;
            ctx.save();
            ctx.strokeStyle = hexToRgba(lv.col, lv.key ? 0.8 : 0.45);
            ctx.lineWidth = lv.key ? 0.95 : 0.7;
            ctx.setLineDash(lv.dash);
            ctx.beginPath();
            ctx.moveTo(fiboX1, ly);
            ctx.lineTo(fiboEndX, ly);
            ctx.stroke();
            ctx.restore();

            ctx.save();
            ctx.font = `${lv.key ? '600' : '500'} 6.5px "JetBrains Mono", monospace`;
            const tw = ctx.measureText(lv.tag).width;
            const cand: SimRect = { left: lblX, right: lblX + tw, top: ly - 4.5, bottom: ly + 4.5 };
            if (lblX + tw <= padLeft + plotW - 2 && !placedRects.some((r) => overlaps(cand, r, 1.5))) {
              placedRects.push(cand);
              drawCleanLabel(ctx, lv.tag, lblX, ly, 'left', lv.col, lv.key ? 0.94 : 0.8, `${lv.key ? '600' : '500'} 6.5px "JetBrains Mono", monospace`);
            }
            ctx.restore();
          });
        }

        // 4. Target Liquidity L-Bracket Lines (BSL · INTRADAY & SSL · SCALP)
        if (lastIdx >= 6) {
          const bslX1 = xForIndex(5);
          const bslY = yForPrice(78);
          ctx.save();
          ctx.strokeStyle = hexToRgba(bearCol, 0.84);
          ctx.lineWidth = 0.95;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(bslX1, bslY);
          ctx.lineTo(fiboEndX, bslY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(bslX1, bslY);
          ctx.lineTo(bslX1, bslY - 5);
          ctx.stroke();
          ctx.restore();

          const bslRect: SimRect = { left: bslX1 + 3, right: bslX1 + 65, top: bslY - 11, bottom: bslY - 1 };
          if (!placedRects.some((r) => overlaps(bslRect, r, 2))) {
            placedRects.push(bslRect);
            drawCleanLabel(ctx, 'BSL · INTRADAY', bslX1 + 4, bslY - 6, 'left', bearCol, 0.9, '600 7px "Plus Jakarta Sans", sans-serif');
          }
        }

        // 5. Borderless Entry Signal Pointer ("▲ BUY" without pill background)
        if (lastIdx >= 10) {
          const sx = xForIndex(10);
          const sy = yForPrice(39);
          const triTipY = sy + 4;
          const triBaseY = triTipY + 4.5;
          ctx.save();
          ctx.fillStyle = hexToRgba(bullCol, 0.94);
          ctx.beginPath();
          ctx.moveTo(sx, triTipY);
          ctx.lineTo(sx - 3.2, triBaseY);
          ctx.lineTo(sx + 3.2, triBaseY);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          drawCleanLabel(ctx, 'BUY', sx, triBaseY + 6.5, 'center', bullCol, 0.96, '700 7.5px "JetBrains Mono", "Plus Jakarta Sans", monospace');
        }
      }

      if (spec.id === 'market_structure') {
        const bullCol = pickLayerColor(cfg.msBullColor, palette.bullInk);
        const bearCol = pickLayerColor(cfg.msBearColor, palette.bearInk);
        const eqCol = pickLayerColor(cfg.msEqColor, palette.amdManipInk);
        const revTxt = cfg.msBreakLabelStyle === 'MSS' ? 'MSS' : 'CHoCH';
        const showBreaks = cfg.msShowBreaks !== false;
        const showLabels = cfg.msShowLabels !== false;
        const showBreakTxt = cfg.msShowBosChoch !== false;
        const showStrongWeak = cfg.msShowStrongWeak !== false;
        const showIdm = cfg.msShowInducement !== false;

        // Bar-index projection (never stretched to right edge)
        const msBarEndX = Math.min(futureEndX, xForIndex(lastIdx) + slotW * 3.0);

        const drawMsLine = (
          x1: number,
          x2: number,
          y: number,
          col: string,
          alpha: number,
          lw: number,
          dash: number[] = []
        ) => {
          ctx.save();
          ctx.lineCap = 'butt';
          ctx.strokeStyle = hexToRgba(col, alpha);
          ctx.lineWidth = lw;
          ctx.setLineDash(dash);
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
          ctx.restore();
        };

        // Alternating pivot labels (HH / HL / LL) — pure crisp text, zero halo
        if (showLabels) {
          if (lastIdx >= 2) {
            drawCleanLabel(ctx, 'HH', xForIndex(2), yForPrice(56) - 8, 'center', bullCol, 0.94, '600 6.8px "JetBrains Mono", monospace');
          }
          if (lastIdx >= 4) {
            drawCleanLabel(ctx, 'HL', xForIndex(4), yForPrice(41) + 9, 'center', bullCol, 0.94, '600 6.8px "JetBrains Mono", monospace');
          }
          if (lastIdx >= 7) {
            drawCleanLabel(ctx, 'HH', xForIndex(7), yForPrice(68) - 8, 'center', bullCol, 0.94, '600 6.8px "JetBrains Mono", monospace');
          }
          if (lastIdx >= 11) {
            drawCleanLabel(ctx, 'LL', xForIndex(11), yForPrice(34) + 9, 'center', bearCol, 0.94, '600 6.8px "JetBrains Mono", monospace');
          }
        }

        // 1. Bullish BOS (bar 2 -> bar 6 @ 56)
        if (showBreaks && lastIdx >= 6) {
          const x1 = xForIndex(2);
          const x2 = xForIndex(6);
          const y = yForPrice(56);
          drawMsLine(x1, x2, y, bullCol, 0.88, 0.95);
          if (showBreakTxt) {
            drawCleanLabel(ctx, 'BOS', (x1 + x2) * 0.5, y - 6, 'center', bullCol, 0.95, '700 6.6px "JetBrains Mono", monospace');
          }
        }

        // 2. Bearish CHoCH / MSS (bar 4 -> bar 10 @ 41)
        if (showBreaks && lastIdx >= 10) {
          const x1 = xForIndex(4);
          const x2 = xForIndex(10);
          const y = yForPrice(41);
          drawMsLine(x1, x2, y, bearCol, 0.88, 0.95, [3.5, 2.5]);
          if (showBreakTxt) {
            drawCleanLabel(ctx, revTxt, (x1 + x2) * 0.5, y + 7, 'center', bearCol, 0.95, '700 6.6px "JetBrains Mono", monospace');
          }
        }

        // 3. Bullish CHoCH / MSS (bar 7 -> bar 14 @ 68)
        if (showBreaks && lastIdx >= 14) {
          const x1 = xForIndex(7);
          const x2 = xForIndex(14);
          const y = yForPrice(68);
          drawMsLine(x1, x2, y, bullCol, 0.88, 0.95, [3.5, 2.5]);
          if (showBreakTxt) {
            drawCleanLabel(ctx, revTxt, (x1 + x2) * 0.5, y - 6, 'center', bullCol, 0.95, '700 6.6px "JetBrains Mono", monospace');
          }
        }

        // 4. Active Strong / Weak High & Low — anchored to bar-index projection
        if (showStrongWeak && lastIdx >= 11 && lastIdx < 14) {
          const shY = yForPrice(68);
          const shX1 = xForIndex(7);
          if (msBarEndX > shX1 + 6) {
            drawMsLine(shX1, msBarEndX, shY, bearCol, 0.78, 0.9);
            drawCleanLabel(ctx, 'STRONG HIGH', msBarEndX, shY - 6, 'right', bearCol, 0.92, '600 5.9px "JetBrains Mono", monospace');
          }
          const wlY = yForPrice(34);
          const wlX1 = xForIndex(11);
          if (msBarEndX > wlX1 + 6) {
            drawMsLine(wlX1, msBarEndX, wlY, bearCol, 0.56, 0.75, [3.5, 2.5]);
            drawCleanLabel(ctx, 'WEAK LOW', msBarEndX, wlY + 6.5, 'right', bearCol, 0.78, '500 5.9px "JetBrains Mono", monospace');
          }
        } else if (showStrongWeak && lastIdx >= 14) {
          const slY = yForPrice(34);
          const slX1 = xForIndex(11);
          if (msBarEndX > slX1 + 6) {
            drawMsLine(slX1, msBarEndX, slY, bullCol, 0.78, 0.9);
            drawCleanLabel(ctx, 'STRONG LOW', msBarEndX, slY + 6.5, 'right', bullCol, 0.92, '600 5.9px "JetBrains Mono", monospace');
          }
          let legHiIdx = 14;
          let legHiPx = spec.candles[14].h;
          for (let k = 15; k <= lastIdx; k++) {
            if (spec.candles[k].h >= legHiPx) {
              legHiPx = spec.candles[k].h;
              legHiIdx = k;
            }
          }
          const whY = yForPrice(legHiPx);
          const whX1 = xForIndex(legHiIdx);
          if (msBarEndX > whX1 + 6) {
            drawMsLine(whX1, msBarEndX, whY, bullCol, 0.56, 0.75, [3.5, 2.5]);
            drawCleanLabel(ctx, 'WEAK HIGH', msBarEndX, whY - 6, 'right', bullCol, 0.78, '500 5.9px "JetBrains Mono", monospace');
          }
        }

        // 5. Institutional Inducement (IDM) — dotted amber/bronze hairline at pullback low
        if (showIdm && lastIdx >= 16) {
          const idmY = yForPrice(64);
          const idmX1 = xForIndex(15);
          if (msBarEndX > idmX1 + 6) {
            drawMsLine(idmX1, msBarEndX, idmY, eqCol, 0.88, 0.8, [2.5, 2]);
            drawCleanLabel(ctx, 'IDM', msBarEndX, idmY + 6.5, 'right', eqCol, 0.94, '700 6px "JetBrains Mono", monospace');
          }
        }

        // 6. Optional Top-Right Readout (shown only when user enables msShowTrendBadge)
        if (cfg.msShowTrendBadge === true) {
          const isBear = lastIdx >= 10 && lastIdx < 14;
          const badgeTxt = isBear ? `MS · BEARISH · ${revTxt}` : lastIdx >= 14 ? `MS · BULLISH · ${revTxt}` : 'MS · BULLISH · BOS';
          drawCleanLabel(
            ctx,
            badgeTxt,
            padLeft + plotW - 6,
            padTop + 6,
            'right',
            isBear ? bearCol : bullCol,
            0.92,
            '600 6.5px "JetBrains Mono", monospace'
          );
        }
      }

      // Live pulsing candle close beacon inside plot area
      const currentY = yForPrice(lastBar.c);
      const liveIsBull = lastBar.c >= lastBar.o;
      const liveColor = liveIsBull ? palette.bullBody : palette.bearBody;
      const liveX = xForIndex(lastIdx);
      const pulsePhase = shouldAnimate ? 0.5 + 0.5 * Math.sin(now * 0.0055) : 0.4;
      ctx.save();
      ctx.fillStyle = hexToRgba(liveColor, 0.14 + pulsePhase * 0.18);
      ctx.beginPath();
      ctx.arc(liveX, currentY, 4.2 + pulsePhase * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = liveColor;
      ctx.beginPath();
      ctx.arc(liveX, currentY, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Smooth cinematic loop crossfade veil at cycle boundaries
      if (shouldAnimate) {
        const loopFadeOutMs = 240;
        const loopFadeInMs = 220;
        let resetVeilAlpha = 0;
        if (elapsed > cycleMs - loopFadeOutMs) {
          resetVeilAlpha = ((elapsed - (cycleMs - loopFadeOutMs)) / loopFadeOutMs) * 0.78;
        } else if (elapsed < loopFadeInMs) {
          resetVeilAlpha = (1 - elapsed / loopFadeInMs) * 0.78;
        }
        if (resetVeilAlpha > 0.01) {
          ctx.fillStyle = hexToRgba(palette.canvasBg, Math.min(0.85, resetVeilAlpha));
          ctx.fillRect(padLeft, padTop, plotW, plotH);
        }
      }

      ctx.restore(); // End plot area clip

      // ================================================================
      // 6. Live Last Price Dashed Line & Right Price Axis
      // ================================================================
      ctx.save();
      ctx.setLineDash([2.5, 2.5]);
      ctx.strokeStyle = liveColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, currentY);
      ctx.lineTo(padLeft + plotW, currentY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = palette.axisBg;
      ctx.fillRect(padLeft + plotW, 0, axisWidth, height);
      ctx.strokeStyle = palette.gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft + plotW + 0.5, 0);
      ctx.lineTo(padLeft + plotW + 0.5, height);
      ctx.stroke();

      ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = palette.subtleInk;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (let r = 0; r <= 4; r++) {
        const gy = padTop + (plotH / 4) * r;
        const pVal = paddedMax - ((paddedMax - paddedMin) / 4) * r;
        ctx.fillText((3600 + pVal).toFixed(1), padLeft + plotW + 4, gy);
      }

      const livePriceLabel = (3600 + lastBar.c).toFixed(1);
      ctx.fillStyle = liveColor;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(padLeft + plotW + 2, currentY - 7.5, axisWidth - 4, 15, 3.5);
      } else {
        ctx.rect(padLeft + plotW + 2, currentY - 7.5, axisWidth - 4, 15);
      }
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(livePriceLabel, padLeft + plotW + 4.5, currentY + 0.5);

      if (shouldAnimate) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            if (!shouldAnimate) renderFrame(performance.now());
          })
        : null;
    ro?.observe(wrapper);

    if (shouldAnimate) {
      rafId = requestAnimationFrame(renderFrame);
    } else {
      renderFrame(performance.now());
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [spec, indicatorId, isVisible, prefersReducedMotion, palette, smcSettings]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full ${heightClassName} rounded-xl overflow-hidden border border-[#e5e5e5] dark:border-[#2a2e39]`}
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
};
