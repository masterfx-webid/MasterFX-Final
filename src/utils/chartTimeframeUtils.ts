import { SmcMtfSettings } from '../types';

export interface ChartIndicatorTimeframeOption {
  value: string;
  label: string;
  seconds: number;
}

export const CHART_INDICATOR_TIMEFRAMES: readonly ChartIndicatorTimeframeOption[] = [
  { value: '1', label: 'M1', seconds: 60 },
  { value: '3', label: 'M3', seconds: 180 },
  { value: '5', label: 'M5', seconds: 300 },
  { value: '15', label: 'M15', seconds: 900 },
  { value: '30', label: 'M30', seconds: 1800 },
  { value: '60', label: 'H1', seconds: 3600 },
  { value: '240', label: 'H4', seconds: 14400 },
  { value: 'D', label: 'D1', seconds: 86400 },
  { value: 'W', label: 'W1', seconds: 604800 },
] as const;

export const ALL_CHART_TIMEFRAME_CODES: string[] = CHART_INDICATOR_TIMEFRAMES.map((t) => t.value);

const TF_ORDER_MAP = new Map<string, number>(
  CHART_INDICATOR_TIMEFRAMES.map((item, idx) => [item.value, idx])
);

const TF_LABEL_MAP = new Map<string, string>(
  CHART_INDICATOR_TIMEFRAMES.map((item) => [item.value, item.label])
);

export type ChartMtfIndicatorKey =
  | 'ob'
  | 'liq'
  | 'fvg'
  | 'tl'
  | 'fib'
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
  | 'market_structure';

export const CHART_MTF_ARRAY_FIELD_MAP: Record<ChartMtfIndicatorKey, keyof SmcMtfSettings> = {
  ob: 'obTimeframes',
  liq: 'liqTimeframes',
  fvg: 'fvgTimeframes',
  tl: 'tlTimeframes',
  fib: 'fibTimeframes',
  sr: 'srTimeframes',
  ocl: 'oclTimeframes',
  daily_bias: 'dailyBiasTimeframes',
  kramat: 'kramatTimeframes',
  vp: 'vpTimeframes',
  obos: 'obOsTimeframes',
  butterfly: 'butterflyTimeframes',
  candle_patterns: 'candlePatternTimeframes',
  bbma: 'bbmaTimeframes',
  ma: 'maTimeframes',
  market_structure: 'marketStructureTimeframes',
};

export const DEFAULT_INDICATOR_TIMEFRAMES: Record<ChartMtfIndicatorKey, string[]> = {
  ob: ['5', '15'],
  liq: ['5', '15'],
  fvg: ['5', '15'],
  tl: ['15', '60'],
  fib: ['15', '60'],
  sr: ['5'],
  ocl: ['15', '60'],
  daily_bias: ['D'],
  kramat: ['1'],
  vp: ['15'],
  obos: ['15'],
  butterfly: ['15'],
  candle_patterns: ['15', '60'],
  bbma: ['15', '60', '240'],
  ma: ['15', '60'],
  market_structure: ['15', '60'],
};

export function normalizeChartTfCode(raw?: string | null, fallback?: string): string | null {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) {
    return fallback ? normalizeChartTfCode(fallback) : null;
  }

  if (cleaned === '1' || cleaned === '1M' || cleaned === 'M1') return '1';
  if (cleaned === '3' || cleaned === '3M' || cleaned === 'M3') return '3';
  if (cleaned === '5' || cleaned === '5M' || cleaned === 'M5') return '5';
  if (cleaned === '15' || cleaned === '15M' || cleaned === 'M15') return '15';
  if (cleaned === '30' || cleaned === '30M' || cleaned === 'M30') return '30';
  if (cleaned === '60' || cleaned === '60M' || cleaned === '1H' || cleaned === 'H1') return '60';
  if (cleaned === '240' || cleaned === '240M' || cleaned === '4H' || cleaned === 'H4') return '240';
  if (cleaned === 'D' || cleaned === '1D' || cleaned === 'D1' || cleaned === '1440' || cleaned === '1440M') return 'D';
  if (cleaned === 'W' || cleaned === '1W' || cleaned === 'W1' || cleaned === '10080' || cleaned === '10080M') return 'W';

  if (TF_ORDER_MAP.has(cleaned)) return cleaned;
  return fallback ? normalizeChartTfCode(fallback) : null;
}

export function sortChartTfCodes(codes: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const raw of codes) {
    const norm = normalizeChartTfCode(raw);
    if (norm && TF_ORDER_MAP.has(norm)) {
      seen.add(norm);
    }
  }
  return Array.from(seen).sort(
    (a, b) => (TF_ORDER_MAP.get(a) ?? 999) - (TF_ORDER_MAP.get(b) ?? 999)
  );
}

