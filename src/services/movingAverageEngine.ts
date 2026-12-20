import {
  Candle,
  MovingAveragePeriodConfig,
  MovingAverageSource,
  MovingAverageType,
  SmcMovingAveragePoint,
  SmcMovingAverageSeriesItem,
  SmcMtfSettings,
} from '../types';

export interface MovingAverageTypeDescriptor {
  type: MovingAverageType;
  label: string;
  shortLabel: string;
  description: string;
  badge?: string;
}

export const MOVING_AVERAGE_TYPES: readonly MovingAverageTypeDescriptor[] = [
  {
    type: 'SMA',
    label: 'SMA · Simple Moving Average',
    shortLabel: 'SMA',
    description: 'Rata-rata aritmatika klasik dengan bobot merata',
  },
  {
    type: 'EMA',
    label: 'EMA · Exponential Moving Average',
    shortLabel: 'EMA',
    description: 'Bobot eksponensial lebih responsif pada harga terbaru',
    badge: 'Populer',
  },
  {
    type: 'SMMA',
    label: 'SMMA · Smoothed Moving Average',
    shortLabel: 'SMMA',
    description: 'Rata-rata halus gaya MetaTrader untuk tren makro',
  },
  {
    type: 'RMA',
    label: 'RMA · Wilder Running Moving Average',
    shortLabel: 'RMA',
    description: 'EMA halus Wilder (alpha = 1/N) standar RSI & ATR',
  },
  {
    type: 'WMA',
    label: 'WMA · Weighted Moving Average',
    shortLabel: 'WMA',
    description: 'Bobot linier menurun untuk mengurangi lag harga',
  },
  {
    type: 'LWMA',
    label: 'LWMA · Linear Weighted MA',
    shortLabel: 'LWMA',
    description: 'Rata-rata tertimbang linier ala MetaTrader & BBMA',
  },
  {
    type: 'VWMA',
    label: 'VWMA · Volume Weighted Moving Average',
    shortLabel: 'VWMA',
    description: 'Rata-rata tertimbang volume transaksi tiap bar',
  },
  {
    type: 'HMA',
    label: 'HMA · Hull Moving Average',
    shortLabel: 'HMA',
    description: 'Sangat responsif hampir tanpa lag & kurva mulus',
    badge: 'Cepat',
  },
  {
    type: 'DEMA',
    label: 'DEMA · Double Exponential MA',
    shortLabel: 'DEMA',
    description: 'EMA ganda (2×EMA − EMA²) untuk mengurangi kelambatan',
  },
  {
    type: 'TEMA',
    label: 'TEMA · Triple Exponential MA',
    shortLabel: 'TEMA',
    description: 'EMA tripel cepat untuk menangkap pembalikan tren awal',
  },
  {
    type: 'KAMA',
    label: 'KAMA · Kaufman Adaptive Moving Average',
    shortLabel: 'KAMA',
    description: 'Adaptif otomatis terhadap efisiensi tren & volatilitas',
    badge: 'Adaptif',
  },
  {
    type: 'ALMA',
    label: 'ALMA · Arnaud Legoux Moving Average',
    shortLabel: 'ALMA',
    description: 'Filter kurva Gaussian halus dengan offset presisi',
  },
  {
    type: 'LSMA',
    label: 'LSMA · Least Squares MA (LinReg)',
    shortLabel: 'LSMA',
    description: 'Titik akhir regresi linier kuadrat terkecil',
  },
  {
    type: 'ZLEMA',
    label: 'ZLEMA · Zero-Lag Exponential MA',
    shortLabel: 'ZLEMA',
    description: 'Kompensasi momentum harga untuk memangkas lag EMA',
  },
  {
    type: 'T3',
    label: 'T3 · Tillson T3 Moving Average',
    shortLabel: 'T3',
    description: 'EMA kaskade 6 tingkat sangat halus bebas noise',
  },
  {
    type: 'TRIMA',
    label: 'TRIMA · Triangular Moving Average',
    shortLabel: 'TRIMA',
    description: 'Rata-rata segitiga ganda dengan bobot di tengah jendela',
  },
  {
    type: 'MCGINLEY',
    label: 'MD · McGinley Dynamic Moving Average',
    shortLabel: 'MD',
    description: 'Otomatis menyesuaikan kecepatan mengikuti volatilitas pasar',
  },
] as const;

