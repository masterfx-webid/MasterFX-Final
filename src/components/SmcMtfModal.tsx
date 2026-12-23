import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  MovingAveragePeriodConfig,
  MovingAverageSource,
  MovingAverageType,
  RallySmcMaConfig,
  SmcMtfSettings,
  DEFAULT_SMC_MTF_SETTINGS,
} from '../types';
import {
  ArrowLeft,
  RotateCcw,
  Check,
  TrendingUp,
  TrendingDown,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  MA_PALETTE_COLORS,
  MOVING_AVERAGE_SOURCES,
  MOVING_AVERAGE_TYPES,
  buildMaPeriodListPatch,
  createDefaultMaPeriodList,
  createNewMaPeriodListItem,
  normalizeMaLabelFontSize,
  normalizeMaLineOpacity,
  normalizeMaPeriod,
  normalizeMaTfCodes,
  resolveMaPeriodList,
} from '../services/movingAverageEngine';
import { resolveRallyMaList } from '../services/rallySmcEngine';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  ProfessionalSelect,
  SelectOption,
} from './ProfessionalSelect';
import {
  formatWibEquivalent,
  isNewYorkDstActive,
} from '../services/ictKillzonesEngine';
import { ColorPickerButton, InlineLinePreviewSvg } from './ColorPickerButton';
import { NumberStepper } from './settings/SettingsControls';
import { PATTERN_REGISTRY } from '../services/patternEngine';
import { CANDLE_PATTERN_REGISTRY } from '../services/candlePatternEngine';
import {
  ALL_CHART_TIMEFRAME_CODES,
  CHART_INDICATOR_TIMEFRAMES,
  ChartMtfIndicatorKey,
  DEFAULT_INDICATOR_TIMEFRAMES,
  INDICATOR_TF_STYLE_SCHEMA,
  buildIndicatorTfStyleUpdate,
  buildIndicatorTimeframeUpdate,
  clearIndicatorTfStyleOverrides,
  formatChartTfShortLabel,
  getChartTfHumanLabel,
  isChartMtfIndicatorActive,
  resolveIndicatorTfColor,
  resolveIndicatorTfFontSize,
  resolveIndicatorTimeframes,
  resolveIndicatorTimeframeSlots,
} from '../utils/chartTimeframeUtils';

export type TabType = 'ob' | 'liq' | 'fvg' | 'tl' | 'fib' | 'sr' | 'ocl' | 'daily_bias' | 'kramat' | 'vp' | 'obos' | 'butterfly' | 'candle_patterns' | 'bbma' | 'ma' | 'session' | 'rally_smc' | 'market_structure';

export interface SmcMtfModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: SmcMtfSettings;
  onUpdateSettings: (newSettings: SmcMtfSettings) => void;
  onResetSettings?: () => void;
  initialTab?: TabType;
}

const OB_END_METHOD_OPTIONS: SelectOption[] = [
  { label: 'Candle Close', value: 'Close' },
  { label: 'Wick Tembus', value: 'Wick' },
];

const SWING_LENGTH_OPTIONS: SelectOption[] = [
  { label: 'SHORT (10)', value: 'SHORT' },
  { label: 'MID (28)', value: 'MID' },
  { label: 'LONG (50)', value: 'LONG' },
  { label: 'CUSTOM', value: 'CUSTOM', badge: 'Kustom' },
];

const LIQUIDITY_CANDLE_OPTIONS: SelectOption[] = [
  { label: 'Close Candle', value: 'Close' },
  { label: 'Wick Tembus', value: 'Wick' },
];

const MITI_OPTIONS: SelectOption[] = [
  { label: 'Sembunyikan (Remove)', value: 'Remove' },
  { label: 'Tampilkan Histori (Show)', value: 'Show' },
];

const FVG_BREAK_OPTIONS: SelectOption[] = [
  { label: 'Touch (Sentuh Gap)', value: 'Touch' },
  { label: 'Wicks (Wick Tembus)', value: 'Wicks' },
  { label: 'Close (Candle Close)', value: 'Close' },
  { label: 'Average (50% Midline)', value: 'Average' },
];

const MIDLINE_STYLE_OPTIONS: SelectOption[] = [
  { label: 'Garis Lurus (Solid)', value: 'Solid' },
  { label: 'Garis Putus (Dashed)', value: 'Dashed' },
  { label: 'Garis Titik (Dotted)', value: 'Dotted' },
];

const LINE_STYLE_OPTIONS: SelectOption[] = [
  { label: 'Garis Lurus (Solid)', value: 'SOLID' },
  { label: 'Garis Putus (Dashed)', value: 'DASHED' },
  { label: 'Garis Titik (Dotted)', value: 'DOTTED' },
];

const KZ_LINE_STYLE_OPTIONS: SelectOption[] = [
  { label: 'Garis Lurus', value: 'Solid' },
  { label: 'Garis Titik', value: 'Dotted' },
  { label: 'Garis Putus', value: 'Dashed' },
];

const KZ_LABEL_ALIGN_OPTIONS: SelectOption[] = [
  { label: 'Kanan', value: 'Right' },
  { label: 'Kiri', value: 'Left' },
];

const KZ_EXTEND_PIVOTS_OPTIONS: SelectOption[] = [
  { label: 'Sampai Tersentuh', value: 'Until Mitigated' },
  { label: 'Lewati Titik Sentuh', value: 'Past Mitigation' },
];

const KZ_EXTEND_WHICH_OPTIONS: SelectOption[] = [
  { label: 'Sesi Terbaru', value: 'Most Recent' },
  { label: 'Semua Sesi', value: 'All' },
];

const KRAMAT_SOURCE_OPTIONS: SelectOption[] = [
  { label: 'HL2 (Mid)', value: 'hl2', badge: 'Default' },
  { label: 'Close', value: 'close' },
  { label: 'OHLC4', value: 'ohlc4' },
  { label: 'HLC3', value: 'hlc3' },
];

const OBOS_SOURCE_OPTIONS: SelectOption[] = [
  { label: 'Close', value: 'close', badge: 'Default' },
  { label: 'HL2 (Mid)', value: 'hl2' },
  { label: 'OHLC4', value: 'ohlc4' },
  { label: 'HLC3', value: 'hlc3' },
];

const OCL_BREAK_OPTIONS: SelectOption[] = [
  { label: 'Candle Close', value: 'Close', badge: 'MSNR' },
  { label: 'Wick Tembus', value: 'Wick' },
];

const OCL_TOUCH_FILTER_OPTIONS: SelectOption[] = [
  { label: 'Fresh + Used', value: 'FreshAndUsed', badge: 'Default' },
  { label: 'Fresh Only (Untouched)', value: 'FreshOnly' },
  { label: 'Semua (Termasuk Break)', value: 'All' },
];

const OCL_ZONE_MODE_OPTIONS: SelectOption[] = [
  { label: 'Zona Tipis + Garis OCL', value: 'ZoneAndLine', badge: 'Default' },
  { label: 'Garis OCL Saja', value: 'LineOnly' },
];

const SR_MODE_OPTIONS: SelectOption[] = [
  { label: 'Malaysian SNR Institusi (A/V)', value: 'msnr', badge: 'MSNR' },
  { label: 'Swing Pivot ATR (Klasik)', value: 'pivot' },
];

const SR_ZONE_MODE_OPTIONS: SelectOption[] = [
  { label: 'Wick-to-Body (Zona MSNR)', value: 'BodyToWick', badge: 'MSNR' },
  { label: 'Pita Seam Body + Garis', value: 'BodySeam' },
  { label: 'Garis Presisi Saja', value: 'LineOnly' },
];

const SR_TOUCH_FILTER_OPTIONS: SelectOption[] = [
  { label: 'Fresh + Tested', value: 'FreshAndTested', badge: 'Default' },
  { label: 'Fresh Only (Untouched)', value: 'FreshOnly' },
  { label: 'Semua (Termasuk Break)', value: 'All' },
];

const DAILY_BIAS_METHOD_OPTIONS: SelectOption[] = [
  { label: 'Hybrid (CRT + ICT + OCL)', value: 'HYBRID', badge: 'Default' },
  { label: 'CRT & AMD (Power of Three)', value: 'CRT_AMD', badge: 'ICT' },
  { label: 'ICT PDH / PDL Sweep', value: 'ICT_PDHL' },
  { label: 'MSNR Body & OCL', value: 'MSNR_OCL' },
  { label: 'Daily Open & 50% EQ', value: 'OPEN_EQ' },
];

const MA_TYPE_SELECT_OPTIONS: SelectOption[] = MOVING_AVERAGE_TYPES.map((item) => ({
  label: item.label,
  value: item.type,
  badge: item.badge,
  description: item.description,
}));

const MA_SOURCE_SELECT_OPTIONS: SelectOption[] = MOVING_AVERAGE_SOURCES.map((src) => ({
  label: src.label,
  value: src.value,
}));

interface IndicatorMetadata {
  title: string;
  badge: string;
  subtitle: string;
  isActive: (s: SmcMtfSettings) => boolean;
  toggleActive: (s: SmcMtfSettings) => SmcMtfSettings;
  resetToDefault: (s: SmcMtfSettings) => SmcMtfSettings;
}