export function formatChartTfShortLabel(code: string): string {
  const norm = normalizeChartTfCode(code);
  if (norm && TF_LABEL_MAP.has(norm)) {
    return TF_LABEL_MAP.get(norm)!;
  }
  return code.toUpperCase();
}

function resolveLegacySlotEntries(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey,
  includeDisabledFallback = false
): Array<{ tfStr: string; slot: 1 | 2 | 3 }> {
  const s = settings || {};
  const entries: Array<{ tfStr: string; slot: 1 | 2 | 3 }> = [];

  const pushIf = (enabled: boolean, rawTf: string | undefined, fallbackTf: string, slot: 1 | 2 | 3) => {
    if (!enabled && !includeDisabledFallback) return;
    const norm = normalizeChartTfCode(rawTf, fallbackTf) || fallbackTf;
    if (!entries.some((e) => e.tfStr === norm)) {
      entries.push({ tfStr: norm, slot });
    }
  };

  switch (key) {
    case 'ob':
      pushIf(Boolean(s.timeframe1Enabled), s.timeframe1, '5', 1);
      pushIf(Boolean(s.timeframe2Enabled), s.timeframe2, '15', 2);
      break;
    case 'liq':
      pushIf(Boolean(s.currentTF), s.htfTF, '5', 1);
      pushIf(Boolean(s.secondTFEnabled), s.secondHTF, '15', 2);
      break;
    case 'fvg':
      pushIf(Boolean(s.show_fvg), s.i_tf, '5', 1);
      pushIf(Boolean(s.show_fvg2), s.second_fvg_tf, '15', 2);
      break;
    case 'tl':
      pushIf(s.tlTF1Enabled !== false, s.tlTF, '15', 1);
      pushIf(s.tlTF2Enabled !== false, s.tlTF2, '60', 2);
      break;
    case 'fib':
      pushIf(Boolean(s.showFibInput), s.fibTFInput, '15', 1);
      pushIf(Boolean(s.showFib2Input), s.fibTF2Input, '60', 2);
      break;
    case 'sr':
      pushIf(s.srTF1Enabled !== false, s.srTF1, '5', 1);
      pushIf(Boolean(s.srTF2Enabled), s.srTF2, '60', 2);
      break;
    case 'ocl':
      pushIf(s.oclTF1Enabled !== false, s.oclTF1, '15', 1);
      pushIf(Boolean(s.oclTF2Enabled), s.oclTF2, '60', 2);
      break;
    case 'daily_bias':
      pushIf(s.dailyBiasTF1Enabled !== false, s.dailyBiasTF1, 'D', 1);
      pushIf(Boolean(s.dailyBiasTF2Enabled), s.dailyBiasTF2, 'W', 2);
      break;
    case 'kramat':
      pushIf(s.kramatTF1Enabled !== false, s.kramatTF1, '1', 1);
      pushIf(Boolean(s.kramatTF2Enabled), s.kramatTF2, '60', 2);
      break;
    case 'vp':
      pushIf(s.vpTF1Enabled !== false, s.vpTF1, '15', 1);
      pushIf(Boolean(s.vpTF2Enabled), s.vpTF2, '60', 2);
      break;
    case 'obos':
      pushIf(s.obOsTF1Enabled !== false, s.obOsTF1, '15', 1);
      pushIf(Boolean(s.obOsTF2Enabled), s.obOsTF2, '60', 2);
      break;
    case 'butterfly':
      pushIf(s.butterflyTF1Enabled !== false, s.butterflyTF1, '15', 1);
      pushIf(Boolean(s.butterflyTF2Enabled), s.butterflyTF2, '60', 2);
      break;
    case 'candle_patterns':
      pushIf(s.candlePatternTF1Enabled !== false, s.candlePatternTF1, '15', 1);
      pushIf(Boolean(s.candlePatternTF2Enabled), s.candlePatternTF2, '60', 2);
      break;
    case 'bbma':
      pushIf(s.bbmaTF1Enabled !== false, s.bbmaTF1, '15', 1);
      pushIf(Boolean(s.bbmaTF2Enabled), s.bbmaTF2, '60', 2);
      pushIf(Boolean(s.bbmaTF3Enabled), s.bbmaTF3, '240', 3);
      break;
    case 'ma':
      pushIf(s.maTF1Enabled !== false, s.maTF1, '15', 1);
      pushIf(Boolean(s.maTF2Enabled), s.maTF2, '60', 2);
      break;
    case 'market_structure':
      pushIf(s.msTF1Enabled !== false, s.msTF1, '15', 1);
      pushIf(Boolean(s.msTF2Enabled), s.msTF2, '60', 2);
      break;
  }

  return entries;
}