export const MOVING_AVERAGE_SOURCES: ReadonlyArray<{
  value: MovingAverageSource;
  label: string;
}> = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: 'HL2 (H+L)/2' },
  { value: 'hlc3', label: 'HLC3 (H+L+C)/3' },
  { value: 'ohlc4', label: 'OHLC4 (O+H+L+C)/4' },
];

export const MA_PALETTE_COLORS: readonly string[] = [
  '#475569',
  '#b07d4f',
  '#52796f',
  '#a85c60',
  '#64748b',
  '#8c6d62',
  '#334155',
  '#78716c',
];

const SUGGESTED_MA_PERIODS = [9, 20, 50, 100, 200, 10, 21, 55, 89, 144, 233, 300, 500];

const TF_CODE_ORDER = ['1', '3', '5', '15', '30', '60', '240', 'D', 'W'];

export function normalizeMaTfCodes(codes: Iterable<string> | undefined | null): string[] {
  const seen = new Set<string>();
  if (codes) {
    for (const raw of codes) {
      const cleaned = (raw ?? '').trim().toUpperCase();
      let norm: string | null = null;
      if (cleaned === '1' || cleaned === '1M' || cleaned === 'M1') norm = '1';
      else if (cleaned === '3' || cleaned === '3M' || cleaned === 'M3') norm = '3';
      else if (cleaned === '5' || cleaned === '5M' || cleaned === 'M5') norm = '5';
      else if (cleaned === '15' || cleaned === '15M' || cleaned === 'M15') norm = '15';
      else if (cleaned === '30' || cleaned === '30M' || cleaned === 'M30') norm = '30';
      else if (cleaned === '60' || cleaned === '60M' || cleaned === '1H' || cleaned === 'H1') norm = '60';
      else if (cleaned === '240' || cleaned === '240M' || cleaned === '4H' || cleaned === 'H4') norm = '240';
      else if (cleaned === 'D' || cleaned === '1D' || cleaned === 'D1' || cleaned === '1440') norm = 'D';
      else if (cleaned === 'W' || cleaned === '1W' || cleaned === 'W1' || cleaned === '10080') norm = 'W';
      if (norm && TF_CODE_ORDER.includes(norm)) {
        seen.add(norm);
      }
    }
  }
  return Array.from(seen).sort((a, b) => TF_CODE_ORDER.indexOf(a) - TF_CODE_ORDER.indexOf(b));
}

export function normalizeMaPeriod(raw: unknown, fallback = 20): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.round(num));
}

export function normalizeMaLabelFontSize(raw: unknown, fallback = 9): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(6, Math.min(14, Math.round(num)));
}

export function normalizeMaLineOpacity(raw: unknown, fallback = 0.92): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0.15, Math.min(1, num));
}

export function createDefaultMaPeriodList(): MovingAveragePeriodConfig[] {
  return [
    {
      id: 'ma_item_ema_20',
      enabled: true,
      type: 'EMA',
      period: 20,
      source: 'close',
      timeframes: ['15', '60'],
      color: '#475569',
      lineWidth: 1.2,
      lineStyle: 'SOLID',
      lineOpacity: 0.92,
      showLabel: true,
      labelFontSize: 9,
      labelShowTimeframe: true,
    },
    {
      id: 'ma_item_ema_50',
      enabled: true,
      type: 'EMA',
      period: 50,
      source: 'close',
      timeframes: ['15', '60'],
      color: '#b07d4f',
      lineWidth: 1.2,
      lineStyle: 'SOLID',
      lineOpacity: 0.92,
      showLabel: true,
      labelFontSize: 9,
      labelShowTimeframe: true,
    },
    {
      id: 'ma_item_sma_200',
      enabled: true,
      type: 'SMA',
      period: 200,
      source: 'close',
      timeframes: ['60', '240'],
      color: '#a85c60',
      lineWidth: 1.25,
      lineStyle: 'DASHED',
      lineOpacity: 0.92,
      showLabel: true,
      labelFontSize: 9,
      labelShowTimeframe: true,
    },
  ];
}

