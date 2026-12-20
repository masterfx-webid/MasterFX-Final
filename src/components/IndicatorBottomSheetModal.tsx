import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  ChevronRight,
  Layers,
  Search,
  Settings,
  TrendingUp,
  X,
} from 'lucide-react';
import { ChartSettings, SmcMtfSettings } from '../types';
import { TabType } from './SmcMtfModal';
import { IndicatorAnimatedChart, IndicatorPreviewId } from './IndicatorAnimatedChart';
import { IndicatorStrategyPage, StrategyPageItemMeta } from './IndicatorStrategyPage';
import { filterAndRankIndicators, INDICATOR_STRATEGY_GUIDES } from '../data/indicatorStrategyGuides';
import {
  buildIndicatorTimeframeUpdate,
  DEFAULT_INDICATOR_TIMEFRAMES,
  isChartMtfIndicatorActive,
  resolveIndicatorTimeframes,
} from '../utils/chartTimeframeUtils';
import {
  buildMaPeriodListPatch,
  resolveMaPeriodList,
} from '../services/movingAverageEngine';

interface IndicatorBottomSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  smcSettings?: SmcMtfSettings;
  onUpdateSmcSettings?: (settings: Partial<SmcMtfSettings>) => void;
  onOpenSmcModal?: (initialTab?: TabType) => void;
  chartSettings?: ChartSettings;
}

type IndicatorCategory = 'zona' | 'trend';