export function resolveIndicatorTimeframes(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey
): string[] {
  if (!settings) return [...DEFAULT_INDICATOR_TIMEFRAMES[key]];
  if (key === 'ma' && Array.isArray(settings.maPeriodList)) {
    const activeTfs: string[] = [];
    const fallbackTfs = Array.isArray(settings.maTimeframes)
      ? settings.maTimeframes
      : DEFAULT_INDICATOR_TIMEFRAMES.ma;
    for (const item of settings.maPeriodList) {
      if (item && item.enabled !== false) {
        const itemTfs = Array.isArray(item.timeframes) ? item.timeframes : fallbackTfs;
        for (const tf of itemTfs) activeTfs.push(tf);
      }
    }
    return sortChartTfCodes(activeTfs);
  }
  const field = CHART_MTF_ARRAY_FIELD_MAP[key];
  const arr = settings[field];
  if (Array.isArray(arr)) {
    return sortChartTfCodes(arr as string[]);
  }
  const legacyEntries = resolveLegacySlotEntries(settings, key);
  return sortChartTfCodes(legacyEntries.map((e) => e.tfStr));
}

export function resolveIndicatorTimeframeSlots(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: 'bbma'
): Array<{ tfStr: string; slot: 1 | 2 | 3 }>;
export function resolveIndicatorTimeframeSlots(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: Exclude<ChartMtfIndicatorKey, 'bbma'>
): Array<{ tfStr: string; slot: 1 | 2 }>;
export function resolveIndicatorTimeframeSlots(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey
): Array<{ tfStr: string; slot: 1 | 2 | 3 }>;
export function resolveIndicatorTimeframeSlots(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey
): Array<{ tfStr: string; slot: 1 | 2 | 3 }> {
  if (!settings) {
    const def = DEFAULT_INDICATOR_TIMEFRAMES[key];
    return assignSlots(def, key === 'bbma' ? 3 : 2);
  }
  if (key === 'ma' && Array.isArray(settings.maPeriodList)) {
    const codes = resolveIndicatorTimeframes(settings, 'ma');
    return assignSlots(codes, 2);
  }
  const field = CHART_MTF_ARRAY_FIELD_MAP[key];
  const arr = settings[field];
  if (!Array.isArray(arr)) {
    return resolveLegacySlotEntries(settings, key);
  }
  const codes = sortChartTfCodes(arr as string[]);
  return assignSlots(codes, key === 'bbma' ? 3 : 2);
}

function assignSlots(
  codes: string[],
  maxSlots: 2 | 3
): Array<{ tfStr: string; slot: 1 | 2 | 3 }> {
  const len = codes.length;
  if (len === 0) return [];
  if (maxSlots === 2) {
    const split = Math.ceil(len / 2);
    return codes.map((tfStr, idx) => ({
      tfStr,
      slot: (idx < split ? 1 : 2) as 1 | 2,
    }));
  }
  return codes.map((tfStr, idx) => {
    let slot: 1 | 2 | 3 = 1;
    if (len === 2) {
      slot = (idx === 0 ? 1 : 2) as 1 | 2;
    } else if (len >= 3) {
      const s1End = Math.ceil(len / 3);
      const s2End = Math.ceil((2 * len) / 3);
      slot = idx < s1End ? 1 : idx < s2End ? 2 : 3;
    }
    return { tfStr, slot };
  });
}