export function createDefaultMaConfigsForTf(tfCode: string): MovingAveragePeriodConfig[] {
  const cleanTf = (tfCode || '15').trim().toUpperCase();
  const isHigherTf = cleanTf === '240' || cleanTf === 'D' || cleanTf === 'W';
  const isPrimary15 = cleanTf === '15' || cleanTf === '5' || cleanTf === '1' || cleanTf === '3';

  if (isHigherTf) {
    return [
      {
        id: `ma_def_${cleanTf}_1`,
        enabled: true,
        type: 'EMA',
        period: 50,
        source: 'close',
        color: MA_PALETTE_COLORS[2],
        lineWidth: 1.2,
        lineStyle: 'DASHED',
      },
      {
        id: `ma_def_${cleanTf}_2`,
        enabled: true,
        type: 'SMA',
        period: 200,
        source: 'close',
        color: MA_PALETTE_COLORS[3],
        lineWidth: 1.25,
        lineStyle: 'DASHED',
      },
    ];
  }

  return [
    {
      id: `ma_def_${cleanTf}_1`,
      enabled: true,
      type: 'EMA',
      period: isPrimary15 ? 20 : 50,
      source: 'close',
      color: MA_PALETTE_COLORS[isPrimary15 ? 0 : 2],
      lineWidth: 1.2,
      lineStyle: isPrimary15 ? 'SOLID' : 'DASHED',
    },
    {
      id: `ma_def_${cleanTf}_2`,
      enabled: true,
      type: isPrimary15 ? 'EMA' : 'SMA',
      period: isPrimary15 ? 50 : 200,
      source: 'close',
      color: MA_PALETTE_COLORS[isPrimary15 ? 1 : 3],
      lineWidth: 1.2,
      lineStyle: isPrimary15 ? 'SOLID' : 'DASHED',
    },
  ];
}

export function createNewMaPeriodConfig(
  tfCode: string,
  existingConfigs: MovingAveragePeriodConfig[]
): MovingAveragePeriodConfig {
  const usedPeriods = new Set(existingConfigs.map((c) => normalizeMaPeriod(c.period)));
  let nextPeriod = SUGGESTED_MA_PERIODS.find((p) => !usedPeriods.has(p));
  if (!nextPeriod) {
    const maxExisting = existingConfigs.reduce(
      (max, c) => Math.max(max, normalizeMaPeriod(c.period)),
      0
    );
    nextPeriod = maxExisting > 0 ? maxExisting + 50 : 20;
  }
  const idx = existingConfigs.length;
  const color = MA_PALETTE_COLORS[idx % MA_PALETTE_COLORS.length];
  const lastType: MovingAverageType =
    existingConfigs.length > 0 ? existingConfigs[existingConfigs.length - 1].type : 'EMA';

  return {
    id: `ma_${tfCode}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    enabled: true,
    type: lastType,
    period: nextPeriod,
    source: 'close',
    timeframes: normalizeMaTfCodes([tfCode]),
    color,
    lineWidth: 1.2,
    lineStyle: 'SOLID',
  };
}

export function createNewMaPeriodListItem(
  existingList: MovingAveragePeriodConfig[]
): MovingAveragePeriodConfig {
  const usedPeriods = new Set(existingList.map((c) => normalizeMaPeriod(c.period)));
  let nextPeriod = SUGGESTED_MA_PERIODS.find((p) => !usedPeriods.has(p));
  if (!nextPeriod) {
    const maxExisting = existingList.reduce(
      (max, c) => Math.max(max, normalizeMaPeriod(c.period)),
      0
    );
    nextPeriod = maxExisting > 0 ? maxExisting + 50 : 20;
  }
  const idx = existingList.length;
  const color = MA_PALETTE_COLORS[idx % MA_PALETTE_COLORS.length];
  const last = existingList.length > 0 ? existingList[existingList.length - 1] : undefined;
  const defaultTfs =
    last && Array.isArray(last.timeframes) && last.timeframes.length > 0
      ? [...last.timeframes]
      : ['15', '60'];

  return {
    id: `ma_item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    enabled: true,
    type: last?.type || 'EMA',
    period: nextPeriod,
    source: last?.source || 'close',
    timeframes: normalizeMaTfCodes(defaultTfs),
    color,
    lineWidth: last?.lineWidth ?? 1.2,
    lineStyle: last?.lineStyle || 'SOLID',
    lineOpacity: normalizeMaLineOpacity(last?.lineOpacity, 0.92),
    showLabel: last?.showLabel !== false,
    labelFontSize: normalizeMaLabelFontSize(last?.labelFontSize, 9),
    labelShowTimeframe: last?.labelShowTimeframe !== false,
  };
}