export const IndicatorBottomSheetModal: React.FC<IndicatorBottomSheetModalProps> = ({
  isOpen,
  onClose,
  smcSettings,
  onUpdateSmcSettings,
  onOpenSmcModal,
  chartSettings,
}) => {
  const [selectedStrategyId, setSelectedStrategyId] = useState<IndicatorPreviewId | null>(null);
  const [activeCategoryTab, setActiveCategoryTab] = useState<IndicatorCategory>('zona');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isSearchOpen) {
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [isSearchOpen]);

  // ESC key handler to close search first, or modal (yield when strategy sub-page is open)
  useEffect(() => {
    if (selectedStrategyId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSearchOpen) {
          setSearchQuery('');
          setIsSearchOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, selectedStrategyId, isSearchOpen]);

  // Indicator active states
  const isObActive = isChartMtfIndicatorActive(smcSettings, 'ob');
  const isLiqActive = isChartMtfIndicatorActive(smcSettings, 'liq');
  const isFvgActive = isChartMtfIndicatorActive(smcSettings, 'fvg');
  const isFibActive = isChartMtfIndicatorActive(smcSettings, 'fib');
  const isTlActive = isChartMtfIndicatorActive(smcSettings, 'tl');
  const isSrActive = isChartMtfIndicatorActive(smcSettings, 'sr');
  const isSessionActive = Boolean(smcSettings?.enabled && smcSettings?.showSessions);
  const isCandlePatternsActive = isChartMtfIndicatorActive(smcSettings, 'candle_patterns');
  const isKramatActive = isChartMtfIndicatorActive(smcSettings, 'kramat');
  const isVpActive = isChartMtfIndicatorActive(smcSettings, 'vp');
  const isObOsActive = isChartMtfIndicatorActive(smcSettings, 'obos');
  const isButterflyActive = isChartMtfIndicatorActive(smcSettings, 'butterfly');
  const isOclActive = isChartMtfIndicatorActive(smcSettings, 'ocl');
  const isDailyBiasActive = isChartMtfIndicatorActive(smcSettings, 'daily_bias');
  const isBbmaActive = isChartMtfIndicatorActive(smcSettings, 'bbma');
  const isMaActive = isChartMtfIndicatorActive(smcSettings, 'ma');
  const isRallySmcActive = Boolean(smcSettings?.enabled && smcSettings?.showRallySmc);
  const isMarketStructureActive = isChartMtfIndicatorActive(smcSettings, 'market_structure');

  const activeCount = [
    isObActive,
    isLiqActive,
    isFvgActive,
    isFibActive,
    isTlActive,
    isSrActive,
    isOclActive,
    isDailyBiasActive,
    isKramatActive,
    isCandlePatternsActive,
    isBbmaActive,
    isMaActive,
    isRallySmcActive,
    isMarketStructureActive,
    isVpActive,
    isObOsActive,
    isButterflyActive,
    isSessionActive,
  ].filter(Boolean).length;

  const indicatorItems = useMemo(
    () => [
      {
        id: 'ob' as IndicatorPreviewId,
        tab: 'ob' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Order Block',
        subtitle: 'Zona Mitigasi Order & Suplai-Permintaan',
        isActive: isObActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isObActive;
          onUpdateSmcSettings?.({
            showOBs: next,
            showBBs: next ? smcSettings.showBBs : false,
            ...(next
              ? {
                  timeframe1Enabled: smcSettings.timeframe1Enabled !== undefined ? smcSettings.timeframe1Enabled : true,
                  timeframe2Enabled: smcSettings.timeframe2Enabled !== undefined ? smcSettings.timeframe2Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'liq' as IndicatorPreviewId,
        tab: 'liq' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Likuiditas',
        subtitle: 'Level Likuiditas Tertinggi & Terendah',
        isActive: isLiqActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isLiqActive;
          onUpdateSmcSettings?.({
            showLiquidity: next,
            ...(next
              ? {
                  secondTFEnabled: smcSettings.secondTFEnabled !== undefined ? smcSettings.secondTFEnabled : true,
                  currentTF: smcSettings.currentTF !== undefined ? smcSettings.currentTF : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'fvg' as IndicatorPreviewId,
        tab: 'fvg' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Fair Value Gap',
        subtitle: 'Area Ketidakseimbangan Harga Pasar',
        isActive: isFvgActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isFvgActive;
          onUpdateSmcSettings?.({
            show_fvg: next,
            show_fvg2: next,
            ...(next ? { enabled: true } : {}),
          });
        },
      },
      {
        id: 'fib' as IndicatorPreviewId,
        tab: 'fib' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Fibonacci',
        subtitle: 'Titik Masuk Optimal & Area Target',
        isActive: isFibActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isFibActive;
          onUpdateSmcSettings?.({
            showFibInput: next,
            showFib2Input: next,
            ...(next ? { enabled: true } : {}),
          });
        },
      },
      {
        id: 'tl' as IndicatorPreviewId,
        tab: 'tl' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Garis Tren',
        subtitle: 'Garis Tren Dinamis Otomatis',
        isActive: isTlActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isTlActive;
          onUpdateSmcSettings?.({
            showTrendlines: next,
            ...(next
              ? {
                  tlTF2Enabled: smcSettings.tlTF2Enabled !== undefined ? smcSettings.tlTF2Enabled : true,
                  tlTF1Enabled: smcSettings.tlTF1Enabled !== undefined ? smcSettings.tlTF1Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'sr' as IndicatorPreviewId,
        tab: 'sr' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Support & Resistance',
        subtitle: 'Malaysian SNR (A/V Shape, Fresh/Tested, RBS & SBR) MTF',
        isActive: isSrActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isSrActive;
          onUpdateSmcSettings?.({
            showSR: next,
            ...(next
              ? {
                  srTF1Enabled: smcSettings.srTF1Enabled !== undefined ? smcSettings.srTF1Enabled : true,
                  srTF2Enabled: smcSettings.srTF2Enabled !== undefined ? smcSettings.srTF2Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'ocl' as IndicatorPreviewId,
        tab: 'ocl' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'OCL (Open Close)',
        subtitle: 'Open Close Level MSNR (Fresh / Used) Duo MTF',
        isActive: isOclActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isOclActive;
          onUpdateSmcSettings?.({
            showOcl: next,
            ...(next
              ? {
                  oclTF1Enabled: smcSettings.oclTF1Enabled !== undefined ? smcSettings.oclTF1Enabled : true,
                  oclTF2Enabled: smcSettings.oclTF2Enabled !== undefined ? smcSettings.oclTF2Enabled : true,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'daily_bias' as IndicatorPreviewId,
        tab: 'daily_bias' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Daily Bias',
        subtitle: 'Bias Arah Harian (PDH/PDL Sweep, Daily Open, 50% EQ & OCL HTF)',
        isActive: isDailyBiasActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isDailyBiasActive;
          onUpdateSmcSettings?.({
            showDailyBias: next,
            ...(next
              ? {
                  dailyBiasTF1Enabled: smcSettings.dailyBiasTF1Enabled !== undefined ? smcSettings.dailyBiasTF1Enabled : true,
                  dailyBiasTF2Enabled: smcSettings.dailyBiasTF2Enabled !== undefined ? smcSettings.dailyBiasTF2Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'kramat' as IndicatorPreviewId,
        tab: 'kramat' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Arus Trend',
        subtitle: 'Aliran Fill Tren Bullish & Bearish MTF',
        isActive: isKramatActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isKramatActive;
          onUpdateSmcSettings?.({
            showKramat: next,
            ...(next
              ? {
                  kramatTF1Enabled: smcSettings.kramatTF1Enabled !== undefined ? smcSettings.kramatTF1Enabled : true,
                  kramatTF2Enabled: smcSettings.kramatTF2Enabled !== undefined ? smcSettings.kramatTF2Enabled : true,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'vp' as IndicatorPreviewId,
        tab: 'vp' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Volume Transaksi',
        subtitle: 'Profil Volume Beli/Jual & Point of Control (POC) MTF',
        isActive: isVpActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isVpActive;
          onUpdateSmcSettings?.({
            showVolumeProfile: next,
            ...(next
              ? {
                  vpTF1Enabled: smcSettings.vpTF1Enabled !== undefined ? smcSettings.vpTF1Enabled : true,
                  vpTF2Enabled: smcSettings.vpTF2Enabled !== undefined ? smcSettings.vpTF2Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'obos' as IndicatorPreviewId,
        tab: 'obos' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Overbought / Oversold Engine',
        subtitle: 'Deteksi Overbought / Oversold, Sinyal Ekstrem & Zona SELL/BUY MTF',
        isActive: isObOsActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isObOsActive;
          onUpdateSmcSettings?.({
            showObOs: next,
            ...(next
              ? {
                  obOsTF1Enabled: smcSettings.obOsTF1Enabled !== undefined ? smcSettings.obOsTF1Enabled : true,
                  obOsTF2Enabled: smcSettings.obOsTF2Enabled !== undefined ? smcSettings.obOsTF2Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'butterfly' as IndicatorPreviewId,
        tab: 'butterfly' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Patterns',
        subtitle: '38 Motif Harmonik, Reversal & Continuation (PRZ & Target) Duo MTF',
        isActive: isButterflyActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isButterflyActive;
          onUpdateSmcSettings?.({
            showButterfly: next,
            ...(next
              ? {
                  butterflyTF1Enabled: smcSettings.butterflyTF1Enabled !== undefined ? smcSettings.butterflyTF1Enabled : true,
                  butterflyTF2Enabled: smcSettings.butterflyTF2Enabled !== undefined ? smcSettings.butterflyTF2Enabled : false,
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'candle_patterns' as IndicatorPreviewId,
        tab: 'candle_patterns' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Candle Patterns',
        subtitle: '10 Pola Candlestick MTF dengan konfluensi SMC/ICT',
        isActive: isCandlePatternsActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isCandlePatternsActive;
          const hasTfs = Array.isArray(smcSettings.candlePatternTimeframes)
            ? smcSettings.candlePatternTimeframes.length > 0
            : smcSettings.candlePatternTF1Enabled !== false || Boolean(smcSettings.candlePatternTF2Enabled);
          onUpdateSmcSettings?.({
            showCandlePatterns: next,
            ...(next
              ? {
                  enabled: true,
                  ...(!hasTfs
                    ? {
                        candlePatternTimeframes: ['15', '60'],
                        candlePatternTF1Enabled: true,
                        candlePatternTF1: '15',
                        candlePatternTF2Enabled: true,
                        candlePatternTF2: '60',
                      }
                    : {}),
                }
              : {}),
          });
        },
      },
      {
        id: 'bbma' as IndicatorPreviewId,
        tab: 'bbma' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'BBMA Oma Ally',
        subtitle: 'BB 20/2 + LWMA 5/10 High/Low + EMA 50 & Kode MTF (REM/REE/RRE)',
        isActive: isBbmaActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isBbmaActive;
          const tfs = resolveIndicatorTimeframes(smcSettings, 'bbma');
          onUpdateSmcSettings?.({
            showBbma: next,
            ...(next
              ? {
                  ...(tfs.length === 0
                    ? buildIndicatorTimeframeUpdate('bbma', DEFAULT_INDICATOR_TIMEFRAMES.bbma, smcSettings)
                    : {}),
                  enabled: true,
                }
              : {}),
          });
        },
      },
      {
        id: 'ma' as IndicatorPreviewId,
        tab: 'ma' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Moving Average',
        subtitle: 'Semua Jenis MA (SMA, EMA, HMA, WMA, KAMA, TEMA, ALMA, dll) & Multi-Timeframe Per Periode',
        isActive: isMaActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isMaActive;
          if (!next) {
            onUpdateSmcSettings?.({ showMovingAverages: false });
            return;
          }
          let nextList = resolveMaPeriodList(smcSettings);
          if (nextList.length === 0) {
            nextList = resolveMaPeriodList(null);
          }
          const hasAnyActiveWithTf = nextList.some(
            (item) => item.enabled !== false && (item.timeframes?.length ?? 0) > 0
          );
          if (!hasAnyActiveWithTf) {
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
          onUpdateSmcSettings?.({
            enabled: true,
            showMovingAverages: true,
            ...buildMaPeriodListPatch(nextList),
          });
        },
      },
      {
        id: 'session' as IndicatorPreviewId,
        tab: 'session' as TabType,
        category: 'zona' as IndicatorCategory,
        title: 'Sesi Killzone',
        subtitle: 'Killzone Asia, London, NY AM & NY PM (NY EST/EDT Otomatis)',
        isActive: isSessionActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isSessionActive;
          onUpdateSmcSettings?.({
            showSessions: next,
            ...(next ? { enabled: true } : {}),
          });
        },
      },
      {
        id: 'rally_smc' as IndicatorPreviewId,
        tab: 'rally_smc' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Rally SMC Pro',
        subtitle: 'Target Liquidity (Max 4) + Clean OB POI + Auto Fibo OTE + EMA & Stoch + Dashboard Plan',
        isActive: isRallySmcActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isRallySmcActive;
          onUpdateSmcSettings?.({
            showRallySmc: next,
            ...(next ? { enabled: true } : {}),
          });
        },
      },
      {
        id: 'market_structure' as IndicatorPreviewId,
        tab: 'market_structure' as TabType,
        category: 'trend' as IndicatorCategory,
        title: 'Market Structure',
        subtitle: 'BOS / CHoCH / MSS + HH/HL/LH/LL + Inducement (IDM) + Strong/Weak High-Low + EQH/EQL',
        isActive: isMarketStructureActive,
        onToggle: () => {
          if (!smcSettings) return;
          const next = !isMarketStructureActive;
          onUpdateSmcSettings?.({
            showMarketStructure: next,
            ...(next ? { enabled: true } : {}),
          });
        },
      },
    ],
    [
      smcSettings,
      isCandlePatternsActive,
      isBbmaActive,
      isMaActive,
      isRallySmcActive,
      isMarketStructureActive,
      isObActive,
      isLiqActive,
      isFvgActive,
      isFibActive,
      isTlActive,
      isSrActive,
      isOclActive,
      isDailyBiasActive,
      isKramatActive,
      isVpActive,
      isObOsActive,
      isButterflyActive,
      isSessionActive,
      onUpdateSmcSettings,
    ]
  );

  const searchedIndicatorItems = useMemo(
    () => filterAndRankIndicators(indicatorItems, searchQuery),
    [indicatorItems, searchQuery]
  );

  const categoryCounts = useMemo(() => {
    let zonaTotal = 0;
    let zonaActive = 0;
    let trendTotal = 0;
    let trendActive = 0;
    for (const item of searchedIndicatorItems) {
      if (item.category === 'zona') {
        zonaTotal += 1;
        if (item.isActive) zonaActive += 1;
      } else {
        trendTotal += 1;
        if (item.isActive) trendActive += 1;
      }
    }
    return { zonaTotal, zonaActive, trendTotal, trendActive };
  }, [searchedIndicatorItems]);

  const filteredIndicatorItems = useMemo(
    () => searchedIndicatorItems.filter((item) => item.category === activeCategoryTab),
    [searchedIndicatorItems, activeCategoryTab]
  );

  const otherCategoryTab: IndicatorCategory = activeCategoryTab === 'zona' ? 'trend' : 'zona';
  const otherCategoryMatchCount =
    otherCategoryTab === 'zona' ? categoryCounts.zonaTotal : categoryCounts.trendTotal;

  if (!isOpen) return null;

  return (
    <div
      id="indicator_bottom_sheet_wrapper"
      className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Backdrop Overlay */}
      <motion.div
        id="indicator_modal_backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      {/* Sliding Bottom Sheet Drawer */}
      <motion.div
        id="indicator_modal_container"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        className="relative w-full max-w-lg sm:max-w-2xl mx-auto fintech-sheet flex flex-col rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden z-10 max-h-[90vh] sm:max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle Institutional Micro-Grid */}
        <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-5 editorial-ledger-lines z-0" />

        {/* Floating Split-Capsule Header Bar */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header text-left select-none">
          <AnimatePresence mode="wait" initial={false}>
            {!isSearchOpen ? (
              <motion.div
                key="bs-header-default"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="pointer-events-none flex items-center justify-between gap-2"
              >
                {/* Left Floating Capsule */}
                <div className="pointer-events-auto relative h-[50px] px-4 py-[5px] rounded-full fintech-capsule flex items-center min-w-0 text-left">
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      SMC CONCEPTS{' '}
                      <span className="text-[#716d66] dark:text-[#a69e91] font-semibold">
                        · {activeCount} Aktif
                      </span>
                    </span>
                    <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                      INDIKATOR SMC
                    </h1>
                  </div>
                </div>

                {/* Right Floating Search & Close Buttons */}
                <div className="pointer-events-auto flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsSearchOpen(true)}
                    title="Cari Indikator & Strategi"
                    aria-label="Cari Indikator & Strategi"
                    className="relative w-[50px] h-[50px] flex items-center justify-center fintech-capsule text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] rounded-full transition-colors cursor-pointer active:scale-95 shrink-0"
                  >
                    <Search className="w-4 h-4" />
                  </button>

                  <button
                    id="btn_close_indicator_modal"
                    type="button"
                    onClick={onClose}
                    className="relative w-[50px] h-[50px] flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] rounded-full transition-colors cursor-pointer active:scale-95 shrink-0"
                    title="Tutup Menu Indikator"
                    aria-label="Tutup Menu Indikator"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="bs-header-search"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="pointer-events-auto relative h-[50px] pl-3.5 pr-1.5 rounded-full fintech-capsule flex items-center gap-2"
              >
                <Search className="w-4 h-4 text-[#ea580c] shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari indikator, OB, FVG, OTE..."
                  aria-label="Cari indikator SMC"
                  className="flex-1 min-w-0 bg-transparent text-[13px] font-medium text-[#121110] dark:text-[#f5f2eb] placeholder-[#8a8275] dark:placeholder-[#7d7569] focus:outline-none select-text"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsSearchOpen(false);
                  }}
                  title="Tutup Pencarian"
                  aria-label="Tutup Pencarian"
                  className="w-[38px] h-[38px] shrink-0 fintech-pill-inactive active:scale-95 flex items-center justify-center text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer rounded-full"
                >
                  <X className="w-4 h-4" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Indicators Cards List */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip px-3 sm:px-4 pb-4 pt-[68px] relative z-10 overscroll-contain space-y-3">
          <nav
            role="tablist"
            aria-label="Kategori Indikator SMC"
            className="fintech-card rounded-2xl p-1.5 grid grid-cols-2 gap-1.5"
          >
            {(
              [
                {
                  id: 'zona' as IndicatorCategory,
                  label: 'Zona',
                  icon: Layers,
                  total: categoryCounts.zonaTotal,
                  active: categoryCounts.zonaActive,
                },
                {
                  id: 'trend' as IndicatorCategory,
                  label: 'Trend',
                  icon: TrendingUp,
                  total: categoryCounts.trendTotal,
                  active: categoryCounts.trendActive,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isCurrent = activeCategoryTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  onClick={() => setActiveCategoryTab(tab.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl flex items-center justify-center gap-2 text-[11px] sm:text-xs font-mono-num font-bold whitespace-nowrap transition-all cursor-pointer active:scale-[0.98] ${
                    isCurrent
                      ? 'bg-[#ea580c] text-[#faf7ef] shadow-sm'
                      : 'text-[#544d42] dark:text-[#a69e91] hover:bg-[#efe9da]/70 dark:hover:bg-[#1e1b17] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-mono-num font-bold tabular-nums leading-none ${
                      isCurrent
                        ? 'bg-[#faf7ef]/20 text-[#faf7ef]'
                        : 'bg-[#efe9dc] dark:bg-[#24201b] text-[#544d42] dark:text-[#d6cfc4]'
                    }`}
                  >
                    {tab.active > 0 ? `${tab.active}/${tab.total}` : tab.total}
                  </span>
                </button>
              );
            })}
          </nav>

          {filteredIndicatorItems.length === 0 ? (
            <div className="rounded-2xl border border-[#ded6c5] dark:border-[#2c2823] bg-[#faf7ef] dark:bg-[#161412] p-5 text-center space-y-2">
              <p className="text-sm font-bold text-[#121110] dark:text-[#f5f2eb]">
                Indikator tidak ditemukan di tab {activeCategoryTab === 'zona' ? 'Zona' : 'Trend'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {otherCategoryMatchCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveCategoryTab(otherCategoryTab)}
                    className="px-4 py-2 rounded-xl bg-[#ea580c] text-[#faf7ef] text-xs font-bold cursor-pointer"
                  >
                    Lihat Tab {otherCategoryTab === 'zona' ? 'Zona' : 'Trend'} ({otherCategoryMatchCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-4 py-2 rounded-xl border border-[#d6ccb8] dark:border-[#37312a] bg-[#efe9dc] dark:bg-[#24201b] text-xs font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer"
                >
                  Reset Pencarian
                </button>
              </div>
            </div>
          ) : (
          filteredIndicatorItems.map((item) => (
            <article
              key={item.id}
              className={`rounded-2xl border overflow-hidden flex flex-col ${
                item.isActive
                  ? 'bg-[#faf7ef] dark:bg-[#161412] border-[#cbbda3] dark:border-[#3e372f]'
                  : 'bg-[#faf7ef] dark:bg-[#161412] border-[#ded6c5] dark:border-[#2c2823]'
              }`}
            >
              <div
                onClick={item.onToggle}
                className="flex items-center justify-between gap-2.5 px-3.5 pt-3 pb-2.5 cursor-pointer"
              >
                <div className="min-w-0 flex-1 text-left">
                  <div className="flex items-center gap-2 min-w-0 mb-0.5">
                    <span
                      className={`text-[13px] sm:text-sm font-bold font-mono-num tracking-tight uppercase leading-none truncate ${
                        item.isActive
                          ? 'text-[#ea580c] dark:text-[#fb923c]'
                          : 'text-[#121110] dark:text-[#f5f2eb]'
                      }`}
                    >
                      {item.title}
                    </span>
                    {item.isActive && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono-num font-bold uppercase tracking-wider bg-[#efe9dc] dark:bg-[#24201b] border border-[#d6ccb8] dark:border-[#37312a] text-[#544d42] dark:text-[#d6cfc4] shrink-0">
                        Aktif
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#716d66] dark:text-[#a69e91] truncate font-sans leading-tight">
                    {item.subtitle}
                  </p>
                </div>

                <div
                  className="flex items-center gap-2 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSmcModal?.(item.tab);
                    }}
                    title={`Atur Parameter Lengkap ${item.title}`}
                    className="w-10 h-10 rounded-xl flex items-center justify-center fintech-pill-inactive hover:bg-[#ea580c] hover:text-[#faf7ef] hover:border-[#ea580c] transition-all cursor-pointer active:scale-95"
                  >
                    <Settings className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={item.onToggle}
                    title={item.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    className={`relative w-13 h-7.5 p-1 rounded-full transition-colors cursor-pointer flex items-center border active:scale-95 ${
                      item.isActive
                        ? 'bg-[#ea580c] border-[#ea580c]'
                        : 'bg-[#e4ddd0] dark:bg-[#2a2621] border-[#d0c7b7] dark:border-[#3a342e]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full fintech-knob transition-transform transform ${
                        item.isActive ? 'translate-x-5.5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div
                onClick={() => setSelectedStrategyId(item.id)}
                className="px-2.5 pb-2 cursor-pointer"
                title={`Buka halaman strategi ${item.title}`}
              >
                <IndicatorAnimatedChart
                  indicatorId={item.id}
                  chartSettings={chartSettings}
                  smcSettings={smcSettings}
                  heightClassName="h-[144px] sm:h-[160px]"
                />
              </div>

              <button
                type="button"
                onClick={() => setSelectedStrategyId(item.id)}
                className="w-full min-h-[44px] px-3.5 py-2 border-t border-[#e5decb] dark:border-[#25211c] flex items-center justify-between gap-2 text-left hover:bg-[#f3ede0] dark:hover:bg-[#1c1916] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <BookOpen className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span className="text-[11.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                    Tips &amp; Strategi ICT
                  </span>
                  <span className="hidden sm:inline-block text-[10px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] truncate">
                    · {INDICATOR_STRATEGY_GUIDES[item.id].ictTerm}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono-num font-bold text-[#089981] dark:text-[#34d399]">
                    R:R {INDICATOR_STRATEGY_GUIDES[item.id].rrEstimate}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#716d66] dark:text-[#a69e91] group-hover:translate-x-0.5 group-hover:text-[#ea580c] transition-all" />
                </div>
              </button>
            </article>
          ))
          )}
        </div>
      </motion.div>

      <AnimatePresence>
        {selectedStrategyId && (() => {
          const strategyMetas: StrategyPageItemMeta[] = indicatorItems.map((it) => ({
            id: it.id,
            title: it.title,
            subtitle: it.subtitle,
            isActive: it.isActive,
            onToggle: it.onToggle,
            onOpenSettings: () => {
              setSelectedStrategyId(null);
              onClose();
              onOpenSmcModal?.(it.tab);
            },
          }));
          const activeMeta = strategyMetas.find((m) => m.id === selectedStrategyId);
          if (!activeMeta) return null;
          return (
            <IndicatorStrategyPage
              key="bottomsheet-strategy-subpage"
              item={activeMeta}
              allItems={strategyMetas}
              onSelectIndicator={(nextId) => setSelectedStrategyId(nextId)}
              onClose={() => setSelectedStrategyId(null)}
              chartSettings={chartSettings}
              smcSettings={smcSettings}
            />
          );
        })()}
      </AnimatePresence>
    </div>
  );
};