const INDICATOR_META_MAP: Record<TabType, IndicatorMetadata> = {
  ob: {
    title: 'ORDER BLOCK',
    badge: 'ORDER BLOCK & BREAKER BLOCK',
    subtitle: 'Zona pantul harga dan suplai-permintaan',
    isActive: (s) => isChartMtfIndicatorActive(s, 'ob', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'ob', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'ob');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('ob', DEFAULT_INDICATOR_TIMEFRAMES.ob, s)
          : {};
      return {
        ...s,
        showOBs: next,
        showBBs: next ? s.showBBs : false,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      obTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.obTimeframes!],
      timeframe1Enabled: DEFAULT_SMC_MTF_SETTINGS.timeframe1Enabled,
      timeframe1: DEFAULT_SMC_MTF_SETTINGS.timeframe1,
      timeframe2Enabled: DEFAULT_SMC_MTF_SETTINGS.timeframe2Enabled,
      timeframe2: DEFAULT_SMC_MTF_SETTINGS.timeframe2,
      showOBs: DEFAULT_SMC_MTF_SETTINGS.showOBs,
      showBBs: DEFAULT_SMC_MTF_SETTINGS.showBBs,
      obEndMethod: DEFAULT_SMC_MTF_SETTINGS.obEndMethod,
      swingLengthOption: DEFAULT_SMC_MTF_SETTINGS.swingLengthOption,
      swingLength: DEFAULT_SMC_MTF_SETTINGS.swingLength,
      combineOBs: DEFAULT_SMC_MTF_SETTINGS.combineOBs,
      showOBBody: DEFAULT_SMC_MTF_SETTINGS.showOBBody,
      obBodyLineStyle: DEFAULT_SMC_MTF_SETTINGS.obBodyLineStyle,
      showTimeframeOB: DEFAULT_SMC_MTF_SETTINGS.showTimeframeOB,
      obBoxLengthOption: DEFAULT_SMC_MTF_SETTINGS.obBoxLengthOption,
      adjustableLength: DEFAULT_SMC_MTF_SETTINGS.adjustableLength,
      zoneCountBullish: DEFAULT_SMC_MTF_SETTINGS.zoneCountBullish,
      zoneCountBearish: DEFAULT_SMC_MTF_SETTINGS.zoneCountBearish,
      bullOrderBlockColor: DEFAULT_SMC_MTF_SETTINGS.bullOrderBlockColor,
      bearOrderBlockColor: DEFAULT_SMC_MTF_SETTINGS.bearOrderBlockColor,
      bullOrderBlockColorTF2: DEFAULT_SMC_MTF_SETTINGS.bullOrderBlockColorTF2,
      bearOrderBlockColorTF2: DEFAULT_SMC_MTF_SETTINGS.bearOrderBlockColorTF2,
      obFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.obFontSizeTF1,
      obFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.obFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'ob'),
    }),
  },
  liq: {
    title: 'LIKUIDITAS PASAR',
    badge: 'LIKUIDITAS',
    subtitle: 'Level sapuan likuiditas multi-timeframe',
    isActive: (s) => isChartMtfIndicatorActive(s, 'liq', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'liq', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'liq');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('liq', DEFAULT_INDICATOR_TIMEFRAMES.liq, s)
          : {};
      return {
        ...s,
        showLiquidity: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      liqTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.liqTimeframes!],
      currentTF: DEFAULT_SMC_MTF_SETTINGS.currentTF,
      htfTF: DEFAULT_SMC_MTF_SETTINGS.htfTF,
      secondTFEnabled: DEFAULT_SMC_MTF_SETTINGS.secondTFEnabled,
      secondHTF: DEFAULT_SMC_MTF_SETTINGS.secondHTF,
      showLiquidity: DEFAULT_SMC_MTF_SETTINGS.showLiquidity,
      _candleType: DEFAULT_SMC_MTF_SETTINGS._candleType,
      mitiOptions: DEFAULT_SMC_MTF_SETTINGS.mitiOptions,
      liquidityLengthOption: DEFAULT_SMC_MTF_SETTINGS.liquidityLengthOption,
      liquidityswingLength: DEFAULT_SMC_MTF_SETTINGS.liquidityswingLength,
      displayLimitBuy: DEFAULT_SMC_MTF_SETTINGS.displayLimitBuy,
      displayLimitSell: DEFAULT_SMC_MTF_SETTINGS.displayLimitSell,
      highLineColorHTF: DEFAULT_SMC_MTF_SETTINGS.highLineColorHTF,
      lowLineColorHTF: DEFAULT_SMC_MTF_SETTINGS.lowLineColorHTF,
      highLineColorTF2: DEFAULT_SMC_MTF_SETTINGS.highLineColorTF2,
      lowLineColorTF2: DEFAULT_SMC_MTF_SETTINGS.lowLineColorTF2,
      liquidityLineStyle: DEFAULT_SMC_MTF_SETTINGS.liquidityLineStyle,
      box_width: DEFAULT_SMC_MTF_SETTINGS.box_width,
      length_extend_liq: DEFAULT_SMC_MTF_SETTINGS.length_extend_liq,
      extentionMax: DEFAULT_SMC_MTF_SETTINGS.extentionMax,
      show_text: DEFAULT_SMC_MTF_SETTINGS.show_text,
      show_volume_liq: DEFAULT_SMC_MTF_SETTINGS.show_volume_liq,
      show_percent_liq: DEFAULT_SMC_MTF_SETTINGS.show_percent_liq,
      combineLiquidity: DEFAULT_SMC_MTF_SETTINGS.combineLiquidity,
      liqFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.liqFontSizeTF1,
      liqFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.liqFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'liq'),
    }),
  },
  fvg: {
    title: 'FAIR VALUE GAP',
    badge: 'KETIDAKSEIMBANGAN HARGA',
    subtitle: 'Area ketidakseimbangan harga pasar',
    isActive: (s) => isChartMtfIndicatorActive(s, 'fvg', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'fvg', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'fvg');
      const nextTfs = next && currentTfs.length === 0 ? DEFAULT_INDICATOR_TIMEFRAMES.fvg : currentTfs;
      return {
        ...s,
        ...(next
          ? {
              ...buildIndicatorTimeframeUpdate('fvg', nextTfs, s),
              show_fvg: true,
              show_fvg2: nextTfs.length > 1,
              enabled: true,
            }
          : {
              show_fvg: false,
              show_fvg2: false,
            }),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      fvgTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.fvgTimeframes!],
      show_fvg: DEFAULT_SMC_MTF_SETTINGS.show_fvg,
      i_tf: DEFAULT_SMC_MTF_SETTINGS.i_tf,
      show_fvg2: DEFAULT_SMC_MTF_SETTINGS.show_fvg2,
      second_fvg_tf: DEFAULT_SMC_MTF_SETTINGS.second_fvg_tf,
      mittigation_filt_fvg: DEFAULT_SMC_MTF_SETTINGS.mittigation_filt_fvg,
      show_mitigated_fvg: DEFAULT_SMC_MTF_SETTINGS.show_mitigated_fvg,
      remove_small: DEFAULT_SMC_MTF_SETTINGS.remove_small,
      mid_style: DEFAULT_SMC_MTF_SETTINGS.mid_style,
      max_bullish_fvg: DEFAULT_SMC_MTF_SETTINGS.max_bullish_fvg,
      max_bearish_fvg: DEFAULT_SMC_MTF_SETTINGS.max_bearish_fvg,
      i_mtfbullishfvgcolor: DEFAULT_SMC_MTF_SETTINGS.i_mtfbullishfvgcolor,
      i_mtfbearishfvgcolor: DEFAULT_SMC_MTF_SETTINGS.i_mtfbearishfvgcolor,
      i_mtfbullishfvgcolorTF2: DEFAULT_SMC_MTF_SETTINGS.i_mtfbullishfvgcolorTF2,
      i_mtfbearishfvgcolorTF2: DEFAULT_SMC_MTF_SETTINGS.i_mtfbearishfvgcolorTF2,
      fvg_color_fill: DEFAULT_SMC_MTF_SETTINGS.fvg_color_fill,
      fvg_shade_fill: DEFAULT_SMC_MTF_SETTINGS.fvg_shade_fill,
      length_extend: DEFAULT_SMC_MTF_SETTINGS.length_extend,
      fvg_extend: DEFAULT_SMC_MTF_SETTINGS.fvg_extend,
      fvg_extend_B: DEFAULT_SMC_MTF_SETTINGS.fvg_extend_B,
      max_width_fvg: DEFAULT_SMC_MTF_SETTINGS.max_width_fvg,
      i_midPointColor: DEFAULT_SMC_MTF_SETTINGS.i_midPointColor,
      i_midPointColorTF2: DEFAULT_SMC_MTF_SETTINGS.i_midPointColorTF2,
      fvg_show_text: DEFAULT_SMC_MTF_SETTINGS.fvg_show_text,
      fvg_show_volume: DEFAULT_SMC_MTF_SETTINGS.fvg_show_volume,
      fvg_show_percent: DEFAULT_SMC_MTF_SETTINGS.fvg_show_percent,
      combineFVG: DEFAULT_SMC_MTF_SETTINGS.combineFVG,
      fvgFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.fvgFontSizeTF1,
      fvgFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.fvgFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'fvg'),
    }),
  },
  tl: {
    title: 'GARIS TREN',
    badge: 'GARIS TREN',
    subtitle: 'Garis tren dan arah momentum harga',
    isActive: (s) => isChartMtfIndicatorActive(s, 'tl', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'tl', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'tl');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('tl', DEFAULT_INDICATOR_TIMEFRAMES.tl, s)
          : {};
      return {
        ...s,
        showTrendlines: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      tlTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.tlTimeframes!],
      showTrendlines: DEFAULT_SMC_MTF_SETTINGS.showTrendlines,
      tlTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.tlTF1Enabled,
      tlTF: DEFAULT_SMC_MTF_SETTINGS.tlTF,
      tlTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.tlTF2Enabled,
      tlTF2: DEFAULT_SMC_MTF_SETTINGS.tlTF2,
      percent_from_first_line: DEFAULT_SMC_MTF_SETTINGS.percent_from_first_line,
      lengthOptionTL: DEFAULT_SMC_MTF_SETTINGS.lengthOptionTL,
      lengthCustomTL: DEFAULT_SMC_MTF_SETTINGS.lengthCustomTL,
      maxBearishCountTL: DEFAULT_SMC_MTF_SETTINGS.maxBearishCountTL,
      maxBullishCountTL: DEFAULT_SMC_MTF_SETTINGS.maxBullishCountTL,
      dnCssTL: DEFAULT_SMC_MTF_SETTINGS.dnCssTL,
      upCssTL: DEFAULT_SMC_MTF_SETTINGS.upCssTL,
      dnCssTL2: DEFAULT_SMC_MTF_SETTINGS.dnCssTL2,
      upCssTL2: DEFAULT_SMC_MTF_SETTINGS.upCssTL2,
      showATL: DEFAULT_SMC_MTF_SETTINGS.showATL,
      useAngleFilterTL: DEFAULT_SMC_MTF_SETTINGS.useAngleFilterTL,
      anglATL: DEFAULT_SMC_MTF_SETTINGS.anglATL,
      anglBTL: DEFAULT_SMC_MTF_SETTINGS.anglBTL,
      LineStyle1TL: DEFAULT_SMC_MTF_SETTINGS.LineStyle1TL,
      LineStyle2TL: DEFAULT_SMC_MTF_SETTINGS.LineStyle2TL,
      lineThicknessTL: DEFAULT_SMC_MTF_SETTINGS.lineThicknessTL,
      combineTrendlines: DEFAULT_SMC_MTF_SETTINGS.combineTrendlines,
      tlFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.tlFontSizeTF1,
      tlFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.tlFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'tl'),
    }),
  },
  fib: {
    title: 'FIBONACCI',
    badge: 'FIBONACCI',
    subtitle: 'Level retracement diskon dan premium',
    isActive: (s) => isChartMtfIndicatorActive(s, 'fib', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'fib', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'fib');
      const nextTfs = next && currentTfs.length === 0 ? DEFAULT_INDICATOR_TIMEFRAMES.fib : currentTfs;
      return {
        ...s,
        ...(next
          ? {
              ...buildIndicatorTimeframeUpdate('fib', nextTfs, s),
              showFibInput: true,
              showFib2Input: nextTfs.length > 1,
              enabled: true,
            }
          : {
              showFibInput: false,
              showFib2Input: false,
            }),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      fibTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.fibTimeframes!],
      showFibInput: DEFAULT_SMC_MTF_SETTINGS.showFibInput,
      fibTFInput: DEFAULT_SMC_MTF_SETTINGS.fibTFInput,
      showFib2Input: DEFAULT_SMC_MTF_SETTINGS.showFib2Input,
      fibTF2Input: DEFAULT_SMC_MTF_SETTINGS.fibTF2Input,
      swingLenInput: DEFAULT_SMC_MTF_SETTINGS.swingLenInput,
      atrFilterInput: DEFAULT_SMC_MTF_SETTINGS.atrFilterInput,
      atrMultInput: DEFAULT_SMC_MTF_SETTINGS.atrMultInput,
      fibExtendInput: DEFAULT_SMC_MTF_SETTINGS.fibExtendInput,
      fibExtendMaxInput: DEFAULT_SMC_MTF_SETTINGS.fibExtendMaxInput,
      showFib0Input: DEFAULT_SMC_MTF_SETTINGS.showFib0Input,
      showFib50Input: DEFAULT_SMC_MTF_SETTINGS.showFib50Input,
      showFib618Input: DEFAULT_SMC_MTF_SETTINGS.showFib618Input,
      showFib705Input: DEFAULT_SMC_MTF_SETTINGS.showFib705Input,
      showFib786Input: DEFAULT_SMC_MTF_SETTINGS.showFib786Input,
      showFib100Input: DEFAULT_SMC_MTF_SETTINGS.showFib100Input,
      bullColorInput: DEFAULT_SMC_MTF_SETTINGS.bullColorInput,
      bearColorInput: DEFAULT_SMC_MTF_SETTINGS.bearColorInput,
      fibColorInput: DEFAULT_SMC_MTF_SETTINGS.fibColorInput,
      fibTF1Color: DEFAULT_SMC_MTF_SETTINGS.fibTF1Color,
      fibTF2Color: DEFAULT_SMC_MTF_SETTINGS.fibTF2Color,
      fibLineStyle: DEFAULT_SMC_MTF_SETTINGS.fibLineStyle,
      fibLineWidth: DEFAULT_SMC_MTF_SETTINGS.fibLineWidth,
      combineFibonacci: DEFAULT_SMC_MTF_SETTINGS.combineFibonacci,
      fibFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.fibFontSizeTF1,
      fibFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.fibFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'fib'),
    }),
  },
  candle_patterns: {
    title: 'CANDLE PATTERNS',
    badge: 'MULTI-TIMEFRAME SMC / ICT',
    subtitle: '10 Pola Candlestick Institusi Multi-Timeframe',
    isActive: (s) => isChartMtfIndicatorActive(s, 'candle_patterns', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'candle_patterns', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'candle_patterns');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('candle_patterns', DEFAULT_INDICATOR_TIMEFRAMES.candle_patterns, s)
          : {};
      return {
        ...s,
        ...tfPatch,
        showCandlePatterns: next,
        ...(next ? { enabled: true } : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      ...buildIndicatorTimeframeUpdate('candle_patterns', DEFAULT_INDICATOR_TIMEFRAMES.candle_patterns, s),
      showCandlePatterns: DEFAULT_SMC_MTF_SETTINGS.showCandlePatterns,
      candlePatternFilterMode: DEFAULT_SMC_MTF_SETTINGS.candlePatternFilterMode,
      candlePatternStrictMode: DEFAULT_SMC_MTF_SETTINGS.candlePatternStrictMode,
      candlePatternMaxVisible: DEFAULT_SMC_MTF_SETTINGS.candlePatternMaxVisible,
      candlePatternLookback: DEFAULT_SMC_MTF_SETTINGS.candlePatternLookback,
      candlePatternLabelMode: DEFAULT_SMC_MTF_SETTINGS.candlePatternLabelMode,
      candlePatternShowTimeframe: DEFAULT_SMC_MTF_SETTINGS.candlePatternShowTimeframe,
      candlePatternShowGrade: DEFAULT_SMC_MTF_SETTINGS.candlePatternShowGrade,
      candlePatternShowConfluence: DEFAULT_SMC_MTF_SETTINGS.candlePatternShowConfluence,
      candlePatternShowBoxes: DEFAULT_SMC_MTF_SETTINGS.candlePatternShowBoxes,
      candlePatternShowCeLine: DEFAULT_SMC_MTF_SETTINGS.candlePatternShowCeLine,
      candlePatternDisabledIds: [],
      candlePatternBullColor: DEFAULT_SMC_MTF_SETTINGS.candlePatternBullColor,
      candlePatternBearColor: DEFAULT_SMC_MTF_SETTINGS.candlePatternBearColor,
      candlePatternBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.candlePatternBullColorTF2,
      candlePatternBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.candlePatternBearColorTF2,
      candlePatternFontSize: DEFAULT_SMC_MTF_SETTINGS.candlePatternFontSize,
      candlePatternFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.candlePatternFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'candle_patterns'),
    }),
  },
  session: {
    title: 'SESI KILLZONE (ICT)',
    badge: 'ZONA WAKTU ICT INSTITUSIONAL',
    subtitle: 'Killzone Asia, London, NY AM & NY PM (EST/EDT New York Otomatis)',
    isActive: (s) => Boolean(s.showSessions),
    toggleActive: (s) => {
      const next = !s.showSessions;
      return {
        ...s,
        showSessions: next,
        ...(next ? { enabled: true } : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      showSessions: DEFAULT_SMC_MTF_SETTINGS.showSessions,
      kz_show_boxes: DEFAULT_SMC_MTF_SETTINGS.kz_show_boxes,
      kz_max_days: DEFAULT_SMC_MTF_SETTINGS.kz_max_days,
      kz_box_opacity: DEFAULT_SMC_MTF_SETTINGS.kz_box_opacity,
      kz1_enabled: DEFAULT_SMC_MTF_SETTINGS.kz1_enabled,
      kz1_color: DEFAULT_SMC_MTF_SETTINGS.kz1_color,
      kz1_txt: DEFAULT_SMC_MTF_SETTINGS.kz1_txt,
      kz1_session: DEFAULT_SMC_MTF_SETTINGS.kz1_session,
      kz2_enabled: DEFAULT_SMC_MTF_SETTINGS.kz2_enabled,
      kz2_color: DEFAULT_SMC_MTF_SETTINGS.kz2_color,
      kz2_txt: DEFAULT_SMC_MTF_SETTINGS.kz2_txt,
      kz2_session: DEFAULT_SMC_MTF_SETTINGS.kz2_session,
      kz3_enabled: DEFAULT_SMC_MTF_SETTINGS.kz3_enabled,
      kz3_color: DEFAULT_SMC_MTF_SETTINGS.kz3_color,
      kz3_txt: DEFAULT_SMC_MTF_SETTINGS.kz3_txt,
      kz3_session: DEFAULT_SMC_MTF_SETTINGS.kz3_session,
      kz4_enabled: DEFAULT_SMC_MTF_SETTINGS.kz4_enabled,
      kz4_color: DEFAULT_SMC_MTF_SETTINGS.kz4_color,
      kz4_txt: DEFAULT_SMC_MTF_SETTINGS.kz4_txt,
      kz4_session: DEFAULT_SMC_MTF_SETTINGS.kz4_session,
      kz_show_pivots: DEFAULT_SMC_MTF_SETTINGS.kz_show_pivots,
      kz_pivot_style: DEFAULT_SMC_MTF_SETTINGS.kz_pivot_style,
      kz_pivot_width: DEFAULT_SMC_MTF_SETTINGS.kz_pivot_width,
      kz_show_midpoints: DEFAULT_SMC_MTF_SETTINGS.kz_show_midpoints,
      kz_mid_style: DEFAULT_SMC_MTF_SETTINGS.kz_mid_style,
      kz_mid_width: DEFAULT_SMC_MTF_SETTINGS.kz_mid_width,
      kz_show_labels: DEFAULT_SMC_MTF_SETTINGS.kz_show_labels,
      kz_label_right: DEFAULT_SMC_MTF_SETTINGS.kz_label_right,
      kz_ext_pivots: DEFAULT_SMC_MTF_SETTINGS.kz_ext_pivots,
      kz_ext_which: DEFAULT_SMC_MTF_SETTINGS.kz_ext_which,
    }),
  },
  sr: {
    title: 'SUPPORT & RESISTANCE',
    badge: 'MSNR PROFESIONAL · MTF',
    subtitle: 'Malaysian SNR A/V Shape, OC Gap, Fresh/Tested & RBS/SBR Role Flip MTF',
    isActive: (s) => isChartMtfIndicatorActive(s, 'sr', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'sr', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'sr');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('sr', DEFAULT_INDICATOR_TIMEFRAMES.sr, s)
          : {};
      return {
        ...s,
        showSR: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      srTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.srTimeframes!],
      showSR: DEFAULT_SMC_MTF_SETTINGS.showSR,
      srTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.srTF1Enabled,
      srTF1: DEFAULT_SMC_MTF_SETTINGS.srTF1,
      srTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.srTF2Enabled,
      srTF2: DEFAULT_SMC_MTF_SETTINGS.srTF2,
      srMode: DEFAULT_SMC_MTF_SETTINGS.srMode,
      srZoneMode: DEFAULT_SMC_MTF_SETTINGS.srZoneMode,
      srTouchFilter: DEFAULT_SMC_MTF_SETTINGS.srTouchFilter,
      srShowFlipRbsSbr: DEFAULT_SMC_MTF_SETTINGS.srShowFlipRbsSbr,
      srMaxFlips: DEFAULT_SMC_MTF_SETTINGS.srMaxFlips,
      srDetectGap: DEFAULT_SMC_MTF_SETTINGS.srDetectGap,
      srShowFreshStatus: DEFAULT_SMC_MTF_SETTINGS.srShowFreshStatus,
      srLineStyle: DEFAULT_SMC_MTF_SETTINGS.srLineStyle,
      srLineWidth: DEFAULT_SMC_MTF_SETTINGS.srLineWidth,
      srMaxZones: DEFAULT_SMC_MTF_SETTINGS.srMaxZones,
      srPivotLength: DEFAULT_SMC_MTF_SETTINGS.srPivotLength,
      srOverlapAtrMul: DEFAULT_SMC_MTF_SETTINGS.srOverlapAtrMul,
      srUseVolFilter: DEFAULT_SMC_MTF_SETTINGS.srUseVolFilter,
      srUseMitigation: DEFAULT_SMC_MTF_SETTINGS.srUseMitigation,
      srShowPoiLabels: DEFAULT_SMC_MTF_SETTINGS.srShowPoiLabels,
      srShowText: DEFAULT_SMC_MTF_SETTINGS.srShowText,
      srUseAlphaDecay: DEFAULT_SMC_MTF_SETTINGS.srUseAlphaDecay,
      srSupportColorTF1: DEFAULT_SMC_MTF_SETTINGS.srSupportColorTF1,
      srResistanceColorTF1: DEFAULT_SMC_MTF_SETTINGS.srResistanceColorTF1,
      srSupportColorTF2: DEFAULT_SMC_MTF_SETTINGS.srSupportColorTF2,
      srResistanceColorTF2: DEFAULT_SMC_MTF_SETTINGS.srResistanceColorTF2,
      srPoiTextColor: DEFAULT_SMC_MTF_SETTINGS.srPoiTextColor,
      srFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.srFontSizeTF1,
      srFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.srFontSizeTF2,
      srCombineZones: DEFAULT_SMC_MTF_SETTINGS.srCombineZones,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'sr'),
    }),
  },
  kramat: {
    title: 'ARUS TREND',
    badge: 'ARUS TREND · MTF',
    subtitle: 'Aliran Fill Tren Bullish & Bearish MTF',
    isActive: (s) => isChartMtfIndicatorActive(s, 'kramat', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'kramat', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'kramat');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('kramat', DEFAULT_INDICATOR_TIMEFRAMES.kramat, s)
          : {};
      return {
        ...s,
        showKramat: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      kramatTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.kramatTimeframes!],
      showKramat: DEFAULT_SMC_MTF_SETTINGS.showKramat,
      kramatTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.kramatTF1Enabled,
      kramatTF1: DEFAULT_SMC_MTF_SETTINGS.kramatTF1,
      kramatTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.kramatTF2Enabled,
      kramatTF2: DEFAULT_SMC_MTF_SETTINGS.kramatTF2,
      kramatAtrPeriod: DEFAULT_SMC_MTF_SETTINGS.kramatAtrPeriod,
      kramatSource: DEFAULT_SMC_MTF_SETTINGS.kramatSource,
      kramatMultiplier: DEFAULT_SMC_MTF_SETTINGS.kramatMultiplier,
      kramatChangeAtr: DEFAULT_SMC_MTF_SETTINGS.kramatChangeAtr,
      kramatSyncCandleTheme: DEFAULT_SMC_MTF_SETTINGS.kramatSyncCandleTheme,
      kramatBullColorTF1: DEFAULT_SMC_MTF_SETTINGS.kramatBullColorTF1,
      kramatBearColorTF1: DEFAULT_SMC_MTF_SETTINGS.kramatBearColorTF1,
      kramatBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.kramatBullColorTF2,
      kramatBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.kramatBearColorTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'kramat'),
    }),
  },
  vp: {
    title: 'VOLUME TRANSAKSI',
    badge: 'VOLUME TRANSAKSI · MTF',
    subtitle: 'Distribusi Volume Beli/Jual & Point of Control (POC) MTF',
    isActive: (s) => isChartMtfIndicatorActive(s, 'vp', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'vp', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'vp');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('vp', DEFAULT_INDICATOR_TIMEFRAMES.vp, s)
          : {};
      return {
        ...s,
        showVolumeProfile: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      vpTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.vpTimeframes!],
      showVolumeProfile: DEFAULT_SMC_MTF_SETTINGS.showVolumeProfile,
      vpTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.vpTF1Enabled,
      vpTF1: DEFAULT_SMC_MTF_SETTINGS.vpTF1,
      vpTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.vpTF2Enabled,
      vpTF2: DEFAULT_SMC_MTF_SETTINGS.vpTF2,
      vpPivotLength: DEFAULT_SMC_MTF_SETTINGS.vpPivotLength,
      vpRowCount: DEFAULT_SMC_MTF_SETTINGS.vpRowCount,
      vpMaxBoxes: DEFAULT_SMC_MTF_SETTINGS.vpMaxBoxes,
      vpShowBoxBg: DEFAULT_SMC_MTF_SETTINGS.vpShowBoxBg,
      vpShowPoc: DEFAULT_SMC_MTF_SETTINGS.vpShowPoc,
      vpShowPocLabel: DEFAULT_SMC_MTF_SETTINGS.vpShowPocLabel,
      vpShowPercent: DEFAULT_SMC_MTF_SETTINGS.vpShowPercent,
      vpSyncCandleTheme: DEFAULT_SMC_MTF_SETTINGS.vpSyncCandleTheme,
      vpIncludeActiveWave: DEFAULT_SMC_MTF_SETTINGS.vpIncludeActiveWave,
      vpBuyColorTF1: DEFAULT_SMC_MTF_SETTINGS.vpBuyColorTF1,
      vpSellColorTF1: DEFAULT_SMC_MTF_SETTINGS.vpSellColorTF1,
      vpPocColorTF1: DEFAULT_SMC_MTF_SETTINGS.vpPocColorTF1,
      vpBoxColorTF1: DEFAULT_SMC_MTF_SETTINGS.vpBoxColorTF1,
      vpBuyColorTF2: DEFAULT_SMC_MTF_SETTINGS.vpBuyColorTF2,
      vpSellColorTF2: DEFAULT_SMC_MTF_SETTINGS.vpSellColorTF2,
      vpPocColorTF2: DEFAULT_SMC_MTF_SETTINGS.vpPocColorTF2,
      vpBoxColorTF2: DEFAULT_SMC_MTF_SETTINGS.vpBoxColorTF2,
      vpFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.vpFontSizeTF1,
      vpFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.vpFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'vp'),
    }),
  },
  obos: {
    title: 'OVERBOUGHT / OVERSOLD ENGINE',
    badge: 'OVERBOUGHT / OVERSOLD · MTF',
    subtitle: 'Deteksi Overbought / Oversold, Sinyal Ekstrem & Label Zona MTF',
    isActive: (s) => isChartMtfIndicatorActive(s, 'obos', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'obos', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'obos');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('obos', DEFAULT_INDICATOR_TIMEFRAMES.obos, s)
          : {};
      return {
        ...s,
        showObOs: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      obOsTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.obOsTimeframes!],
      showObOs: DEFAULT_SMC_MTF_SETTINGS.showObOs,
      obOsTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.obOsTF1Enabled,
      obOsTF1: DEFAULT_SMC_MTF_SETTINGS.obOsTF1,
      obOsTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.obOsTF2Enabled,
      obOsTF2: DEFAULT_SMC_MTF_SETTINGS.obOsTF2,
      obOsSmoothingLength: DEFAULT_SMC_MTF_SETTINGS.obOsSmoothingLength,
      obOsMultiplier: DEFAULT_SMC_MTF_SETTINGS.obOsMultiplier,
      obOsSource: DEFAULT_SMC_MTF_SETTINGS.obOsSource,
      obOsRepaint: DEFAULT_SMC_MTF_SETTINGS.obOsRepaint,
      obOsLineWidth: DEFAULT_SMC_MTF_SETTINGS.obOsLineWidth,
      obOsShowSignals: DEFAULT_SMC_MTF_SETTINGS.obOsShowSignals,
      obOsShowLabels: DEFAULT_SMC_MTF_SETTINGS.obOsShowLabels,
      obOsUpColorTF1: DEFAULT_SMC_MTF_SETTINGS.obOsUpColorTF1,
      obOsDnColorTF1: DEFAULT_SMC_MTF_SETTINGS.obOsDnColorTF1,
      obOsMidColorTF1: DEFAULT_SMC_MTF_SETTINGS.obOsMidColorTF1,
      obOsUpColorTF2: DEFAULT_SMC_MTF_SETTINGS.obOsUpColorTF2,
      obOsDnColorTF2: DEFAULT_SMC_MTF_SETTINGS.obOsDnColorTF2,
      obOsMidColorTF2: DEFAULT_SMC_MTF_SETTINGS.obOsMidColorTF2,
      obOsFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.obOsFontSizeTF1,
      obOsFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.obOsFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'obos'),
    }),
  },
  butterfly: {
    title: 'PATTERNS',
    badge: 'PATTERNS · MTF',
    subtitle: '38 Motif Pola Harmonik, Reversal & Continuation Duo Multi-Timeframe',
    isActive: (s) => isChartMtfIndicatorActive(s, 'butterfly', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'butterfly', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'butterfly');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('butterfly', DEFAULT_INDICATOR_TIMEFRAMES.butterfly, s)
          : {};
      return {
        ...s,
        showButterfly: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      butterflyTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.butterflyTimeframes!],
      showButterfly: DEFAULT_SMC_MTF_SETTINGS.showButterfly,
      butterflyTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.butterflyTF1Enabled,
      butterflyTF1: DEFAULT_SMC_MTF_SETTINGS.butterflyTF1,
      butterflyTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.butterflyTF2Enabled,
      butterflyTF2: DEFAULT_SMC_MTF_SETTINGS.butterflyTF2,
      butterflyPivotLength: DEFAULT_SMC_MTF_SETTINGS.butterflyPivotLength,
      patternMinSwingPct: DEFAULT_SMC_MTF_SETTINGS.patternMinSwingPct,
      butterflyTolerancePct: DEFAULT_SMC_MTF_SETTINGS.butterflyTolerancePct,
      butterflyShowFill: DEFAULT_SMC_MTF_SETTINGS.butterflyShowFill,
      butterflyShowRatios: DEFAULT_SMC_MTF_SETTINGS.butterflyShowRatios,
      butterflyShowArrow: DEFAULT_SMC_MTF_SETTINGS.butterflyShowArrow,
      butterflyShowForming: DEFAULT_SMC_MTF_SETTINGS.butterflyShowForming,
      butterflyShowPrz: DEFAULT_SMC_MTF_SETTINGS.butterflyShowPrz,
      butterflyShowInvalid: DEFAULT_SMC_MTF_SETTINGS.butterflyShowInvalid,
      butterflyShowTargets: DEFAULT_SMC_MTF_SETTINGS.butterflyShowTargets,
      patternMaxVisible: DEFAULT_SMC_MTF_SETTINGS.patternMaxVisible,
      patternShowLabels: DEFAULT_SMC_MTF_SETTINGS.patternShowLabels,
      patternEnableHarmonic: DEFAULT_SMC_MTF_SETTINGS.patternEnableHarmonic,
      patternEnableReversal: DEFAULT_SMC_MTF_SETTINGS.patternEnableReversal,
      patternEnableContinuation: DEFAULT_SMC_MTF_SETTINGS.patternEnableContinuation,
      patternDisabledIds: DEFAULT_SMC_MTF_SETTINGS.patternDisabledIds,
      patternRequireRsiDiv: DEFAULT_SMC_MTF_SETTINGS.patternRequireRsiDiv,
      patternRsiLength: DEFAULT_SMC_MTF_SETTINGS.patternRsiLength,
      patternRsiPivotLeft: DEFAULT_SMC_MTF_SETTINGS.patternRsiPivotLeft,
      patternRsiPivotRight: DEFAULT_SMC_MTF_SETTINGS.patternRsiPivotRight,
      patternRsiMinGap: DEFAULT_SMC_MTF_SETTINGS.patternRsiMinGap,
      patternRsiMaxGap: DEFAULT_SMC_MTF_SETTINGS.patternRsiMaxGap,
      patternRsiShowRsiLines: DEFAULT_SMC_MTF_SETTINGS.patternRsiShowRsiLines,
      patternRsiShowPriceLines: DEFAULT_SMC_MTF_SETTINGS.patternRsiShowPriceLines,
      patternRsiShowLabels: DEFAULT_SMC_MTF_SETTINGS.patternRsiShowLabels,
      patternRsiShowTable: DEFAULT_SMC_MTF_SETTINGS.patternRsiShowTable,
      butterflyBullColorTF1: DEFAULT_SMC_MTF_SETTINGS.butterflyBullColorTF1,
      butterflyBearColorTF1: DEFAULT_SMC_MTF_SETTINGS.butterflyBearColorTF1,
      butterflyBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.butterflyBullColorTF2,
      butterflyBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.butterflyBearColorTF2,
      patternChartBullColorTF1: DEFAULT_SMC_MTF_SETTINGS.patternChartBullColorTF1,
      patternChartBearColorTF1: DEFAULT_SMC_MTF_SETTINGS.patternChartBearColorTF1,
      patternChartBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.patternChartBullColorTF2,
      patternChartBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.patternChartBearColorTF2,
      butterflyFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.butterflyFontSizeTF1,
      butterflyFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.butterflyFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'butterfly'),
    }),
  },
  ocl: {
    title: 'OCL (OPEN CLOSE LEVEL)',
    badge: 'MSNR OCL · DUO MTF',
    subtitle: 'Open Close Level berbasis body candle (Fresh / Used) Multi-Timeframe',
    isActive: (s) => isChartMtfIndicatorActive(s, 'ocl', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'ocl', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'ocl');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('ocl', DEFAULT_INDICATOR_TIMEFRAMES.ocl, s)
          : {};
      return {
        ...s,
        showOcl: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      oclTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.oclTimeframes!],
      showOcl: DEFAULT_SMC_MTF_SETTINGS.showOcl,
      oclTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.oclTF1Enabled,
      oclTF1: DEFAULT_SMC_MTF_SETTINGS.oclTF1,
      oclTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.oclTF2Enabled,
      oclTF2: DEFAULT_SMC_MTF_SETTINGS.oclTF2,
      oclMinConsecutive: DEFAULT_SMC_MTF_SETTINGS.oclMinConsecutive,
      oclMinBodyAtr: DEFAULT_SMC_MTF_SETTINGS.oclMinBodyAtr,
      oclMaxZonesPerSide: DEFAULT_SMC_MTF_SETTINGS.oclMaxZonesPerSide,
      oclBreakMethod: DEFAULT_SMC_MTF_SETTINGS.oclBreakMethod,
      oclTouchFilter: DEFAULT_SMC_MTF_SETTINGS.oclTouchFilter,
      oclZoneMode: DEFAULT_SMC_MTF_SETTINGS.oclZoneMode,
      oclZoneAtrWidth: DEFAULT_SMC_MTF_SETTINGS.oclZoneAtrWidth,
      oclLineStyle: DEFAULT_SMC_MTF_SETTINGS.oclLineStyle,
      oclLineWidth: DEFAULT_SMC_MTF_SETTINGS.oclLineWidth,
      oclShowText: DEFAULT_SMC_MTF_SETTINGS.oclShowText,
      oclShowFreshStatus: DEFAULT_SMC_MTF_SETTINGS.oclShowFreshStatus,
      oclCombineZones: DEFAULT_SMC_MTF_SETTINGS.oclCombineZones,
      oclBullColorTF1: DEFAULT_SMC_MTF_SETTINGS.oclBullColorTF1,
      oclBearColorTF1: DEFAULT_SMC_MTF_SETTINGS.oclBearColorTF1,
      oclBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.oclBullColorTF2,
      oclBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.oclBearColorTF2,
      oclFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.oclFontSizeTF1,
      oclFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.oclFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'ocl'),
    }),
  },
  daily_bias: {
    title: 'DAILY BIAS',
    badge: 'DAILY BIAS · ICT & MSNR',
    subtitle: 'Bias arah harian otomatis (PDH/PDL Sweep, Daily Open, 50% EQ & OCL HTF)',
    isActive: (s) => isChartMtfIndicatorActive(s, 'daily_bias', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'daily_bias', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'daily_bias');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('daily_bias', DEFAULT_INDICATOR_TIMEFRAMES.daily_bias, s)
          : {};
      return {
        ...s,
        showDailyBias: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      dailyBiasTimeframes: [...DEFAULT_SMC_MTF_SETTINGS.dailyBiasTimeframes!],
      showDailyBias: DEFAULT_SMC_MTF_SETTINGS.showDailyBias,
      dailyBiasTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF1Enabled,
      dailyBiasTF1: DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF1,
      dailyBiasTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF2Enabled,
      dailyBiasTF2: DEFAULT_SMC_MTF_SETTINGS.dailyBiasTF2,
      dailyBiasMethod: DEFAULT_SMC_MTF_SETTINGS.dailyBiasMethod,
      dailyBiasHistoryDays: DEFAULT_SMC_MTF_SETTINGS.dailyBiasHistoryDays,
      dailyBiasShowPdhl: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowPdhl,
      dailyBiasShowOpen: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowOpen,
      dailyBiasShowMid: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowMid,
      dailyBiasShowOcl: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowOcl,
      dailyBiasShowCandleBox: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowCandleBox,
      dailyBiasShowDashboard: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowDashboard,
      dailyBiasShowLabels: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowLabels,
      dailyBiasShowAmdBoxes: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowAmdBoxes,
      dailyBiasShowAmdLabels: DEFAULT_SMC_MTF_SETTINGS.dailyBiasShowAmdLabels,
      dailyBiasAmdBoxOpacity: DEFAULT_SMC_MTF_SETTINGS.dailyBiasAmdBoxOpacity,
      dailyBiasAccColor: DEFAULT_SMC_MTF_SETTINGS.dailyBiasAccColor,
      dailyBiasManipColor: DEFAULT_SMC_MTF_SETTINGS.dailyBiasManipColor,
      dailyBiasLineStyle: DEFAULT_SMC_MTF_SETTINGS.dailyBiasLineStyle,
      dailyBiasLineWidth: DEFAULT_SMC_MTF_SETTINGS.dailyBiasLineWidth,
      dailyBiasBullColorTF1: DEFAULT_SMC_MTF_SETTINGS.dailyBiasBullColorTF1,
      dailyBiasBearColorTF1: DEFAULT_SMC_MTF_SETTINGS.dailyBiasBearColorTF1,
      dailyBiasNeutralColor: DEFAULT_SMC_MTF_SETTINGS.dailyBiasNeutralColor,
      dailyBiasBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.dailyBiasBullColorTF2,
      dailyBiasBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.dailyBiasBearColorTF2,
      dailyBiasFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.dailyBiasFontSizeTF1,
      dailyBiasFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.dailyBiasFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'daily_bias'),
    }),
  },
  bbma: {
    title: 'BBMA OMA ALLY',
    badge: 'BBMA OMA ALLY · MTF',
    subtitle: 'Bollinger Bands 20/2 + LWMA 5/10 High/Low + EMA 50 & Kode MTF (REM/REE/RRE)',
    isActive: (s) => isChartMtfIndicatorActive(s, 'bbma', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'bbma', { ignoreMasterEnabled: true });
      const currentTfs = resolveIndicatorTimeframes(s, 'bbma');
      const tfPatch =
        next && currentTfs.length === 0
          ? buildIndicatorTimeframeUpdate('bbma', DEFAULT_INDICATOR_TIMEFRAMES.bbma, s)
          : {};
      return {
        ...s,
        showBbma: next,
        ...(next
          ? {
              ...tfPatch,
              enabled: true,
            }
          : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      bbmaTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.bbmaTimeframes || ['15', '60'])],
      showBbma: DEFAULT_SMC_MTF_SETTINGS.showBbma,
      bbmaTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.bbmaTF1Enabled,
      bbmaTF1: DEFAULT_SMC_MTF_SETTINGS.bbmaTF1,
      bbmaTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.bbmaTF2Enabled,
      bbmaTF2: DEFAULT_SMC_MTF_SETTINGS.bbmaTF2,
      bbmaTF3Enabled: DEFAULT_SMC_MTF_SETTINGS.bbmaTF3Enabled,
      bbmaTF3: DEFAULT_SMC_MTF_SETTINGS.bbmaTF3,
      bbmaBbPeriod: DEFAULT_SMC_MTF_SETTINGS.bbmaBbPeriod,
      bbmaBbDeviation: DEFAULT_SMC_MTF_SETTINGS.bbmaBbDeviation,
      bbmaMaFastPeriod: DEFAULT_SMC_MTF_SETTINGS.bbmaMaFastPeriod,
      bbmaMaSlowPeriod: DEFAULT_SMC_MTF_SETTINGS.bbmaMaSlowPeriod,
      bbmaEmaTrendPeriod: DEFAULT_SMC_MTF_SETTINGS.bbmaEmaTrendPeriod,
      bbmaShowBands: DEFAULT_SMC_MTF_SETTINGS.bbmaShowBands,
      bbmaShowBbFill: DEFAULT_SMC_MTF_SETTINGS.bbmaShowBbFill,
      bbmaShowMaHigh: DEFAULT_SMC_MTF_SETTINGS.bbmaShowMaHigh,
      bbmaShowMaLow: DEFAULT_SMC_MTF_SETTINGS.bbmaShowMaLow,
      bbmaShowEma50: DEFAULT_SMC_MTF_SETTINGS.bbmaShowEma50,
      bbmaShowSignals: DEFAULT_SMC_MTF_SETTINGS.bbmaShowSignals,
      bbmaShowExtreme: DEFAULT_SMC_MTF_SETTINGS.bbmaShowExtreme,
      bbmaShowMhv: DEFAULT_SMC_MTF_SETTINGS.bbmaShowMhv,
      bbmaShowCsak: DEFAULT_SMC_MTF_SETTINGS.bbmaShowCsak,
      bbmaShowMomentum: DEFAULT_SMC_MTF_SETTINGS.bbmaShowMomentum,
      bbmaShowReentry: DEFAULT_SMC_MTF_SETTINGS.bbmaShowReentry,
      bbmaZeroLossOnly: DEFAULT_SMC_MTF_SETTINGS.bbmaZeroLossOnly,
      bbmaShowTpWajib: DEFAULT_SMC_MTF_SETTINGS.bbmaShowTpWajib,
      bbmaShowDashboard: DEFAULT_SMC_MTF_SETTINGS.bbmaShowDashboard,
      bbmaLineWidth: DEFAULT_SMC_MTF_SETTINGS.bbmaLineWidth,
      bbmaBbColorTF1: DEFAULT_SMC_MTF_SETTINGS.bbmaBbColorTF1,
      bbmaBbMidColorTF1: DEFAULT_SMC_MTF_SETTINGS.bbmaBbMidColorTF1,
      bbmaMa5HiColor: DEFAULT_SMC_MTF_SETTINGS.bbmaMa5HiColor,
      bbmaMa10HiColor: DEFAULT_SMC_MTF_SETTINGS.bbmaMa10HiColor,
      bbmaMa5LoColor: DEFAULT_SMC_MTF_SETTINGS.bbmaMa5LoColor,
      bbmaMa10LoColor: DEFAULT_SMC_MTF_SETTINGS.bbmaMa10LoColor,
      bbmaEma50Color: DEFAULT_SMC_MTF_SETTINGS.bbmaEma50Color,
      bbmaBbColorTF2: DEFAULT_SMC_MTF_SETTINGS.bbmaBbColorTF2,
      bbmaBullColorTF1: DEFAULT_SMC_MTF_SETTINGS.bbmaBullColorTF1,
      bbmaBearColorTF1: DEFAULT_SMC_MTF_SETTINGS.bbmaBearColorTF1,
      bbmaBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.bbmaBullColorTF2,
      bbmaBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.bbmaBearColorTF2,
      bbmaFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.bbmaFontSizeTF1,
      bbmaFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.bbmaFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'bbma'),
    }),
  },
  ma: {
    title: 'MOVING AVERAGE',
    badge: 'MOVING AVERAGE · MTF',
    subtitle: 'Semua Jenis MA (SMA, EMA, HMA, WMA, KAMA, TEMA, ALMA, dll) & MTF Per Periode',
    isActive: (s) => isChartMtfIndicatorActive(s, 'ma', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !isChartMtfIndicatorActive(s, 'ma', { ignoreMasterEnabled: true });
      if (!next) {
        return {
          ...s,
          showMovingAverages: false,
        };
      }
      let nextList = resolveMaPeriodList(s);
      if (nextList.length === 0) {
        nextList = createDefaultMaPeriodList();
      }
      const hasActiveWithTf = nextList.some(
        (item) => item.enabled !== false && (item.timeframes?.length ?? 0) > 0
      );
      if (!hasActiveWithTf) {
        nextList = nextList.map((item, idx) =>
          idx === 0
            ? {
                ...item,
                enabled: true,
                timeframes:
                  item.timeframes && item.timeframes.length > 0
                    ? item.timeframes
                    : [...DEFAULT_INDICATOR_TIMEFRAMES.ma],
              }
            : item
        );
      }
      return {
        ...s,
        enabled: true,
        showMovingAverages: true,
        ...buildMaPeriodListPatch(nextList),
      };
    },
    resetToDefault: (s) => {
      const defaults = createDefaultMaPeriodList();
      return {
        ...s,
        enabled: true,
        showMovingAverages: DEFAULT_SMC_MTF_SETTINGS.showMovingAverages,
        maPeriodList: defaults,
        maConfigsByTf: {},
        ...buildMaPeriodListPatch(defaults),
        maShowLabels: DEFAULT_SMC_MTF_SETTINGS.maShowLabels,
        maFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.maFontSizeTF1,
        maFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.maFontSizeTF2,
        indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'ma'),
      };
    },
  },
  rally_smc: {
    title: 'RALLY SMC PRO',
    badge: 'RALLY MODE · AUTO FIBO OTE · STOCH · DASHBOARD',
    subtitle: 'Target Liquidity (Max 4) + Clean OB (Split POI) + Auto Fibo OTE + EMA & Stochastic + Plan Dashboard',
    isActive: (s) => Boolean(s.showRallySmc),
    toggleActive: (s) => {
      const next = !s.showRallySmc;
      return {
        ...s,
        showRallySmc: next,
        ...(next ? { enabled: true } : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      showRallySmc: DEFAULT_SMC_MTF_SETTINGS.showRallySmc,
      rallyTargetTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.rallyTargetTimeframes || ['CHART'])],
      rallyObTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.rallyObTimeframes || ['CHART'])],
      rallyFiboTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.rallyFiboTimeframes || ['CHART'])],
      rallyEmaTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.rallyEmaTimeframes || ['CHART'])],
      rallyStochTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.rallyStochTimeframes || ['CHART'])],
      rallyShowTargets: DEFAULT_SMC_MTF_SETTINGS.rallyShowTargets,
      rallyTgtScalpLen: DEFAULT_SMC_MTF_SETTINGS.rallyTgtScalpLen,
      rallyTgtIntraLen: DEFAULT_SMC_MTF_SETTINGS.rallyTgtIntraLen,
      rallyTgtLblSize: DEFAULT_SMC_MTF_SETTINGS.rallyTgtLblSize,
      rallyShowFibo: DEFAULT_SMC_MTF_SETTINGS.rallyShowFibo,
      rallyFiboLen: DEFAULT_SMC_MTF_SETTINGS.rallyFiboLen,
      rallyShowRevBox: DEFAULT_SMC_MTF_SETTINGS.rallyShowRevBox,
      rallyFiboSize: DEFAULT_SMC_MTF_SETTINGS.rallyFiboSize,
      rallyFiboTagStyle: DEFAULT_SMC_MTF_SETTINGS.rallyFiboTagStyle,
      rallyShowOteTxt: DEFAULT_SMC_MTF_SETTINGS.rallyShowOteTxt,
      rallyOteTxtSize: DEFAULT_SMC_MTF_SETTINGS.rallyOteTxtSize,
      rallyFiboColorOte: DEFAULT_SMC_MTF_SETTINGS.rallyFiboColorOte,
      rallyFiboColorEq: DEFAULT_SMC_MTF_SETTINGS.rallyFiboColorEq,
      rallyFiboColorExt: DEFAULT_SMC_MTF_SETTINGS.rallyFiboColorExt,
      rallyShowHighProbOb: DEFAULT_SMC_MTF_SETTINGS.rallyShowHighProbOb,
      rallyObBuyColor: DEFAULT_SMC_MTF_SETTINGS.rallyObBuyColor,
      rallyObSellColor: DEFAULT_SMC_MTF_SETTINGS.rallyObSellColor,
      rallyEma1Len: DEFAULT_SMC_MTF_SETTINGS.rallyEma1Len,
      rallyEma2Len: DEFAULT_SMC_MTF_SETTINGS.rallyEma2Len,
      rallyEma1Color: DEFAULT_SMC_MTF_SETTINGS.rallyEma1Color,
      rallyEma2Color: DEFAULT_SMC_MTF_SETTINGS.rallyEma2Color,
      rallyMaList: DEFAULT_SMC_MTF_SETTINGS.rallyMaList
        ? DEFAULT_SMC_MTF_SETTINGS.rallyMaList.map((item) => ({ ...item }))
        : undefined,
      rallyShowBuySig: DEFAULT_SMC_MTF_SETTINGS.rallyShowBuySig,
      rallyShowSellSig: DEFAULT_SMC_MTF_SETTINGS.rallyShowSellSig,
      rallyFilterSigTrend: DEFAULT_SMC_MTF_SETTINGS.rallyFilterSigTrend,
      rallyMaxSigCount: DEFAULT_SMC_MTF_SETTINGS.rallyMaxSigCount,
      rallyStochKLen: DEFAULT_SMC_MTF_SETTINGS.rallyStochKLen,
      rallyStochDLen: DEFAULT_SMC_MTF_SETTINGS.rallyStochDLen,
      rallyStochSmooth: DEFAULT_SMC_MTF_SETTINGS.rallyStochSmooth,
      rallyStochOb: DEFAULT_SMC_MTF_SETTINGS.rallyStochOb,
      rallyStochOs: DEFAULT_SMC_MTF_SETTINGS.rallyStochOs,
      rallySigSize: DEFAULT_SMC_MTF_SETTINGS.rallySigSize,
      rallyShowDash: DEFAULT_SMC_MTF_SETTINGS.rallyShowDash,
      rallyDashSize: DEFAULT_SMC_MTF_SETTINGS.rallyDashSize,
    }),
  },
  market_structure: {
    title: 'MARKET STRUCTURE',
    badge: 'MTF · BOS / CHoCH / MSS · HH/HL/LH/LL',
    subtitle: 'Struktur pasar institusional multi-timeframe (non-repaint): BOS/CHoCH, Inducement (IDM), Strong/Weak Levels & EQH/EQL',
    isActive: (s) => isChartMtfIndicatorActive(s, 'market_structure', { ignoreMasterEnabled: true }),
    toggleActive: (s) => {
      const next = !s.showMarketStructure;
      return {
        ...s,
        showMarketStructure: next,
        ...(next ? { enabled: true } : {}),
      };
    },
    resetToDefault: (s) => ({
      ...s,
      enabled: true,
      showMarketStructure: DEFAULT_SMC_MTF_SETTINGS.showMarketStructure,
      marketStructureTimeframes: [...(DEFAULT_SMC_MTF_SETTINGS.marketStructureTimeframes || ['15', '60'])],
      msTF1Enabled: DEFAULT_SMC_MTF_SETTINGS.msTF1Enabled,
      msTF1: DEFAULT_SMC_MTF_SETTINGS.msTF1,
      msTF2Enabled: DEFAULT_SMC_MTF_SETTINGS.msTF2Enabled,
      msTF2: DEFAULT_SMC_MTF_SETTINGS.msTF2,
      msShowBreaks: DEFAULT_SMC_MTF_SETTINGS.msShowBreaks,
      msShowLabels: DEFAULT_SMC_MTF_SETTINGS.msShowLabels,
      msShowBosChoch: DEFAULT_SMC_MTF_SETTINGS.msShowBosChoch,
      msBreakLabelStyle: DEFAULT_SMC_MTF_SETTINGS.msBreakLabelStyle,
      msBreakMode: DEFAULT_SMC_MTF_SETTINGS.msBreakMode,
      msPivotLength: DEFAULT_SMC_MTF_SETTINGS.msPivotLength,
      msShowStrongWeak: DEFAULT_SMC_MTF_SETTINGS.msShowStrongWeak,
      msShowEqhEql: DEFAULT_SMC_MTF_SETTINGS.msShowEqhEql,
      msShowInducement: DEFAULT_SMC_MTF_SETTINGS.msShowInducement,
      msMaxInducements: DEFAULT_SMC_MTF_SETTINGS.msMaxInducements,
      msEqhEqlThresholdAtr: DEFAULT_SMC_MTF_SETTINGS.msEqhEqlThresholdAtr,
      msMaxBreaks: DEFAULT_SMC_MTF_SETTINGS.msMaxBreaks,
      msMaxLabels: DEFAULT_SMC_MTF_SETTINGS.msMaxLabels,
      msExtendBars: DEFAULT_SMC_MTF_SETTINGS.msExtendBars,
      msBullColor: DEFAULT_SMC_MTF_SETTINGS.msBullColor,
      msBearColor: DEFAULT_SMC_MTF_SETTINGS.msBearColor,
      msEqColor: DEFAULT_SMC_MTF_SETTINGS.msEqColor,
      msBullColorTF2: DEFAULT_SMC_MTF_SETTINGS.msBullColorTF2,
      msBearColorTF2: DEFAULT_SMC_MTF_SETTINGS.msBearColorTF2,
      msEqColorTF2: DEFAULT_SMC_MTF_SETTINGS.msEqColorTF2,
      msShowTrendBadge: DEFAULT_SMC_MTF_SETTINGS.msShowTrendBadge,
      msFontSize: DEFAULT_SMC_MTF_SETTINGS.msFontSize,
      msFontSizeTF1: DEFAULT_SMC_MTF_SETTINGS.msFontSizeTF1,
      msFontSizeTF2: DEFAULT_SMC_MTF_SETTINGS.msFontSizeTF2,
      indicatorTfStyles: clearIndicatorTfStyleOverrides(s, 'market_structure'),
    }),
  },
};