export function resolveMaPeriodList(
  settings: Partial<SmcMtfSettings> | null | undefined
): MovingAveragePeriodConfig[] {
  const legacyShowLabel = settings?.maShowLabels !== false;
  const legacyFontSize = normalizeMaLabelFontSize(settings?.maFontSizeTF1, 9);

  if (Array.isArray(settings?.maPeriodList)) {
    return settings.maPeriodList.map((item, idx) => ({
      ...item,
      id: item.id || `ma_item_${idx}_${item.type}_${item.period}`,
      enabled: item.enabled !== false,
      period: normalizeMaPeriod(item.period, 20),
      source: item.source || 'close',
      type: item.type || 'EMA',
      timeframes: normalizeMaTfCodes(
        Array.isArray(item.timeframes)
          ? item.timeframes
          : Array.isArray(settings?.maTimeframes)
            ? settings.maTimeframes
            : ['15', '60']
      ),
      color: item.color || MA_PALETTE_COLORS[idx % MA_PALETTE_COLORS.length],
      lineWidth: typeof item.lineWidth === 'number' ? item.lineWidth : 1.2,
      lineStyle: item.lineStyle || 'SOLID',
      lineOpacity: normalizeMaLineOpacity(item.lineOpacity, 0.92),
      showLabel: item.showLabel !== undefined ? item.showLabel : legacyShowLabel,
      labelFontSize: normalizeMaLabelFontSize(item.labelFontSize, legacyFontSize),
      labelShowTimeframe: item.labelShowTimeframe !== false,
    }));
  }

  // Migrate legacy maConfigsByTf + maTimeframes cleanly into per-period MTF list
  const legacyByTf = settings?.maConfigsByTf;
  const activeLegacyTfs = normalizeMaTfCodes(
    Array.isArray(settings?.maTimeframes)
      ? settings.maTimeframes
      : [
          ...(settings?.maTF1Enabled !== false ? [settings?.maTF1 || '15'] : []),
          ...(settings?.maTF2Enabled ? [settings?.maTF2 || '60'] : []),
        ]
  );

  if (legacyByTf && Object.keys(legacyByTf).length > 0) {
    const mergedMap = new Map<string, MovingAveragePeriodConfig>();
    const orderedTfs = activeLegacyTfs.length > 0
      ? activeLegacyTfs
      : normalizeMaTfCodes(Object.keys(legacyByTf));

    for (const tfCode of orderedTfs) {
      const tfRows = Array.isArray(legacyByTf[tfCode])
        ? legacyByTf[tfCode]
        : createDefaultMaConfigsForTf(tfCode);
      for (const row of tfRows) {
        if (!row) continue;
        const p = normalizeMaPeriod(row.period, 20);
        const src = row.source || 'close';
        const typ = row.type || 'EMA';
        const sig = `${typ}|${p}|${src}|${row.color}|${row.lineStyle}|${row.enabled !== false ? 1 : 0}`;
        const existing = mergedMap.get(sig);
        if (existing) {
          existing.timeframes = normalizeMaTfCodes([...(existing.timeframes || []), tfCode]);
        } else {
          mergedMap.set(sig, {
            id: `ma_mig_${typ.toLowerCase()}_${p}_${mergedMap.size + 1}`,
            enabled: row.enabled !== false,
            type: typ,
            period: p,
            source: src,
            timeframes: [tfCode],
            color: row.color || MA_PALETTE_COLORS[mergedMap.size % MA_PALETTE_COLORS.length],
            lineWidth: typeof row.lineWidth === 'number' ? row.lineWidth : 1.2,
            lineStyle: row.lineStyle || 'SOLID',
            lineOpacity: normalizeMaLineOpacity(row.lineOpacity, 0.92),
            showLabel: row.showLabel !== undefined ? row.showLabel : legacyShowLabel,
            labelFontSize: normalizeMaLabelFontSize(row.labelFontSize, legacyFontSize),
            labelShowTimeframe: row.labelShowTimeframe !== false,
          });
        }
      }
    }

    if (mergedMap.size > 0) {
      return Array.from(mergedMap.values());
    }
  }

  return createDefaultMaPeriodList();
}

export function collectActiveMaTimeframesFromList(
  list: MovingAveragePeriodConfig[]
): string[] {
  const enabledTfs: string[] = [];
  for (const item of list) {
    if (item && item.enabled !== false && Array.isArray(item.timeframes)) {
      for (const tf of item.timeframes) {
        enabledTfs.push(tf);
      }
    }
  }
  return normalizeMaTfCodes(enabledTfs);
}