export function buildIndicatorTimeframeUpdate(
  key: ChartMtfIndicatorKey,
  nextCodesRaw: string[],
  currentSettings?: Partial<SmcMtfSettings> | null
): Partial<SmcMtfSettings> {
  const nextCodes = sortChartTfCodes(nextCodesRaw);
  const field = CHART_MTF_ARRAY_FIELD_MAP[key];
  const defaults = DEFAULT_INDICATOR_TIMEFRAMES[key];
  const hasAny = nextCodes.length > 0;
  const hasTwo = nextCodes.length > 1;
  const hasThree = nextCodes.length > 2;

  const tf1 = nextCodes[0] || defaults[0] || '15';
  const tf2 =
    nextCodes.length >= 2
      ? key === 'bbma' && nextCodes.length >= 3
        ? nextCodes[Math.floor(nextCodes.length / 2)]
        : nextCodes[nextCodes.length - 1]
      : defaults[1] || tf1;
  const tf3 =
    nextCodes.length >= 3
      ? nextCodes[nextCodes.length - 1]
      : defaults[2] || tf2;

  const patch: Partial<SmcMtfSettings> = {
    [field]: nextCodes,
  };

  switch (key) {
    case 'ob':
      patch.timeframe1Enabled = hasAny;
      patch.timeframe1 = tf1;
      patch.timeframe2Enabled = hasTwo;
      patch.timeframe2 = tf2;
      break;
    case 'liq':
      patch.currentTF = hasAny;
      patch.htfTF = tf1;
      patch.secondTFEnabled = hasTwo;
      patch.secondHTF = tf2;
      break;
    case 'fvg': {
      const wasActive = Boolean(currentSettings?.show_fvg || currentSettings?.show_fvg2);
      patch.i_tf = tf1;
      patch.second_fvg_tf = tf2;
      patch.show_fvg = wasActive && hasAny;
      patch.show_fvg2 = wasActive && hasTwo;
      break;
    }
    case 'tl':
      patch.tlTF1Enabled = hasAny;
      patch.tlTF = tf1;
      patch.tlTF2Enabled = hasTwo;
      patch.tlTF2 = tf2;
      break;
    case 'fib': {
      const wasActive = Boolean(currentSettings?.showFibInput || currentSettings?.showFib2Input);
      patch.fibTFInput = tf1;
      patch.fibTF2Input = tf2;
      patch.showFibInput = wasActive && hasAny;
      patch.showFib2Input = wasActive && hasTwo;
      break;
    }
    case 'sr':
      patch.srTF1Enabled = hasAny;
      patch.srTF1 = tf1;
      patch.srTF2Enabled = hasTwo;
      patch.srTF2 = tf2;
      break;
    case 'ocl':
      patch.oclTF1Enabled = hasAny;
      patch.oclTF1 = tf1;
      patch.oclTF2Enabled = hasTwo;
      patch.oclTF2 = tf2;
      break;
    case 'daily_bias':
      patch.dailyBiasTF1Enabled = hasAny;
      patch.dailyBiasTF1 = tf1;
      patch.dailyBiasTF2Enabled = hasTwo;
      patch.dailyBiasTF2 = tf2;
      break;
    case 'kramat':
      patch.kramatTF1Enabled = hasAny;
      patch.kramatTF1 = tf1;
      patch.kramatTF2Enabled = hasTwo;
      patch.kramatTF2 = tf2;
      break;
    case 'vp':
      patch.vpTF1Enabled = hasAny;
      patch.vpTF1 = tf1;
      patch.vpTF2Enabled = hasTwo;
      patch.vpTF2 = tf2;
      break;
    case 'obos':
      patch.obOsTF1Enabled = hasAny;
      patch.obOsTF1 = tf1;
      patch.obOsTF2Enabled = hasTwo;
      patch.obOsTF2 = tf2;
      break;
    case 'butterfly':
      patch.butterflyTF1Enabled = hasAny;
      patch.butterflyTF1 = tf1;
      patch.butterflyTF2Enabled = hasTwo;
      patch.butterflyTF2 = tf2;
      break;
    case 'candle_patterns':
      patch.candlePatternTF1Enabled = hasAny;
      patch.candlePatternTF1 = tf1;
      patch.candlePatternTF2Enabled = hasTwo;
      patch.candlePatternTF2 = tf2;
      break;
    case 'bbma':
      patch.bbmaTF1Enabled = hasAny;
      patch.bbmaTF1 = tf1;
      patch.bbmaTF2Enabled = hasTwo;
      patch.bbmaTF2 = tf2;
      patch.bbmaTF3Enabled = hasThree;
      patch.bbmaTF3 = tf3;
      break;
    case 'ma':
      patch.maTF1Enabled = hasAny;
      patch.maTF1 = tf1;
      patch.maTF2Enabled = hasTwo;
      patch.maTF2 = tf2;
      break;
    case 'market_structure':
      patch.msTF1Enabled = hasAny;
      patch.msTF1 = tf1;
      patch.msTF2Enabled = hasTwo;
      patch.msTF2 = tf2;
      break;
  }

  return patch;
}