interface SessionTimeInputProps {
  value: string;
  onChange: (val: string) => void;
  defaultStart?: string;
  defaultEnd?: string;
  timezoneLabel?: string;
}

function SessionTimeInput({
  value,
  onChange,
  defaultStart = '20:00',
  defaultEnd = '00:00',
  timezoneLabel = 'NY EST/EDT',
}: SessionTimeInputProps) {
  const formatTimeChunk = (str: string | undefined, fallback: string): string => {
    if (!str) return fallback;
    const clean = str.trim();
    if (clean.includes(':') || clean.includes('.')) {
      const [hStr, mStr] = clean.split(/[:.]/);
      const h = parseInt(hStr, 10) || 0;
      const m = parseInt(mStr, 10) || 0;
      return `${String(h % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    }
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 3) {
      const h = parseInt(digits.slice(0, digits.length - 2), 10) || 0;
      const m = parseInt(digits.slice(-2), 10) || 0;
      return `${String(h % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    } else if (digits.length > 0) {
      const h = parseInt(digits, 10) || 0;
      return `${String(h % 24).padStart(2, '0')}:00`;
    }
    return fallback;
  };

  const parseParts = (v: string) => {
    const p = (v || '').split('-');
    return {
      start: formatTimeChunk(p[0], defaultStart),
      end: formatTimeChunk(p[1], defaultEnd),
    };
  };

  const initial = parseParts(value);
  const [startTime, setStartTime] = useState(initial.start);
  const [endTime, setEndTime] = useState(initial.end);

  useEffect(() => {
    const parsed = parseParts(value);
    setStartTime(parsed.start);
    setEndTime(parsed.end);
  }, [value, defaultStart, defaultEnd]);

  const commit = (s: string, e: string) => {
    const formattedStart = formatTimeChunk(s, defaultStart);
    const formattedEnd = formatTimeChunk(e, defaultEnd);
    setStartTime(formattedStart);
    setEndTime(formattedEnd);
    onChange(`${formattedStart}-${formattedEnd}`);
  };

  return (
    <div
      className="inline-flex items-center justify-center fintech-input rounded-lg px-2 py-0.5 gap-1 focus-within:border-[#ea580c] w-28 sm:w-32 transition-colors cursor-text"
      title={`Format jam ${timezoneLabel} (HH:mm - HH:mm)`}
    >
      <input
        type="text"
        inputMode="numeric"
        value={startTime}
        maxLength={5}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const val = e.target.value;
          if (val.includes('-')) {
            const [p1, p2] = val.split('-');
            commit(p1, p2);
            return;
          }
          setStartTime(val);
        }}
        onBlur={() => commit(startTime, endTime)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(startTime, endTime);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-[44px] text-center bg-transparent border-none text-xs font-mono font-bold text-[#131722] dark:text-[#e5e5e5] focus:outline-none p-0 selection:bg-[#ea580c]/20"
        placeholder={defaultStart}
      />
      <span className="text-[#737373] dark:text-[#8a8a8a] text-xs font-mono font-bold select-none">-</span>
      <input
        type="text"
        inputMode="numeric"
        value={endTime}
        maxLength={5}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const val = e.target.value;
          setEndTime(val);
        }}
        onBlur={() => commit(startTime, endTime)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(startTime, endTime);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-[44px] text-center bg-transparent border-none text-xs font-mono font-bold text-[#131722] dark:text-[#e5e5e5] focus:outline-none p-0 selection:bg-[#ea580c]/20"
        placeholder={defaultEnd}
      />
    </div>
  );
}

interface RallyModuleMtfSelectorProps {
  label?: string;
  value: string[] | undefined;
  onChange: (next: string[]) => void;
}

function normalizeRallySelectedTfs(value: string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value : ['CHART'];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const up = String(item || '').trim().toUpperCase();
    if (up === 'CHART' && !seen.has('CHART')) {
      seen.add('CHART');
      out.push('CHART');
    } else if (ALL_CHART_TIMEFRAME_CODES.includes(up) && !seen.has(up)) {
      seen.add(up);
      out.push(up);
    }
  }
  return out;
}

function RallyModuleMtfSelector({
  label = 'Multi-Timeframe',
  value,
  onChange,
}: RallyModuleMtfSelectorProps) {
  const selected = normalizeRallySelectedTfs(value);
  const hasChart = selected.includes('CHART');
  const tfOnlySelected = selected.filter((c) => c !== 'CHART');
  const isAllTfSelected = tfOnlySelected.length === ALL_CHART_TIMEFRAME_CODES.length;

  const summaryText =
    selected.length === 0
      ? '0 TF (Nonaktif)'
      : `${selected.length} TF aktif: ${selected
          .map((c) => (c === 'CHART' ? 'Chart' : formatChartTfShortLabel(c)))
          .join(', ')}`;

  const toggleCode = (code: string) => {
    const exists = selected.includes(code);
    if (exists) {
      onChange(selected.filter((item) => item !== code));
      return;
    }
    const nextTfs = ALL_CHART_TIMEFRAME_CODES.filter(
      (c) => tfOnlySelected.includes(c) || c === code
    );
    onChange(hasChart ? ['CHART', ...nextTfs] : nextTfs);
  };

  const toggleChart = () => {
    if (hasChart) {
      onChange(tfOnlySelected);
    } else {
      onChange(['CHART', ...tfOnlySelected]);
    }
  };

  const toggleAllTfs = () => {
    if (isAllTfSelected) {
      onChange(['CHART']);
    } else {
      onChange(hasChart ? ['CHART', ...ALL_CHART_TIMEFRAME_CODES] : [...ALL_CHART_TIMEFRAME_CODES]);
    }
  };

  return (
    <div className="rounded-xl fintech-subcard p-2.5 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] font-mono-num block truncate">
            {label}
          </span>
          <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num block truncate mt-0.5">
            {summaryText}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleChart}
            className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[10px] font-mono-num cursor-pointer whitespace-nowrap transition-all ${
              hasChart
                ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-bold'
            }`}
          >
            <span>Chart</span>
            {hasChart ? (
              <Check className="w-3 h-3 stroke-[1.2] shrink-0" />
            ) : (
              <span className="w-2 h-2 rounded-full border border-current opacity-25 shrink-0" />
            )}
          </button>
          <button
            type="button"
            onClick={toggleAllTfs}
            className={`h-7 px-2 rounded-lg border text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap transition-colors ${
              isAllTfSelected
                ? 'border-[#059669]/30 bg-[#059669]/10 text-[#059669] dark:text-[#34d399]'
                : 'fintech-pill-inactive text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]'
            }`}
          >
            {isAllTfSelected ? 'Semua (9)' : 'Semua'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {CHART_INDICATOR_TIMEFRAMES.map((tf) => {
          const isSelected = tfOnlySelected.includes(tf.value);
          return (
            <button
              key={tf.value}
              type="button"
              onClick={() => toggleCode(tf.value)}
              className={`h-8 px-2.5 rounded-xl border flex items-center justify-between gap-1 text-[10.5px] font-mono-num cursor-pointer transition-all ${
                isSelected
                  ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                  : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <span className="font-bold">{tf.label}</span>
              {isSelected ? (
                <Check className="w-3 h-3 stroke-[1.2] shrink-0" />
              ) : (
                <span className="w-2 h-2 rounded-full border border-current opacity-25 shrink-0" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ChartIndicatorTfColorDescriptor {
  colorKey: string;
  label: string;
  titlePrefix: string;
  modalTitlePrefix: string;
  showHexLabel?: boolean;
  disabled?: boolean;
  compact?: boolean;
}

interface ChartIndicatorTfColorRowDescriptor {
  labelPrefix: string;
  items: ChartIndicatorTfColorDescriptor[];
}

interface ChartIndicatorTfStyleDescriptor {
  colorSectionLabel?: string;
  fixedColorSectionLabel?: string;
  colors?: ChartIndicatorTfColorDescriptor[];
  colorRows?: ChartIndicatorTfColorRowDescriptor[];
  fontSizeLabel?: string;
}

interface ChartIndicatorMtfSectionProps {
  indicatorKey: ChartMtfIndicatorKey;
  title: string;
  subtitle?: string;
  settings: SmcMtfSettings;
  onUpdateMultiple: (partial: Partial<SmcMtfSettings>) => void;
  styleSpec: ChartIndicatorTfStyleDescriptor;
}

const INDICATOR_MTF_QUICK_PRESETS: ReadonlyArray<{ label: string; tfs: string[] }> = [
  { label: 'Scalp (M1+M5)', tfs: ['1', '5'] },
  { label: 'Scalp (M5+M15)', tfs: ['5', '15'] },
  { label: 'Intraday (M15+H1)', tfs: ['15', '60'] },
  { label: 'Swing (H1+H4)', tfs: ['60', '240'] },
];

interface QuickPresetOption {
  label: string;
  isActive: boolean;
  onClick: () => void;
}

function QuickPresetCard({
  title,
  subtitle,
  items,
}: {
  title: string;
  subtitle?: string;
  items: QuickPresetOption[];
}) {
  return (
    <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
      <div className="min-w-0">
        <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#131722] dark:text-[#e5e5e5]">
          {title}
        </h4>
        {subtitle && (
          <p className="text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className={`h-8 w-full min-w-0 px-2 md:px-2.5 rounded-xl border flex items-center justify-between gap-1 text-[10px] md:text-[10.5px] font-mono-num font-bold whitespace-nowrap cursor-pointer transition-all ${
              item.isActive
                ? BTN_ACTIVE_FINTECH
                : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
            }`}
          >
            <span className="truncate">{item.label}</span>
            <span className="w-3 h-3 flex items-center justify-center shrink-0">
              {item.isActive ? (
                <Check className="w-3 h-3 stroke-[1.2]" />
              ) : (
                <span className="w-2 h-2 rounded-full border border-current opacity-25" />
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ChartIndicatorMtfSection({
  indicatorKey,
  title,
  subtitle = 'Pilih 1, beberapa, atau semua 9 timeframe',
  settings,
  onUpdateMultiple,
  styleSpec,
}: ChartIndicatorMtfSectionProps) {
  const selectedTfs = resolveIndicatorTimeframes(settings, indicatorKey);
  const slotEntries = resolveIndicatorTimeframeSlots(settings, indicatorKey);
  const defaultTfs = DEFAULT_INDICATOR_TIMEFRAMES[indicatorKey];
  const isAllSelected = selectedTfs.length === ALL_CHART_TIMEFRAME_CODES.length;
  const isDefaultSelected =
    selectedTfs.length === defaultTfs.length &&
    defaultTfs.every((code) => selectedTfs.includes(code));
  const fontSchema = INDICATOR_TF_STYLE_SCHEMA[indicatorKey]?.fontSize;

  const applyTimeframes = (nextCodes: string[]) => {
    const patch = buildIndicatorTimeframeUpdate(indicatorKey, nextCodes, settings);
    if (indicatorKey === 'fvg' && selectedTfs.length === 0 && nextCodes.length > 0) {
      patch.show_fvg = true;
      patch.show_fvg2 = nextCodes.length > 1;
      patch.enabled = true;
    } else if (indicatorKey === 'fib' && selectedTfs.length === 0 && nextCodes.length > 0) {
      patch.showFibInput = true;
      patch.showFib2Input = nextCodes.length > 1;
      patch.enabled = true;
    }
    onUpdateMultiple(patch);
  };

  const toggleTimeframe = (code: string) => {
    const exists = selectedTfs.includes(code);
    const next = exists
      ? selectedTfs.filter((t) => t !== code)
      : [...selectedTfs, code];
    applyTimeframes(next);
  };

  return (
    <div className="space-y-4">
      <QuickPresetCard
        title="Pilihan Cepat Multi-Timeframe"
        subtitle="Atur cepat kombinasi timeframe sekaligus atau sesuaikan masing-masing timeframe di bawah."
        items={INDICATOR_MTF_QUICK_PRESETS.map((preset) => ({
          label: preset.label,
          isActive:
            selectedTfs.length === preset.tfs.length &&
            preset.tfs.every((code) => selectedTfs.includes(code)),
          onClick: () => applyTimeframes(preset.tfs),
        }))}
      />

      <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] font-mono-num truncate">
              {title}
            </h3>
            <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num block truncate mt-0.5">
              {selectedTfs.length > 0
                ? `${selectedTfs.length} TF aktif: ${selectedTfs.map(formatChartTfShortLabel).join(', ')}`
                : subtitle}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => applyTimeframes(defaultTfs)}
              className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[10px] font-mono-num cursor-pointer whitespace-nowrap transition-all ${
                isDefaultSelected
                  ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                  : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-bold'
              }`}
            >
              <span>Bawaan</span>
              {isDefaultSelected ? (
                <Check className="w-3 h-3 stroke-[1.2] shrink-0" />
              ) : (
                <span className="w-2 h-2 rounded-full border border-current opacity-25 shrink-0" />
              )}
            </button>
            <button
              type="button"
              id={`btn_chart_tf_all_${indicatorKey}`}
              onClick={() =>
                applyTimeframes(
                  isAllSelected ? defaultTfs : ALL_CHART_TIMEFRAME_CODES
                )
              }
              className={`h-7 px-2 rounded-lg border text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap transition-colors ${
                isAllSelected
                  ? 'border-[#059669]/30 bg-[#059669]/10 text-[#059669] dark:text-[#34d399]'
                  : 'fintech-pill-inactive text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]'
              }`}
            >
              {isAllSelected ? 'Semua (9)' : 'Semua'}
            </button>
          </div>
        </div>

      <div className="grid grid-cols-3 gap-1.5">
        {CHART_INDICATOR_TIMEFRAMES.map((tf) => {
          const isSelected = selectedTfs.includes(tf.value);
          return (
            <button
              key={tf.value}
              type="button"
              id={`btn_chart_tf_matrix_${indicatorKey}_${tf.value}`}
              onClick={() => toggleTimeframe(tf.value)}
              className={`h-8 px-2.5 rounded-xl border flex items-center justify-between gap-1 text-[10.5px] font-mono-num cursor-pointer transition-all ${
                isSelected
                  ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                  : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <span className="font-bold">{tf.label}</span>
              {isSelected ? (
                <Check className="w-3 h-3 stroke-[1.2] shrink-0" />
              ) : (
                <span className="w-2 h-2 rounded-full border border-current opacity-25 shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {slotEntries.length > 0 && (
        <div
          className={`grid gap-3 pt-1 ${
            slotEntries.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
          }`}
        >
          {slotEntries.map(({ tfStr, slot }, idx) => {
            const tfLabel = formatChartTfShortLabel(tfStr);
            const tfHuman = getChartTfHumanLabel(tfStr);
            const isOddTail =
              slotEntries.length > 1 &&
              slotEntries.length % 2 === 1 &&
              idx === slotEntries.length - 1;

            const rows: ChartIndicatorTfColorRowDescriptor[] = styleSpec.colorRows
              ? styleSpec.colorRows
              : styleSpec.colors && styleSpec.colors.length > 0
              ? [
                  {
                    labelPrefix: styleSpec.colorSectionLabel || 'Warna',
                    items: styleSpec.colors,
                  },
                ]
              : [];

            return (
              <div
                key={tfStr}
                className={`fintech-subcard p-3 rounded-lg space-y-2 ${
                  isOddTail ? 'sm:col-span-2' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[11px] text-[#131722] dark:text-[#e5e5e5]">
                    Gaya TF {tfLabel}
                  </span>
                  <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num truncate">
                    {tfHuman}
                  </span>
                </div>

                {rows.map((row) => (
                  <div
                    key={row.labelPrefix}
                    className="flex items-center justify-between pt-1.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] gap-2"
                  >
                    <span className="text-[10px] font-medium text-[#737373] dark:text-[#8a8a8a]">
                      {styleSpec.fixedColorSectionLabel || `${row.labelPrefix} ${tfLabel}`}
                    </span>
                    <div
                      className={`flex items-center ${
                        row.items.some((c) => c.compact) ? 'gap-1.5' : 'gap-2'
                      }`}
                    >
                      {row.items.map((c) => {
                        const colVal = resolveIndicatorTfColor(
                          settings,
                          indicatorKey,
                          tfStr,
                          c.colorKey,
                          slot
                        );
                        return (
                          <div
                            key={c.colorKey}
                            className={`flex items-center ${c.compact ? 'gap-0.5' : 'gap-1'}`}
                            title={`${c.titlePrefix} ${tfLabel}`}
                          >
                            <span className="text-[9px] text-[#737373] dark:text-[#8a8a8a] font-mono-num font-bold">
                              {c.showHexLabel ? colVal.toUpperCase() : c.label}
                            </span>
                            <ColorPickerButton
                              value={colVal}
                              onChange={(val) =>
                                onUpdateMultiple(
                                  buildIndicatorTfStyleUpdate(settings, indicatorKey, tfStr, {
                                    colorKey: c.colorKey,
                                    colorValue: val,
                                  })
                                )
                              }
                              disabled={Boolean(c.disabled)}
                              modalTitle={`${c.modalTitlePrefix} ${tfLabel}`}
                              className={`${
                                c.compact ? 'w-4 h-4' : 'w-5 h-5'
                              } border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md disabled:opacity-40`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {fontSchema && styleSpec.fontSizeLabel && (
                  <div className="flex items-center justify-between pt-1.5 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="text-[10px] font-medium text-[#737373] dark:text-[#8a8a8a]">
                      {styleSpec.fontSizeLabel} {tfLabel}
                    </span>
                    <NumberStepper
                      min={fontSchema.min}
                      max={fontSchema.max}
                      step={1}
                      value={resolveIndicatorTfFontSize(settings, indicatorKey, tfStr, slot)}
                      onChange={(val) =>
                        onUpdateMultiple(
                          buildIndicatorTfStyleUpdate(settings, indicatorKey, tfStr, {
                            fontSize: val,
                          })
                        )
                      }
                      unit="px"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}

export const SmcMtfModal: React.FC<SmcMtfModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  initialTab = 'ob' as TabType,
}) => {
  const [isResetting, setIsResetting] = useState(false);
  const [editingMaId, setEditingMaId] = useState<string | null>(null);

  const activeIndicator: TabType = initialTab in INDICATOR_META_MAP ? (initialTab as TabType) : 'ob';

  useEffect(() => {
    if (!isOpen || activeIndicator !== 'ma') {
      setEditingMaId(null);
    }
  }, [isOpen, activeIndicator]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeIndicator === 'ma' && editingMaId) {
          setEditingMaId(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, activeIndicator, editingMaId]);

  if (!isOpen) return null;

  const currentMeta = INDICATOR_META_MAP[activeIndicator] || INDICATOR_META_MAP.ob;
  const isCurrentActive = currentMeta.isActive(settings);

  const updateSetting = <K extends keyof SmcMtfSettings>(key: K, value: SmcMtfSettings[K]) => {
    onUpdateSettings({
      ...settings,
      [key]: value,
    });
  };

  const updateMultipleSettings = (partial: Partial<SmcMtfSettings>) => {
    onUpdateSettings({
      ...settings,
      ...partial,
    });
  };

  const handleToggleIndicator = () => {
    const updated = currentMeta.toggleActive(settings);
    onUpdateSettings(updated);
  };

  const handleResetCurrentIndicator = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResetting(true);
    setTimeout(() => setIsResetting(false), 450);

    const reset = currentMeta.resetToDefault(settings);
    onUpdateSettings(reset);
  };

  return (
    <motion.div
      id="smc_mtf_modal_wrapper"
      initial={{ x: '100%', opacity: 0.95 }}
      animate={{ x: '0%', opacity: 1 }}
      exit={{ x: '100%', opacity: 0.95 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[105] bg-[#ffffff] dark:bg-[#131722] flex flex-col w-full h-full overflow-hidden select-none will-change-transform font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Background Ledger Lines Texture */}

      {/* Floating Split-Capsule Full-Screen Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none flex items-center justify-between gap-2">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="w-[38px] h-[38px] shrink-0 fintech-pill-inactive rounded-full active:scale-95 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer"
              title="Kembali"
              aria-label="Kembali"
            >
              <ArrowLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>

            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {currentMeta.badge}
              </span>
              <h2 className="text-[12.5px] sm:text-sm font-black font-sans tracking-tight uppercase truncate text-[#131722] dark:text-[#e5e5e5] leading-tight">
                {currentMeta.title.replace(/^PENGATURAN\s+/i, '')}
              </h2>
            </div>
          </div>

          {/* Right Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
            {/* Indicator Specific Toggle */}
            <button
              type="button"
              onClick={handleToggleIndicator}
              title={isCurrentActive ? 'Nonaktifkan indikator ini' : 'Aktifkan indikator ini'}
              className={`h-[38px] flex items-center gap-1 px-3 rounded-full text-[10px] sm:text-[10.5px] font-bold uppercase font-mono-num border transition-all cursor-pointer active:scale-95 ${
                isCurrentActive
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              {isCurrentActive && <Check className="w-3 h-3 stroke-[1]" />}
              <span>{isCurrentActive ? 'AKTIF' : 'NONAKTIF'}</span>
            </button>

            {/* Reset Button for Current Indicator */}
            <button
              type="button"
              id="reset_indicator_header_btn"
              onClick={handleResetCurrentIndicator}
              title={`Reset pengaturan ${currentMeta.badge} ke default`}
              className="w-[38px] h-[38px] rounded-full flex items-center justify-center fintech-pill-inactive hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-all cursor-pointer active:scale-95"
            >
              <RotateCcw className={`w-3.5 h-3.5 transition-transform duration-500 ease-out ${isResetting ? 'rotate-[-360deg]' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Full-Screen Body: Only renders the specific indicator's settings */}
      <div
        id="smc_mtf_modal_container"
        className="flex-1 overflow-y-auto overscroll-contain relative z-10 bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] pt-[calc(62px+max(10px,env(safe-area-inset-top,10px)))] pb-[88px]"
      >
        <div className="max-w-4xl mx-auto w-full p-4 space-y-4 text-xs">
          {/* 1. ORDER BLOCK & BREAKER BLOCK */}
          {activeIndicator === 'ob' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="ob"
                title="Multi-Timeframe Order Blocks (OB & BB)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna OB',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Bullish OB',
                      modalTitlePrefix: 'WARNA BULLISH OB',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Bearish OB',
                      modalTitlePrefix: 'WARNA BEARISH OB',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              {/* OB & BB Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Deteksi & Logika
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Order Blocks (OB)</span>
                    <input
                      type="checkbox"
                      checked={settings.showOBs}
                      onChange={(e) => updateSetting('showOBs', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Breaker Blocks (BB)</span>
                    <input
                      type="checkbox"
                      checked={settings.showBBs}
                      onChange={(e) => updateSetting('showBBs', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Metode Akhir Breaker (BB)</span>
                    <ProfessionalSelect
                      title="METODE AKHIR BREAKER (BB)"
                      subtitle="Validasi penembusan zona Breaker Block"
                      value={settings.obEndMethod}
                      options={OB_END_METHOD_OPTIONS}
                      onChange={(val) => updateSetting('obEndMethod', val as 'Wick' | 'Close')}
                      iconType="settings"
                      className="w-40 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Swing Length (Lookback)</span>
                    <ProfessionalSelect
                      title="SWING LENGTH (LOOKBACK)"
                      subtitle="Periode lookback untuk deteksi swing high/low OB"
                      value={settings.swingLengthOption}
                      options={SWING_LENGTH_OPTIONS}
                      onChange={(val) => updateSetting('swingLengthOption', val as any)}
                      iconType="settings"
                      className="w-40 shrink-0"
                      searchable={false}
                    />
                  </div>

                  {settings.swingLengthOption === 'CUSTOM' && (
                    <div className="flex items-center justify-between pl-4">
                      <span>Custom Length</span>
                      <NumberStepper
                        min={3}
                        max={100}
                        value={settings.swingLength}
                        onChange={(val) => updateSetting('swingLength', val)}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span>Gabungkan OB Tumpang Tindih</span>
                    <input
                      type="checkbox"
                      checked={settings.combineOBs}
                      onChange={(e) => updateSetting('combineOBs', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Tampilan & Batas Area
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Garis Body Candle OB</span>
                    <input
                      type="checkbox"
                      checked={settings.showOBBody}
                      onChange={(e) => updateSetting('showOBBody', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Gaya Garis Body OB</span>
                    <ProfessionalSelect
                      title="GAYA GARIS BODY CANDLE OB"
                      subtitle="Bentuk garis batas open/close candle Order Block"
                      value={settings.obBodyLineStyle || 'DOTTED'}
                      options={LINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('obBodyLineStyle', val as any)}
                      disabled={!settings.showOBBody}
                      iconType="settings"
                      className="w-48 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Maksimal Bullish OB</span>
                    <NumberStepper
                      min={1}
                      max={10}
                      value={settings.zoneCountBullish}
                      onChange={(val) => updateSetting('zoneCountBullish', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Maksimal Bearish OB</span>
                    <NumberStepper
                      min={1}
                      max={10}
                      value={settings.zoneCountBearish}
                      onChange={(val) => updateSetting('zoneCountBearish', val)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. LIQUIDITY LEVELS */}
          {activeIndicator === 'liq' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="liq"
                title="Multi-Timeframe Level Likuiditas (Buy & Sell Side)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Likuiditas',
                  colors: [
                    {
                      colorKey: 'buy',
                      label: 'Buy',
                      titlePrefix: 'Buy Side',
                      modalTitlePrefix: 'WARNA BUY SIDE',
                    },
                    {
                      colorKey: 'sell',
                      label: 'Sell',
                      titlePrefix: 'Sell Side',
                      modalTitlePrefix: 'WARNA SELL SIDE',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Filter & Mitigasi
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Likuiditas</span>
                    <input
                      type="checkbox"
                      checked={settings.showLiquidity}
                      onChange={(e) => updateSetting('showLiquidity', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Metode Mitigasi</span>
                    <ProfessionalSelect
                      title="METODE MITIGASI LIKUIDITAS"
                      subtitle="Kriteria harga dianggap menyapu level likuiditas"
                      value={settings._candleType}
                      options={LIQUIDITY_CANDLE_OPTIONS}
                      onChange={(val) => updateSetting('_candleType', val as 'Close' | 'Wick')}
                      iconType="settings"
                      className="w-40 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Opsi Level Termitigasi</span>
                    <ProfessionalSelect
                      title="OPSI LEVEL TERMITIGASI"
                      subtitle="Tampilkan atau sembunyikan level yang telah tersapu"
                      value={settings.mitiOptions}
                      options={MITI_OPTIONS}
                      onChange={(val) => updateSetting('mitiOptions', val as 'Remove' | 'Show')}
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Liquidity Length</span>
                    <ProfessionalSelect
                      title="LIQUIDITY LENGTH (LOOKBACK)"
                      subtitle="Sensitivitas deteksi level likuiditas high/low"
                      value={settings.liquidityLengthOption}
                      options={SWING_LENGTH_OPTIONS}
                      onChange={(val) => updateSetting('liquidityLengthOption', val as any)}
                      iconType="settings"
                      className="w-40 shrink-0"
                      searchable={false}
                    />
                  </div>

                  {settings.liquidityLengthOption === 'CUSTOM' && (
                    <div className="flex items-center justify-between pl-4 border-l-2 border-[#ea580c]/35">
                      <div>
                        <span className="block font-medium">Custom Length</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Periode lookback bar kustom</span>
                      </div>
                      <NumberStepper
                        min={3}
                        max={100}
                        value={settings.liquidityswingLength}
                        onChange={(val) => updateSetting('liquidityswingLength', val)}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span>Gabungkan Likuiditas Tumpang Tindih</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.combineLiquidity)}
                      onChange={(e) => updateSetting('combineLiquidity', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Batas & Warna Level
                  </h4>

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Maksimal Buy Liquidity (Bullish)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Batas level likuiditas sisi beli</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={20}
                      value={settings.displayLimitBuy}
                      onChange={(val) => updateSetting('displayLimitBuy', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Maksimal Sell Liquidity (Bearish)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Batas level likuiditas sisi jual</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={20}
                      value={settings.displayLimitSell}
                      onChange={(val) => updateSetting('displayLimitSell', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span>Gaya Garis Likuiditas</span>
                    <ProfessionalSelect
                      title="GAYA GARIS LEVEL LIKUIDITAS"
                      subtitle="Bentuk garis horizontal level BSL / SSL"
                      value={settings.liquidityLineStyle || 'SOLID'}
                      options={LINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('liquidityLineStyle', val as any)}
                      iconType="settings"
                      className="w-48 shrink-0"
                      searchable={false}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. FAIR VALUE GAPS (FVG) */}
          {activeIndicator === 'fvg' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="fvg"
                title="Multi-Timeframe Fair Value Gaps (FVG)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna FVG',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Bullish FVG',
                      modalTitlePrefix: 'WARNA BULLISH FVG',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Bearish FVG',
                      modalTitlePrefix: 'WARNA BEARISH FVG',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Metode Break & Filter
                  </h4>

                  <div className="flex items-center justify-between gap-2">
                    <span>Metode Break FVG</span>
                    <ProfessionalSelect
                      title="METODE BREAK FVG"
                      subtitle="Logika penutupan atau penembusan area gap"
                      value={settings.mittigation_filt_fvg}
                      options={FVG_BREAK_OPTIONS}
                      onChange={(val) =>
                        updateSetting(
                          'mittigation_filt_fvg',
                          val as 'Touch' | 'Wicks' | 'Close' | 'Average'
                        )
                      }
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan FVG Termitigasi</span>
                    <input
                      type="checkbox"
                      checked={settings.show_mitigated_fvg}
                      onChange={(e) => updateSetting('show_mitigated_fvg', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Filter FVG Kecil (Noise)</span>
                    <input
                      type="checkbox"
                      checked={settings.remove_small}
                      onChange={(e) => updateSetting('remove_small', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Garis Tengah 50% (Midline)</span>
                    <ProfessionalSelect
                      title="GAYA GARIS MIDLINE 50%"
                      subtitle="Garis tengah Consequent Encroachment FVG"
                      value={settings.mid_style}
                      options={MIDLINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('mid_style', val as any)}
                      iconType="settings"
                      className="w-36 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Gabungkan FVG Tumpang Tindih</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.combineFVG)}
                      onChange={(e) => updateSetting('combineFVG', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Batas & Warna FVG
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Maksimal Bullish FVG</span>
                    <NumberStepper
                      min={1}
                      max={15}
                      value={settings.max_bullish_fvg}
                      onChange={(val) => updateSetting('max_bullish_fvg', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Maksimal Bearish FVG</span>
                    <NumberStepper
                      min={1}
                      max={15}
                      value={settings.max_bearish_fvg}
                      onChange={(val) => updateSetting('max_bearish_fvg', val)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. TRENDLINES */}
          {activeIndicator === 'tl' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="tl"
                title="Multi-Timeframe Trendlines (TL)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna TL',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Bullish TL',
                      modalTitlePrefix: 'WARNA BULLISH TL',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Bearish TL',
                      modalTitlePrefix: 'WARNA BEARISH TL',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Column 1: Konfigurasi Sudut & Kanal */}
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Konfigurasi Sudut & Kanal
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Derajat Sudut (°)</span>
                    <input
                      type="checkbox"
                      checked={settings.showATL}
                      onChange={(e) => updateSetting('showATL', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Gunakan Filter Sudut</span>
                    <input
                      type="checkbox"
                      checked={settings.useAngleFilterTL}
                      onChange={(e) => updateSetting('useAngleFilterTL', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  {settings.useAngleFilterTL && (
                    <>
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="block font-medium">Sudut Minimum (°)</span>
                          <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Batas sudut kemiringan terendah</span>
                        </div>
                        <NumberStepper
                          min={0}
                          max={settings.anglBTL || 90}
                          value={settings.anglATL}
                          onChange={(val) => updateSetting('anglATL', val)}
                          unit="°"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <div>
                          <span className="block font-medium">Sudut Maksimum (°)</span>
                          <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Batas sudut kemiringan tertinggi</span>
                        </div>
                        <NumberStepper
                          min={settings.anglATL || 0}
                          max={90}
                          value={settings.anglBTL}
                          onChange={(val) => updateSetting('anglBTL', val)}
                          unit="°"
                        />
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Jarak Garis Paralel (%)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Deviasi lebar garis kanal paralel</span>
                    </div>
                    <NumberStepper
                      min={0.05}
                      max={10}
                      step={0.05}
                      value={settings.percent_from_first_line}
                      onChange={(val) => updateSetting('percent_from_first_line', val)}
                      unit="%"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Gabungkan Trendline Tumpang Tindih</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.combineTrendlines)}
                      onChange={(e) => updateSetting('combineTrendlines', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                {/* Column 2: Batasan & Tampilan Garis */}
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Batasan & Tampilan Garis
                  </h4>

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Maksimal Bullish Trendlines</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Maksimal garis tren naik</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={10}
                      value={settings.maxBullishCountTL}
                      onChange={(val) => updateSetting('maxBullishCountTL', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Maksimal Bearish Trendlines</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Maksimal garis tren turun</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={10}
                      value={settings.maxBearishCountTL}
                      onChange={(val) => updateSetting('maxBearishCountTL', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span>Gaya Garis Trendline</span>
                    <ProfessionalSelect
                      title="GAYA GARIS TRENDLINE"
                      subtitle="Bentuk garis utama tren"
                      value={settings.LineStyle1TL || 'SOLID'}
                      options={LINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('LineStyle1TL', val as any)}
                      iconType="settings"
                      className="w-48 shrink-0"
                      searchable={false}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. FIBONACCI ICT OTE */}
          {activeIndicator === 'fib' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="fib"
                title="Multi-Timeframe Fibonacci ICT OTE"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Garis',
                  colors: [
                    {
                      colorKey: 'line',
                      label: 'Garis',
                      showHexLabel: true,
                      titlePrefix: 'Ubah warna garis level',
                      modalTitlePrefix: 'WARNA GARIS FIBO',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Pengaturan Swing & Filter
                  </h4>

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Swing Detection Lookback</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Periode bar fractal swing anchor</span>
                    </div>
                    <NumberStepper
                      min={3}
                      max={50}
                      value={settings.swingLenInput}
                      onChange={(val) => updateSetting('swingLenInput', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Filter Noise dengan ATR</span>
                    <input
                      type="checkbox"
                      checked={settings.atrFilterInput}
                      onChange={(e) => updateSetting('atrFilterInput', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  {settings.atrFilterInput && (
                    <div className="flex items-center justify-between pl-4 border-l-2 border-[#ea580c]/35">
                      <div>
                        <span className="block font-medium">ATR Multiplier</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Sensitivitas filter noise volatilitas</span>
                      </div>
                      <NumberStepper
                        min={0.1}
                        max={3}
                        step={0.1}
                        value={settings.atrMultInput || 0.5}
                        onChange={(val) => updateSetting('atrMultInput', val)}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block font-medium">Perpanjang Garis (Bars)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Panjang proyeksi horizontal ke depan</span>
                    </div>
                    <NumberStepper
                      min={0}
                      max={200}
                      step={5}
                      value={settings.fibExtendInput}
                      onChange={(val) => updateSetting('fibExtendInput', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Gabungkan Fibonacci Tumpang Tindih</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.combineFibonacci)}
                      onChange={(e) => updateSetting('combineFibonacci', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    Level Fibonacci
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>0 (Anchor 0)</span>
                    <input
                      type="checkbox"
                      checked={settings.showFib0Input !== false}
                      onChange={(e) => updateSetting('showFib0Input', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>0.5 (Equilibrium / 50%)</span>
                    <input
                      type="checkbox"
                      checked={settings.showFib50Input !== false}
                      onChange={(e) => updateSetting('showFib50Input', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>0.618 (Golden Ratio)</span>
                    <input
                      type="checkbox"
                      checked={settings.showFib618Input !== false}
                      onChange={(e) => updateSetting('showFib618Input', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-[#131722] dark:text-[#e5e5e5] font-bold">0.705 (OTE Mid / Optimal Entry)</span>
                    <input
                      type="checkbox"
                      checked={settings.showFib705Input !== false}
                      onChange={(e) => updateSetting('showFib705Input', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>0.786 (Deep Retracement)</span>
                    <input
                      type="checkbox"
                      checked={settings.showFib786Input !== false}
                      onChange={(e) => updateSetting('showFib786Input', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>1 (Anchor 1)</span>
                    <input
                      type="checkbox"
                      checked={settings.showFib100Input !== false}
                      onChange={(e) => updateSetting('showFib100Input', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span>Gaya Garis Fibonacci</span>
                    <ProfessionalSelect
                      title="GAYA GARIS LEVEL FIBONACCI"
                      subtitle="Bentuk garis horizontal level Fibonacci OTE"
                      value={settings.fibLineStyle || 'SOLID'}
                      options={LINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('fibLineStyle', val as any)}
                      iconType="settings"
                      className="w-48 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium">Ketebalan Garis</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Ketebalan garis level (1 = Halus & Rapi)</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={3}
                      value={settings.fibLineWidth || 1}
                      onChange={(val) => updateSetting('fibLineWidth', val)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
          {/* 8. SESI KILLZONE ICT INSTITUSIONAL */}
          {activeIndicator === 'session' && (() => {
            const dstNow = isNewYorkDstActive();
            const nyModeTag = dstNow ? 'EDT / UTC-4' : 'EST / UTC-5';
            const tzShortLabel = `NY (${nyModeTag})`;

            return (
              <div className="space-y-4">
                {/* PILIHAN CEPAT SESI */}
                <QuickPresetCard
                  title="Pilihan Cepat Sesi (Killzone)"
                  subtitle="Aktifkan kombinasi sesi trading secara cepat atau sesuaikan jam masing-masing di bawah."
                  items={[
                    { label: 'Semua Sesi', k1: true, k2: true, k3: true, k4: true },
                    { label: 'Scalp (LDN+NY)', k1: false, k2: true, k3: true, k4: false },
                    { label: 'London Saja', k1: false, k2: true, k3: false, k4: false },
                    { label: 'New York Saja', k1: false, k2: false, k3: true, k4: true },
                  ].map((preset) => ({
                    label: preset.label,
                    isActive:
                      (settings.kz1_enabled !== false) === preset.k1 &&
                      (settings.kz2_enabled !== false) === preset.k2 &&
                      (settings.kz3_enabled !== false) === preset.k3 &&
                      (settings.kz4_enabled !== false) === preset.k4,
                    onClick: () =>
                      updateMultipleSettings({
                        kz1_enabled: preset.k1,
                        kz2_enabled: preset.k2,
                        kz3_enabled: preset.k3,
                        kz4_enabled: preset.k4,
                      }),
                  }))}
                />

                {/* ZONA SESI KILLZONE */}
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-1.5">
                    <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                      Zona Sesi (New York EST/EDT)
                    </h4>
                    <label className="font-bold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <input
                        type="checkbox"
                        checked={settings.kz_show_boxes !== false}
                        onChange={(e) => updateSetting('kz_show_boxes', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                      <span>Tampilkan Kotak</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px]">Batas Jumlah Sesi</span>
                      <NumberStepper
                        min={1}
                        max={30}
                        step={1}
                        value={settings.kz_max_days ?? 1}
                        onChange={(val) => updateSetting('kz_max_days', val)}
                        className="shrink-0"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px]">Transparansi Kotak</span>
                      <NumberStepper
                        min={0.02}
                        max={0.60}
                        step={0.02}
                        value={settings.kz_box_opacity ?? 0.14}
                        onChange={(val) => updateSetting('kz_box_opacity', val)}
                        className="shrink-0"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    {([
                      { idx: 1, enKey: 'kz1_enabled', colKey: 'kz1_color', txtKey: 'kz1_txt', sesKey: 'kz1_session', defStart: '20:00', defEnd: '00:00', placeholder: 'Asia', defColor: '#64748b' },
                      { idx: 2, enKey: 'kz2_enabled', colKey: 'kz2_color', txtKey: 'kz2_txt', sesKey: 'kz2_session', defStart: '02:00', defEnd: '05:00', placeholder: 'London', defColor: '#475569' },
                      { idx: 3, enKey: 'kz3_enabled', colKey: 'kz3_color', txtKey: 'kz3_txt', sesKey: 'kz3_session', defStart: '08:30', defEnd: '11:00', placeholder: 'NY AM', defColor: '#a85c60' },
                      { idx: 4, enKey: 'kz4_enabled', colKey: 'kz4_color', txtKey: 'kz4_txt', sesKey: 'kz4_session', defStart: '13:30', defEnd: '16:00', placeholder: 'NY PM', defColor: '#52796f' },
                    ] as const).map((kz) => {
                      const sessionVal = (settings[kz.sesKey] as string) || `${kz.defStart}-${kz.defEnd}`;
                      const wibConverted = formatWibEquivalent(sessionVal, 'America/New_York');
                      const secondaryLabel = `≈ ${wibConverted} WIB (${dstNow ? 'EDT' : 'EST'})`;

                      return (
                        <div
                          key={kz.idx}
                          className="fintech-subcard px-2.5 py-2 rounded-lg space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={settings[kz.enKey] !== false}
                                onChange={(e) => updateSetting(kz.enKey, e.target.checked)}
                                className="accent-[#ea580c] shrink-0"
                              />
                              <ColorPickerButton
                                value={(settings[kz.colKey] as string) || kz.defColor}
                                onChange={(val) => updateSetting(kz.colKey, val)}
                                modalTitle={`WARNA SESI ${(settings[kz.txtKey] as string) || kz.placeholder}`}
                                className="w-5 h-5 border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md shrink-0"
                              />
                              <input
                                type="text"
                                value={(settings[kz.txtKey] as string) ?? kz.placeholder}
                                onChange={(e) => updateSetting(kz.txtKey, e.target.value)}
                                placeholder={kz.placeholder}
                                className="flex-1 min-w-0 max-w-[195px] text-left text-[11px] font-mono font-bold fintech-input text-[#131722] dark:text-[#e5e5e5] rounded-md py-1 px-2 focus:outline-none focus:border-[#ea580c] truncate"
                              />
                            </div>
                            <SessionTimeInput
                              value={sessionVal}
                              onChange={(val) => updateSetting(kz.sesKey, val)}
                              defaultStart={kz.defStart}
                              defaultEnd={kz.defEnd}
                              timezoneLabel={tzShortLabel}
                            />
                          </div>
                          <div className="flex items-center justify-end text-[9.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                            <span>{secondaryLabel}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* TITIK PIVOT & TITIK TENGAH */}
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-1.5">
                    Titik Pivot &amp; Titik Tengah
                  </h4>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <label className="font-bold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={settings.kz_show_pivots !== false}
                        onChange={(e) => updateSetting('kz_show_pivots', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                      <span>Tampilkan Titik Pivot</span>
                    </label>
                    <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                      <ProfessionalSelect
                        value={settings.kz_pivot_style || 'Solid'}
                        options={KZ_LINE_STYLE_OPTIONS}
                        onChange={(val) => updateSetting('kz_pivot_style', val as any)}
                        className="flex-1 sm:w-36 min-w-0"
                        searchable={false}
                      />
                      <NumberStepper
                        min={1}
                        max={4}
                        step={1}
                        value={settings.kz_pivot_width ?? 1}
                        onChange={(val) => updateSetting('kz_pivot_width', val)}
                        unit="px"
                        className="shrink-0"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <label className="font-bold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.kz_show_midpoints)}
                        onChange={(e) => updateSetting('kz_show_midpoints', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                      <span>Garis Titik Tengah (50%)</span>
                    </label>
                    <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                      <ProfessionalSelect
                        value={settings.kz_mid_style || 'Dotted'}
                        options={KZ_LINE_STYLE_OPTIONS}
                        onChange={(val) => updateSetting('kz_mid_style', val as any)}
                        className="flex-1 sm:w-36 min-w-0"
                        searchable={false}
                      />
                      <NumberStepper
                        min={1}
                        max={4}
                        step={1}
                        value={settings.kz_mid_width ?? 1}
                        onChange={(val) => updateSetting('kz_mid_width', val)}
                        unit="px"
                        className="shrink-0"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <label className="font-bold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={settings.kz_show_labels !== false}
                        onChange={(e) => updateSetting('kz_show_labels', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                      <span>Label Harga Pivot</span>
                    </label>
                    <ProfessionalSelect
                      value={settings.kz_label_right !== false ? 'Right' : 'Left'}
                      options={KZ_LABEL_ALIGN_OPTIONS}
                      onChange={(val) => updateSetting('kz_label_right', val === 'Right')}
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] whitespace-nowrap">Perpanjang Garis</span>
                      <ProfessionalSelect
                        value={settings.kz_ext_pivots || 'Until Mitigated'}
                        options={KZ_EXTEND_PIVOTS_OPTIONS}
                        onChange={(val) => updateSetting('kz_ext_pivots', val as any)}
                        className="w-44 shrink-0"
                        searchable={false}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] whitespace-nowrap">Dari Sesi</span>
                      <ProfessionalSelect
                        value={settings.kz_ext_which || 'Most Recent'}
                        options={KZ_EXTEND_WHICH_OPTIONS}
                        onChange={(val) => updateSetting('kz_ext_which', val as any)}
                        className="w-44 shrink-0"
                        searchable={false}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}


          {/* 7. SUPPORT & RESISTANCE DUO MULTI-TIMEFRAME */}
          {activeIndicator === 'sr' && (
            <div className="space-y-4">
              {/* DUO MULTI-TIMEFRAME SLOTS */}
              <ChartIndicatorMtfSection
                indicatorKey="sr"
                title="Multi-Timeframe Support & Resistance"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Zona',
                  colors: [
                    {
                      colorKey: 'sup',
                      label: 'Sup',
                      titlePrefix: 'Support',
                      modalTitlePrefix: 'WARNA SUPPORT',
                    },
                    {
                      colorKey: 'res',
                      label: 'Res',
                      titlePrefix: 'Resistance',
                      modalTitlePrefix: 'WARNA RESISTANCE',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              {/* 1. DETEKSI & ATURAN MSNR + 2. VISUALISASI & GAYA GARIS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    1. Deteksi &amp; Aturan MSNR
                  </h4>

                  <div className="flex items-center justify-between gap-2">
                    <span>Metode Deteksi S/R</span>
                    <ProfessionalSelect
                      title="METODE SUPPORT & RESISTANCE"
                      subtitle="Malaysian SNR A/V Body atau Swing Pivot Klasik"
                      value={settings.srMode || 'msnr'}
                      options={SR_MODE_OPTIONS}
                      onChange={(val) => updateSetting('srMode', val as 'msnr' | 'pivot')}
                      iconType="settings"
                      className="w-48 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium">
                        {settings.srMode !== 'pivot' ? 'Kedalaman Swing A / V' : 'Pivot Length (Swing)'}
                      </span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">
                        {settings.srMode !== 'pivot'
                          ? 'Jarak bar pembanding puncak A & lembah V'
                          : 'Panjang kiri/kanan pivot swing'}
                      </span>
                    </div>
                    <NumberStepper
                      min={2}
                      max={50}
                      step={1}
                      value={settings.srPivotLength ?? 5}
                      onChange={(val) => updateSetting('srPivotLength', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Maksimal Level / Sisi</span>
                    <NumberStepper
                      min={1}
                      max={125}
                      step={1}
                      value={settings.srMaxZones ?? 4}
                      onChange={(val) => updateSetting('srMaxZones', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Jarak Min Level (× ATR)</span>
                    <NumberStepper
                      min={0.2}
                      max={5.0}
                      step={0.2}
                      value={settings.srOverlapAtrMul ?? 1.2}
                      onChange={(val) => updateSetting('srOverlapAtrMul', val)}
                      unit="x"
                    />
                  </div>

                  {settings.srMode !== 'pivot' && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span>Filter Status Sentuhan</span>
                        <ProfessionalSelect
                          title="FILTER STATUS MSNR"
                          subtitle="Tampilkan level Fresh saja atau termasuk Tested / Break"
                          value={settings.srTouchFilter || 'FreshAndTested'}
                          options={SR_TOUCH_FILTER_OPTIONS}
                          onChange={(val) => updateSetting('srTouchFilter', val as 'FreshOnly' | 'FreshAndTested' | 'All')}
                          iconType="settings"
                          className="w-44 shrink-0"
                          searchable={false}
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span title="Level Resistance A yang ditembus body close otomatis berubah menjadi Support RBS (dan V menjadi SBR)">
                          Role Flip RBS / SBR (Break Close)
                        </span>
                        <input
                          type="checkbox"
                          checked={settings.srShowFlipRbsSbr !== false}
                          onChange={(e) => updateSetting('srShowFlipRbsSbr', e.target.checked)}
                          className="accent-[#ea580c]"
                        />
                      </div>

                      {settings.srShowFlipRbsSbr !== false && (
                        <div className="flex items-center justify-between gap-2">
                          <span>Batas Flip RBS / SBR</span>
                          <NumberStepper
                            min={1}
                            max={3}
                            step={1}
                            value={settings.srMaxFlips ?? 1}
                            onChange={(val) => updateSetting('srMaxFlips', val)}
                            unit="x"
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <span title="Tandai titik Open-Close Gap saat Close candle != Open candle pembalikan">
                          Deteksi OC Gap (A / V)
                        </span>
                        <input
                          type="checkbox"
                          checked={settings.srDetectGap !== false}
                          onChange={(e) => updateSetting('srDetectGap', e.target.checked)}
                          className="accent-[#ea580c]"
                        />
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between">
                    <span title="Validasi titik balik dengan Volume > SMA(20), bypass otomatis jika tidak ada data volume">
                      Strict Volume Validation
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.srUseVolFilter)}
                      onChange={(e) => updateSetting('srUseVolFilter', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span title="Sembunyikan level yang sudah tembus penuh melewati batas flip">
                      Sembunyikan Level Broken
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.srUseMitigation !== false}
                      onChange={(e) => updateSetting('srUseMitigation', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Gabungkan Zona MTF Overlap</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.srCombineZones)}
                      onChange={(e) => updateSetting('srCombineZones', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    2. Visualisasi &amp; Gaya Garis
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Master: Tampilkan S/R MSNR</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showSR)}
                      onChange={(e) => updateSetting('showSR', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  {settings.srMode !== 'pivot' && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span>Mode Zona MSNR</span>
                        <ProfessionalSelect
                          title="MODE ZONA MSNR"
                          subtitle="Zona Wick-to-Body institusional atau Garis Open-Close"
                          value={settings.srZoneMode || 'BodyToWick'}
                          options={SR_ZONE_MODE_OPTIONS}
                          onChange={(val) => updateSetting('srZoneMode', val as 'BodyToWick' | 'BodySeam' | 'LineOnly')}
                          iconType="settings"
                          className="w-44 shrink-0"
                          searchable={false}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span>Gaya Garis Level</span>
                        <ProfessionalSelect
                          title="GAYA GARIS MSNR"
                          subtitle="Gaya garis horizontal untuk level Fresh"
                          value={settings.srLineStyle || 'SOLID'}
                          options={LINE_STYLE_OPTIONS}
                          onChange={(val) => updateSetting('srLineStyle', val as 'SOLID' | 'DASHED' | 'DOTTED')}
                          iconType="settings"
                          className="w-44 shrink-0"
                          searchable={false}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span>Ketebalan Garis Level</span>
                        <NumberStepper
                          min={0.5}
                          max={4}
                          step={0.5}
                          value={settings.srLineWidth ?? 1.5}
                          onChange={(val) => updateSetting('srLineWidth', val)}
                          unit="px"
                        />
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Label Teks S/R</span>
                    <input
                      type="checkbox"
                      checked={settings.srShowText !== false}
                      onChange={(e) => updateSetting('srShowText', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  {settings.srMode !== 'pivot' && (
                    <div className="flex items-center justify-between">
                      <span>Tampilkan Status FRESH / TESTED</span>
                      <input
                        type="checkbox"
                        checked={settings.srShowFreshStatus !== false}
                        onChange={(e) => updateSetting('srShowFreshStatus', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Garis Tengah POI</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.srShowPoiLabels)}
                      onChange={(e) => updateSetting('srShowPoiLabels', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Enable Alpha Decay (100 Bar)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.srUseAlphaDecay)}
                      onChange={(e) => updateSetting('srUseAlphaDecay', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Warna Garis &amp; Label POI</span>
                    <ColorPickerButton
                      value={settings.srPoiTextColor || '#475569'}
                      onChange={(val) => updateSetting('srPoiTextColor', val)}
                      modalTitle="WARNA GARIS & LABEL POI"
                      className="w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 8. OCL (OPEN CLOSE LEVEL) DUO MULTI-TIMEFRAME */}
          {activeIndicator === 'ocl' && (
            <div className="space-y-4">
              {/* DUO MULTI-TIMEFRAME SLOTS */}
              <ChartIndicatorMtfSection
                indicatorKey="ocl"
                title="Multi-Timeframe OCL (Open Close Level)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna OCL',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Bullish OCL (Support)',
                      modalTitlePrefix: 'WARNA BULLISH OCL',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Bearish OCL (Resistance)',
                      modalTitlePrefix: 'WARNA BEARISH OCL',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              {/* 1. DETEKSI & VALIDASI MSNR OCL + 2. TAMPILAN VISUAL OCL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    1. Deteksi &amp; Validasi MSNR OCL
                  </h4>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium">Minimal Candle Searah</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Jumlah candle sewarna pembentuk OCL (standar 2)</span>
                    </div>
                    <NumberStepper
                      min={2}
                      max={6}
                      step={1}
                      value={settings.oclMinConsecutive ?? 2}
                      onChange={(val) => updateSetting('oclMinConsecutive', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium">Min Kekuatan Body (× ATR)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Filter body tipis/doji agar OCL valid</span>
                    </div>
                    <NumberStepper
                      min={0}
                      max={2.5}
                      step={0.1}
                      value={settings.oclMinBodyAtr ?? 0.3}
                      onChange={(val) => updateSetting('oclMinBodyAtr', val)}
                      unit="x"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium">Maksimal Level per Sisi</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Batas Bullish &amp; Bearish OCL per TF</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={25}
                      step={1}
                      value={settings.oclMaxZonesPerSide ?? 3}
                      onChange={(val) => updateSetting('oclMaxZonesPerSide', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Metode Break OCL</span>
                    <ProfessionalSelect
                      title="METODE BREAK OCL"
                      subtitle="Kriteria harga dianggap menembus level Open-Close"
                      value={settings.oclBreakMethod || 'Close'}
                      options={OCL_BREAK_OPTIONS}
                      onChange={(val) => updateSetting('oclBreakMethod', val as 'Close' | 'Wick')}
                      iconType="settings"
                      className="w-40 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Filter Status Sentuhan</span>
                    <ProfessionalSelect
                      title="FILTER STATUS OCL"
                      subtitle="Prioritaskan level Fresh (belum tersentuh) atau Used"
                      value={settings.oclTouchFilter || 'FreshAndUsed'}
                      options={OCL_TOUCH_FILTER_OPTIONS}
                      onChange={(val) => updateSetting('oclTouchFilter', val as 'FreshOnly' | 'FreshAndUsed' | 'All')}
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Gabungkan OCL MTF Overlap</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.oclCombineZones)}
                      onChange={(e) => updateSetting('oclCombineZones', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    2. Tampilan Visual OCL
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Master: Tampilkan OCL</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showOcl)}
                      onChange={(e) => updateSetting('showOcl', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Mode Zona OCL</span>
                    <ProfessionalSelect
                      title="MODE ZONA OCL"
                      subtitle="Garis seam Open-Close atau disertai pita toleransi tipis"
                      value={settings.oclZoneMode || 'ZoneAndLine'}
                      options={OCL_ZONE_MODE_OPTIONS}
                      onChange={(val) => updateSetting('oclZoneMode', val as 'ZoneAndLine' | 'LineOnly')}
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium">Ketebalan Zona (× ATR)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Lebar kotak toleransi di sekitar seam OCL</span>
                    </div>
                    <NumberStepper
                      min={0.05}
                      max={1.0}
                      step={0.05}
                      value={settings.oclZoneAtrWidth ?? 0.15}
                      onChange={(val) => updateSetting('oclZoneAtrWidth', val)}
                      unit="x"
                      disabled={settings.oclZoneMode === 'LineOnly'}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Gaya Garis OCL</span>
                    <ProfessionalSelect
                      title="GAYA GARIS OCL"
                      subtitle="Bentuk garis horizontal level Open-Close"
                      value={settings.oclLineStyle || 'SOLID'}
                      options={LINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('oclLineStyle', val as 'SOLID' | 'DASHED' | 'DOTTED')}
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Ketebalan Garis OCL</span>
                    <NumberStepper
                      min={0.5}
                      max={4}
                      step={0.5}
                      value={settings.oclLineWidth ?? 1.5}
                      onChange={(val) => updateSetting('oclLineWidth', val)}
                      unit="px"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Label Teks OCL</span>
                    <input
                      type="checkbox"
                      checked={settings.oclShowText !== false}
                      onChange={(e) => updateSetting('oclShowText', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Status Fresh / Used</span>
                    <input
                      type="checkbox"
                      checked={settings.oclShowFreshStatus !== false}
                      onChange={(e) => updateSetting('oclShowFreshStatus', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 14. DAILY BIAS (ICT PDH/PDL & MSNR OPEN-CLOSE — DUO MTF) */}
          {activeIndicator === 'daily_bias' && (
            <div className="space-y-4">
              {/* DUO MTF DAILY / WEEKLY BIAS */}
              <ChartIndicatorMtfSection
                indicatorKey="daily_bias"
                title="Multi-Timeframe Daily Bias (HTF Reference)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Bias',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Bullish Bias',
                      modalTitlePrefix: 'WARNA BULLISH BIAS',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Bearish Bias',
                      modalTitlePrefix: 'WARNA BEARISH BIAS',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              {/* 1. LOGIKA & PARAMETER DAILY BIAS + 2. TAMPILAN VISUAL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    1. Metode &amp; Level Daily Bias
                  </h4>

                  <div className="flex items-center justify-between gap-2">
                    <span>Metode Penentuan Bias</span>
                    <ProfessionalSelect
                      title="METODE DAILY BIAS"
                      subtitle="Algoritma pembacaan arah harian ICT, CRT & MSNR"
                      value={settings.dailyBiasMethod || 'HYBRID'}
                      options={DAILY_BIAS_METHOD_OPTIONS}
                      onChange={(val) =>
                        updateSetting(
                          'dailyBiasMethod',
                          val as 'HYBRID' | 'ICT_PDHL' | 'CRT_AMD' | 'MSNR_OCL' | 'OPEN_EQ'
                        )
                      }
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block font-medium">Histori Periode Ditampilkan</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Jumlah hari/periode terakhir di chart</span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={10}
                      step={1}
                      value={settings.dailyBiasHistoryDays ?? 1}
                      onChange={(val) => updateSetting('dailyBiasHistoryDays', val)}
                      unit="d"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Garis PDH &amp; PDL (Prev High / Low)</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowPdhl !== false}
                      onChange={(e) => updateSetting('dailyBiasShowPdhl', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Garis Daily Open (D.OPEN)</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowOpen !== false}
                      onChange={(e) => updateSetting('dailyBiasShowOpen', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Garis 50% Equilibrium (D.EQ)</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowMid !== false}
                      onChange={(e) => updateSetting('dailyBiasShowMid', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Referensi OCL HTF (D.OCL)</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowOcl !== false}
                      onChange={(e) => updateSetting('dailyBiasShowOcl', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="pt-2 border-t border-[#e5e5e5]/70 dark:border-[#2a2e39]/70 space-y-2.5">
                    <span className="block font-bold text-[10.5px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                      ICT Power of Three &amp; CRT Boxes
                    </span>

                    <div className="flex items-center justify-between">
                      <span>Box Akumulasi, Manipulasi &amp; Distribusi</span>
                      <input
                        type="checkbox"
                        checked={settings.dailyBiasShowAmdBoxes !== false}
                        onChange={(e) => updateSetting('dailyBiasShowAmdBoxes', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <span>Label Fase AMD di Chart</span>
                      <input
                        type="checkbox"
                        checked={settings.dailyBiasShowAmdLabels !== false}
                        disabled={settings.dailyBiasShowAmdBoxes === false}
                        onChange={(e) => updateSetting('dailyBiasShowAmdLabels', e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span>Opasitas Box AMD</span>
                      <NumberStepper
                        min={5}
                        max={35}
                        step={2}
                        value={Math.round((settings.dailyBiasAmdBoxOpacity ?? 0.12) * 100)}
                        onChange={(val) => updateSetting('dailyBiasAmdBoxOpacity', Math.max(0.05, Math.min(0.35, val / 100)))}
                        unit="%"
                      />
                    </div>
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    2. Tampilan Visual Daily Bias
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Master: Tampilkan Daily Bias</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showDailyBias)}
                      onChange={(e) => updateSetting('showDailyBias', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Panel Status Bias di Sudut Chart</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowDashboard !== false}
                      onChange={(e) => updateSetting('dailyBiasShowDashboard', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Preview Candle HTF Hari Ini</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowCandleBox !== false}
                      onChange={(e) => updateSetting('dailyBiasShowCandleBox', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Label Teks Level</span>
                    <input
                      type="checkbox"
                      checked={settings.dailyBiasShowLabels !== false}
                      onChange={(e) => updateSetting('dailyBiasShowLabels', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Gaya Garis Level Bias</span>
                    <ProfessionalSelect
                      title="GAYA GARIS DAILY BIAS"
                      subtitle="Bentuk garis horizontal PDH, PDL & Open"
                      value={settings.dailyBiasLineStyle || 'DASHED'}
                      options={LINE_STYLE_OPTIONS}
                      onChange={(val) => updateSetting('dailyBiasLineStyle', val as 'SOLID' | 'DASHED' | 'DOTTED')}
                      iconType="settings"
                      className="w-44 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span>Ketebalan Garis Level</span>
                    <NumberStepper
                      min={0.5}
                      max={4}
                      step={0.5}
                      value={settings.dailyBiasLineWidth ?? 1}
                      onChange={(val) => updateSetting('dailyBiasLineWidth', val)}
                      unit="px"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Warna Netral / 50% EQ</span>
                    <ColorPickerButton
                      value={settings.dailyBiasNeutralColor || '#64748b'}
                      onChange={(val) => updateSetting('dailyBiasNeutralColor', val)}
                      modalTitle="WARNA NETRAL / 50% EQ"
                      className="w-5 h-5 border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Warna Box Akumulasi</span>
                    <ColorPickerButton
                      value={settings.dailyBiasAccColor || '#64748b'}
                      onChange={(val) => updateSetting('dailyBiasAccColor', val)}
                      modalTitle="WARNA BOX AKUMULASI"
                      className="w-5 h-5 border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Warna Box Manipulasi</span>
                    <ColorPickerButton
                      value={settings.dailyBiasManipColor || '#b07d4f'}
                      onChange={(val) => updateSetting('dailyBiasManipColor', val)}
                      modalTitle="WARNA BOX MANIPULASI"
                      className="w-5 h-5 border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 9. ARUS TREND (DUO MULTI-TIMEFRAME FILL ONLY) */}
          {activeIndicator === 'kramat' && (
            <div className="space-y-4">
              {/* DUO MULTI-TIMEFRAME SLOTS */}
              <ChartIndicatorMtfSection
                indicatorKey="kramat"
                title="Multi-Timeframe Arus Trend"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Tren',
                  fixedColorSectionLabel:
                    settings.kramatSyncCandleTheme !== false
                      ? 'Warna Otomatis (Tema)'
                      : undefined,
                  colors: [
                    {
                      colorKey: 'up',
                      label: 'Up',
                      titlePrefix: 'Up Trend / Bullish',
                      modalTitlePrefix: 'WARNA UP TREN',
                      disabled: settings.kramatSyncCandleTheme !== false,
                    },
                    {
                      colorKey: 'dn',
                      label: 'Dn',
                      titlePrefix: 'Down Trend / Bearish',
                      modalTitlePrefix: 'WARNA DOWN TREN',
                      disabled: settings.kramatSyncCandleTheme !== false,
                    },
                  ],
                }}
              />

              {/* PARAMETER ATR & SOURCE */}
              <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  Parameter ATR &amp; Source
                </h4>

                <div className="flex items-center justify-between gap-2 py-0.5">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">ATR Period</span>
                  <NumberStepper
                    min={1}
                    max={100}
                    step={1}
                    value={settings.kramatAtrPeriod ?? 1}
                    onChange={(val) => updateSetting('kramatAtrPeriod', val)}
                    className="w-44 shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">ATR Multiplier</span>
                  <NumberStepper
                    min={0.1}
                    max={10.0}
                    step={0.1}
                    value={settings.kramatMultiplier ?? 1.0}
                    onChange={(val) => updateSetting('kramatMultiplier', val)}
                    unit="x"
                    className="w-44 shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Source</span>
                  <ProfessionalSelect
                    title="SOURCE HARGA"
                    subtitle="Basis kalkulasi pita Up/Down Arus Trend"
                    value={settings.kramatSource || 'hl2'}
                    options={KRAMAT_SOURCE_OPTIONS}
                    onChange={(val) => updateSetting('kramatSource', val as any)}
                    iconType="settings"
                    className="w-44 shrink-0"
                    searchable={false}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div>
                    <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Change ATR Method?</span>
                    <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Aktif: Wilder ATR (RMA) · Nonaktif: SMA(TR)</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.kramatChangeAtr !== false}
                    onChange={(e) => updateSetting('kramatChangeAtr', e.target.checked)}
                    className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div>
                    <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Ikuti Warna Candle &amp; Tema</span>
                    <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">
                      Otomatis menyesuaikan warna Up/Down sesuai candle &amp; tema chart
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.kramatSyncCandleTheme !== false}
                    onChange={(e) => updateSetting('kramatSyncCandleTheme', e.target.checked)}
                    className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 10. VOLUME TRANSAKSI (DUO MULTI-TIMEFRAME) */}
          {activeIndicator === 'vp' && (
            <div className="space-y-4">
              {/* DUO MULTI-TIMEFRAME SLOTS */}
              <ChartIndicatorMtfSection
                indicatorKey="vp"
                title="Multi-Timeframe Volume Transaksi"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Profil',
                  fixedColorSectionLabel:
                    settings.vpSyncCandleTheme !== false
                      ? 'Warna Otomatis (Tema)'
                      : undefined,
                  colors: [
                    {
                      colorKey: 'buy',
                      label: 'Buy',
                      titlePrefix: 'Volume Beli (Ask)',
                      modalTitlePrefix: 'WARNA BUY VOLUME',
                      disabled: settings.vpSyncCandleTheme !== false,
                      compact: true,
                    },
                    {
                      colorKey: 'sell',
                      label: 'Sell',
                      titlePrefix: 'Volume Jual (Bid)',
                      modalTitlePrefix: 'WARNA SELL VOLUME',
                      disabled: settings.vpSyncCandleTheme !== false,
                      compact: true,
                    },
                    {
                      colorKey: 'poc',
                      label: 'POC',
                      titlePrefix: 'Garis Point of Control (POC)',
                      modalTitlePrefix: 'WARNA GARIS POC',
                      disabled: settings.vpSyncCandleTheme !== false,
                      compact: true,
                    },
                    {
                      colorKey: 'box',
                      label: 'Box',
                      titlePrefix: 'Latar Area Profil',
                      modalTitlePrefix: 'WARNA LATAR BOX',
                      disabled: settings.vpSyncCandleTheme !== false,
                      compact: true,
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font POC',
                }}
              />

              {/* 1. PARAMETER PROFIL + 2. TAMPILAN HISTOGRAM & POC */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    1. Parameter Profil &amp; Gelombang
                  </h4>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block">Pivot Zig-Zag Swing (Candles)</span>
                      <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a]">
                        Panjang pivot Zig-Zag Swing High ↔ Swing Low pembentuk area
                      </span>
                    </div>
                    <NumberStepper
                      min={2}
                      max={50}
                      step={1}
                      value={settings.vpPivotLength ?? 10}
                      onChange={(val) => updateSetting('vpPivotLength', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block">Resolusi Baris Harga</span>
                      <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a]">
                        Jumlah tingkat bar horizontal per area
                      </span>
                    </div>
                    <NumberStepper
                      min={8}
                      max={60}
                      step={2}
                      value={settings.vpRowCount ?? 24}
                      onChange={(val) => updateSetting('vpRowCount', val)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block">Maksimum Area / Timeframe</span>
                      <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a]">
                        Jumlah area profil terbaru yang ditampilkan
                      </span>
                    </div>
                    <NumberStepper
                      min={1}
                      max={30}
                      step={1}
                      value={settings.vpMaxBoxes ?? 6}
                      onChange={(val) => updateSetting('vpMaxBoxes', val)}
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-3">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    2. Tampilan Histogram &amp; POC
                  </h4>

                  <div className="flex items-center justify-between">
                    <span>Master: Tampilkan Volume Transaksi</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showVolumeProfile)}
                      onChange={(e) => updateSetting('showVolumeProfile', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Latar Area Profil</span>
                    <input
                      type="checkbox"
                      checked={settings.vpShowBoxBg !== false}
                      onChange={(e) => updateSetting('vpShowBoxBg', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Garis POC (Point of Control)</span>
                    <input
                      type="checkbox"
                      checked={settings.vpShowPoc !== false}
                      onChange={(e) => updateSetting('vpShowPoc', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan Label POC</span>
                    <input
                      type="checkbox"
                      checked={settings.vpShowPocLabel !== false}
                      onChange={(e) => updateSetting('vpShowPocLabel', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Tampilkan % Buyer / Seller</span>
                    <input
                      type="checkbox"
                      checked={settings.vpShowPercent !== false}
                      onChange={(e) => updateSetting('vpShowPercent', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block">Ikuti Warna Candle &amp; Tema</span>
                      <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a]">
                        Otomatis menyesuaikan warna Buy/Sell, POC &amp; kotak sesuai tema chart
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.vpSyncCandleTheme !== false}
                      onChange={(e) => updateSetting('vpSyncCandleTheme', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span>Sertakan Gelombang Aktif Live</span>
                    <input
                      type="checkbox"
                      checked={settings.vpIncludeActiveWave !== false}
                      onChange={(e) => updateSetting('vpIncludeActiveWave', e.target.checked)}
                      className="accent-[#ea580c]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 11. OVERBOUGHT / OVERSOLD ENGINE (DUO MULTI-TIMEFRAME) */}
          {activeIndicator === 'obos' && (
            <div className="space-y-4">
              {/* DUO MULTI-TIMEFRAME SLOTS */}
              <ChartIndicatorMtfSection
                indicatorKey="obos"
                title="Multi-Timeframe Overbought / Oversold Engine"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Garis',
                  colors: [
                    {
                      colorKey: 'up',
                      label: 'Up',
                      titlePrefix: 'Up Color (Upper Band)',
                      modalTitlePrefix: 'WARNA UP BAND',
                    },
                    {
                      colorKey: 'mid',
                      label: 'Mid',
                      titlePrefix: 'Middle Color',
                      modalTitlePrefix: 'WARNA MIDDLE BAND',
                    },
                    {
                      colorKey: 'dn',
                      label: 'Dn',
                      titlePrefix: 'Down Color (Lower Band)',
                      modalTitlePrefix: 'WARNA DOWN BAND',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font Label',
                }}
              />

              {/* 1. PARAMETER ENGINE + 2. GAYA GARIS & SINYAL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    1. Parameter Engine &amp; Smoothing
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Smoothing Length</span>
                    <NumberStepper
                      min={1}
                      max={50}
                      step={1}
                      value={settings.obOsSmoothingLength ?? 10}
                      onChange={(val) => updateSetting('obOsSmoothingLength', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Multiplier</span>
                    <NumberStepper
                      min={1}
                      max={10}
                      step={0.5}
                      value={settings.obOsMultiplier ?? 3}
                      onChange={(val) => updateSetting('obOsMultiplier', val)}
                      unit="x"
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Source</span>
                    <ProfessionalSelect
                      title="SOURCE HARGA"
                      subtitle="Sumber harga untuk perhitungan Overbought / Oversold Engine"
                      value={settings.obOsSource || 'close'}
                      options={OBOS_SOURCE_OPTIONS}
                      onChange={(val) => updateSetting('obOsSource', val as any)}
                      iconType="settings"
                      className="w-40 shrink-0"
                      searchable={false}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Repainting Smoothing</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">
                        ON: kurva halus historis · OFF: fixed no-repaint
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.obOsRepaint !== false}
                      onChange={(e) => updateSetting('obOsRepaint', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    2. Gaya Garis &amp; Sinyal
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Master: Tampilkan Engine</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showObOs)}
                      onChange={(e) => updateSetting('showObOs', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Line Width</span>
                    <NumberStepper
                      min={1}
                      max={7}
                      step={1}
                      value={settings.obOsLineWidth ?? 1}
                      onChange={(val) => updateSetting('obOsLineWidth', val)}
                      unit="px"
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Sinyal Dot Crossover / Under</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Titik ekstrem di bawah low / di atas high</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.obOsShowSignals !== false}
                      onChange={(e) => updateSetting('obOsShowSignals', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Label SELL / SIDEWAYS / BUY</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Label zona pada candle terakhir</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.obOsShowLabels !== false}
                      onChange={(e) => updateSetting('obOsShowLabels', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 12. PATTERNS (HARMONIC, REVERSAL & CONTINUATION — DUO MULTI-TIMEFRAME) */}
          {activeIndicator === 'butterfly' && (
            <div className="space-y-4">
              {/* DUO MULTI-TIMEFRAME SLOTS */}
              <ChartIndicatorMtfSection
                indicatorKey="butterfly"
                title="Multi-Timeframe Patterns"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorRows: [
                    {
                      labelPrefix: 'Harmonic',
                      items: [
                        {
                          colorKey: 'bull',
                          label: 'Bull',
                          titlePrefix: 'Bullish Harmonic Color',
                          modalTitlePrefix: 'WARNA BULLISH HARMONIC',
                        },
                        {
                          colorKey: 'bear',
                          label: 'Bear',
                          titlePrefix: 'Bearish Harmonic Color',
                          modalTitlePrefix: 'WARNA BEARISH HARMONIC',
                        },
                      ],
                    },
                    {
                      labelPrefix: 'Chart Pattern',
                      items: [
                        {
                          colorKey: 'chartBull',
                          label: 'Bull',
                          titlePrefix: 'Bullish Chart Pattern Color',
                          modalTitlePrefix: 'WARNA BULLISH CHART PATTERN',
                        },
                        {
                          colorKey: 'chartBear',
                          label: 'Bear',
                          titlePrefix: 'Bearish Chart Pattern Color',
                          modalTitlePrefix: 'WARNA BEARISH CHART PATTERN',
                        },
                      ],
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font Label',
                }}
              />

              {/* 1. PARAMETER DETEKSI ZIGZAG + 2. GAYA VISUAL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    1. Parameter Deteksi &amp; Kategori Motif
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Depth</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Lebih kecil = lebih banyak motif pola</span>
                    </div>
                    <NumberStepper
                      min={2}
                      max={50}
                      step={1}
                      value={settings.butterflyPivotLength ?? 10}
                      onChange={(val) => updateSetting('butterflyPivotLength', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Minimum Swing (%)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Filter deviasi swing (0 = semua)</span>
                    </div>
                    <NumberStepper
                      min={0}
                      max={10}
                      step={0.1}
                      value={settings.patternMinSwingPct ?? 0}
                      onChange={(val) => updateSetting('patternMinSwingPct', val)}
                      unit="%"
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Toleransi Rasio Fib</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Default 12% sesuai kalibrasi 38 motif</span>
                    </div>
                    <NumberStepper
                      min={3}
                      max={30}
                      step={1}
                      value={settings.butterflyTolerancePct ?? 12}
                      onChange={(val) => updateSetting('butterflyTolerancePct', val)}
                      unit="%"
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Deteksi Pola Forming</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Tampilkan pola berjalan (garis putus) sebelum fix</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowForming !== false}
                      onChange={(e) => updateSetting('butterflyShowForming', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Aktifkan Kategori Motif
                    </span>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-xs font-medium text-[#131722] dark:text-[#e5e5e5]">
                        Harmonic Patterns (22 motif)
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.patternEnableHarmonic !== false}
                        onChange={(e) => updateSetting('patternEnableHarmonic', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-xs font-medium text-[#131722] dark:text-[#e5e5e5]">
                        Reversal Chart Patterns (10 motif)
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.patternEnableReversal !== false}
                        onChange={(e) => updateSetting('patternEnableReversal', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-xs font-medium text-[#131722] dark:text-[#e5e5e5]">
                        Continuation Chart Patterns (6 motif)
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.patternEnableContinuation !== false}
                        onChange={(e) => updateSetting('patternEnableContinuation', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    2. Tampilan Visual &amp; Rasio
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Master: Tampilkan Patterns</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showButterfly)}
                      onChange={(e) => updateSetting('showButterfly', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Jumlah di Chart</span>
                    <NumberStepper
                      min={1}
                      max={100}
                      step={1}
                      value={settings.patternMaxVisible ?? 2}
                      onChange={(val) => updateSetting('patternMaxVisible', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Label Nama Motif Pola</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Badge nama motif (Bat, Gartley, Double Top, dll)</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.patternShowLabels !== false}
                      onChange={(e) => updateSetting('patternShowLabels', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Fill Sayap &amp; Area Pola</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Arsir sayap harmonik &amp; area envelope pola</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowFill !== false}
                      onChange={(e) => updateSetting('butterflyShowFill', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Label Rasio Fibonacci</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Angka rasio XB, AC, BD &amp; XD pada sayap pola</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowRatios !== false}
                      onChange={(e) => updateSetting('butterflyShowRatios', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Kotak Zona PRZ / Entry (POI)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Area PRZ harmonik &amp; entry breakout chart pattern</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowPrz !== false}
                      onChange={(e) => updateSetting('butterflyShowPrz', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Garis Invalid &amp; Label Merah</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Batas pembatalan pola (• Invalid / SL)</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowInvalid !== false}
                      onChange={(e) => updateSetting('butterflyShowInvalid', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Target TP (0.382/0.618 &amp; 1.0/1.618)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Garis target TP1 &amp; TP2 dari titik entry</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowTargets !== false}
                      onChange={(e) => updateSetting('butterflyShowTargets', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Panah Reversal di Titik D</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Arah proyeksi Bullish / Bearish dari PRZ / Entry</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.butterflyShowArrow !== false}
                      onChange={(e) => updateSetting('butterflyShowArrow', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>
                </div>
              </div>

              {/* 2B. KONFIRMASI RSI DIVERGENCE (MTF IKUT PATTERNS) */}
              <div className="fintech-card p-3.5 rounded-xl space-y-3">
                <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div>
                    <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                      Filter Konfirmasi RSI Divergence (Opsional)
                    </h4>
                    <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">
                      Default mati agar Patterns tampil penuh seperti sebelumnya. Aktifkan bila ingin memfilter Patterns khusus yang searah RSI Divergence. MTF otomatis mengikuti Patterns.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.patternRequireRsiDiv)}
                    onChange={(e) => updateSetting('patternRequireRsiDiv', e.target.checked)}
                    className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0 mt-0.5"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">RSI Length</span>
                      <NumberStepper
                        min={1}
                        max={100}
                        step={1}
                        value={settings.patternRsiLength ?? 14}
                        onChange={(val) => updateSetting('patternRsiLength', val)}
                        className="w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Pivot Left Bars</span>
                      <NumberStepper
                        min={1}
                        max={50}
                        step={1}
                        value={settings.patternRsiPivotLeft ?? 3}
                        onChange={(val) => updateSetting('patternRsiPivotLeft', val)}
                        className="w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Pivot Right Bars</span>
                      <NumberStepper
                        min={1}
                        max={50}
                        step={1}
                        value={settings.patternRsiPivotRight ?? 2}
                        onChange={(val) => updateSetting('patternRsiPivotRight', val)}
                        className="w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Minimum Pivot Gap</span>
                      <NumberStepper
                        min={1}
                        max={100}
                        step={1}
                        value={settings.patternRsiMinGap ?? 3}
                        onChange={(val) => updateSetting('patternRsiMinGap', val)}
                        className="w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Maximum Pivot Gap</span>
                      <NumberStepper
                        min={2}
                        max={300}
                        step={1}
                        value={settings.patternRsiMaxGap ?? 60}
                        onChange={(val) => updateSetting('patternRsiMaxGap', val)}
                        className="w-36 shrink-0"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5 md:pl-3 md:border-l md:border-[#e5e5e5] md:dark:border-[#2a2e39]">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Display
                    </div>

                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <div>
                        <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Show Divergence Lines on Price</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Garis divergence langsung di chart harga</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.patternRsiShowPriceLines !== false}
                        onChange={(e) => updateSetting('patternRsiShowPriceLines', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer">
                      <div>
                        <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Show Divergence Lines on RSI</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Opsi garis segmen divergence pada pane RSI</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.patternRsiShowRsiLines !== false}
                        onChange={(e) => updateSetting('patternRsiShowRsiLines', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer">
                      <div>
                        <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Show Small Labels</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Label Bull, H Bull, Bear, H Bear di pivot</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.patternRsiShowLabels !== false}
                        onChange={(e) => updateSetting('patternRsiShowLabels', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer">
                      <div>
                        <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Show Summary Table</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Tabel ringkasan RSI, jumlah divergence &amp; Last Signal</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.patternRsiShowTable !== false}
                        onChange={(e) => updateSetting('patternRsiShowTable', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* 3. FILTER DAFTAR 38 MOTIF POLA */}
              <div className="fintech-card p-3.5 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div>
                    <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                      3. Filter Individual 38 Motif Pola
                    </h4>
                    <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">
                      Semua pola yang sudah terbentuk tetap permanen di chart (tidak hilang)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSetting('patternDisabledIds', [])}
                    className="px-2.5 py-1 rounded-md text-[10px] font-bold font-mono-num bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] cursor-pointer"
                  >
                    Aktifkan Semua
                  </button>
                </div>

                {(['harmonic', 'reversal', 'continuation'] as const).map((cat) => {
                  const catTitle =
                    cat === 'harmonic'
                      ? 'Harmonic Patterns (Bat, Butterfly, Gartley, Crab, Shark, AB=CD, 5-0, 3 Drives)'
                      : cat === 'reversal'
                        ? 'Reversal Structure Patterns (Double/Triple EQH-EQL, H&S, Wedge, Broadening)'
                        : 'Continuation Structure Patterns (Pennant, Falling/Rising Wedge, Flag)';
                  const items = PATTERN_REGISTRY.filter((p) => p.category === cat);
                  const disabledSet = new Set<number>(settings.patternDisabledIds ?? []);
                  return (
                    <div key={cat} className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                        {catTitle}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                        {items.map((pat) => {
                          const enabled = !disabledSet.has(pat.id);
                          return (
                            <label
                              key={pat.id}
                              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                                enabled
                                  ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]'
                                  : 'bg-transparent border-[#e5e5e5]/60 dark:border-[#2a2e39]/50 text-[#8a8a8a] dark:text-[#737373]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={(e) => {
                                  const nextSet = new Set<number>(settings.patternDisabledIds ?? []);
                                  if (e.target.checked) nextSet.delete(pat.id);
                                  else nextSet.add(pat.id);
                                  updateSetting('patternDisabledIds', Array.from(nextSet));
                                }}
                                className="w-3.5 h-3.5 accent-[#ea580c] shrink-0"
                              />
                              <span className={`inline-flex items-center shrink-0 ${pat.direction === 'bullish' ? 'text-[#52796f]' : 'text-[#a85c60]'}`}>
                                {pat.direction === 'bullish' ? (
                                  <TrendingUp className="w-3 h-3" />
                                ) : (
                                  <TrendingDown className="w-3 h-3" />
                                )}
                              </span>
                              <span className="text-[10.5px] leading-tight font-medium">{pat.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeIndicator === 'candle_patterns' && (
            <div className="space-y-4">
              {/* MULTI-TIMEFRAME SELECTOR & PER-TF COLOR / FONT */}
              <ChartIndicatorMtfSection
                indicatorKey="candle_patterns"
                title="Multi-Timeframe Candle Patterns"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Pola',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Buy',
                      titlePrefix: 'Bullish Pattern Color',
                      modalTitlePrefix: 'WARNA POLA BUY',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Sell',
                      titlePrefix: 'Bearish Pattern Color',
                      modalTitlePrefix: 'WARNA POLA SELL',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              {/* 1. TAMPILAN VISUAL SIMPLE */}
              <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  1. Pengaturan Tampilan
                </h4>

                <div className="flex items-center justify-between gap-2 py-0.5">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Filter Sinyal</span>
                  <ProfessionalSelect
                    title="FILTER SINYAL POLA"
                    subtitle="Saring berdasarkan konfluensi zona SMC/ICT"
                    value={settings.candlePatternFilterMode || 'ALL'}
                    options={[
                      { value: 'ALL', label: 'Semua Pola' },
                      { value: 'SMC_ONLY', label: 'Zona SMC / ICT' },
                      { value: 'HIGH_GRADE', label: 'Grade A / A+' },
                    ]}
                    onChange={(val) => updateSetting('candlePatternFilterMode', val as any)}
                    className="w-40 shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Jumlah Maks. per TF</span>
                  <NumberStepper
                    min={4}
                    max={80}
                    step={2}
                    value={Number(settings.candlePatternMaxVisible ?? 4)}
                    onChange={(val) => updateSetting('candlePatternMaxVisible', val)}
                    className="w-40 shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Format Label</span>
                  <div className="flex items-center gap-1">
                    {(['SHORT', 'FULL'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateSetting('candlePatternLabelMode', m)}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold font-mono-num cursor-pointer transition-colors ${
                          (settings.candlePatternLabelMode || 'SHORT') === m
                            ? 'bg-[#131722] dark:bg-[#f0f0f0] text-[#ffffff] dark:text-[#131722]'
                            : 'text-[#737373] dark:text-[#8a8a8a] hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        {m === 'SHORT' ? 'Kode' : 'Lengkap'}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Label Timeframe</span>
                  <input
                    type="checkbox"
                    checked={settings.candlePatternShowTimeframe !== false}
                    onChange={(e) => updateSetting('candlePatternShowTimeframe', e.target.checked)}
                    className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Kotak Multi-Candle / Inside Bar</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.candlePatternShowBoxes)}
                    onChange={(e) => updateSetting('candlePatternShowBoxes', e.target.checked)}
                    className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer">
                  <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Garis 50% CE</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.candlePatternShowCeLine)}
                    onChange={(e) => updateSetting('candlePatternShowCeLine', e.target.checked)}
                    className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                  />
                </label>
              </div>

              {/* 2. DAFTAR 10 POLA CANDLESTICK */}
              <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                    2. Pilih Pola ({CANDLE_PATTERN_REGISTRY.length - (settings.candlePatternDisabledIds?.length || 0)}/{CANDLE_PATTERN_REGISTRY.length})
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateSetting('candlePatternDisabledIds', [])}
                      className="px-2 py-0.5 rounded text-[10px] font-bold text-[#131722] dark:text-[#f0f0f0] hover:text-[#ea580c] cursor-pointer"
                    >
                      Semua
                    </button>
                    <span className="text-[#e5e5e5] dark:text-[#363a45]">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSetting(
                          'candlePatternDisabledIds',
                          CANDLE_PATTERN_REGISTRY.map((p) => p.id)
                        )
                      }
                      className="px-2 py-0.5 rounded text-[10px] font-bold text-[#a85c60] hover:underline cursor-pointer"
                    >
                      Matikan
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {CANDLE_PATTERN_REGISTRY.map((pat) => {
                    const disabled = settings.candlePatternDisabledIds || [];
                    const isChecked = !disabled.includes(pat.id);
                    return (
                      <label
                        key={pat.id}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                          isChecked
                            ? 'border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff]/60 dark:bg-[#11100e]/60'
                            : 'border-transparent opacity-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const nextDisabled = e.target.checked
                              ? disabled.filter((id) => id !== pat.id)
                              : Array.from(new Set([...disabled, pat.id]));
                            updateSetting('candlePatternDisabledIds', nextDisabled);
                          }}
                          className="w-3.5 h-3.5 accent-[#ea580c] shrink-0"
                        />
                        <span className="text-[11px] font-medium text-[#131722] dark:text-[#e5e5e5] truncate flex-1">
                          {pat.name}
                        </span>
                        <span className="text-[9.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] shrink-0">
                          {pat.shortCode}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 16. BBMA OMA ALLY (MULTI-TIMEFRAME) */}
          {activeIndicator === 'bbma' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="bbma"
                title="Multi-Timeframe BBMA Oma Ally"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna BB & Sinyal per Timeframe',
                  colors: [
                    {
                      colorKey: 'bb',
                      label: 'BB',
                      titlePrefix: 'Bollinger Band Outer Color',
                      modalTitlePrefix: 'WARNA BOLLINGER BANDS',
                    },
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Sinyal Bullish BBMA',
                      modalTitlePrefix: 'WARNA SINYAL BULLISH BBMA',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Sinyal Bearish BBMA',
                      modalTitlePrefix: 'WARNA SINYAL BEARISH BBMA',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font Label',
                }}
              />

              {/* 1. PARAMETER STANDAR OMA ALLY + 2. KOMPONEN GARIS & TAMPILAN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    1. Parameter Indikator BBMA (Standar Oma Ally)
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Bollinger Bands Period</span>
                    <NumberStepper
                      min={5}
                      max={100}
                      step={1}
                      value={settings.bbmaBbPeriod ?? 20}
                      onChange={(val) => updateSetting('bbmaBbPeriod', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">BB Deviation</span>
                    <NumberStepper
                      min={0.5}
                      max={5}
                      step={0.5}
                      value={settings.bbmaBbDeviation ?? 2}
                      onChange={(val) => updateSetting('bbmaBbDeviation', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">LWMA Cepat (High &amp; Low)</span>
                    <NumberStepper
                      min={2}
                      max={30}
                      step={1}
                      value={settings.bbmaMaFastPeriod ?? 5}
                      onChange={(val) => updateSetting('bbmaMaFastPeriod', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">LWMA Lambat (High &amp; Low)</span>
                    <NumberStepper
                      min={3}
                      max={60}
                      step={1}
                      value={settings.bbmaMaSlowPeriod ?? 10}
                      onChange={(val) => updateSetting('bbmaMaSlowPeriod', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">EMA Trend Filter</span>
                    <NumberStepper
                      min={10}
                      max={200}
                      step={5}
                      value={settings.bbmaEmaTrendPeriod ?? 50}
                      onChange={(val) => updateSetting('bbmaEmaTrendPeriod', val)}
                      className="w-40 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Ketebalan Garis</span>
                    <NumberStepper
                      min={0.8}
                      max={4}
                      step={0.2}
                      value={settings.bbmaLineWidth ?? 1.2}
                      onChange={(val) => updateSetting('bbmaLineWidth', val)}
                      unit="px"
                      className="w-40 shrink-0"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    2. Komponen Garis &amp; Panel MTF
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Master: Tampilkan BBMA</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.showBbma)}
                      onChange={(e) => updateSetting('showBbma', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Top / Mid / Low Bollinger Bands</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowBands !== false}
                      onChange={(e) => updateSetting('bbmaShowBands', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Isian Channel BB &amp; Koridor MA 5/10</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowBbFill !== false}
                      onChange={(e) => updateSetting('bbmaShowBbFill', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MA 5 High &amp; MA 10 High (LWMA)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowMaHigh !== false}
                      onChange={(e) => updateSetting('bbmaShowMaHigh', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MA 5 Low &amp; MA 10 Low (LWMA)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowMaLow !== false}
                      onChange={(e) => updateSetting('bbmaShowMaLow', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">EMA 50 (Tren Makro &amp; Zero Loss)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowEma50 !== false}
                      onChange={(e) => updateSetting('bbmaShowEma50', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Garis TP Wajib (Extreme)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Target MA 5/10 berlawanan atau Mid BB pasca Extreme</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowTpWajib !== false}
                      onChange={(e) => updateSetting('bbmaShowTpWajib', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Panel Ringkasan MTF SOP</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Kode REM/REE/RRE/RME &amp; status tiap timeframe</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowDashboard !== false}
                      onChange={(e) => updateSetting('bbmaShowDashboard', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>
                </div>
              </div>

              {/* 3. FILTER SETUP BBMA + 4. PALET WARNA GARIS MA/EMA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    3. Filter Setup &amp; Sinyal BBMA Oma Ally
                  </h4>

                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Label Setup di Chart</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowSignals !== false}
                      onChange={(e) => updateSetting('bbmaShowSignals', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Extreme &amp; Extreme Magic (EXT / EXT★)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowExtreme !== false}
                      onChange={(e) => updateSetting('bbmaShowExtreme', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MHV (Market Hilang Volume)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowMhv !== false}
                      onChange={(e) => updateSetting('bbmaShowMhv', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">CSK &amp; CSAK (Candlestick Arah Kukuh)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowCsak !== false}
                      onChange={(e) => updateSetting('bbmaShowCsak', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Momentum (CSM Close Luar BB)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowMomentum !== false}
                      onChange={(e) => updateSetting('bbmaShowMomentum', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Reentry (RE di MA 5/10)</span>
                    <input
                      type="checkbox"
                      checked={settings.bbmaShowReentry !== false}
                      onChange={(e) => updateSetting('bbmaShowReentry', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Filter Zero Loss (Searah EMA 50)</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">Hanya tampilkan sinyal yang searah tren EMA 50</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.bbmaZeroLossOnly)}
                      onChange={(e) => updateSetting('bbmaZeroLossOnly', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    4. Palet Warna Resmi Oma Ally (MT4/MT5)
                  </h4>

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">Mid BB (SMA 20)</span>
                      <ColorPickerButton
                        color={settings.bbmaBbMidColorTF1 || '#0284c7'}
                        onChange={(c) => updateSetting('bbmaBbMidColorTF1', c)}
                        title="Mid BB Color"
                        modalTitle="WARNA MID BB"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">EMA 50 (Aqua/Hijau)</span>
                      <ColorPickerButton
                        color={settings.bbmaEma50Color || '#10b981'}
                        onChange={(c) => updateSetting('bbmaEma50Color', c)}
                        title="EMA 50 Color"
                        modalTitle="WARNA EMA 50"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MA 5 High (Merah)</span>
                      <ColorPickerButton
                        color={settings.bbmaMa5HiColor || '#dc2626'}
                        onChange={(c) => updateSetting('bbmaMa5HiColor', c)}
                        title="MA 5 High Color"
                        modalTitle="WARNA MA 5 HIGH"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MA 10 High (Kuning)</span>
                      <ColorPickerButton
                        color={settings.bbmaMa10HiColor || '#eab308'}
                        onChange={(c) => updateSetting('bbmaMa10HiColor', c)}
                        title="MA 10 High Color"
                        modalTitle="WARNA MA 10 HIGH"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MA 5 Low (Magenta)</span>
                      <ColorPickerButton
                        color={settings.bbmaMa5LoColor || '#d946ef'}
                        onChange={(c) => updateSetting('bbmaMa5LoColor', c)}
                        title="MA 5 Low Color"
                        modalTitle="WARNA MA 5 LOW"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#131722] dark:text-[#e5e5e5]">MA 10 Low (Putih/Cyan)</span>
                      <ColorPickerButton
                        color={settings.bbmaMa10LoColor || '#0891b2'}
                        onChange={(c) => updateSetting('bbmaMa10LoColor', c)}
                        title="MA 10 Low Color"
                        modalTitle="WARNA MA 10 LOW"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 17. MOVING AVERAGE (LIST PERIODE + PENGATURAN MULTI-TIMEFRAME & LABEL PER PERIODE) */}
          {activeIndicator === 'ma' && (() => {
            const maList = resolveMaPeriodList(settings);
            const activeMaCount = maList.filter(
              (item) => item.enabled !== false && normalizeMaTfCodes(item.timeframes).length > 0
            ).length;
            const totalLineCount = maList.reduce(
              (acc, item) =>
                acc + (item.enabled !== false ? normalizeMaTfCodes(item.timeframes).length : 0),
              0
            );

            const commitMaList = (
              nextList: MovingAveragePeriodConfig[],
              autoEnableIfNeeded = false
            ) => {
              const patch: Partial<SmcMtfSettings> = {
                ...buildMaPeriodListPatch(nextList),
              };
              if (
                autoEnableIfNeeded &&
                !settings.showMovingAverages &&
                nextList.some(
                  (row) => row.enabled !== false && normalizeMaTfCodes(row.timeframes).length > 0
                )
              ) {
                patch.showMovingAverages = true;
                patch.enabled = true;
              }
              updateMultipleSettings(patch);
            };

            const handleAddMaPeriod = () => {
              const created = createNewMaPeriodListItem(maList);
              commitMaList([...maList, created], true);
            };

            const handleToggleMaRow = (itemId: string, enabled: boolean) => {
              const nextList = maList.map((row) =>
                row.id === itemId ? { ...row, enabled } : row
              );
              commitMaList(nextList, enabled);
            };

            const handleLoadDefaults = () => {
              const defaults = createDefaultMaPeriodList();
              commitMaList(defaults, true);
            };

            return (
              <div className="space-y-4">
                {/* Pilihan Cepat Multi-Timeframe untuk Semua Periode MA */}
                <QuickPresetCard
                  title="Multi-Timeframe Preset (Semua Garis MA)"
                  subtitle="Atur cepat timeframe seluruh garis MA sekaligus atau ketuk tiap garis di bawah untuk penyesuaian khusus."
                  items={INDICATOR_MTF_QUICK_PRESETS.map((preset) => {
                    const activeItems = maList.filter((row) => row.enabled !== false);
                    const targetItems = activeItems.length > 0 ? activeItems : maList;
                    const isAllMatched =
                      targetItems.length > 0 &&
                      targetItems.every((row) => {
                        const norm = normalizeMaTfCodes(row.timeframes);
                        return (
                          norm.length === preset.tfs.length &&
                          preset.tfs.every((code) => norm.includes(code))
                        );
                      });
                    return {
                      label: preset.label,
                      isActive: isAllMatched,
                      onClick: () => {
                        const nextList = maList.map((row) => ({
                          ...row,
                          timeframes: [...preset.tfs],
                        }));
                        commitMaList(nextList, true);
                      },
                    };
                  })}
                />

                <div className="fintech-card p-4 rounded-2xl space-y-3.5">
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div className="min-w-0">
                      <h3 className="text-[13px] font-extrabold tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] font-mono-num leading-snug">
                        Daftar Moving Average
                      </h3>
                      <span className="text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num tabular-nums block mt-0.5">
                        {maList.length > 0
                          ? `${activeMaCount}/${maList.length} aktif · ${totalLineCount} garis MTF`
                          : 'Belum ada periode · Tekan Tambah'}
                      </span>
                    </div>

                    <button
                      type="button"
                      id="btn_ma_add_period"
                      onClick={handleAddMaPeriod}
                      className={`h-10 px-3.5 rounded-xl ${BTN_PRIMARY_FINTECH} inline-flex items-center gap-1.5 text-[11.5px] font-bold font-mono-num cursor-pointer shrink-0 whitespace-nowrap active:scale-95 transition-all`}
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  {maList.length === 0 ? (
                    <div className="fintech-subcard p-4 rounded-xl flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[11.5px] text-[#737373] dark:text-[#8a8a8a]">
                        Belum ada periode Moving Average. Muat konfigurasi bawaan atau tambah periode baru.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleLoadDefaults}
                          className="h-9 px-3 rounded-lg fintech-pill-inactive text-[11px] font-bold cursor-pointer"
                        >
                          Muat Default
                        </button>
                        <button
                          type="button"
                          onClick={handleAddMaPeriod}
                          className={`h-9 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-[11px] font-bold cursor-pointer`}
                        >
                          + Tambah Periode
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {maList.map((item) => {
                        const safePeriod = normalizeMaPeriod(item.period, 20);
                        const shortType = item.type === 'MCGINLEY' ? 'MD' : item.type;
                        const itemTfs = normalizeMaTfCodes(item.timeframes);
                        const isRowEnabled = item.enabled !== false;
                        const isAllItemTfs = itemTfs.length === ALL_CHART_TIMEFRAME_CODES.length;
                        const itemShowLabel = item.showLabel !== false;
                        const itemFontSz = normalizeMaLabelFontSize(item.labelFontSize, 9);
                        const itemOpacity = normalizeMaLineOpacity(item.lineOpacity, 0.92);
                        const tfSummary = isAllItemTfs
                          ? 'Semua 9 TF'
                          : itemTfs.length === 0
                            ? 'Belum ada TF'
                            : itemTfs.map(formatChartTfShortLabel).join(', ');

                        return (
                          <div
                            key={item.id}
                            className={`fintech-subcard px-3.5 py-3 rounded-xl flex items-center justify-between gap-3 transition-all hover:border-[#ea580c]/45 ${
                              isRowEnabled ? 'opacity-100' : 'opacity-65'
                            }`}
                          >
                            {/* Row Main Info (Click to open Period Settings) */}
                            <button
                              type="button"
                              onClick={() => setEditingMaId(item.id)}
                              className="flex-1 min-w-0 text-left flex items-center gap-3 cursor-pointer"
                            >
                              {/* Left Symmetrical Color + Line Box */}
                              <div className="w-11 h-11 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#1e222d] flex flex-col items-center justify-center gap-1 shrink-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-black/15 dark:border-white/20"
                                  style={{ backgroundColor: item.color }}
                                />
                                <InlineLinePreviewSvg
                                  styleType={item.lineStyle}
                                  width={item.lineWidth}
                                  color={item.color}
                                  opacity={itemOpacity}
                                  className="w-7 h-2.5"
                                />
                              </div>

                              {/* Clean 2-Line Typographic Stack */}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-mono-num font-black text-[13px] text-[#131722] dark:text-[#e5e5e5] tabular-nums shrink-0">
                                    {shortType} {safePeriod}
                                  </span>
                                  <span className="text-[#8a8a8a] shrink-0" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="text-[11px] font-mono-num tabular-nums uppercase text-[#737373] dark:text-[#8a8a8a] truncate">
                                    {item.source} · {item.lineWidth}px
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 text-[11px] font-mono-num tabular-nums min-w-0">
                                  <span
                                    className={`font-bold truncate ${
                                      isAllItemTfs
                                        ? 'text-[#059669] dark:text-[#34d399]'
                                        : itemTfs.length === 0
                                          ? 'text-[#b45309] dark:text-[#fbbf24]'
                                          : 'text-[#ea580c] dark:text-[#fb923c]'
                                    }`}
                                  >
                                    {tfSummary}
                                  </span>
                                  <span className="text-[#8a8a8a] shrink-0" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0">
                                    {itemShowLabel ? `Label ${itemFontSz}px` : 'Tanpa Label'}
                                  </span>
                                </div>
                              </div>
                            </button>

                            {/* Right Symmetrical Action Cluster */}
                            <div
                              className="flex items-center gap-2.5 h-11 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                id={`btn_ma_settings_${item.id}`}
                                onClick={() => setEditingMaId(item.id)}
                                title={`Pengaturan ${shortType} ${safePeriod}`}
                                aria-label={`Pengaturan ${shortType} ${safePeriod}`}
                                className="w-10 h-10 rounded-xl fintech-pill-inactive hover:border-[#ea580c]/60 hover:text-[#ea580c] dark:hover:text-[#fb923c] flex items-center justify-center transition-all cursor-pointer active:scale-95"
                              >
                                <Settings className="w-4 h-4 stroke-[1.75]" />
                              </button>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={isRowEnabled}
                                aria-label={`Aktifkan ${shortType} ${safePeriod}`}
                                onClick={() => handleToggleMaRow(item.id, !isRowEnabled)}
                                className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                                  isRowEnabled
                                    ? 'bg-[#ea580c] justify-end'
                                    : 'bg-[#e5e5e5] dark:bg-[#363a45] justify-start'
                                }`}
                              >
                                <span className="w-5 h-5 rounded-full bg-[#ffffff] shadow-sm block" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 18. RALLY MODE SMC (MULTI-TIMEFRAME PER MODUL) */}
          {activeIndicator === 'rally_smc' && (
            <div className="space-y-4">
              {/* Global MTF Quick Presets */}
              <QuickPresetCard
                title="Multi-Timeframe Preset (Semua Modul)"
                subtitle="Atur cepat semua modul sekaligus atau sesuaikan masing-masing timeframe di bawah (Target, OB, EMA, Fibo, Stoch)."
                items={[
                  { label: 'Sesuai Chart', tfs: ['CHART'] },
                  { label: 'Scalp (M5+M15)', tfs: ['5', '15'] },
                  { label: 'Intraday (M15+H1)', tfs: ['15', '60'] },
                  { label: 'Swing (H1+H4)', tfs: ['60', '240'] },
                ].map((preset) => {
                  const eqPreset = (arr?: string[]) => {
                    const norm = normalizeRallySelectedTfs(arr);
                    return (
                      norm.length === preset.tfs.length &&
                      preset.tfs.every((code, idx) => norm[idx] === code)
                    );
                  };
                  return {
                    label: preset.label,
                    isActive:
                      eqPreset(settings.rallyTargetTimeframes) &&
                      eqPreset(settings.rallyObTimeframes) &&
                      eqPreset(settings.rallyFiboTimeframes) &&
                      eqPreset(settings.rallyEmaTimeframes) &&
                      eqPreset(settings.rallyStochTimeframes),
                    onClick: () =>
                      updateMultipleSettings({
                        rallyTargetTimeframes: [...preset.tfs],
                        rallyObTimeframes: [...preset.tfs],
                        rallyFiboTimeframes: [...preset.tfs],
                        rallyEmaTimeframes: [...preset.tfs],
                        rallyStochTimeframes: [...preset.tfs],
                      }),
                  };
                })}
              />

              {/* Group 1 & Group 3: Target & Liquidity + Clean Order Block */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    Target &amp; Liquidity (Rally Mode)
                  </h4>

                  <RallyModuleMtfSelector
                    label="Timeframe Target Liquidity"
                    value={settings.rallyTargetTimeframes}
                    onChange={(next) => updateSetting('rallyTargetTimeframes', next)}
                  />

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Magnet Target (Scalp &amp; Intraday)</span>
                    <input
                      type="checkbox"
                      checked={settings.rallyShowTargets !== false}
                      onChange={(e) => updateSetting('rallyShowTargets', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Sensitivitas Target Scalp (Dekat)</span>
                    <NumberStepper
                      min={2}
                      max={50}
                      step={1}
                      value={settings.rallyTgtScalpLen ?? 8}
                      onChange={(val) => updateSetting('rallyTgtScalpLen', val)}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Sensitivitas Target Intraday (Jauh)</span>
                    <NumberStepper
                      min={5}
                      max={120}
                      step={1}
                      value={settings.rallyTgtIntraLen ?? 30}
                      onChange={(val) => updateSetting('rallyTgtIntraLen', val)}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Ukuran Teks Target</span>
                    <ProfessionalSelect
                      value={settings.rallyTgtLblSize || 'Normal'}
                      onChange={(val) => updateSetting('rallyTgtLblSize', val as 'Tiny' | 'Small' | 'Normal' | 'Large')}
                      options={[
                        { label: 'Tiny', value: 'Tiny' },
                        { label: 'Small', value: 'Small' },
                        { label: 'Normal', value: 'Normal' },
                        { label: 'Large', value: 'Large' },
                      ]}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    Order Block (Clean Mode)
                  </h4>

                  <RallyModuleMtfSelector
                    label="Timeframe Order Block (POI)"
                    value={settings.rallyObTimeframes}
                    onChange={(next) => updateSetting('rallyObTimeframes', next)}
                  />

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan OB High Prob (Tanpa Noise)</span>
                    <input
                      type="checkbox"
                      checked={settings.rallyShowHighProbOb !== false}
                      onChange={(e) => updateSetting('rallyShowHighProbOb', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Warna Sisi BUY OB</span>
                    <ColorPickerButton
                      value={settings.rallyObBuyColor || '#22c55e'}
                      onChange={(c) => updateSetting('rallyObBuyColor', c)}
                      modalTitle="Warna Sisi BUY OB"
                      className="w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Warna Sisi SELL OB</span>
                    <ColorPickerButton
                      value={settings.rallyObSellColor || '#ef4444'}
                      onChange={(c) => updateSetting('rallyObSellColor', c)}
                      modalTitle="Warna Sisi SELL OB"
                      className="w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md cursor-pointer shrink-0"
                    />
                  </div>
                </div>
              </div>

              {/* Group 4 & Group 2: Filter Tren (EMA) + Auto Fibonacci & OTE */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    Filter Tren (Moving Average)
                  </h4>

                  <RallyModuleMtfSelector
                    label="Timeframe Moving Average"
                    value={settings.rallyEmaTimeframes}
                    onChange={(next) => updateSetting('rallyEmaTimeframes', next)}
                  />

                  {(() => {
                    const rallyMaList = resolveRallyMaList(settings);
                    const activeRallyMaCount = rallyMaList.filter((m) => m.enabled !== false).length;
                    const commitRallyMaList = (nextList: RallySmcMaConfig[]) => {
                      const patch: Partial<SmcMtfSettings> = { rallyMaList: nextList };
                      const enabledItems = nextList.filter((m) => m.enabled !== false);
                      if (enabledItems[0]) {
                        patch.rallyEma1Len = enabledItems[0].period;
                        patch.rallyEma1Color = enabledItems[0].color;
                      }
                      if (enabledItems[1]) {
                        patch.rallyEma2Len = enabledItems[1].period;
                        patch.rallyEma2Color = enabledItems[1].color;
                      }
                      updateMultipleSettings(patch);
                    };

                    const handleAddRallyMa = () => {
                      const usedPeriods = new Set(rallyMaList.map((m) => m.period));
                      const candidates = [21, 9, 20, 100, 50, 200, 10, 55, 89, 144, 233];
                      const nextPeriod =
                        candidates.find((p) => !usedPeriods.has(p)) ??
                        Math.min(500, (rallyMaList[rallyMaList.length - 1]?.period ?? 20) + 10);
                      const fallbackColors = ['#2196F3', '#FF9800', '#10b981', '#a855f7', '#ef4444', '#06b6d4', ...MA_PALETTE_COLORS];
                      const nextColor = fallbackColors[rallyMaList.length % fallbackColors.length];
                      const newItem: RallySmcMaConfig = {
                        id: `rally_ma_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                        enabled: true,
                        type: rallyMaList[rallyMaList.length - 1]?.type || 'EMA',
                        period: nextPeriod,
                        source: 'close',
                        color: nextColor,
                      };
                      commitRallyMaList([...rallyMaList, newItem]);
                    };

                    const handleUpdateRallyMa = (id: string, changes: Partial<RallySmcMaConfig>) => {
                      commitRallyMaList(
                        rallyMaList.map((item) => (item.id === id ? { ...item, ...changes } : item))
                      );
                    };

                    const handleRemoveRallyMa = (id: string) => {
                      commitRallyMaList(rallyMaList.filter((item) => item.id !== id));
                    };

                    return (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <div className="min-w-0">
                            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] font-mono-num block truncate">
                              Daftar Moving Average
                            </span>
                            <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] font-mono-num tabular-nums block">
                              {rallyMaList.length > 0
                                ? `${activeRallyMaCount}/${rallyMaList.length} aktif · 17 tipe MA`
                                : 'Belum ada garis MA · Tekan Tambah'}
                            </span>
                          </div>
                          <button
                            type="button"
                            id="btn_rally_ma_add"
                            onClick={handleAddRallyMa}
                            className={`h-8 px-2.5 rounded-lg ${BTN_PRIMARY_FINTECH} inline-flex items-center gap-1 text-[10.5px] font-bold font-mono-num cursor-pointer shrink-0 whitespace-nowrap active:scale-95 transition-all`}
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2]" />
                            <span>Tambah</span>
                          </button>
                        </div>

                        {rallyMaList.length === 0 ? (
                          <div className="fintech-subcard p-3 rounded-xl flex items-center justify-between gap-2">
                            <span className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a]">
                              Tambahkan minimal 1 garis MA untuk filter tren.
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                commitRallyMaList([
                                  { id: 'rally_ma_1', enabled: true, type: 'EMA', period: 50, source: 'close', color: '#2196F3' },
                                  { id: 'rally_ma_2', enabled: true, type: 'EMA', period: 200, source: 'close', color: '#FF9800' },
                                ])
                              }
                              className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10px] font-bold cursor-pointer shrink-0"
                            >
                              Default
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {rallyMaList.map((item) => {
                              const shortType = item.type === 'MCGINLEY' ? 'MD' : item.type;
                              const isRowEnabled = item.enabled !== false;
                              return (
                                <div
                                  key={item.id}
                                  className={`fintech-subcard p-2.5 rounded-xl space-y-2 transition-opacity ${
                                    isRowEnabled ? 'opacity-100' : 'opacity-65'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <ColorPickerButton
                                        value={item.color}
                                        onChange={(c) => handleUpdateRallyMa(item.id, { color: c })}
                                        modalTitle={`Warna ${shortType} ${item.period}`}
                                        className="w-5 h-5 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md cursor-pointer shrink-0"
                                      />
                                      <span className="font-mono-num font-black text-[11px] text-[#131722] dark:text-[#e5e5e5] tabular-nums truncate">
                                        {shortType} {item.period}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Hapus ${shortType} ${item.period}`}
                                        title={`Hapus ${shortType} ${item.period}`}
                                        onClick={() => handleRemoveRallyMa(item.id)}
                                        className="w-7 h-7 rounded-lg fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#dc2626] dark:hover:text-[#f87171] hover:border-[#dc2626]/40 flex items-center justify-center transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 stroke-[1.5]" />
                                      </button>
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={isRowEnabled}
                                        aria-label={`Aktifkan ${shortType} ${item.period}`}
                                        onClick={() => handleUpdateRallyMa(item.id, { enabled: !isRowEnabled })}
                                        className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                                          isRowEnabled
                                            ? 'bg-[#ea580c] justify-end'
                                            : 'bg-[#e5e5e5] dark:bg-[#363a45] justify-start'
                                        }`}
                                      >
                                        <span className="w-4 h-4 rounded-full bg-[#ffffff] shadow-sm block" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="space-y-1.5">
                                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                                      Jenis Moving Average
                                    </span>
                                    <ProfessionalSelect
                                      value={item.type}
                                      options={MA_TYPE_SELECT_OPTIONS}
                                      searchable
                                      onChange={(val) =>
                                        handleUpdateRallyMa(item.id, { type: val as MovingAverageType })
                                      }
                                      buttonClassName="!h-9 !text-[10.5px] !bg-[#ffffff] dark:!bg-[#1e222d] !border-[#e5e5e5] dark:!border-[#363a45]"
                                    />
                                  </div>

                                  <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1 min-w-0">
                                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                                        Periode
                                      </span>
                                      <NumberStepper
                                        min={1}
                                        max={500}
                                        step={1}
                                        value={item.period}
                                        onChange={(val) =>
                                          handleUpdateRallyMa(item.id, {
                                            period: Math.max(1, Math.min(500, normalizeMaPeriod(val, item.period))),
                                          })
                                        }
                                        className="w-full !h-9"
                                      />
                                    </div>
                                    <div className="space-y-1 min-w-0">
                                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                                        Sumber
                                      </span>
                                      <ProfessionalSelect
                                        value={item.source || 'close'}
                                        options={MA_SOURCE_SELECT_OPTIONS}
                                        align="right"
                                        onChange={(val) =>
                                          handleUpdateRallyMa(item.id, { source: val as MovingAverageSource })
                                        }
                                        buttonClassName="!h-9 !text-[10.5px] !bg-[#ffffff] dark:!bg-[#1e222d] !border-[#e5e5e5] dark:!border-[#363a45]"
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {activeRallyMaCount > 0 && (
                          <p className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                            {activeRallyMaCount >= 2
                              ? 'Arah tren & filter sinyal dihitung dari persilangan 2 MA aktif pertama.'
                              : 'Arah tren & filter sinyal dihitung dari posisi harga terhadap MA aktif.'}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  <div className="pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Dashboard MTF</span>
                      <input
                        type="checkbox"
                        checked={settings.rallyShowDash !== false}
                        onChange={(e) => updateSetting('rallyShowDash', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Ukuran Dashboard</span>
                      <ProfessionalSelect
                        value={settings.rallyDashSize || 'Large'}
                        onChange={(val) => updateSetting('rallyDashSize', val as 'Small' | 'Normal' | 'Large')}
                        options={[
                          { label: 'Small', value: 'Small' },
                          { label: 'Normal', value: 'Normal' },
                          { label: 'Large', value: 'Large' },
                        ]}
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    Auto Fibonacci &amp; OTE (Dynamic Status)
                  </h4>

                  <RallyModuleMtfSelector
                    label="Timeframe Auto Fibo &amp; OTE"
                    value={settings.rallyFiboTimeframes}
                    onChange={(next) => updateSetting('rallyFiboTimeframes', next)}
                  />

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Auto Fibonacci</span>
                    <input
                      type="checkbox"
                      checked={settings.rallyShowFibo !== false}
                      onChange={(e) => updateSetting('rallyShowFibo', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Periode Analisa Fibo (Candle)</span>
                    <NumberStepper
                      min={10}
                      max={300}
                      step={5}
                      value={settings.rallyFiboLen ?? 50}
                      onChange={(val) => updateSetting('rallyFiboLen', val)}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Zona Reversal (0.0 - 0.236)</span>
                    <input
                      type="checkbox"
                      checked={settings.rallyShowRevBox !== false}
                      onChange={(e) => updateSetting('rallyShowRevBox', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilan Price Tag Fibo</span>
                    <input
                      type="checkbox"
                      checked={settings.rallyFiboTagStyle !== false}
                      onChange={(e) => updateSetting('rallyFiboTagStyle', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Teks Box OTE / Invalidasi</span>
                    <input
                      type="checkbox"
                      checked={settings.rallyShowOteTxt !== false}
                      onChange={(e) => updateSetting('rallyShowOteTxt', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div className="space-y-1">
                      <span className="text-[10px] font-medium text-[#737373] dark:text-[#8a8a8a] block">Ukuran Teks Fibo</span>
                      <ProfessionalSelect
                        value={settings.rallyFiboSize || 'Normal'}
                        onChange={(val) => updateSetting('rallyFiboSize', val as 'Tiny' | 'Small' | 'Normal' | 'Large')}
                        options={[
                          { label: 'Tiny', value: 'Tiny' },
                          { label: 'Small', value: 'Small' },
                          { label: 'Normal', value: 'Normal' },
                          { label: 'Large', value: 'Large' },
                        ]}
                        className="w-full"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-medium text-[#737373] dark:text-[#8a8a8a] block">Ukuran Teks OTE</span>
                      <ProfessionalSelect
                        value={settings.rallyOteTxtSize || 'Normal'}
                        onChange={(val) => updateSetting('rallyOteTxtSize', val as 'Tiny' | 'Small' | 'Normal' | 'Large')}
                        options={[
                          { label: 'Tiny', value: 'Tiny' },
                          { label: 'Small', value: 'Small' },
                          { label: 'Normal', value: 'Normal' },
                          { label: 'Large', value: 'Large' },
                        ]}
                        className="w-full"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Warna OTE / EQ / Ekstensi</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <ColorPickerButton
                        value={settings.rallyFiboColorOte || '#ff9800'}
                        onChange={(c) => updateSetting('rallyFiboColorOte', c)}
                        modalTitle="Warna OTE Fibo"
                        className="w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md cursor-pointer"
                      />
                      <ColorPickerButton
                        value={settings.rallyFiboColorEq || '#eab308'}
                        onChange={(c) => updateSetting('rallyFiboColorEq', c)}
                        modalTitle="Warna Equilibrium 0.5"
                        className="w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md cursor-pointer"
                      />
                      <ColorPickerButton
                        value={settings.rallyFiboColorExt || '#ef4444'}
                        onChange={(c) => updateSetting('rallyFiboColorExt', c)}
                        modalTitle="Warna Ekstensi Fibo"
                        className="w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Group 5 & Group 6: Sinyal Entry & Stochastic MTF */}
              <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  Sinyal Entry &amp; Stochastic (Multi-Timeframe)
                </h4>

                <RallyModuleMtfSelector
                  label="Timeframe Stochastic &amp; Sinyal Entry"
                  value={settings.rallyStochTimeframes}
                  onChange={(next) => updateSetting('rallyStochTimeframes', next)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 py-0.5">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Sinyal BUY</span>
                      <input
                        type="checkbox"
                        checked={settings.rallyShowBuySig !== false}
                        onChange={(e) => updateSetting('rallyShowBuySig', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Tampilkan Sinyal SELL</span>
                      <input
                        type="checkbox"
                        checked={settings.rallyShowSellSig !== false}
                        onChange={(e) => updateSetting('rallyShowSellSig', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <div className="min-w-0 flex-1">
                        <span className="block font-medium text-[#131722] dark:text-[#e5e5e5]">Filter Sinyal Sesuai Trend (EMA)</span>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] block">Otomatis sinkron dengan Timeframe EMA yang dipilih</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(settings.rallyFilterSigTrend)}
                        onChange={(e) => updateSetting('rallyFilterSigTrend', e.target.checked)}
                        className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Batas Sinyal Terbaru / TF</span>
                      <NumberStepper
                        min={1}
                        max={15}
                        step={1}
                        value={settings.rallyMaxSigCount ?? 5}
                        onChange={(val) => updateSetting('rallyMaxSigCount', val)}
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] sm:pt-0.5 sm:border-t-0">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Stoch %K Length</span>
                      <NumberStepper
                        min={2}
                        max={50}
                        step={1}
                        value={settings.rallyStochKLen ?? 5}
                        onChange={(val) => updateSetting('rallyStochKLen', val)}
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Stoch %D Smooth</span>
                      <NumberStepper
                        min={1}
                        max={20}
                        step={1}
                        value={settings.rallyStochDLen ?? 3}
                        onChange={(val) => updateSetting('rallyStochDLen', val)}
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Stoch %K Smooth</span>
                      <NumberStepper
                        min={1}
                        max={20}
                        step={1}
                        value={settings.rallyStochSmooth ?? 3}
                        onChange={(val) => updateSetting('rallyStochSmooth', val)}
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Batas Ekstrem Sell (Overbought)</span>
                      <NumberStepper
                        min={50}
                        max={99}
                        step={1}
                        value={settings.rallyStochOb ?? 80}
                        onChange={(val) => updateSetting('rallyStochOb', val)}
                        unit="%"
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Batas Ekstrem Buy (Oversold)</span>
                      <NumberStepper
                        min={1}
                        max={50}
                        step={1}
                        value={settings.rallyStochOs ?? 20}
                        onChange={(val) => updateSetting('rallyStochOs', val)}
                        unit="%"
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                      <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Ukuran Label Sinyal</span>
                      <ProfessionalSelect
                        value={settings.rallySigSize || 'Normal'}
                        onChange={(val) => updateSetting('rallySigSize', val as 'Tiny' | 'Small' | 'Normal' | 'Large')}
                        options={[
                          { label: 'Tiny', value: 'Tiny' },
                          { label: 'Small', value: 'Small' },
                          { label: 'Normal', value: 'Normal' },
                          { label: 'Large', value: 'Large' },
                        ]}
                        className="w-32 sm:w-36 shrink-0"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 19. MARKET STRUCTURE */}
          {activeIndicator === 'market_structure' && (
            <div className="space-y-4">
              <ChartIndicatorMtfSection
                indicatorKey="market_structure"
                title="Multi-Timeframe Market Structure (BOS / CHoCH)"
                settings={settings}
                onUpdateMultiple={updateMultipleSettings}
                styleSpec={{
                  colorSectionLabel: 'Warna Struktur',
                  colors: [
                    {
                      colorKey: 'bull',
                      label: 'Bull',
                      titlePrefix: 'Bullish Structure',
                      modalTitlePrefix: 'WARNA BULLISH STRUCTURE',
                    },
                    {
                      colorKey: 'bear',
                      label: 'Bear',
                      titlePrefix: 'Bearish Structure',
                      modalTitlePrefix: 'WARNA BEARISH STRUCTURE',
                    },
                    {
                      colorKey: 'eq',
                      label: 'EQ/IDM',
                      titlePrefix: 'EQH / EQL / IDM',
                      modalTitlePrefix: 'WARNA EQH / EQL / INDUCEMENT',
                    },
                  ],
                  fontSizeLabel: 'Ukuran Font',
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    Komponen Struktur
                  </h4>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Struktur Break (BOS / CHoCH)</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowBreaks !== false}
                      onChange={(e) => updateSetting('msShowBreaks', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Label Pivot (HH / HL / LH / LL)</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowLabels !== false}
                      onChange={(e) => updateSetting('msShowLabels', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Label Garis Break (BOS / CHoCH)</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowBosChoch !== false}
                      onChange={(e) => updateSetting('msShowBosChoch', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Strong / Weak High &amp; Low</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowStrongWeak !== false}
                      onChange={(e) => updateSetting('msShowStrongWeak', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Equal Highs / Lows (EQH / EQL)</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowEqhEql !== false}
                      onChange={(e) => updateSetting('msShowEqhEql', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Inducement (IDM)</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowInducement !== false}
                      onChange={(e) => updateSetting('msShowInducement', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Readout Tren (Kanan Atas)</span>
                    <input
                      type="checkbox"
                      checked={settings.msShowTrendBadge === true}
                      onChange={(e) => updateSetting('msShowTrendBadge', e.target.checked)}
                      className="w-4 h-4 accent-[#ea580c] cursor-pointer shrink-0"
                    />
                  </div>
                </div>

                <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                  <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    Parameter &amp; Tampilan
                  </h4>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Konfirmasi Break</span>
                    <ProfessionalSelect
                      value={settings.msBreakMode || 'close'}
                      onChange={(val) => updateSetting('msBreakMode', val as 'close' | 'wick')}
                      options={[
                        { label: 'Close Candle', value: 'close' },
                        { label: 'Wick / Sumbu', value: 'wick' },
                      ]}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Gaya Label Reversal</span>
                    <ProfessionalSelect
                      value={settings.msBreakLabelStyle || 'CHOCH'}
                      onChange={(val) => updateSetting('msBreakLabelStyle', val as 'CHOCH' | 'MSS')}
                      options={[
                        { label: 'CHoCH', value: 'CHOCH' },
                        { label: 'MSS', value: 'MSS' },
                      ]}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Panjang Pivot</span>
                    <NumberStepper
                      min={2}
                      max={40}
                      step={1}
                      value={settings.msPivotLength ?? 5}
                      onChange={(val) => updateSetting('msPivotLength', val)}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Proyeksi Bar Index</span>
                    <NumberStepper
                      min={2}
                      max={40}
                      step={1}
                      value={settings.msExtendBars ?? 10}
                      onChange={(val) => updateSetting('msExtendBars', val)}
                      unit="bar"
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                    <span className="min-w-0 flex-1 font-medium text-[#131722] dark:text-[#e5e5e5]">Batas Garis Break</span>
                    <NumberStepper
                      min={2}
                      max={40}
                      step={1}
                      value={settings.msMaxBreaks ?? 12}
                      onChange={(val) => updateSetting('msMaxBreaks', val)}
                      className="w-32 sm:w-36 shrink-0"
                    />
                  </div>

                </div>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Floating Split-Capsule Modal Footer */}
      <footer
        className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-6 pt-2 fintech-floating-footer select-none"
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
      >
        <div className="pointer-events-none max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
          <div className="pointer-events-auto relative h-[50px] px-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: isCurrentActive ? '#059669' : '#8a8a8a' }}
            />
            <span className="whitespace-nowrap">
              Status:{' '}
              <strong className={isCurrentActive ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#737373] dark:text-[#8a8a8a]'}>
                {isCurrentActive ? 'Aktif' : 'Nonaktif'}
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`pointer-events-auto relative h-[50px] px-5 ${BTN_PRIMARY_FINTECH} active:scale-95 text-xs font-bold font-mono-num uppercase transition-all cursor-pointer rounded-full whitespace-nowrap shrink-0`}
          >
            Terapkan &amp; Tutup
          </button>
        </div>
      </footer>

      {/* Dedicated Sub-Page: Per-Period Moving Average Settings */}
      <AnimatePresence>
        {activeIndicator === 'ma' && editingMaId && (() => {
          const maList = resolveMaPeriodList(settings);
          const editingItem = maList.find((row) => row.id === editingMaId);
          if (!editingItem) return null;

          const safePeriod = normalizeMaPeriod(editingItem.period, 20);
          const shortType = editingItem.type === 'MCGINLEY' ? 'MD' : editingItem.type;
          const itemTfs = normalizeMaTfCodes(editingItem.timeframes);
          const isAllItemTfs = itemTfs.length === ALL_CHART_TIMEFRAME_CODES.length;
          const isRowEnabled = editingItem.enabled !== false;
          const itemShowLabel = editingItem.showLabel !== false;
          const itemLabelShowTf = editingItem.labelShowTimeframe !== false;
          const itemFontSz = normalizeMaLabelFontSize(editingItem.labelFontSize, 9);
          const itemOpacity = normalizeMaLineOpacity(editingItem.lineOpacity, 0.92);
          const sampleTf = itemTfs[0] ? formatChartTfShortLabel(itemTfs[0]) : 'M15';

          const commitEditingItem = (
            itemPatch: Partial<MovingAveragePeriodConfig>,
            autoEnable = true
          ) => {
            const nextList = maList.map((row) =>
              row.id === editingItem.id ? { ...row, ...itemPatch } : row
            );
            const settingsPatch: Partial<SmcMtfSettings> = {
              ...buildMaPeriodListPatch(nextList),
            };
            if (
              autoEnable &&
              !settings.showMovingAverages &&
              nextList.some(
                (row) => row.enabled !== false && normalizeMaTfCodes(row.timeframes).length > 0
              )
            ) {
              settingsPatch.showMovingAverages = true;
              settingsPatch.enabled = true;
            }
            updateMultipleSettings(settingsPatch);
          };

          const toggleItemTimeframe = (code: string) => {
            const exists = itemTfs.includes(code);
            const nextTfs = normalizeMaTfCodes(
              exists ? itemTfs.filter((t) => t !== code) : [...itemTfs, code]
            );
            commitEditingItem({ timeframes: nextTfs });
          };

          const handleDeleteEditingItem = () => {
            const nextList = maList.filter((row) => row.id !== editingItem.id);
            updateMultipleSettings(buildMaPeriodListPatch(nextList));
            setEditingMaId(null);
          };

          return (
            <motion.div
              key={`ma_subpage_${editingItem.id}`}
              initial={{ x: '100%', opacity: 0.96 }}
              animate={{ x: '0%', opacity: 1 }}
              exit={{ x: '100%', opacity: 0.96 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-0 z-40 bg-[#ffffff] dark:bg-[#131722] flex flex-col w-full h-full overflow-hidden select-none will-change-transform font-['Plus_Jakarta_Sans',sans-serif]"
            >
              {/* Background Ledger Lines Texture */}

              {/* Sub-Page Floating Split-Capsule Header */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
                <div className="pointer-events-none flex items-center justify-between gap-2">
                  <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setEditingMaId(null)}
                      className="w-[38px] h-[38px] shrink-0 fintech-pill-inactive rounded-full active:scale-95 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer"
                      title="Kembali ke Daftar Moving Average"
                      aria-label="Kembali ke Daftar Moving Average"
                    >
                      <ArrowLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </button>

                    <div className="min-w-0 text-left">
                      <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                        PENGATURAN PERIODE MA
                      </span>
                      <h2 className="text-[12.5px] sm:text-sm font-black font-sans tracking-tight uppercase truncate text-[#131722] dark:text-[#e5e5e5] leading-tight">
                        {shortType} {safePeriod}
                      </h2>
                    </div>
                  </div>

                  <div className="pointer-events-auto relative h-[50px] p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => commitEditingItem({ enabled: !isRowEnabled }, !isRowEnabled)}
                      className={`h-[38px] flex items-center gap-1 px-3 rounded-full text-[10px] sm:text-[10.5px] font-bold uppercase font-mono-num border transition-all cursor-pointer active:scale-95 ${
                        isRowEnabled ? BTN_ACTIVE_FINTECH : 'fintech-pill-inactive'
                      }`}
                    >
                      {isRowEnabled && <Check className="w-3 h-3 stroke-[1]" />}
                      <span>{isRowEnabled ? 'AKTIF' : 'NONAKTIF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDeleteEditingItem}
                      title={`Hapus ${shortType} ${safePeriod}`}
                      aria-label={`Hapus ${shortType} ${safePeriod}`}
                      className="w-[38px] h-[38px] rounded-full flex items-center justify-center fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#dc2626] dark:hover:text-[#f87171] hover:border-[#dc2626]/40 transition-all cursor-pointer active:scale-95"
                    >
                      <Trash2 className="w-3.5 h-3.5 stroke-[1.7]" />
                    </button>
                  </div>
                </div>
              </header>

              {/* Sub-Page Body */}
              <div className="flex-1 overflow-y-auto overscroll-contain relative z-10 bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] pt-[calc(62px+max(10px,env(safe-area-inset-top,10px)))] pb-[88px]">
                <div className="max-w-4xl mx-auto w-full p-4 space-y-4 text-xs">
                  {/* Card 1: Pilihan Cepat Multi-Timeframe */}
                  <QuickPresetCard
                    title="Pilihan Cepat Multi-Timeframe"
                    subtitle={`Atur cepat kombinasi timeframe untuk ${shortType} ${safePeriod} atau sesuaikan masing-masing di bawah.`}
                    items={INDICATOR_MTF_QUICK_PRESETS.map((preset) => ({
                      label: preset.label,
                      isActive:
                        itemTfs.length === preset.tfs.length &&
                        preset.tfs.every((code) => itemTfs.includes(code)),
                      onClick: () => commitEditingItem({ timeframes: [...preset.tfs] }),
                    }))}
                  />

                  <div className="fintech-card p-3.5 rounded-xl space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[11px] font-black uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] font-mono-num truncate">
                          Multi-Timeframe ({shortType} {safePeriod})
                        </h3>
                        <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num block truncate mt-0.5">
                          {itemTfs.length > 0
                            ? `${itemTfs.length} TF aktif: ${itemTfs.map(formatChartTfShortLabel).join(', ')}`
                            : 'Pilih minimal 1 timeframe untuk garis ini'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            commitEditingItem({
                              timeframes: [...DEFAULT_INDICATOR_TIMEFRAMES.ma],
                            })
                          }
                          className={`h-7 px-2 rounded-lg border flex items-center gap-1 text-[10px] font-mono-num cursor-pointer whitespace-nowrap transition-all ${
                            itemTfs.length === DEFAULT_INDICATOR_TIMEFRAMES.ma.length &&
                            DEFAULT_INDICATOR_TIMEFRAMES.ma.every((c) => itemTfs.includes(c))
                              ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                              : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-bold'
                          }`}
                        >
                          <span>Bawaan</span>
                          {itemTfs.length === DEFAULT_INDICATOR_TIMEFRAMES.ma.length &&
                          DEFAULT_INDICATOR_TIMEFRAMES.ma.every((c) => itemTfs.includes(c)) ? (
                            <Check className="w-3 h-3 stroke-[1.2] shrink-0" />
                          ) : (
                            <span className="w-2 h-2 rounded-full border border-current opacity-25 shrink-0" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitEditingItem({
                              timeframes: isAllItemTfs
                                ? [...DEFAULT_INDICATOR_TIMEFRAMES.ma]
                                : [...ALL_CHART_TIMEFRAME_CODES],
                            })
                          }
                          className={`h-7 px-2 rounded-lg border text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap transition-colors ${
                            isAllItemTfs
                              ? 'border-[#059669]/30 bg-[#059669]/10 text-[#059669] dark:text-[#34d399]'
                              : 'fintech-pill-inactive text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]'
                          }`}
                        >
                          {isAllItemTfs ? 'Semua (9)' : 'Semua'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {CHART_INDICATOR_TIMEFRAMES.map((tf) => {
                        const isSelected = itemTfs.includes(tf.value);
                        return (
                          <button
                            key={tf.value}
                            type="button"
                            onClick={() => toggleItemTimeframe(tf.value)}
                            className={`h-8 px-2.5 rounded-xl border flex items-center justify-between gap-1 text-[10.5px] font-mono-num cursor-pointer transition-all ${
                              isSelected
                                ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                                : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                            }`}
                          >
                            <span className="font-bold">{tf.label}</span>
                            {isSelected ? (
                              <Check className="w-3 h-3 stroke-[1.2] shrink-0" />
                            ) : (
                              <span className="w-2 h-2 rounded-full border border-current opacity-25 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Card 2: Parameter & Gaya Garis */}
                  <div className="fintech-card p-4 rounded-2xl space-y-3.5">
                    <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a] pb-2 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                      Parameter &amp; Gaya Garis
                    </h4>

                    <div className="space-y-3">
                      {/* Jenis MA (Full width to keep long names clean) */}
                      <div className="space-y-1.5">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                          Jenis Moving Average (17 Tipe)
                        </span>
                        <ProfessionalSelect
                          value={editingItem.type}
                          options={MA_TYPE_SELECT_OPTIONS}
                          searchable
                          onChange={(val) =>
                            commitEditingItem({ type: val as MovingAverageType })
                          }
                          buttonClassName="!h-10 !text-[11.5px] !bg-[#ffffff] dark:!bg-[#1e222d] !border-[#e5e5e5] dark:!border-[#363a45]"
                        />
                      </div>

                      {/* Periode + Sumber Harga (Symmetrical 50/50 split) */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                            Periode
                          </span>
                          <NumberStepper
                            min={1}
                            max={Number.MAX_SAFE_INTEGER}
                            step={1}
                            value={safePeriod}
                            onChange={(val) =>
                              commitEditingItem({
                                period: normalizeMaPeriod(val, safePeriod),
                              })
                            }
                            className="w-full !h-10"
                          />
                        </div>

                        <div className="space-y-1.5 min-w-0">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block truncate">
                            Sumber Harga
                          </span>
                          <ProfessionalSelect
                            value={editingItem.source}
                            options={MA_SOURCE_SELECT_OPTIONS}
                            align="right"
                            onChange={(val) =>
                              commitEditingItem({ source: val as MovingAverageSource })
                            }
                            buttonClassName="!h-10 !text-[11.5px] !bg-[#ffffff] dark:!bg-[#1e222d] !border-[#e5e5e5] dark:!border-[#363a45]"
                          />
                        </div>
                      </div>

                      {/* Warna, Ketebalan, Gaya & Opasitas Garis */}
                      <div className="space-y-1.5">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                          Warna, Gaya &amp; Opasitas Garis
                        </span>
                        <ColorPickerButton
                          variant="line"
                          fullWidth
                          value={editingItem.color}
                          opacity={itemOpacity}
                          width={editingItem.lineWidth}
                          lineStyle={editingItem.lineStyle}
                          showOpacity
                          minOpacity={0.15}
                          maxOpacity={1}
                          showWidth
                          showLineStyle
                          title={`Warna & Gaya ${shortType} ${safePeriod}`}
                          modalTitle={`GAYA ${shortType} ${safePeriod}`}
                          className="w-full h-10 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#1e222d] flex items-center justify-between gap-2.5 cursor-pointer transition-colors hover:border-[#ea580c]/50"
                          onCommit={(payload) =>
                            commitEditingItem({
                              color: payload.color,
                              ...(typeof payload.opacity === 'number'
                                ? { lineOpacity: normalizeMaLineOpacity(payload.opacity, itemOpacity) }
                                : {}),
                              ...(typeof payload.width === 'number'
                                ? { lineWidth: payload.width }
                                : {}),
                              ...(payload.lineStyle ? { lineStyle: payload.lineStyle } : {}),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Tampilan Label (Per Periode) */}
                  <div className="fintech-card p-4 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                      <h4 className="font-bold text-[11px] uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]">
                        Tampilan Label Chart
                      </h4>
                      <span className="text-[10.5px] font-mono-num tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                        {itemShowLabel
                          ? `Preview: ${shortType} ${safePeriod}${itemLabelShowTf ? ` ${sampleTf}` : ''}`
                          : 'Label Disembunyikan'}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      <div className="fintech-subcard min-h-[54px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="block font-semibold text-[#131722] dark:text-[#e5e5e5]">
                            Tampilkan Label Ujung Garis
                          </span>
                          <span className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a] block truncate">
                            Label nama &amp; periode khusus untuk {shortType} {safePeriod}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={itemShowLabel}
                          aria-label={`Tampilkan Label ${shortType} ${safePeriod}`}
                          onClick={() => commitEditingItem({ showLabel: !itemShowLabel })}
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                            itemShowLabel
                              ? 'bg-[#ea580c] justify-end'
                              : 'bg-[#e5e5e5] dark:bg-[#363a45] justify-start'
                          }`}
                        >
                          <span className="w-5 h-5 rounded-full bg-[#ffffff] shadow-sm block" />
                        </button>
                      </div>

                      <div
                        className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 transition-opacity ${
                          itemShowLabel ? 'opacity-100' : 'opacity-45 pointer-events-none'
                        }`}
                      >
                        <div className="fintech-subcard min-h-[54px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <span className="block font-semibold text-[#131722] dark:text-[#e5e5e5] truncate">
                              Sertakan Timeframe
                            </span>
                            <span className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a] block truncate">
                              Contoh: {shortType} {safePeriod} {sampleTf}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={itemLabelShowTf}
                            aria-label={`Sertakan Timeframe pada label ${shortType} ${safePeriod}`}
                            onClick={() =>
                              commitEditingItem({ labelShowTimeframe: !itemLabelShowTf })
                            }
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                              itemLabelShowTf
                                ? 'bg-[#ea580c] justify-end'
                                : 'bg-[#e5e5e5] dark:bg-[#363a45] justify-start'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-[#ffffff] shadow-sm block" />
                          </button>
                        </div>

                        <div className="fintech-subcard min-h-[54px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3">
                          <span className="font-semibold text-[#131722] dark:text-[#e5e5e5] truncate">
                            Ukuran Font Label
                          </span>
                          <NumberStepper
                            min={6}
                            max={14}
                            step={1}
                            value={itemFontSz}
                            onChange={(val) =>
                              commitEditingItem({
                                labelFontSize: normalizeMaLabelFontSize(val, itemFontSz),
                              })
                            }
                            unit="px"
                            className="w-28 !h-9 shrink-0"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sub-Page Floating Footer */}
              <footer
                className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-6 pt-2 fintech-floating-footer select-none"
                style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
              >
                <div className="pointer-events-none max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
                  <div className="pointer-events-auto relative h-[50px] px-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num min-w-0 max-w-[55%]">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          isRowEnabled && itemTfs.length > 0 ? '#059669' : '#8a8a8a',
                      }}
                    />
                    <span className="truncate">
                      TF:{' '}
                      <strong className="text-[#131722] dark:text-[#e5e5e5]">
                        {itemTfs.length > 0
                          ? itemTfs.map(formatChartTfShortLabel).join(', ')
                          : 'Kosong'}
                      </strong>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setEditingMaId(null)}
                    className={`pointer-events-auto relative h-[50px] px-5 ${BTN_PRIMARY_FINTECH} active:scale-95 text-xs font-bold font-mono-num uppercase transition-all cursor-pointer rounded-full whitespace-nowrap shrink-0`}
                  >
                    Simpan &amp; Kembali
                  </button>
                </div>
              </footer>
            </motion.div>
          );
        })()}
      </AnimatePresence>
    </motion.div>
  );
};