export function buildMaPeriodListPatch(
  nextList: MovingAveragePeriodConfig[]
): Partial<SmcMtfSettings> {
  const activeTfs = collectActiveMaTimeframesFromList(nextList);
  const allTfs = normalizeMaTfCodes(nextList.flatMap((item) => item.timeframes || []));
  const unionTfs = activeTfs.length > 0 ? activeTfs : allTfs;
  return {
    maPeriodList: nextList,
    maTimeframes: unionTfs,
    maTF1Enabled: unionTfs.length > 0,
    maTF1: unionTfs[0] || '15',
    maTF2Enabled: unionTfs.length > 1,
    maTF2: unionTfs[unionTfs.length - 1] || unionTfs[0] || '60',
  };
}

export function resolveMaConfigsForTf(
  settings: Partial<SmcMtfSettings> | null | undefined,
  tfCode: string
): MovingAveragePeriodConfig[] {
  const normTf = normalizeMaTfCodes([tfCode])[0] || tfCode;
  const list = resolveMaPeriodList(settings);
  return list.filter(
    (item) => item && normalizeMaTfCodes(item.timeframes).includes(normTf)
  );
}

export function extractMaSourceSeries(
  candles: Candle[],
  source: MovingAverageSource
): Float64Array {
  const n = candles.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    switch (source) {
      case 'open':
        out[i] = c.open;
        break;
      case 'high':
        out[i] = c.high;
        break;
      case 'low':
        out[i] = c.low;
        break;
      case 'hl2':
        out[i] = (c.high + c.low) * 0.5;
        break;
      case 'hlc3':
        out[i] = (c.high + c.low + c.close) / 3;
        break;
      case 'ohlc4':
        out[i] = (c.open + c.high + c.low + c.close) * 0.25;
        break;
      case 'close':
      default:
        out[i] = c.close;
        break;
    }
  }
  return out;
}

function extractMaVolumeSeries(candles: Candle[]): Float64Array {
  const n = candles.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const v = c.volume;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[i] = v;
    } else {
      out[i] = Math.max(1e-8, Math.abs(c.close - c.open) + (c.high - c.low) * 0.25);
    }
  }
  return out;
}

function computeSmaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  if (p === 1) {
    out.set(src);
    return out;
  }

  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += src[i];
    if (i < p) {
      out[i] = sum / (i + 1);
    } else {
      if ((i & 1023) === 0) {
        let exact = 0;
        for (let k = i - p + 1; k <= i; k++) exact += src[k];
        sum = exact;
      } else {
        sum -= src[i - p];
      }
      out[i] = sum / p;
    }
  }
  return out;
}

function computeEmaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  if (p === 1) {
    out.set(src);
    return out;
  }

  const k = 2 / (p + 1);
  let sum = 0;
  let ema = src[0];
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (i < p) {
      sum += v;
      ema = sum / (i + 1);
      out[i] = ema;
    } else {
      ema = v * k + ema * (1 - k);
      out[i] = ema;
    }
  }
  return out;
}

function computeRmaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  if (p === 1) {
    out.set(src);
    return out;
  }

  let sum = 0;
  let rma = src[0];
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (i < p) {
      sum += v;
      rma = sum / (i + 1);
      out[i] = rma;
    } else {
      rma = (rma * (p - 1) + v) / p;
      out[i] = rma;
    }
  }
  return out;
}

function computeWmaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  if (p === 1) {
    out.set(src);
    return out;
  }

  const denomFull = (p * (p + 1)) / 2;
  let plainSum = 0;
  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (i < p) {
      plainSum += v;
      weightedSum += v * (i + 1);
      const w = i + 1;
      out[i] = weightedSum / ((w * (w + 1)) / 2);
    } else {
      if ((i & 1023) === 0) {
        let ps = 0;
        let ws = 0;
        for (let k = 0; k < p; k++) {
          const val = src[i - p + 1 + k];
          ps += val;
          ws += val * (k + 1);
        }
        plainSum = ps;
        weightedSum = ws;
      } else {
        weightedSum = weightedSum - plainSum + p * v;
        plainSum = plainSum - src[i - p] + v;
      }
      out[i] = weightedSum / denomFull;
    }
  }
  return out;
}