export function isChartMtfIndicatorActive(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey,
  options?: { ignoreMasterEnabled?: boolean }
): boolean {
  if (!settings) return false;
  if (!options?.ignoreMasterEnabled && settings.enabled === false) return false;

  const hasTfs = resolveIndicatorTimeframes(settings, key).length > 0;
  if (!hasTfs) return false;

  switch (key) {
    case 'ob':
      return Boolean(settings.showOBs || settings.showBBs);
    case 'liq':
      return Boolean(settings.showLiquidity);
    case 'fvg':
      return Boolean(settings.show_fvg || settings.show_fvg2);
    case 'tl':
      return Boolean(settings.showTrendlines);
    case 'fib':
      return Boolean(settings.showFibInput || settings.showFib2Input);
    case 'sr':
      return Boolean(settings.showSR);
    case 'ocl':
      return Boolean(settings.showOcl);
    case 'daily_bias':
      return Boolean(settings.showDailyBias);
    case 'kramat':
      return Boolean(settings.showKramat);
    case 'vp':
      return Boolean(settings.showVolumeProfile);
    case 'obos':
      return Boolean(settings.showObOs);
    case 'butterfly':
      return Boolean(settings.showButterfly);
    case 'candle_patterns':
      return Boolean(settings.showCandlePatterns);
    case 'bbma':
      return Boolean(settings.showBbma);
    case 'ma':
      return Boolean(settings.showMovingAverages);
    case 'market_structure':
      return Boolean(settings.showMarketStructure);
  }
}

export function migrateLegacySmcTimeframes(
  merged: SmcMtfSettings,
  parsed: Partial<SmcMtfSettings>
): void {
  const keys: ChartMtfIndicatorKey[] = [
    'ob',
    'liq',
    'fvg',
    'tl',
    'fib',
    'sr',
    'ocl',
    'daily_bias',
    'kramat',
    'vp',
    'obos',
    'butterfly',
    'candle_patterns',
    'bbma',
    'ma',
    'market_structure',
  ];

  for (const key of keys) {
    const field = CHART_MTF_ARRAY_FIELD_MAP[key];
    const parsedArr = parsed[field];
    if (Array.isArray(parsedArr)) {
      (merged as unknown as Record<string, unknown>)[field] = sortChartTfCodes(
        parsedArr as string[]
      );
      continue;
    }

    if (key === 'fvg') {
      const activeFromLegacy = resolveLegacySlotEntries(merged, 'fvg', false).map((e) => e.tfStr);
      const tfs =
        activeFromLegacy.length > 0
          ? sortChartTfCodes(activeFromLegacy)
          : sortChartTfCodes([
              merged.i_tf || DEFAULT_INDICATOR_TIMEFRAMES.fvg[0],
              merged.second_fvg_tf || DEFAULT_INDICATOR_TIMEFRAMES.fvg[1],
            ]);
      merged.fvgTimeframes = tfs;
      continue;
    }

    if (key === 'fib') {
      const activeFromLegacy = resolveLegacySlotEntries(merged, 'fib', false).map((e) => e.tfStr);
      const tfs =
        activeFromLegacy.length > 0
          ? sortChartTfCodes(activeFromLegacy)
          : sortChartTfCodes([
              merged.fibTFInput || DEFAULT_INDICATOR_TIMEFRAMES.fib[0],
              merged.fibTF2Input || DEFAULT_INDICATOR_TIMEFRAMES.fib[1],
            ]);
      merged.fibTimeframes = tfs;
      continue;
    }

    const legacy = resolveLegacySlotEntries(merged, key, false).map((e) => e.tfStr);
    (merged as unknown as Record<string, unknown>)[field] = sortChartTfCodes(
      legacy.length > 0 ? legacy : DEFAULT_INDICATOR_TIMEFRAMES[key]
    );
  }
}

const TF_HUMAN_LABEL_MAP: Record<string, string> = {
  '1': '1 Menit',
  '3': '3 Menit',
  '5': '5 Menit',
  '15': '15 Menit',
  '30': '30 Menit',
  '60': '1 Jam',
  '240': '4 Jam',
  D: '1 Hari',
  W: '1 Minggu',
};

export function getChartTfHumanLabel(code: string): string {
  const norm = normalizeChartTfCode(code);
  if (norm && TF_HUMAN_LABEL_MAP[norm]) {
    return TF_HUMAN_LABEL_MAP[norm];
  }
  return formatChartTfShortLabel(code);
}

export function resolveChartTfCodeFromLabel(
  tfStr?: string | null,
  fallback = '15'
): string {
  const primary = (tfStr ?? '').split('&')[0]?.trim();
  return normalizeChartTfCode(primary, fallback) || normalizeChartTfCode(fallback) || '15';
}

interface LegacyColorSlotDef {
  field: keyof SmcMtfSettings;
  fallbackField?: keyof SmcMtfSettings;
  defaultHex: string;
}

interface LegacyFontSlotDef {
  field: keyof SmcMtfSettings;
  defaultVal: number;
}