function computeVwmaArray(src: Float64Array, vols: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));

  let pvSum = 0;
  let vSum = 0;
  for (let i = 0; i < n; i++) {
    const vol = vols[i];
    pvSum += src[i] * vol;
    vSum += vol;
    if (i >= p) {
      if ((i & 1023) === 0) {
        let pv = 0;
        let vs = 0;
        for (let k = i - p + 1; k <= i; k++) {
          pv += src[k] * vols[k];
          vs += vols[k];
        }
        pvSum = pv;
        vSum = vs;
      } else {
        const dropVol = vols[i - p];
        pvSum -= src[i - p] * dropVol;
        vSum -= dropVol;
      }
    }
    out[i] = vSum > 1e-12 ? pvSum / vSum : src[i];
  }
  return out;
}

function computeHmaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  if (n === 0) return new Float64Array(0);
  const p = Math.max(1, Math.round(period));
  if (p <= 2) return computeWmaArray(src, p);

  const half = Math.max(1, Math.floor(p / 2));
  const sqrtP = Math.max(1, Math.round(Math.sqrt(p)));
  const wHalf = computeWmaArray(src, half);
  const wFull = computeWmaArray(src, p);
  const diff = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    diff[i] = 2 * wHalf[i] - wFull[i];
  }
  return computeWmaArray(diff, sqrtP);
}

function computeDemaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const e1 = computeEmaArray(src, period);
  const e2 = computeEmaArray(e1, period);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = 2 * e1[i] - e2[i];
  }
  return out;
}

function computeTemaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const e1 = computeEmaArray(src, period);
  const e2 = computeEmaArray(e1, period);
  const e3 = computeEmaArray(e2, period);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = 3 * e1[i] - 3 * e2[i] + e3[i];
  }
  return out;
}

function computeKamaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  const fastSc = 2 / (2 + 1);
  const slowSc = 2 / (30 + 1);
  const scSpan = fastSc - slowSc;

  const diffs = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    diffs[i] = Math.abs(src[i] - src[i - 1]);
  }

  let volSum = 0;
  let kama = src[0];
  out[0] = kama;

  for (let i = 1; i < n; i++) {
    volSum += diffs[i];
    if (i > p) {
      volSum -= diffs[i - p];
    }
    const lookbackIdx = Math.max(0, i - p);
    const signal = Math.abs(src[i] - src[lookbackIdx]);
    const er = volSum > 1e-12 ? Math.min(1, signal / volSum) : 0;
    const sc = er * scSpan + slowSc;
    const alpha = sc * sc;
    kama = kama + alpha * (src[i] - kama);
    out[i] = kama;
  }
  return out;
}

function computeAlmaArray(
  src: Float64Array,
  period: number,
  offset = 0.85,
  sigma = 6
): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  if (p === 1) {
    out.set(src);
    return out;
  }

  const buildWeights = (win: number) => {
    const w = new Float64Array(win);
    const m = offset * (win - 1);
    const s = Math.max(1e-6, win / sigma);
    const denom = 2 * s * s;
    let norm = 0;
    for (let k = 0; k < win; k++) {
      const d = k - m;
      const weight = Math.exp(-(d * d) / denom);
      w[k] = weight;
      norm += weight;
    }
    return { w, norm: norm > 0 ? norm : 1 };
  };

  const fullWeights = buildWeights(p);
  for (let i = 0; i < n; i++) {
    if (i < p - 1) {
      const win = i + 1;
      const { w, norm } = buildWeights(win);
      let acc = 0;
      for (let k = 0; k < win; k++) {
        acc += src[k] * w[k];
      }
      out[i] = acc / norm;
    } else {
      const start = i - p + 1;
      const { w, norm } = fullWeights;
      let acc = 0;
      for (let k = 0; k < p; k++) {
        acc += src[start + k] * w[k];
      }
      out[i] = acc / norm;
    }
  }
  return out;
}

function computeLsmaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));
  if (p === 1) {
    out.set(src);
    return out;
  }

  // O(N) sliding sums for OLS linear regression endpoint at x = win - 1
  let sumY = 0;
  let sumXY = 0;

  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (i < p) {
      sumY += v;
      sumXY += i * v;
      const win = i + 1;
      if (win === 1) {
        out[i] = v;
      } else {
        const sumX = (win * (win - 1)) / 2;
        const sumX2 = ((win - 1) * win * (2 * win - 1)) / 6;
        const denom = win * sumX2 - sumX * sumX;
        if (Math.abs(denom) < 1e-12) {
          out[i] = sumY / win;
        } else {
          const slope = (win * sumXY - sumX * sumY) / denom;
          const intercept = (sumY - slope * sumX) / win;
          out[i] = intercept + slope * (win - 1);
        }
      }
    } else {
      if ((i & 1023) === 0) {
        let sy = 0;
        let sxy = 0;
        const base = i - p + 1;
        for (let k = 0; k < p; k++) {
          const val = src[base + k];
          sy += val;
          sxy += k * val;
        }
        sumY = sy;
        sumXY = sxy;
      } else {
        // Shift x index left by 1: newSumXY = oldSumXY - (oldSumY - dropped) + (p - 1) * v
        const dropped = src[i - p];
        sumXY = sumXY - (sumY - dropped) + (p - 1) * v;
        sumY = sumY - dropped + v;
      }
      const sumX = (p * (p - 1)) / 2;
      const sumX2 = ((p - 1) * p * (2 * p - 1)) / 6;
      const denom = p * sumX2 - sumX * sumX;
      if (Math.abs(denom) < 1e-12) {
        out[i] = sumY / p;
      } else {
        const slope = (p * sumXY - sumX * sumY) / denom;
        const intercept = (sumY - slope * sumX) / p;
        out[i] = intercept + slope * (p - 1);
      }
    }
  }
  return out;
}

function computeZlemaArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  if (n === 0) return new Float64Array(0);
  const p = Math.max(1, Math.round(period));
  const lag = Math.max(0, Math.floor((p - 1) / 2));
  const adjusted = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    adjusted[i] = i >= lag ? src[i] + (src[i] - src[i - lag]) : src[i];
  }
  return computeEmaArray(adjusted, p);
}

function computeT3Array(src: Float64Array, period: number, vFactor = 0.7): Float64Array {
  const n = src.length;
  if (n === 0) return new Float64Array(0);
  const e1 = computeEmaArray(src, period);
  const e2 = computeEmaArray(e1, period);
  const e3 = computeEmaArray(e2, period);
  const e4 = computeEmaArray(e3, period);
  const e5 = computeEmaArray(e4, period);
  const e6 = computeEmaArray(e5, period);

  const v = vFactor;
  const v2 = v * v;
  const v3 = v2 * v;
  const c1 = -v3;
  const c2 = 3 * v2 + 3 * v3;
  const c3 = -6 * v2 - 3 * v - 3 * v3;
  const c4 = 1 + 3 * v + v3 + 3 * v2;

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = c1 * e6[i] + c2 * e5[i] + c3 * e4[i] + c4 * e3[i];
  }
  return out;
}

function computeTrimaArray(src: Float64Array, period: number): Float64Array {
  const p = Math.max(1, Math.round(period));
  const p1 = Math.max(1, Math.ceil((p + 1) / 2));
  const p2 = Math.max(1, Math.floor((p + 1) / 2));
  const inner = computeSmaArray(src, p1);
  return computeSmaArray(inner, p2);
}

function computeMcGinleyArray(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const p = Math.max(1, Math.round(period));

  let md = src[0];
  out[0] = md;
  for (let i = 1; i < n; i++) {
    const price = src[i];
    if (!Number.isFinite(md) || Math.abs(md) < 1e-10) {
      md = price;
    } else {
      const ratio = Math.max(0.1, Math.min(10, price / md));
      const denom = Math.max(1, 0.6 * p * Math.pow(ratio, 4));
      md = md + (price - md) / denom;
    }
    out[i] = md;
  }
  return out;
}

export function computeMovingAverageValues(
  candles: Candle[],
  type: MovingAverageType,
  period: number,
  source: MovingAverageSource = 'close'
): Float64Array {
  const src = extractMaSourceSeries(candles, source);
  const p = normalizeMaPeriod(period, 20);

  switch (type) {
    case 'SMA':
      return computeSmaArray(src, p);
    case 'EMA':
      return computeEmaArray(src, p);
    case 'SMMA':
    case 'RMA':
      return computeRmaArray(src, p);
    case 'WMA':
    case 'LWMA':
      return computeWmaArray(src, p);
    case 'VWMA': {
      const vols = extractMaVolumeSeries(candles);
      return computeVwmaArray(src, vols, p);
    }
    case 'HMA':
      return computeHmaArray(src, p);
    case 'DEMA':
      return computeDemaArray(src, p);
    case 'TEMA':
      return computeTemaArray(src, p);
    case 'KAMA':
      return computeKamaArray(src, p);
    case 'ALMA':
      return computeAlmaArray(src, p);
    case 'LSMA':
      return computeLsmaArray(src, p);
    case 'ZLEMA':
      return computeZlemaArray(src, p);
    case 'T3':
      return computeT3Array(src, p);
    case 'TRIMA':
      return computeTrimaArray(src, p);
    case 'MCGINLEY':
      return computeMcGinleyArray(src, p);
    default:
      return computeEmaArray(src, p);
  }
}