interface IndicatorTfStyleSchemaEntry {
  colors: Record<string, LegacyColorSlotDef[]>;
  fontSize?: {
    slots: LegacyFontSlotDef[];
    min: number;
    max: number;
  };
}

export const INDICATOR_TF_STYLE_SCHEMA: Record<
  ChartMtfIndicatorKey,
  IndicatorTfStyleSchemaEntry
> = {
  ob: {
    colors: {
      bull: [
        { field: 'bullOrderBlockColor', defaultHex: '#64748b' },
        { field: 'bullOrderBlockColorTF2', defaultHex: '#475569' },
      ],
      bear: [
        { field: 'bearOrderBlockColor', defaultHex: '#a85c60' },
        { field: 'bearOrderBlockColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'obFontSizeTF1', defaultVal: 9 },
        { field: 'obFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  liq: {
    colors: {
      buy: [
        { field: 'highLineColorHTF', defaultHex: '#475569' },
        { field: 'highLineColorTF2', defaultHex: '#52525b' },
      ],
      sell: [
        { field: 'lowLineColorHTF', defaultHex: '#64748b' },
        { field: 'lowLineColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'liqFontSizeTF1', defaultVal: 9 },
        { field: 'liqFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  fvg: {
    colors: {
      bull: [
        { field: 'i_mtfbullishfvgcolor', defaultHex: '#52796f' },
        { field: 'i_mtfbullishfvgcolorTF2', defaultHex: '#64748b' },
      ],
      bear: [
        { field: 'i_mtfbearishfvgcolor', defaultHex: '#a85c60' },
        { field: 'i_mtfbearishfvgcolorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'fvgFontSizeTF1', defaultVal: 9 },
        { field: 'fvgFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  tl: {
    colors: {
      bull: [
        { field: 'upCssTL', defaultHex: '#475569' },
        { field: 'upCssTL2', defaultHex: '#64748b' },
      ],
      bear: [
        { field: 'dnCssTL', defaultHex: '#a85c60' },
        { field: 'dnCssTL2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'tlFontSizeTF1', defaultVal: 9 },
        { field: 'tlFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  fib: {
    colors: {
      line: [
        { field: 'fibTF1Color', fallbackField: 'fibColorInput', defaultHex: '#475569' },
        { field: 'fibTF2Color', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'fibFontSizeTF1', defaultVal: 9 },
        { field: 'fibFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  sr: {
    colors: {
      sup: [
        { field: 'srSupportColorTF1', defaultHex: '#52796f' },
        { field: 'srSupportColorTF2', defaultHex: '#64748b' },
      ],
      res: [
        { field: 'srResistanceColorTF1', defaultHex: '#a85c60' },
        { field: 'srResistanceColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'srFontSizeTF1', defaultVal: 9 },
        { field: 'srFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  ocl: {
    colors: {
      bull: [
        { field: 'oclBullColorTF1', defaultHex: '#52796f' },
        { field: 'oclBullColorTF2', defaultHex: '#64748b' },
      ],
      bear: [
        { field: 'oclBearColorTF1', defaultHex: '#a85c60' },
        { field: 'oclBearColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'oclFontSizeTF1', defaultVal: 9 },
        { field: 'oclFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  daily_bias: {
    colors: {
      bull: [
        { field: 'dailyBiasBullColorTF1', defaultHex: '#52796f' },
        { field: 'dailyBiasBullColorTF2', defaultHex: '#475569' },
      ],
      bear: [
        { field: 'dailyBiasBearColorTF1', defaultHex: '#a85c60' },
        { field: 'dailyBiasBearColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'dailyBiasFontSizeTF1', defaultVal: 9 },
        { field: 'dailyBiasFontSizeTF2', defaultVal: 9 },
      ],
      min: 4,
      max: 24,
    },
  },
  kramat: {
    colors: {
      up: [
        { field: 'kramatBullColorTF1', defaultHex: '#52796f' },
        { field: 'kramatBullColorTF2', defaultHex: '#64748b' },
      ],
      dn: [
        { field: 'kramatBearColorTF1', defaultHex: '#a85c60' },
        { field: 'kramatBearColorTF2', defaultHex: '#78716c' },
      ],
    },
  },
  vp: {
    colors: {
      buy: [
        { field: 'vpBuyColorTF1', defaultHex: '#52796f' },
        { field: 'vpBuyColorTF2', defaultHex: '#64748b' },
      ],
      sell: [
        { field: 'vpSellColorTF1', defaultHex: '#a85c60' },
        { field: 'vpSellColorTF2', defaultHex: '#78716c' },
      ],
      poc: [
        { field: 'vpPocColorTF1', defaultHex: '#334155' },
        { field: 'vpPocColorTF2', defaultHex: '#475569' },
      ],
      box: [
        { field: 'vpBoxColorTF1', defaultHex: '#64748b' },
        { field: 'vpBoxColorTF2', defaultHex: '#94a3b8' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'vpFontSizeTF1', defaultVal: 9 },
        { field: 'vpFontSizeTF2', defaultVal: 9 },
      ],
      min: 6,
      max: 20,
    },
  },
  obos: {
    colors: {
      up: [
        { field: 'obOsUpColorTF1', defaultHex: '#a85c60' },
        { field: 'obOsUpColorTF2', defaultHex: '#78716c' },
      ],
      mid: [
        { field: 'obOsMidColorTF1', defaultHex: '#64748b' },
        { field: 'obOsMidColorTF2', defaultHex: '#94a3b8' },
      ],
      dn: [
        { field: 'obOsDnColorTF1', defaultHex: '#52796f' },
        { field: 'obOsDnColorTF2', defaultHex: '#475569' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'obOsFontSizeTF1', defaultVal: 10 },
        { field: 'obOsFontSizeTF2', defaultVal: 9 },
      ],
      min: 6,
      max: 18,
    },
  },
  butterfly: {
    colors: {
      bull: [
        { field: 'butterflyBullColorTF1', defaultHex: '#52796f' },
        { field: 'butterflyBullColorTF2', defaultHex: '#64748b' },
      ],
      bear: [
        { field: 'butterflyBearColorTF1', defaultHex: '#a85c60' },
        { field: 'butterflyBearColorTF2', defaultHex: '#78716c' },
      ],
      chartBull: [
        { field: 'patternChartBullColorTF1', defaultHex: '#52796f' },
        { field: 'patternChartBullColorTF2', defaultHex: '#64748b' },
      ],
      chartBear: [
        { field: 'patternChartBearColorTF1', defaultHex: '#a85c60' },
        { field: 'patternChartBearColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'butterflyFontSizeTF1', defaultVal: 10 },
        { field: 'butterflyFontSizeTF2', defaultVal: 9 },
      ],
      min: 6,
      max: 16,
    },
  },
  candle_patterns: {
    colors: {
      bull: [
        { field: 'candlePatternBullColor', defaultHex: '#52796f' },
        { field: 'candlePatternBullColorTF2', defaultHex: '#475569' },
      ],
      bear: [
        { field: 'candlePatternBearColor', defaultHex: '#a85c60' },
        { field: 'candlePatternBearColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'candlePatternFontSize', defaultVal: 9 },
        { field: 'candlePatternFontSizeTF2', defaultVal: 9 },
      ],
      min: 6,
      max: 16,
    },
  },
  bbma: {
    colors: {
      bb: [
        { field: 'bbmaBbColorTF1', defaultHex: '#2563eb' },
        { field: 'bbmaBbColorTF2', defaultHex: '#64748b' },
      ],
      bull: [
        { field: 'bbmaBullColorTF1', defaultHex: '#089981' },
        { field: 'bbmaBullColorTF2', defaultHex: '#475569' },
      ],
      bear: [
        { field: 'bbmaBearColorTF1', defaultHex: '#e11d48' },
        { field: 'bbmaBearColorTF2', defaultHex: '#78716c' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'bbmaFontSizeTF1', defaultVal: 9 },
        { field: 'bbmaFontSizeTF2', defaultVal: 8 },
      ],
      min: 6,
      max: 16,
    },
  },
  ma: {
    colors: {},
    fontSize: {
      slots: [
        { field: 'maFontSizeTF1', defaultVal: 9 },
        { field: 'maFontSizeTF2', defaultVal: 8 },
      ],
      min: 6,
      max: 16,
    },
  },
  market_structure: {
    colors: {
      bull: [
        { field: 'msBullColor', defaultHex: '#22c55e' },
        { field: 'msBullColorTF2', defaultHex: '#22c55e' },
      ],
      bear: [
        { field: 'msBearColor', defaultHex: '#ef4444' },
        { field: 'msBearColorTF2', defaultHex: '#ef4444' },
      ],
      eq: [
        { field: 'msEqColor', defaultHex: '#ff9800' },
        { field: 'msEqColorTF2', defaultHex: '#eab308' },
      ],
    },
    fontSize: {
      slots: [
        { field: 'msFontSizeTF1', defaultVal: 9 },
        { field: 'msFontSizeTF2', defaultVal: 9.5 },
      ],
      min: 6,
      max: 16,
    },
  },
};

function resolveSlotIndexForTf(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey,
  tfCode: string,
  fallbackSlot: 1 | 2 | 3 | undefined,
  maxCount: number
): number {
  if (typeof fallbackSlot === 'number' && fallbackSlot >= 1) {
    return Math.min(maxCount - 1, fallbackSlot - 1);
  }
  const slots = resolveIndicatorTimeframeSlots(settings, key);
  const found = slots.find((s) => s.tfStr === tfCode);
  if (found) {
    return Math.min(maxCount - 1, Math.max(0, found.slot - 1));
  }
  return 0;
}

export function resolveIndicatorTfColor(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey,
  tfCodeOrLabel: string | undefined | null,
  colorKey: string,
  fallbackSlot?: 1 | 2 | 3
): string {
  const schema = INDICATOR_TF_STYLE_SCHEMA[key];
  const colorSlots = schema?.colors[colorKey];
  if (!colorSlots || colorSlots.length === 0) return '#64748b';

  const fallbackTf = DEFAULT_INDICATOR_TIMEFRAMES[key][0] || '15';
  const tfCode = tfCodeOrLabel
    ? resolveChartTfCodeFromLabel(tfCodeOrLabel, fallbackTf)
    : fallbackTf;

  const overrideVal = settings?.indicatorTfStyles?.[key]?.[tfCode]?.colors?.[colorKey];
  if (typeof overrideVal === 'string' && overrideVal.trim()) {
    return overrideVal.trim();
  }

  const slotIdx = resolveSlotIndexForTf(settings, key, tfCode, fallbackSlot, colorSlots.length);
  const def = colorSlots[slotIdx] || colorSlots[0];
  const primary = settings?.[def.field];
  if (typeof primary === 'string' && primary.trim()) {
    return primary.trim();
  }
  if (def.fallbackField) {
    const fb = settings?.[def.fallbackField];
    if (typeof fb === 'string' && fb.trim()) {
      return fb.trim();
    }
  }
  return def.defaultHex;
}

export function resolveIndicatorTfFontSize(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey,
  tfCodeOrLabel: string | undefined | null,
  fallbackSlot?: 1 | 2 | 3
): number {
  const fontSchema = INDICATOR_TF_STYLE_SCHEMA[key]?.fontSize;
  if (!fontSchema || fontSchema.slots.length === 0) return 9;

  const fallbackTf = DEFAULT_INDICATOR_TIMEFRAMES[key][0] || '15';
  const tfCode = tfCodeOrLabel
    ? resolveChartTfCodeFromLabel(tfCodeOrLabel, fallbackTf)
    : fallbackTf;

  const overrideVal = settings?.indicatorTfStyles?.[key]?.[tfCode]?.fontSize;
  if (typeof overrideVal === 'number' && Number.isFinite(overrideVal)) {
    return overrideVal;
  }

  const slotIdx = resolveSlotIndexForTf(
    settings,
    key,
    tfCode,
    fallbackSlot,
    fontSchema.slots.length
  );
  const def = fontSchema.slots[slotIdx] || fontSchema.slots[0];
  const val = settings?.[def.field];
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  return def.defaultVal;
}

export function buildIndicatorTfStyleUpdate(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey,
  tfCodeOrLabel: string,
  update: { colorKey?: string; colorValue?: string; fontSize?: number }
): Partial<SmcMtfSettings> {
  const tfCode = resolveChartTfCodeFromLabel(
    tfCodeOrLabel,
    DEFAULT_INDICATOR_TIMEFRAMES[key][0] || '15'
  );
  const prevAll = settings?.indicatorTfStyles || {};
  const prevInd = prevAll[key] || {};
  const prevTf = prevInd[tfCode] || {};

  const nextTf = {
    ...prevTf,
    ...(update.colorKey && update.colorValue !== undefined
      ? {
          colors: {
            ...(prevTf.colors || {}),
            [update.colorKey]: update.colorValue,
          },
        }
      : {}),
    ...(update.fontSize !== undefined ? { fontSize: update.fontSize } : {}),
  };

  return {
    indicatorTfStyles: {
      ...prevAll,
      [key]: {
        ...prevInd,
        [tfCode]: nextTf,
      },
    },
  };
}

export function clearIndicatorTfStyleOverrides(
  settings: Partial<SmcMtfSettings> | null | undefined,
  key: ChartMtfIndicatorKey
): Partial<SmcMtfSettings>['indicatorTfStyles'] {
  const prevAll = { ...(settings?.indicatorTfStyles || {}) };
  delete prevAll[key];
  return prevAll;
}