export function calculateMovingAverageSeriesForTimeframe(
  tfCandles: Candle[],
  tfLabel: string,
  tfCode: string,
  tfSeconds: number,
  tfSlot: 1 | 2,
  configs: MovingAveragePeriodConfig[]
): SmcMovingAverageSeriesItem[] {
  if (!tfCandles || tfCandles.length < 2 || !configs || configs.length === 0) {
    return [];
  }

  const results: SmcMovingAverageSeriesItem[] = [];
  const sourceCache = new Map<MovingAverageSource, Float64Array>();
  let volumeCache: Float64Array | null = null;

  const getSrc = (source: MovingAverageSource): Float64Array => {
    let arr = sourceCache.get(source);
    if (!arr) {
      arr = extractMaSourceSeries(tfCandles, source);
      sourceCache.set(source, arr);
    }
    return arr;
  };

  const getVols = (): Float64Array => {
    if (!volumeCache) {
      volumeCache = extractMaVolumeSeries(tfCandles);
    }
    return volumeCache;
  };

  for (let idx = 0; idx < configs.length; idx++) {
    const cfg = configs[idx];
    if (!cfg || cfg.enabled === false) continue;

    const period = normalizeMaPeriod(cfg.period, 20);
    const source: MovingAverageSource = cfg.source || 'close';
    const type: MovingAverageType = cfg.type || 'EMA';
    const src = getSrc(source);

    let vals: Float64Array;
    switch (type) {
      case 'SMA':
        vals = computeSmaArray(src, period);
        break;
      case 'EMA':
        vals = computeEmaArray(src, period);
        break;
      case 'SMMA':
      case 'RMA':
        vals = computeRmaArray(src, period);
        break;
      case 'WMA':
      case 'LWMA':
        vals = computeWmaArray(src, period);
        break;
      case 'VWMA':
        vals = computeVwmaArray(src, getVols(), period);
        break;
      case 'HMA':
        vals = computeHmaArray(src, period);
        break;
      case 'DEMA':
        vals = computeDemaArray(src, period);
        break;
      case 'TEMA':
        vals = computeTemaArray(src, period);
        break;
      case 'KAMA':
        vals = computeKamaArray(src, period);
        break;
      case 'ALMA':
        vals = computeAlmaArray(src, period);
        break;
      case 'LSMA':
        vals = computeLsmaArray(src, period);
        break;
      case 'ZLEMA':
        vals = computeZlemaArray(src, period);
        break;
      case 'T3':
        vals = computeT3Array(src, period);
        break;
      case 'TRIMA':
        vals = computeTrimaArray(src, period);
        break;
      case 'MCGINLEY':
        vals = computeMcGinleyArray(src, period);
        break;
      default:
        vals = computeEmaArray(src, period);
        break;
    }

    const points: SmcMovingAveragePoint[] = [];
    for (let i = 0; i < tfCandles.length; i++) {
      const v = vals[i];
      if (Number.isFinite(v)) {
        points.push({ time: tfCandles[i].time, value: v });
      }
    }

    if (points.length < 2) continue;

    results.push({
      id: `ma_${tfCode}_${cfg.id || idx}_${type}_${period}`,
      configId: cfg.id || `cfg_${idx}`,
      timeframeStr: tfLabel,
      tfSlot,
      tfSeconds,
      type,
      period,
      source,
      color: cfg.color || MA_PALETTE_COLORS[idx % MA_PALETTE_COLORS.length],
      lineWidth: Math.max(0.6, Math.min(6, Number(cfg.lineWidth ?? 1.2))),
      lineStyle: cfg.lineStyle || 'SOLID',
      lineOpacity: normalizeMaLineOpacity(cfg.lineOpacity, 0.92),
      showLabel: cfg.showLabel !== false,
      labelFontSize: normalizeMaLabelFontSize(cfg.labelFontSize, 9),
      labelShowTimeframe: cfg.labelShowTimeframe !== false,
      points,
    });
  }

  return results;
}
